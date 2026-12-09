// In-product feedback: "Send feedback" in the Decay app (Help menu, Settings → About) and in
// the extension's popup → an email to the support inbox (Resend) and, when
// SENTRY_FEEDBACK_DSN is set, a Sentry "User Feedback" entry next to the crash reports, so
// the triage agent (tools/triage) lists both in one place.
//
// POST /feedback  JSON { kind, message, email?, source, diagnostics?, website, elapsedMs }
//   200 { ok: true } sent (or quietly dropped as spam) · 400 { error } bad input
//   403 not Decay · 429 too many · 502 the email couldn't be sent
// OPTIONS /feedback  CORS preflight (the extension's pages).
//
// Who may post: the extension's pages (their Origin is the extension) and the app (it
// posts from Rust: no Origin, an `X-Decay-Client: app/<version>` header). Nothing here is
// secret; the honeypot, the time check and the rate limit keep the inbox clean.

import { type Mail, send } from './email';

export const SUPPORT = 'support.decay@aryangarg.com';
export const KINDS = {
  bug: 'Something isn’t working',
  idea: 'An idea',
  praise: 'Something I like',
  other: 'Something else',
} as const;
export const LIMITS = { email: 200, message: 5000, minMessage: 5, diagValue: 200 };
/** Writing feedback takes a few seconds; a bot posts at once. */
export const MIN_ELAPSED_MS = 1500;
const MAX_BODY = 32 * 1024;
/** Only these diagnostics are kept (short strings; never addresses or titles). */
export const DIAGNOSTIC_KEYS = [
  'appVersion',
  'extVersion',
  'os',
  'browser',
  'link',
  'mode',
  'locale',
  'browsers',
  'tabs',
  'pro',
] as const;

export interface FeedbackEnv {
  RESEND_API_KEY: string;
  /** Sender of feedback emails; else CONTACT_FROM, else EMAIL_FROM. */
  FEEDBACK_FROM?: string;
  CONTACT_FROM?: string;
  EMAIL_FROM: string;
  /** A Sentry DSN: feedback also goes there as User Feedback (optional). */
  SENTRY_FEEDBACK_DSN?: string;
  /** Cloudflare rate limiter (wrangler.toml `[[ratelimits]]`), keyed by the caller's IP. */
  FEEDBACK_LIMITER?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
}

export interface Feedback {
  kind: keyof typeof KINDS;
  message: string;
  email: string | null;
  source: 'app' | 'extension';
  diagnostics: Partial<Record<(typeof DIAGNOSTIC_KEYS)[number], string>>;
}

/** Who's calling: the extension (its origin), the app (its header), or nobody we know. */
export function caller(request: Request): { source: Feedback['source']; origin: string } | null {
  const origin = request.headers.get('Origin') ?? '';
  if (origin.startsWith('moz-extension://')) return { source: 'extension', origin };
  if (origin.startsWith('chrome-extension://')) {
    const id = origin.slice('chrome-extension://'.length).replace(/\/$/, '');
    // Unpacked development copies have other ids: allowed too, they're still Decay's pages
    // (the limiter and spam checks apply all the same).
    if (/^[a-p]{32}$/.test(id)) return { source: 'extension', origin };
    return null;
  }
  if (!origin && /^app\/[\w.-]{1,32}$/.test(request.headers.get('X-Decay-Client') ?? '')) {
    return { source: 'app', origin: '' };
  }
  return null;
}

const cors = (origin: string): Record<string, string> =>
  origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : {};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** Checks a submission; `spam` means "answer OK but send nothing". */
