// What's New (P2.7, PRD F32, Designs/16): the notes of each version, shipped with the app
// so they show offline right after an update. Add an entry when releasing a version with
// something worth telling; a version without one shows nothing (the full changelog is the
// GitHub release text).
import { formatDate as formatLocaleDate } from '@decay/ui';

export type NoteIcon = 'windows' | 'summary' | 'transfer' | 'insights' | 'meeting' | 'search';

export interface ReleaseNotes {
  version: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** The one big thing (the green card), if there is one. */
  major?: { title: string; text: string };
  items: { icon: NoteIcon; title: string; text: string }[];
}

/** Newest first. */
export const RELEASES: ReleaseNotes[] = [
  {
    version: '0.1.9',
    date: '2026-12-12',
    major: {
      title: 'See every tab’s countdown',
      text: 'Library → Overview now lists every open tab and app window: how long it has gone unused, and when it turns stale, is minimised or put away. Finder and File Explorer folders included.',
    },
    items: [
      {
        icon: 'windows',
        title: 'Windows: no more freezing',
        text: 'Opening a window from Decay (like Open Decay at the end of setup) could freeze it on Windows. Fixed.',
      },
    ],
  },
  {
    version: '0.1.7',
    date: '2026-12-10',
    major: {
      title: 'Your browser and Decay, always in step',
      text: 'The extension and the app now find each other within a second or two, whichever starts first, and again right after an update. No more “0 tabs” or restarting the browser.',
    },
    items: [
      {
        icon: 'transfer',
        title: 'Updates in one click',
        text: 'When a new version is out you get a notice and an Update now button: Decay installs it and restarts, keeping everything.',
      },
      {
        icon: 'summary',
        title: 'Tell us what you think',
        text: 'Settings → Feedback (or Help → Send Feedback…) sends a note straight to the maker. No account needed.',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-17',
    major: {
      title: 'Windows of other apps, too',
      text: 'Decay can hide app windows you haven’t used in a while on macOS, and bring each one back exactly where it was.',
    },
    items: [
      {
        icon: 'summary',
        title: 'Your morning summary',
        text: 'What was archived, hidden and reopened yesterday, with a hint or two.',
      },
      {
        icon: 'meeting',
        title: 'Quiet during calls',
        text: 'Sweeps wait while you’re in a meeting or sharing your screen.',
      },
      {
        icon: 'transfer',
        title: 'Export and import',
        text: 'Take your archive with you as JSON, CSV or browser bookmarks.',
      },
      {
        icon: 'insights',
        title: 'Insights',
        text: 'See how many tabs you keep open, how often you need one back, and how fast you find it — all on this computer.',
      },
    ],
  },
];

/** The notes of `version`, if it has any. */
export function notesFor(version: string): ReleaseNotes | undefined {
  return RELEASES.find((r) => r.version === version);
}

/** "17 November 2026" in the app's language (the day as written, no time-zone shift). */
export function formatDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return formatLocaleDate(Date.UTC(y, m - 1, d), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
