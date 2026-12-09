// The daily DECAY20 window: Decay Pro costs $30, and the code DECAY20 (20 % off → $24)
// works every day from 08:00 to 16:00 UTC (13:30–21:30 IST). Paddle can't limit a code to
// hours of the day, so this Worker's cron switches the discount on and off: the code really
// stops working outside the window (the website's countdown shows the same schedule,
// apps/site/src/consts.ts PROMO).
//
// - scheduled (cron, every 5 minutes): the discount's status follows the window, with a
//   10-minute grace after it ends so a checkout opened at 15:59 can still finish.
// - GET /promo: { active, code, percent, endsAt, nextStartAt } for the website.
//
// Secrets: PADDLE_PROMO_KEY (Paddle API key: Discounts write), var PADDLE_PROMO_DISCOUNT
// (the discount's id, dsc_…).

import { ALLOWED_ORIGINS } from './contact';

export const PROMO = {
  code: 'DECAY20',
  percent: 20,
  /** Window start, UTC hour, and its length. */
  startUtcHour: 8,
  hours: 8,
  /** The code keeps working this long after the window ends (open checkouts). */
  graceMs: 10 * 60_000,
} as const;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Whether `now` is in a window, when it ends and when the next one starts. */
export function windowAt(now: number, graceMs = 0) {
  const dayStart = Math.floor(now / DAY) * DAY;
  const start = dayStart + PROMO.startUtcHour * HOUR;
  const end = start + PROMO.hours * HOUR;
  const active = now >= start && now < end + graceMs;
  const nextStart = now < start ? start : start + DAY;
  return { active, endsAt: active ? end : null, nextStartAt: nextStart };
}

export interface PromoEnv {
  PADDLE_PROMO_KEY?: string;
  PADDLE_PROMO_DISCOUNT?: string;
  PADDLE_ENV?: string;
}

const api = (env: PromoEnv) =>
  env.PADDLE_ENV === 'sandbox' ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com';

/** Makes the discount's status match the window. Returns what it did. */
export async function syncPromo(
  env: PromoEnv,
  now: number,
  fetcher: typeof fetch = fetch,
): Promise<'active' | 'archived' | 'unchanged' | 'not configured'> {
  if (!env.PADDLE_PROMO_KEY || !env.PADDLE_PROMO_DISCOUNT) return 'not configured';
  const want = windowAt(now, PROMO.graceMs).active ? 'active' : 'archived';
  const url = `${api(env)}/discounts/${env.PADDLE_PROMO_DISCOUNT}`;
  const headers = {
    Authorization: `Bearer ${env.PADDLE_PROMO_KEY}`,
    'Content-Type': 'application/json',
  };
  const current = await fetcher(url, { headers });
  if (!current.ok) throw new Error(`reading the discount: Paddle answered ${current.status}`);
  const status = ((await current.json()) as { data?: { status?: string } }).data?.status;
  if (status === want) return 'unchanged';
  const res = await fetcher(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: want }),
  });
  if (!res.ok) throw new Error(`setting the discount ${want}: Paddle answered ${res.status}`);
  return want;
}

export function handlePromo(request: Request, now = Date.now()): Response {
  const origin = request.headers.get('Origin') ?? '';
  const w = windowAt(now);
  return new Response(
    JSON.stringify({
      active: w.active,
      code: PROMO.code,
      percent: PROMO.percent,
      endsAt: w.endsAt,
      nextStartAt: w.nextStartAt,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        ...(ALLOWED_ORIGINS.includes(origin)
          ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
          : {}),
      },
    },
  );
}
