// The latest release, for the website's "What's new" banner (apps/site): GET /release reads
// the app's update manifest (latest.json in the public releases repo, the same file the
// app's updater reads) and answers a small, cached summary with CORS for the site.
//
// GET /release → 200 { version, date, headline, notes, downloads } · 502 unreachable

import { ALLOWED_ORIGINS } from './contact';

export const MANIFEST_URL =
  'https://github.com/code08-ind/decay-releases/releases/latest/download/latest.json';
/** Browsers and Cloudflare keep the answer this long (a release shows within minutes). */
const MAX_AGE_S = 300;

export interface ReleaseSummary {
  version: string;
  date: string | null;
  /** The notes' first line ("Decay is now in all three browser stores."). */
  headline: string;
  /** The "What's new" bullet points, without Markdown. */
  notes: string[];
  downloads: { mac: string; windows: string };
}

const plain = (s: string) =>
  s
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

/** The summary of a `latest.json`, or null when it isn't one. */
export function summarize(manifest: unknown): ReleaseSummary | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const m = manifest as Record<string, unknown>;
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+/.test(m.version)) return null;
  const notes = typeof m.notes === 'string' ? m.notes : '';
  const lines = notes.split('\n').map((l) => l.trim());
  const headline = plain(lines.find((l) => l && !l.startsWith('*') && !l.startsWith('-')) ?? '');
  const bullets = lines
    .filter((l) => l.startsWith('- '))
    .map((l) => plain(l.slice(2)))
    .filter(Boolean)
    .slice(0, 6);
  const base = 'https://github.com/code08-ind/decay-releases/releases/latest/download';
  return {
    version: m.version,
    date: typeof m.pub_date === 'string' ? m.pub_date : null,
    headline,
    notes: bullets,
    downloads: { mac: `${base}/Decay-mac.dmg`, windows: `${base}/Decay-windows-setup.exe` },
  };
}

export async function handleRelease(
  request: Request,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${MAX_AGE_S}`,
    ...(ALLOWED_ORIGINS.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
      : {}),
  };
  if (request.method !== 'GET') return new Response('{}', { status: 405, headers });
  try {
    const res = await fetcher(MANIFEST_URL, {
      redirect: 'follow',
      cf: { cacheTtl: MAX_AGE_S, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) throw new Error(`manifest answered ${res.status}`);
    const summary = summarize(await res.json());
    if (!summary) throw new Error('not a release manifest');
    return new Response(JSON.stringify(summary), { status: 200, headers });
  } catch (e) {
    console.error(`release: ${e instanceof Error ? e.message : String(e)}`);
    return new Response(JSON.stringify({ error: 'unavailable' }), {
      status: 502,
      headers: { ...headers, 'Cache-Control': 'no-store' },
    });
  }
}
