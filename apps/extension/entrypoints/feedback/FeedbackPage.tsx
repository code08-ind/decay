import { setLocale } from '@decay/ui';
import { CircleCheck, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { PageHeader } from '@/components/PageHeader';
import { browserKind, readLinkStatus } from '@/lib/bridge/chrome';
import type { Mode } from '@/lib/db/types';
import {
  consentToSend,
  type Diagnostics,
  dataCategories,
  type FeedbackKind,
  MAX_MESSAGE,
  problem,
  sendFeedback,
} from '@/lib/feedback/feedback';
import { settings } from '@/lib/settings/settings';
import { type Key, t } from '@/lib/strings';
import { detectAppId } from '@/lib/tracker/browser-api';
import { applyTheme } from '@/lib/ui/theme';

const KINDS: FeedbackKind[] = ['bug', 'idea', 'praise', 'other'];

/** What the diagnostics may say: versions, browser, OS, link state, mode, a tab count. */
async function diagnostics(mode: Mode, locale: string): Promise<Diagnostics> {
  const [platform, link, tabs] = await Promise.all([
    browser.runtime.getPlatformInfo().catch(() => ({ os: 'unknown' })),
    readLinkStatus().catch(() => null),
    browser.tabs.query({}).catch(() => []),
  ]);
  return {
    extVersion: browser.runtime.getManifest().version,
    browser: browserKind(detectAppId()),
    os: platform.os,
    link: link?.state ?? 'off',
    mode,
    locale,
    tabs: tabs.filter((tab) => !tab.incognito).length,
  };
}

/** The extension's feedback page (popup → Send feedback). */
export function FeedbackPage() {
  useEffect(() => {
    document.title = t('title.feedback');
  });
  const [mode, setMode] = useState<Mode>('shadow');
  const [locale, setLocaleName] = useState('en');
  const [kind, setKind] = useState<FeedbackKind>(() => {
    const asked = new URLSearchParams(location.search).get('kind');
    return KINDS.includes(asked as FeedbackKind) ? (asked as FeedbackKind) : 'bug';
  });
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [withDiag, setWithDiag] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ email: string } | null>(null);
  const openedAt = useRef(Date.now());
  const thanks = useRef<HTMLParagraphElement>(null);
  // Sent: the form is gone, so focus moves to the thank-you (screen readers read it).
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);
  const version = browser.runtime.getManifest().version;

  useEffect(() => {
    settings
      .getAll()
      .then((all) => {
        applyTheme(all.theme);
        setLocale(all.locale);
        setLocaleName(all.locale);
        setMode(all.mode);
      })
      .catch(() => undefined);
  }, []);

  const send = async () => {
    const wrong = problem({ message, email });
    if (wrong) return setError(t(`feedback.${wrong}` as Key));
    if (import.meta.env.FIREFOX) {
      // Firefox's own consent prompt, straight from the click (no await before it).
      const allowed = await consentToSend(
        dataCategories({ email, includeDiagnostics: withDiag }),
        (p) => browser.permissions.request(p as Parameters<typeof browser.permissions.request>[0]),
      );
      if (!allowed) return setError(t('feedback.notAllowed'));
    }
    setError(null);
    setBusy(true);
    try {
      await sendFeedback(
        { kind, message, email, includeDiagnostics: withDiag, openedAt: openedAt.current },
        await diagnostics(mode, locale),
      );
      setSent({ email: email.trim() });
      setMessage('');
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      setError(reason === 'offline' ? t('feedback.offline') : t('feedback.failed', { reason }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <PageHeader current="feedback" mode={mode} />
      <main className="mx-auto grid max-w-2xl gap-6 px-4 py-10 sm:px-10">
        <header className="feedback-rise">
          <h1 className="font-serif text-4xl">{t('feedback.title')}</h1>
          <p className="mt-2 text-muted">{t('feedback.subtitle')}</p>
        </header>
        {sent ? (
          <section
            aria-live="polite"
            className="feedback-rise grid justify-items-center gap-3 rounded-2xl border border-line bg-surface p-10 text-center shadow-sm"
          >
            <CircleCheck size={40} className="text-accent" aria-hidden />
            <p ref={thanks} tabIndex={-1} className="font-serif text-2xl outline-none">
              {sent.email ? t('feedback.sentReply', { email: sent.email }) : t('feedback.sent')}
            </p>
            <button
              type="button"
              onClick={() => {
                openedAt.current = Date.now();
                setSent(null);
              }}
              className="rounded-full border border-line-strong px-4 py-1.5 text-sm hover:bg-surface-2"
            >
              {t('feedback.another')}
            </button>
          </section>
        ) : (
          <form
            noValidate
            className="feedback-rise grid gap-5 rounded-2xl border border-line bg-surface p-6 shadow-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <fieldset className="grid gap-2">
              <legend className="mb-2 text-sm font-medium">{t('feedback.kind')}</legend>
              <div className="flex flex-wrap gap-2">
                {KINDS.map((k) => (
                  <label
                    key={k}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${
                      kind === k
                        ? 'border-ink bg-ink text-canvas'
                        : 'border-line-strong hover:bg-surface-2'
                    }`}
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={k}
                      checked={kind === k}
                      onChange={() => setKind(k)}
                      className="sr-only"
                    />
                    {t(`feedback.kind.${k}` as Key)}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">{t('feedback.message')}</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={7}
                maxLength={MAX_MESSAGE}
                // biome-ignore lint/a11y/noAutofocus: the page exists to write this
                autoFocus
                placeholder={t(`feedback.placeholder.${kind}` as Key)}
                className="resize-y rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm placeholder:text-faint"
              />
            </label>
            <label className="grid gap-1.5">
              <span className="text-sm font-medium">{t('feedback.email')}</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                maxLength={200}
                aria-describedby="feedback-email-hint"
                className="h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm"
              />
              <span id="feedback-email-hint" className="text-xs text-muted">
                {t('feedback.email.text')}
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={withDiag}
                onChange={(e) => setWithDiag(e.target.checked)}
                className="mt-1 size-4 accent-[var(--accent)]"
              />
              <span>
                <span className="block text-sm font-medium">{t('feedback.diagnostics')}</span>
                <span className="block text-xs text-muted">
                  {t('feedback.diagnostics.text', { version })}
                </span>
              </span>
            </label>
            {error && (
              <p role="alert" className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2 text-sm font-medium text-canvas transition-transform hover:-translate-y-0.5 disabled:opacity-60"
              >
                <Send size={14} aria-hidden />
                {busy ? t('feedback.sending') : t('feedback.send')}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
