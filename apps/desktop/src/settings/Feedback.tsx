import { Banner, Button, SegmentedControl, Switch } from '@decay/ui';
import { getVersion } from '@tauri-apps/api/app';
import { CircleCheck, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, type FeedbackInput } from '../api';
import { t } from '../strings';
import { TabHeader } from './parts';

type Kind = FeedbackInput['kind'];

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const MIN_MESSAGE = 5;
const MAX_MESSAGE = 5000;

/** "macOS" / "Windows" for the diagnostics hint (the exact version is read in Rust). */
const osName = () => (/Win/i.test(navigator.userAgent) ? 'Windows' : 'macOS');

/**
 * Feedback (Help → Send Feedback…, About → Send feedback): a short form that reaches the
 * support inbox through the Worker. No account needed; the email is optional.
 */
export function Feedback(props: { kind?: Kind }) {
  const [kind, setKind] = useState<Kind>(props.kind ?? 'bug');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [diagnostics, setDiagnostics] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ email: string } | null>(null);
  const [version, setVersion] = useState('');
  const openedAt = useRef(Date.now());
  const thanks = useRef<HTMLParagraphElement>(null);
  // Sent: the form is gone, so focus moves to the thank-you (screen readers read it).
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => {});
  }, []);

  const send = () => {
    const text = message.trim();
    const mail = email.trim();
    if (text.length < MIN_MESSAGE) return setError(t('feedback.tooShort'));
    if (mail && !EMAIL.test(mail)) return setError(t('feedback.badEmail'));
    setError('');
    setBusy(true);
    api
      .sendFeedback({
        kind,
        message: text,
        ...(mail ? { email: mail } : {}),
        includeDiagnostics: diagnostics,
        elapsedMs: Date.now() - openedAt.current,
      })
      .then(() => {
        setSent({ email: mail });
        setMessage('');
      })
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <TabHeader title={t('settings.tab.feedback')}>{t('feedback.subtitle')}</TabHeader>
      {sent ? (
        <section
          aria-live="polite"
          className="feedback-sent grid justify-items-center gap-3 rounded-card border border-line bg-surface p-8 text-center shadow-sm"
        >
          <CircleCheck size={36} className="text-accent" aria-hidden />
          <p ref={thanks} tabIndex={-1} className="font-serif text-2xl outline-none">
            {sent.email ? t('feedback.sentReply', { email: sent.email }) : t('feedback.sent')}
          </p>
          <Button
            onClick={() => {
              openedAt.current = Date.now();
              setSent(null);
            }}
          >
            {t('feedback.another')}
          </Button>
        </section>
      ) : (
        <form
          noValidate
          className="grid gap-4 rounded-card border border-line bg-surface p-5 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="grid gap-1.5">
            <span className="text-sm font-medium" aria-hidden>
              {t('feedback.kind')}
            </span>
            <SegmentedControl<Kind>
              label={t('feedback.kind')}
              value={kind}
              onChange={setKind}
              options={[
                { value: 'bug', label: t('feedback.kind.bug') },
                { value: 'idea', label: t('feedback.kind.idea') },
                { value: 'praise', label: t('feedback.kind.praise') },
                { value: 'other', label: t('feedback.kind.other') },
              ]}
            />
          </div>
          <label className="grid gap-1.5">
            <span className="text-sm font-medium">{t('feedback.message')}</span>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={6}
              maxLength={MAX_MESSAGE}
              placeholder={t(`feedback.placeholder.${kind}`)}
              className="resize-y rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm"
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
              className="h-9 rounded-lg border border-line bg-surface-2 px-3 text-sm"
            />
            <span id="feedback-email-hint" className="text-xs text-muted">
              {t('feedback.email.text')}
            </span>
          </label>
          <Switch
            label={t('feedback.diagnostics')}
            description={t('feedback.diagnostics.text', {
              version: version || '–',
              os: osName(),
            })}
            checked={diagnostics}
            onChange={setDiagnostics}
          />
          {error && <Banner tone="danger">{error}</Banner>}
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              icon={<Send size={14} aria-hidden />}
              loading={busy}
              disabled={busy}
            >
              {busy ? t('feedback.sending') : t('feedback.send')}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
