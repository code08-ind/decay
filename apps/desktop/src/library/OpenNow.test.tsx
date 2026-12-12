// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { OpenItem, OpenItems } from '../api';
import { AppWindows, windowsByApp } from './OpenNow';

afterEach(cleanup);

const win = (id: string, app: string, state: OpenItem['state']): OpenItem => ({
  id,
  kind: 'window',
  title: id,
  url: null,
  domain: null,
  appName: app,
  sourceId: null,
  sourceTitle: null,
  profile: null,
  archivedAt: null,
  reason: null,
  batch: false,
  state,
  unusedMinutes: 10,
  protected: null,
  next: null,
});
const data = (over: Partial<OpenItems>): OpenItems => ({
  mode: 'automatic',
  windowsOn: true,
  items: [
    win('a', 'Finder', 'stale'),
    win('b', 'Finder', 'hidden'),
    win('c', 'Finder', 'active'),
    win('d', 'Preview', 'active'),
  ],
  ...over,
});

describe('App windows', () => {
  it('counts each app’s windows, stale and minimised ones, most first', () => {
    expect(windowsByApp(data({}).items)).toEqual([
      { app: 'Finder', open: 3, stale: 1, hidden: 1 },
      { app: 'Preview', open: 1, stale: 0, hidden: 0 },
    ]);
  });

  it('lists the apps with their counts', () => {
    render(<AppWindows data={data({})} accessibility />);
    expect(screen.getByText('Finder')).toBeTruthy();
    expect(screen.getByText('3 windows · 1 stale · 1 minimised')).toBeTruthy();
    expect(screen.getByText('1 window')).toBeTruthy();
  });

  it('says why nothing happens: window tidying off, or no Accessibility permission', () => {
    render(<AppWindows data={data({ windowsOn: false, items: [] })} accessibility />);
    expect(screen.getByText(/only tidies browser tabs/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tidy windows too' })).toBeTruthy();
    cleanup();
    render(<AppWindows data={data({ items: [] })} accessibility={false} />);
    expect(screen.getByRole('button', { name: 'Allow it' })).toBeTruthy();
    cleanup();
    render(<AppWindows data={data({ items: [] })} accessibility />);
    expect(screen.getByText(/No app windows/)).toBeTruthy();
  });
});
