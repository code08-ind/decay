import { describe, expect, it, vi } from 'vitest';
import { handlePromo, PROMO, syncPromo, windowAt } from '../src/promo';

const at = (iso: string) => Date.parse(iso);

describe('the DECAY20 window (08:00–16:00 UTC)', () => {
  it('is open from 08:00 to 16:00 UTC, and says when it ends or next starts', () => {
    expect(windowAt(at('2026-12-16T07:59:00Z'))).toEqual({
      active: false,
      endsAt: null,
      nextStartAt: at('2026-12-16T08:00:00Z'),
    });
    expect(windowAt(at('2026-12-16T08:00:00Z')).active).toBe(true);
    expect(windowAt(at('2026-12-16T12:00:00Z')).endsAt).toBe(at('2026-12-16T16:00:00Z'));
    expect(windowAt(at('2026-12-16T16:00:00Z')).active).toBe(false);
    expect(windowAt(at('2026-12-16T20:00:00Z')).nextStartAt).toBe(at('2026-12-17T08:00:00Z'));
  });
  it('keeps the code working 10 minutes after the window for open checkouts', () => {
    expect(windowAt(at('2026-12-16T16:05:00Z'), PROMO.graceMs).active).toBe(true);
    expect(windowAt(at('2026-12-16T16:11:00Z'), PROMO.graceMs).active).toBe(false);
  });
});

describe('syncPromo', () => {
  const env = { PADDLE_PROMO_KEY: 'k', PADDLE_PROMO_DISCOUNT: 'dsc_1' };
  const paddle = (status: string) => {
    const calls: { method: string; body?: string }[] = [];
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', body: init?.body as string | undefined });
      return new Response(JSON.stringify({ data: { status } }));
    }) as unknown as typeof fetch;
    return { calls, fetcher };
  };
  it('switches the discount on in the window and off after it', async () => {
    const on = paddle('archived');
    expect(await syncPromo(env, at('2026-12-16T09:00:00Z'), on.fetcher)).toBe('active');
    expect(on.calls[1]).toEqual({ method: 'PATCH', body: '{"status":"active"}' });
    const off = paddle('active');
    expect(await syncPromo(env, at('2026-12-16T17:00:00Z'), off.fetcher)).toBe('archived');
  });
  it('does nothing when already right or not configured', async () => {
    const same = paddle('active');
    expect(await syncPromo(env, at('2026-12-16T09:00:00Z'), same.fetcher)).toBe('unchanged');
    expect(same.calls).toHaveLength(1);
    expect(await syncPromo({}, 0)).toBe('not configured');
  });
});

describe('GET /promo', () => {
  it('tells the site the state, with CORS', async () => {
    const res = handlePromo(
      new Request('https://w/promo', { headers: { Origin: 'https://decay.aryangarg.com' } }),
      at('2026-12-16T09:00:00Z'),
    );
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://decay.aryangarg.com');
    expect(await res.json()).toMatchObject({ active: true, code: 'DECAY20', percent: 20 });
  });
});
