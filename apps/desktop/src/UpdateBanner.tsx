import { Banner, Button } from '@decay/ui';
import { listen } from '@tauri-apps/api/event';
import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage, type UpdateState } from './api';
import { DecayLeaf } from './DecayLeaf';
import { t } from './strings';

/** The updater's state, kept current by `update:state`. */
export function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    let live = true;
    api
      .getUpdateState()
      .then((s) => live && setState(s))
      .catch(() => {});
    const off = listen<UpdateState>('update:state', (e) => setState(e.payload));
    return () => {
      live = false;
      off.then((f) => f()).catch(() => {});
    };
  }, []);
  return state;
}

/** Whether a release is waiting for the user (found, downloading, ready, or it failed late). */
export function releaseWaiting(s: UpdateState | null): s is UpdateState & { version: string } {
  if (!s?.version) return false;
  if (['available', 'downloading', 'ready'].includes(s.phase)) return true;
  return s.phase === 'error' && s.failed !== 'check';
}

/**
 * "Decay 0.1.7 is available · Update now" at the top of the main window: one click
 * downloads (if needed), installs and restarts. "Later" hides it until the next start or
 * the next release; Settings → Updates keeps the details.
 */
export function UpdateBanner(props: { onDetails?: () => void }) {
  const state = useUpdateState();
  const [hidden, setHidden] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (!releaseWaiting(state) || hidden === state.version) return null;
  const restarting = state.installNow;
  const pct =
    state.phase === 'downloading' && state.total
      ? Math.min(100, Math.round((state.downloaded / state.total) * 100))
      : null;
  const update = () => {
    setError('');
    api.installUpdate('now').catch((e) => setError(errorMessage(e)));
  };
  return (
    <Banner
      tone="success"
      icon={<DecayLeaf size={16} aria-hidden />}
      className="update-banner"
      action={
        <div className="flex shrink-0 items-center gap-2">
          {props.onDetails && (
            <Button size="sm" variant="ghost" onClick={props.onDetails}>
              {t('updateBanner.details')}
            </Button>
          )}
          {!restarting && (
            <Button size="sm" variant="ghost" onClick={() => setHidden(state.version)}>
              {t('updateBanner.later')}
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={<RotateCcw size={14} aria-hidden />}
            loading={restarting}
            disabled={restarting}
            onClick={update}
          >
            {restarting
              ? t('updates.restarting')
              : state.phase === 'ready'
                ? t('updates.restart')
                : t('updateBanner.update')}
          </Button>
        </div>
      }
    >
      <span className="block">
        {state.phase === 'ready'
          ? t('updates.ready', { version: state.version })
          : t('updates.available', { version: state.version })}
      </span>
      <span className="block text-xs font-normal text-muted" aria-live="polite">
        {error ||
          (pct !== null
            ? t('updates.downloadingPct', { pct })
            : state.phase === 'error'
              ? t('updateBanner.failed')
              : t('updateBanner.text'))}
      </span>
    </Banner>
  );
}
