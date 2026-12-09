// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UpdateState } from './api';

const listeners = new Map<string, (e: { payload: unknown }) => void>();
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => {
    listeners.set(name, cb);
    return () => {};
  }),
}));

const base: UpdateState = {
  current: '0.1.6',
  phase: 'idle',
  version: null,
  notes: null,
  date: null,
  downloaded: 0,
  total: null,
  checkedAt: null,
  error: null,
  failed: null,
  installOnQuit: false,
  installNow: false,
};
let initial: UpdateState = base;
const api = {
  getUpdateState: vi.fn(async () => initial),
  installUpdate: vi.fn(async () => ({ ...initial, installNow: true })),
};
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), api }));

const { UpdateBanner, releaseWaiting } = await import('./UpdateBanner');

afterEach(() => {
  cleanup();
  listeners.clear();
  initial = base;
  vi.clearAllMocks();
});

describe('UpdateBanner', () => {
  it('shows nothing while up to date, then appears when a release is found', async () => {
    render(<UpdateBanner />);
    await act(async () => {});
    expect(screen.queryByRole('status')).toBeNull();
    act(() =>
      listeners.get('update:state')?.({
        payload: { ...base, phase: 'available', version: '0.1.7' },
      }),
    );
    expect(screen.getByText('Decay 0.1.7 is available')).toBeTruthy();
  });

  it('updates in one click and can be put off until later', async () => {
    initial = { ...base, phase: 'ready', version: '0.1.7' };
    render(<UpdateBanner />);
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: /Restart to update/ }));
    expect(api.installUpdate).toHaveBeenCalledWith('now');
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText('Decay 0.1.7 is ready')).toBeNull();
  });

  it('counts a failed check as nothing to show, a failed download as waiting', () => {
    expect(releaseWaiting({ ...base, phase: 'error', failed: 'check', version: '0.1.7' })).toBe(
      false,
    );
    expect(releaseWaiting({ ...base, phase: 'error', failed: 'download', version: '0.1.7' })).toBe(
      true,
    );
    expect(releaseWaiting(null)).toBe(false);
  });
});
