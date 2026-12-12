// The website's contact form (apps/site/src/pages/contact.astro) → an email to the support
// inbox, sent through Resend. The visitor's address becomes the reply-to, so answering the
// email answers them.
//
// POST /contact  JSON { name, email, topic, message, website, elapsedMs }
//   200 { ok: true } sent (or quietly dropped as spam) · 400 { error } bad input
//   403 another site · 502 the email couldn't be sent
// OPTIONS /contact  CORS preflight for the allowed origins.

import { type Mail, send } from './email';

/** Sites allowed to post the form (the live site, and `astro dev` / `astro preview`). */
export const ALLOWED_ORIGINS = [
  'https://decaytabs.com',
  'https://www.decaytabs.com',
  // The old address: it now redirects to decaytabs.com; kept so nothing breaks mid-switch.
  'https://decay.aryangarg.com',
  'http://localhost:4321',
  'http://127.0.0.1:4321',
];
/** Where messages go (Cloudflare Email Routing forwards it to the maker's inbox). */
export const SUPPORT = 'support@decaytabs.com';
export const TOPICS = {
  question: 'A question',
  problem: 'Something isn’t working',
  pro: 'Decay Pro or my license',
  idea: 'An idea or feedback',
  other: 'Something else',
} as const;
export const LIMITS = { name: 100, email: 200, message: 5000, minMessage: 10 };
/** A person takes a few seconds to fill in the form; a bot posts at once. */
export const MIN_ELAPSED_MS = 3000;
const MAX_BODY = 32 * 1024;

export interface ContactEnv {
  RESEND_API_KEY: string;
  /** Sender of the form's emails (a domain verified in Resend); else EMAIL_FROM. */
  CONTACT_FROM?: string;
  EMAIL_FROM: string;
}

export interface ContactMessage {
  name: string;
  email: string;
  topic: keyof typeof TOPICS;
  message: string;
}

const cors = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
});

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
/** One line, no control characters (keeps headers and the subject clean). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** Checks the form; `spam` means "answer OK but send nothing". */
export function parseContact(
  input: unknown,
): { message: ContactMessage } | { error: string } | { spam: true } {
  if (!input || typeof input !== 'object') return { error: 'Please fill in the form.' };
  const f = input as Record<string, unknown>;
  const str = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '');
  // Hidden field people never see: only bots fill it in.
  if (str('website').trim() !== '') return { spam: true };
  if (typeof f.elapsedMs === 'number' && f.elapsedMs < MIN_ELAPSED_MS) return { spam: true };

  const name = oneLine(str('name'));
  const email = oneLine(str('email'));
  const message = str('message').replace(/\r\n?/g, '\n').trim();
  const topic = (str('topic') in TOPICS ? str('topic') : 'other') as keyof typeof TOPICS;

  if (!name) return { error: 'Please tell me your name.' };
  if (name.length > LIMITS.name) return { error: 'Your name is too long.' };
  if (!EMAIL.test(email) || email.length > LIMITS.email) {
    return { error: 'Please check your email address.' };
  }
  if (message.length < LIMITS.minMessage) return { error: 'Please write a little more.' };
  if (message.length > LIMITS.message) {
    return { error: `Please keep your message under ${LIMITS.message} characters.` };
  }
  return { message: { name, email, topic, message } };
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

export function contactMail(from: string, m: ContactMessage): Mail {
  const topic = TOPICS[m.topic];
  const text = [
    `From: ${m.name} <${m.email}>`,
    `Topic: ${topic}`,
    '',
    m.message,
    '',
    '—',
    'Sent from the contact form on decaytabs.com. Reply to this email to answer.',
  ].join('\n');
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d2219">
<p style="margin:0 0 4px"><strong>From:</strong> ${escapeHtml(m.name)} &lt;${escapeHtml(m.email)}&gt;</p>
<p style="margin:0 0 16px"><strong>Topic:</strong> ${escapeHtml(topic)}</p>
<div style="white-space:pre-wrap;padding:14px 16px;background:#f7f3e8;border-radius:10px">${escapeHtml(m.message)}</div>
<p style="margin:16px 0 0;color:#8a8d7c;font-size:13px">Sent from the contact form on decaytabs.com. Reply to this email to answer.</p>
</div>`;
  return {
    from,
    to: SUPPORT,
    subject: `Decay contact: ${topic} — ${m.name}`.slice(0, 160),
    text,
    html,
    reply_to: m.email,
  };
}

export async function handleContact(
  request: Request,
  env: ContactEnv,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  if (!ALLOWED_ORIGINS.includes(origin)) return json(403, { error: 'Not allowed.' });
  const headers = cors(origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json(405, { error: 'Not allowed.' }, headers);

  const body = await request.text();
  if (body.length > MAX_BODY) return json(413, { error: 'Your message is too long.' }, headers);
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return json(400, { error: 'Please fill in the form.' }, headers);
  }
  const parsed = parseContact(input);
  if ('spam' in parsed) return json(200, { ok: true }, headers);
  if ('error' in parsed) return json(400, { error: parsed.error }, headers);
  try {
    await send(
      contactMail(env.CONTACT_FROM || env.EMAIL_FROM, parsed.message),
      env.RESEND_API_KEY,
      `contact-${crypto.randomUUID()}`,
      fetcher,
    );
  } catch (e) {
    // Logged without the visitor's details.
    console.error(`contact: ${e instanceof Error ? e.message : String(e)}`);
    return json(502, { error: 'Your message couldn’t be sent.' }, headers);
  }
  return json(200, { ok: true }, headers);
}
