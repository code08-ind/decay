import { describe, expect, it, vi } from 'vitest';
import {
  caller,
  feedbackMail,
  parseDsn,
  parseFeedback,
  SUPPORT,
  sentryEnvelope,
} from '../src/feedback';
import { type Env, handle } from '../src/index';
import { summarize } from '../src/release';

const env: Env = {
  PADDLE_WEBHOOK_SECRET: 's',
  PADDLE_API_KEY: 'k',
  LICENSE_SIGNING_KEY: '00'.repeat(32),
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Decay <licenses@example.com>',
  FEEDBACK_FROM: 'Decay feedback <feedback@example.com>',
  FEEDBACK_LIMITER: { limit: async () => ({ success: true }) },
};
const EXT = 'chrome-extension://jidljehgkacgjoefbancbihmdkkpcaaa';
const good = {
  kind: 'bug',
  message: 'The tab count stays at 0 after the app starts.',
  email: 'sam@example.com',
  website: '',
  elapsedMs: 9000,
  diagnostics: { extVersion: '0.1.3', link: 'connected', tabs: 12, url: 'https://secret.example' },
};

const post = (body: unknown, headers: Record<string, string> = { Origin: EXT }) =>
  new Request('https://worker.example/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const okFetch = () =>
  vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch & {
    mock: { calls: [string, RequestInit][] };
  };

describe('who may send feedback', () => {
  const req = (h: Record<string, string>) => new Request('https://w/feedback', { headers: h });
  it('the extension in any store, Firefox, and the app; nobody else', () => {
    expect(caller(req({ Origin: EXT }))?.source).toBe('extension');
    expect(caller(req({ Origin: 'moz-extension://1234-abcd' }))?.source).toBe('extension');
    expect(caller(req({ 'X-Decay-Client': 'app/0.1.7' }))?.source).toBe('app');
    expect(caller(req({ Origin: 'https://evil.example' }))).toBeNull();
    expect(caller(req({ Origin: 'chrome-extension://not-an-id' }))).toBeNull();
    // A page can't pretend to be the app: it always sends an Origin.
    expect(caller(req({ Origin: 'https://evil.example', 'X-Decay-Client': 'app/1' }))).toBeNull();
    expect(caller(req({}))).toBeNull();
  });
});

describe('parseFeedback', () => {
  it('keeps only known diagnostics, as short text', () => {
    const r = parseFeedback(good, 'extension');
    expect('feedback' in r && r.feedback.diagnostics).toEqual({
      extVersion: '0.1.3',
      link: 'connected',
      tabs: '12',
    });
  });
  it('the email is optional but must look right when given', () => {
    const r = parseFeedback({ ...good, email: '' }, 'app');
    expect('feedback' in r && r.feedback.email).toBeNull();
    expect(parseFeedback({ ...good, email: 'nope' }, 'app')).toHaveProperty('error');
  });
  it('spam is dropped quietly; a short message is refused', () => {
    expect(parseFeedback({ ...good, website: 'x' }, 'app')).toEqual({ spam: true });
    expect(parseFeedback({ ...good, elapsedMs: 100 }, 'app')).toEqual({ spam: true });
    expect(parseFeedback({ ...good, message: 'hi' }, 'app')).toHaveProperty('error');
    expect(parseFeedback({ ...good, kind: 'weird' }, 'app')).toMatchObject({
      feedback: { kind: 'other' },
    });
    // Not inherited properties either.
    expect(parseFeedback({ ...good, kind: 'toString' }, 'app')).toMatchObject({
      feedback: { kind: 'other' },
    });
    // A post that doesn't say how long its form was open isn't from our forms.
    const { elapsedMs: _, ...scripted } = good;
    expect(parseFeedback(scripted, 'app')).toEqual({ spam: true });
  });
});

describe('feedbackMail', () => {
  it('goes to support, replies to the sender, escapes HTML', () => {
    const r = parseFeedback({ ...good, message: '<script>x</script> broken' }, 'extension');
    if (!('feedback' in r)) throw new Error('parse');
    const m = feedbackMail('from@example.com', r.feedback, 'id-1');
    expect(m.to).toBe(SUPPORT);
    expect(m.reply_to).toBe('sam@example.com');
    expect(m.subject).toContain('the extension 0.1.3');
    expect(m.html).not.toContain('<script>');
    expect(m.text).toContain('link: connected');
  });
});

describe('Sentry', () => {
  it('reads a DSN and builds a feedback envelope', () => {
    expect(parseDsn('https://abc@o1.ingest.us.sentry.io/42')).toEqual({
      url: 'https://o1.ingest.us.sentry.io/api/42/envelope/',
      key: 'abc',
    });
    expect(parseDsn('not a dsn')).toBeNull();
    const r = parseFeedback(good, 'extension');
    if (!('feedback' in r)) throw new Error('parse');
    const lines = sentryEnvelope('https://abc@h/42', r.feedback, 'a-b-c', new Date(0)).split('\n');
    expect(JSON.parse(lines[1] ?? '')).toEqual({ type: 'feedback' });
    const event = JSON.parse(lines[2] ?? '');
    expect(event.contexts.feedback).toMatchObject({ contact_email: 'sam@example.com' });
    expect(event.release).toBe('decay-extension@0.1.3');
  });
});

describe('rate limit key', () => {
  const req = (ip: string) =>
    new Request('https://w/feedback', { headers: { 'CF-Connecting-IP': ip } });
  it('uses the IPv4 address, and the /64 for IPv6', async () => {
    const { clientKey } = await import('../src/feedback');
    expect(clientKey(req('1.2.3.4'))).toBe('1.2.3.4');
    expect(clientKey(req('2001:db8:1:2:aaaa::1'))).toBe('2001:db8:1:2');
  });
});

describe('POST /feedback', () => {
  it('fails closed without its rate limiter', async () => {
    const { FEEDBACK_LIMITER: _, ...unlimited } = env;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetcher = okFetch();
    expect((await handle(post(good), unlimited, fetcher)).status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('emails support with CORS for the extension', async () => {
    const fetcher = okFetch();
    const res = await handle(post(good), env, fetcher);
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(EXT);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(init.body as string).from).toBe(env.FEEDBACK_FROM);
  });
  it('also files it in Sentry when a DSN is set; a Sentry failure still sends the email', async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      calls.push(url);
      return new Response('{}', { status: url.includes('sentry') ? 500 : 200 });
    }) as unknown as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await handle(
      post(good),
      { ...env, SENTRY_FEEDBACK_DSN: 'https://abc@o1.ingest.sentry.io/42' },
      fetcher,
    );
    expect(res.status).toBe(200);
    expect(calls.some((u) => u.includes('/api/42/envelope/'))).toBe(true);
    expect(calls).toContain('https://api.resend.com/emails');
  });
  it('accepts the app (no Origin, its header) and refuses strangers', async () => {
    expect(
      (await handle(post(good, { 'X-Decay-Client': 'app/0.1.7' }), env, okFetch())).status,
    ).toBe(200);
    expect(
      (await handle(post(good, { Origin: 'https://evil.example' }), env, okFetch())).status,
    ).toBe(403);
  });
  it('rate-limits, answers the preflight, and reports a failed email', async () => {
    const limited = { ...env, FEEDBACK_LIMITER: { limit: async () => ({ success: false }) } };
    expect((await handle(post(good), limited, okFetch())).status).toBe(429);
    const pre = await handle(
      new Request('https://w/feedback', { method: 'OPTIONS', headers: { Origin: EXT } }),
      env,
    );
    expect(pre.status).toBe(204);
    const failing = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await handle(post(good), env, failing)).status).toBe(502);
  });
});

describe('GET /release', () => {
  const manifest = {
    version: '0.1.7',
    pub_date: '2026-12-10T10:00:00Z',
    notes:
      'Decay and your browser now find each other at once.\n\n**What’s new**\n- **Instant connection:** no more 0 tabs.\n- **Feedback** from inside the app.\n\nOther text',
  };
  it('summarizes the update manifest', () => {
    expect(summarize(manifest)).toMatchObject({
      version: '0.1.7',
      headline: 'Decay and your browser now find each other at once.',
      notes: ['Instant connection: no more 0 tabs.', 'Feedback from inside the app.'],
    });
    expect(summarize({ version: 'x' })).toBeNull();
  });
  it('answers with CORS for the site and caches', async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(manifest)),
    ) as unknown as typeof fetch;
    const res = await handle(
      new Request('https://w/release', { headers: { Origin: 'https://decay.aryangarg.com' } }),
      env,
      fetcher,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://decay.aryangarg.com');
    expect(res.headers.get('Cache-Control')).toContain('max-age');
    expect((await res.json()).version).toBe('0.1.7');
  });
});
