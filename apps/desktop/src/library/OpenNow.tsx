import { Card, Chip } from '@decay/ui';
import { Clock, EyeOff, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage, type Mode, type OpenItem, type OpenItems } from '../api';
import { displayUrl } from '../panel/results';
import { t } from '../strings';
import { activeTime, nextStepText } from './model';
import { ItemTile } from './parts';

/** How often the list is read again: the engine ages items every 30 s. */
const REFRESH_MS = 30_000;

/**
 * The Overview's "Open now": every open tab and tracked app window, how long it has gone
 * unused (active time), and what happens next and when. Shadow mode words the steps as
 * what *would* happen. Read again every 30 s and whenever the status changes.
 */
export function OpenNow(props: { mode: Mode | undefined; tick: string }) {
  const [data, setData] = useState<OpenItems | null>(null);
  const [failed, setFailed] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` (the status) triggers a re-read
  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .getOpenItems()
        .then((d) => {
          if (!live) return;
          setData(d);
          setFailed('');
        })
        .catch((e) => live && setFailed(errorMessage(e)));
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [props.tick]);

  const mode = data?.mode ?? props.mode ?? 'automatic';
  const tabs = data?.items.filter((i) => i.kind === 'tab') ?? [];
  const windows = data?.items.filter((i) => i.kind === 'window') ?? [];
  return (
    <Card as="section" className="grid gap-4 md:col-span-2">
      <div>
        <h2 className="font-serif text-lg">{t('open.title')}</h2>
        <p className="mt-1 text-sm text-muted">
          <span className="font-medium text-ink">{t(`open.mode.${mode}`)}</span> {t('open.note')}
        </p>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-danger">
          {t('open.error', { why: failed })}
        </p>
      )}
      {data && data.items.length === 0 && <p className="text-sm text-muted">{t('open.empty')}</p>}
      {tabs.length > 0 && (
        <Group title={t('open.tabs', { n: tabs.length })} items={tabs} mode={mode} />
      )}
      {windows.length > 0 && (
        <Group title={t('open.windows', { n: windows.length })} items={windows} mode={mode} />
      )}
    </Card>
  );
}

function Group(props: { title: string; items: OpenItem[]; mode: Mode }) {
  return (
    <div>
      <h3 className="text-xs font-semibold tracking-wider text-faint uppercase">{props.title}</h3>
      <ul className="mt-1 divide-y divide-line">
        {props.items.map((i) => (
          <Row key={i.id} item={i} mode={props.mode} />
        ))}
      </ul>
    </div>
  );
}

function Row(props: { item: OpenItem; mode: Mode }) {
  const i = props.item;
  const next = nextStepText(i, props.mode);
  const soon = i.next && i.next.step !== 'stale' && i.next.inMinutes <= 15;
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <ItemTile item={i} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{i.title || t('item.untitled')}</span>
        <span className="block truncate font-mono text-xs text-muted">
          {i.kind === 'window' ? t('item.appWindow', { app: i.appName }) : displayUrl(i.url)}
        </span>
      </span>
      <span className="flex flex-wrap items-center justify-end gap-2">
        {i.state === 'hidden' && <Chip icon={<EyeOff size={12} />}>{t('open.minimised')}</Chip>}
        <Chip tone={i.state === 'stale' ? 'warning' : 'neutral'} icon={<Clock size={12} />}>
          {t('open.unused', { time: activeTime(i.unusedMinutes) })}
        </Chip>
        {next && (
          <Chip
            tone={i.protected ? 'accent' : soon ? 'warning' : 'neutral'}
            icon={i.protected ? <ShieldCheck size={12} /> : undefined}
          >
            {next}
          </Chip>
        )}
      </span>
    </li>
  );
}
