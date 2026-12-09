// Feedback from the extension (popup → feedback page): posted straight to the Worker's
// /feedback (services/license-webhook/src/feedback.ts), which emails the support inbox and
// files it in Sentry. The Worker allows the extension's own origin (CORS), so no host
// permission is needed. Diagnostics are opt-in and never name a tab, site or the archive.

export const FEEDBACK_URL =
  'https://decay-license-webhook.decay-license-webhook.workers.dev/feedback';

export type FeedbackKind = 'bug' | 'idea' | 'praise' | 'other';

export interface FeedbackForm {
  kind: FeedbackKind;
  message: string;
  email: string;
  includeDiagnostics: boolean;
  /** When the form opened (instant posts are taken for spam). */
  openedAt: number;
}

export interface Diagnostics {
  extVersion: string;
  browser: string;
  os: string;
  link: string;
  mode: string;
  locale: string;
  tabs: number;
}

export const MIN_MESSAGE = 5;
export const MAX_MESSAGE = 5000;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

/** What's wrong with the form, as a string key for `t()`; `null` when it can be sent. */
export function problem(
  form: Pick<FeedbackForm, 'message' | 'email'>,
): 'tooShort' | 'badEmail' | null {
  if (form.message.trim().length < MIN_MESSAGE) return 'tooShort';
  const email = form.email.trim();
  if (email && !EMAIL.test(email)) return 'badEmail';
  return null;
}

/** The request body; the version always goes, the rest only when allowed. */
export function body(form: FeedbackForm, diag: Diagnostics, now = Date.now()) {
  const email = form.email.trim();
  return {
    kind: form.kind,
    message: form.message.trim(),
    ...(email ? { email } : {}),
    website: '',
    elapsedMs: now - form.openedAt,
    diagnostics: form.includeDiagnostics
      ? { ...diag, tabs: String(diag.tabs) }
      : { extVersion: diag.extVersion },
  };
}

/** Sends it; throws with the Worker's reason (or a plain one) when it isn't accepted. */
export async function sendFeedback(
  form: FeedbackForm,
  diag: Diagnostics,
  fetcher: typeof fetch = fetch,
  url = FEEDBACK_URL,
): Promise<void> {
  let res: Response;
  try {
    res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body(form, diag)),
    });
  } catch {
    throw new Error('offline');
  }
  if (res.ok) return;
  let reason = '';
  try {
    reason = ((await res.json()) as { error?: string }).error ?? '';
  } catch {
    // not JSON
  }
  throw new Error(reason || `status ${res.status}`);
}

/** Firefox's data-collection categories a submission needs (Firefox asks the user). */
export function dataCategories(form: Pick<FeedbackForm, 'email' | 'includeDiagnostics'>): string[] {
  return [
    'personalCommunications',
    ...(form.email.trim() ? ['personallyIdentifyingInfo'] : []),
    ...(form.includeDiagnostics ? ['technicalAndInteraction'] : []),
  ];
}

/**
 * Firefox: asks for the data-collection consent this submission needs. Must be called from
 * the click itself (before any other await). `false`: the user said no. Firefox before 140
 * (no built-in consent) and Chromium have nothing to ask: `true`.
 */
export async function consentToSend(
  categories: string[],
  request: (p: { data_collection: string[] }) => Promise<boolean>,
): Promise<boolean> {
  try {
    return await request({ data_collection: categories });
  } catch {
    // Unknown permission type (Firefox < 140): the Send click is the consent.
    return true;
  }
}
