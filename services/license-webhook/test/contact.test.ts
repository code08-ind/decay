import { describe, expect, it, vi } from 'vitest';
import { contactMail, parseContact, SUPPORT } from '../src/contact';
import { type Env, handle } from '../src/index';

const env: Env = {
  PADDLE_WEBHOOK_SECRET: 's',
  PADDLE_API_KEY: 'k',
  LICENSE_SIGNING_KEY: '00'.repeat(32),
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Decay <licenses@example.com>',
  CONTACT_FROM: 'Decay website <contact@example.com>',
};
const ORIGIN = 'https://decay.aryangarg.com';
const good = {
  name: 'Sam',
  email: 'sam@example.com',
  topic: 'question',
  message: 'Does Decay work with Arc?',
  website: '',
  elapsedMs: 9000,
};

const post = (body: unknown, origin = ORIGIN) =>
  new Request('https://worker.example/contact', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const okFetch = () =>
  vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;

describe('parseContact', () => {
  it('accepts a filled-in form', () => {
    expect(parseContact(good)).toEqual({
      message: { name: 'Sam', email: 'sam@example.com', topic: 'question', message: good.message },
    });
  });
  it('treats the hidden field and instant posts as spam', () => {
    expect(parseContact({ ...good, website: 'http://spam' })).toEqual({ spam: true });
    expect(parseContact({ ...good, elapsedMs: 200 })).toEqual({ spam: true });
  });
  it('explains what is wrong in plain words', () => {
    expect(parseContact({ ...good, name: ' ' })).toEqual({ error: 'Please tell me your name.' });
    expect(parseContact({ ...good, email: 'nope' })).toEqual({
      error: 'Please check your email address.',
    });
    expect(parseContact({ ...good, message: 'hi' })).toEqual({
      error: 'Please write a little more.',
    });
    expect('error' in parseContact({ ...good, message: 'x'.repeat(5001) })).toBe(true);
    expect('error' in parseContact(null)).toBe(true);
  });
  it('keeps the name and email on one line and falls back to "other"', () => {
    const r = parseContact({ ...good, name: 'Sam\r\nBcc: x@y.z', topic: 'weird' });
    expect('message' in r && r.message.name).toBe('Sam Bcc: x@y.z');
    expect('message' in r && r.message.topic).toBe('other');
  });
});

describe('contactMail', () => {
  it('goes to support, replies go to the visitor, HTML is escaped', () => {
    const m = contactMail('from@example.com', {
      name: '<b>Sam</b>',
      email: 'sam@example.com',
      topic: 'problem',
      message: '<script>x</script>',
    });
    expect(m.to).toBe(SUPPORT);
    expect(m.reply_to).toBe('sam@example.com');
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.text).toContain('<script>x</script>');
  });
});

describe('POST /contact', () => {
  it('sends the email and answers OK with CORS for the site', async () => {
    const fetcher = okFetch();
    const res = await handle(post(good), env, fetcher);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    const [url, init] = (fetcher as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    const mail = JSON.parse((init as RequestInit).body as string);
    expect(mail.from).toBe(env.CONTACT_FROM);
    expect(mail.reply_to).toBe('sam@example.com');
  });
  it('answers the preflight', async () => {
    const res = await handle(
      new Request('https://worker.example/contact', {
        method: 'OPTIONS',
        headers: { Origin: ORIGIN },
      }),
      env,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });
  it('refuses other sites', async () => {
    const fetcher = okFetch();
    const res = await handle(post(good, 'https://evil.example'), env, fetcher);
    expect(res.status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('drops spam without sending, but says OK', async () => {
    const fetcher = okFetch();
    const res = await handle(post({ ...good, website: 'x' }), env, fetcher);
    expect(res.status).toBe(200);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('400 on bad input, 502 when the email fails', async () => {
    expect((await handle(post('not json'), env, okFetch())).status).toBe(400);
    expect((await handle(post({ ...good, email: '' }), env, okFetch())).status).toBe(400);
    const failing = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await handle(post(good), env, failing)).status).toBe(502);
  });
  it('leaves the purchase webhook route alone', async () => {
    const res = await handle(new Request('https://worker.example/other', { method: 'POST' }), env);
    expect(res.status).toBe(404);
  });
});
