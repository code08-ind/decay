import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};
vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: store[key] }),
        remove: async (key: string) => {
          delete store[key];
        },
      },
    },
  },
}));

const { UPDATED_KEY, dismissUpdate, recentUpdate } = await import('./updates');
const DAY = 24 * 60 * 60 * 1000;

describe('the "Updated to" note', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
  });

  it('names the running version, also when it was written before the reload', async () => {
    store[UPDATED_KEY] = { from: '0.1.2', at: 1_000 };
    expect(await recentUpdate('0.1.3', 2_000)).toEqual({ from: '0.1.2', to: '0.1.3', at: 1_000 });
    store[UPDATED_KEY] = { from: '0.1.2', to: '0.1.3', at: 1_000 };
    expect((await recentUpdate('0.1.3', 2_000))?.to).toBe('0.1.3');
  });

  it('stays quiet after a week, for another version, or when nothing changed', async () => {
    store[UPDATED_KEY] = { from: '0.1.2', to: '0.1.3', at: 0 };
    expect(await recentUpdate('0.1.3', 8 * DAY)).toBeNull();
    expect(await recentUpdate('0.1.4', 1)).toBeNull();
    store[UPDATED_KEY] = { from: '0.1.3', at: 0 };
    expect(await recentUpdate('0.1.3', 1)).toBeNull();
    delete store[UPDATED_KEY];
    expect(await recentUpdate('0.1.3', 1)).toBeNull();
  });

  it('is cleared once seen', async () => {
    store[UPDATED_KEY] = { from: '0.1.2', at: 0 };
    await dismissUpdate();
    expect(store[UPDATED_KEY]).toBeUndefined();
  });
});