export function parseFeedback(
  input: unknown,
  source: Feedback['source'],
): { feedback: Feedback } | { error: string } | { spam: true } {
  if (!input || typeof input !== 'object') return { error: 'Please write your feedback.' };
  const f = input as Record<string, unknown>;
  const str = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '');
  if (str('website').trim() !== '') return { spam: true };
  // Our own forms always send how long they were open; a post without it is a script.
  if (typeof f.elapsedMs !== 'number' || f.elapsedMs < MIN_ELAPSED_MS) return { spam: true };

  const message = str('message').replace(/\r\n?/g, '\n').trim();
  const email = oneLine(str('email'));
  // Own keys only: `in` would also accept "toString" or "constructor".
  const kind = (Object.hasOwn(KINDS, str('kind')) ? str('kind') : 'other') as Feedback['kind'];
  if (message.length < LIMITS.minMessage) return { error: 'Please write a little more.' };
  if (message.length > LIMITS.message) {
    return { error: `Please keep it under ${LIMITS.message} characters.` };
  }
  if (email && (!EMAIL.test(email) || email.length > LIMITS.email)) {
    return { error: 'Please check your email address (or leave it empty).' };
  }
  const diagnostics: Feedback['diagnostics'] = {};
  const raw = f.diagnostics && typeof f.diagnostics === 'object' ? f.diagnostics : {};
  for (const key of DIAGNOSTIC_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      const text = oneLine(String(v)).slice(0, LIMITS.diagValue);
      if (text) diagnostics[key] = text;
    }
  }
  return { feedback: { kind, message, email: email || null, source, diagnostics } };
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

const where = (f: Feedback) =>
  f.source === 'app'
    ? `the app${f.diagnostics.appVersion ? ` ${f.diagnostics.appVersion}` : ''}`
    : `the extension${f.diagnostics.extVersion ? ` ${f.diagnostics.extVersion}` : ''}`;

export function feedbackMail(from: string, f: Feedback, id: string): Mail {
  const kind = KINDS[f.kind];
  const diag = Object.entries(f.diagnostics).map(([k, v]) => `${k}: ${v}`);
  const text = [
    `Kind: ${kind}`,
    `From: ${f.email ?? 'no email given (can’t be answered)'}`,
    `Sent from: ${where(f)}`,
    '',
    f.message,
    '',
    ...(diag.length ? ['Diagnostics', ...diag, ''] : []),
    '—',
    `Feedback ${id}. ${f.email ? 'Reply to this email to answer.' : ''}`.trim(),
  ].join('\n');
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d2219">
<p style="margin:0 0 4px"><strong>Kind:</strong> ${escapeHtml(kind)}</p>
<p style="margin:0 0 4px"><strong>From:</strong> ${escapeHtml(f.email ?? 'no email given (can’t be answered)')}</p>
<p style="margin:0 0 16px"><strong>Sent from:</strong> ${escapeHtml(where(f))}</p>
<div style="white-space:pre-wrap;padding:14px 16px;background:#f7f3e8;border-radius:10px">${escapeHtml(f.message)}</div>
${diag.length ? `<p style="margin:16px 0 4px;color:#5d6253;font-size:13px"><strong>Diagnostics</strong></p><pre style="margin:0;font-size:12px;color:#5d6253">${escapeHtml(diag.join('\n'))}</pre>` : ''}
<p style="margin:16px 0 0;color:#8a8d7c;font-size:13px">Feedback ${escapeHtml(id)}.${f.email ? ' Reply to this email to answer.' : ''}</p>
</div>`;
  return {
    from,
    to: SUPPORT,
    subject: `Decay feedback: ${kind} — ${where(f)}`.slice(0, 160),
    text,
    html,
    reply_to: f.email ?? SUPPORT,
  };
}

/** `https://<key>@<host>/<project>` → where and how to send an envelope. */
export function parseDsn(dsn: string): { url: string; key: string } | null {
  try {
    const u = new URL(dsn.trim());
    const project = u.pathname.replace(/^\/+|\/+$/g, '');
    if (!u.username || !/^\d+$/.test(project)) return null;
    return { url: `${u.protocol}//${u.host}/api/${project}/envelope/`, key: u.username };
  } catch {
    return null;
  }
}

/** The Sentry envelope for one User Feedback entry. */
export function sentryEnvelope(dsn: string, f: Feedback, id: string, now: Date): string {
  const eventId = id.replace(/-/g, '');
  const release = f.source === 'app' ? f.diagnostics.appVersion : f.diagnostics.extVersion;
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: 'javascript',
    level: 'info',
    type: 'feedback',
    ...(release ? { release: `decay-${f.source}@${release}` } : {}),
    tags: { source: f.source, kind: f.kind, ...f.diagnostics },
    contexts: {
      feedback: {
        message: `[${f.kind}] ${f.message}`,
        ...(f.email ? { contact_email: f.email } : {}),
        source: `decay-${f.source}`,
      },
    },
  };
  return [
    JSON.stringify({ event_id: eventId, sent_at: now.toISOString(), dsn }),
    JSON.stringify({ type: 'feedback' }),
    JSON.stringify(event),
  ].join('\n');
}

async function toSentry(dsn: string, f: Feedback, id: string, fetcher: typeof fetch) {
  const target = parseDsn(dsn);
  if (!target) throw new Error('SENTRY_FEEDBACK_DSN is not a valid DSN');
  const res = await fetcher(target.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=decay-worker/1.0`,
    },
    body: sentryEnvelope(dsn, f, id, new Date()),
  });
  if (!res.ok) throw new Error(`Sentry answered ${res.status}`);
}

/** The caller's address for the rate limit; IPv6 by its /64 (one household or server). */
export function clientKey(request: Request): string {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!ip.includes(':')) return ip;
  return ip.split(':').slice(0, 4).join(':');
}

export async function handleFeedback(
  request: Request,
  env: FeedbackEnv,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const who = caller(request);
  if (!who) return json(403, { error: 'Not allowed.' });
  const headers = cors(who.origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json(405, { error: 'Not allowed.' }, headers);

  // Fails closed: without its rate limit this route would send email for anyone.
  if (!env.FEEDBACK_LIMITER) {
    console.error('feedback: FEEDBACK_LIMITER is not bound (wrangler.toml [[ratelimits]])');
    return json(
      503,
      { error: 'Feedback is unavailable right now. Please email us instead.' },
      headers,
    );
  }
  {
    const { success } = await env.FEEDBACK_LIMITER.limit({ key: `feedback:${clientKey(request)}` });
    if (!success) {
      return json(
        429,
        { error: 'That’s a lot of feedback at once. Please wait a minute.' },
        headers,
      );
    }
  }
  const body = await request.text();
  if (body.length > MAX_BODY) return json(413, { error: 'Your message is too long.' }, headers);
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return json(400, { error: 'Please write your feedback.' }, headers);
  }
  const parsed = parseFeedback(input, who.source);
  if ('spam' in parsed) return json(200, { ok: true }, headers);
  if ('error' in parsed) return json(400, { error: parsed.error }, headers);
  const id = crypto.randomUUID();
  const { feedback } = parsed;
  // Sentry is a convenience for the triage list: its failure never fails the submission.
  const sentry = env.SENTRY_FEEDBACK_DSN
    ? toSentry(env.SENTRY_FEEDBACK_DSN, feedback, id, fetcher).catch((e) =>
        console.error(`feedback ${id} → Sentry: ${e instanceof Error ? e.message : String(e)}`),
      )
    : Promise.resolve();
  try {
    await send(
      feedbackMail(env.FEEDBACK_FROM || env.CONTACT_FROM || env.EMAIL_FROM, feedback, id),
      env.RESEND_API_KEY,
      `feedback-${id}`,
      fetcher,
    );
  } catch (e) {
    await sentry;
    console.error(`feedback ${id}: ${e instanceof Error ? e.message : String(e)}`);
    return json(502, { error: 'Your feedback couldn’t be sent. Please try again.' }, headers);
  }
  await sentry;
  return json(200, { ok: true, id }, headers);
}
