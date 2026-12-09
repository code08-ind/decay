import { describe, expect, it, vi } from 'vitest';
import {
  body,
  consentToSend,
  type Diagnostics,
  dataCategories,
  type FeedbackForm,
  problem,
  sendFeedback,
} from './feedback';

const diag: Diagnostics = {
  extVersion: '0.1.3',
  browser: 'chrome',
  os: 'mac',
  link: 'connected',
  mode: 'shadow',
  locale: 'en',
  tabs: 12,
};
const form: FeedbackForm = {
  kind: 'bug',
  message: '  The count stays at 0  ',
  email: ' ',
  includeDiagnostics: false,
  openedAt: 1_000,
};

describe('feedback', () => {
  it('checks the message and an email only when given', () => {
    expect(problem({ message: 'hi', email: '' })).toBe('tooShort');
    expect(problem({ message: 'long enough', email: 'nope' })).toBe('badEmail');
    expect(problem({ message: 'long enough', email: '' })).toBeNull();
    expect(problem({ message: 'long enough', email: 'a@b.co' })).toBeNull();
  });

  it('sends only the version unless diagnostics are allowed', () => {
    expect(body(form, diag, 9_000)).toEqual({
      kind: 'bug',
      message: 'The count stays at 0',
      website: '',
      elapsedMs: 8_000,
      diagnostics: { extVersion: '0.1.3' },
    });
    const full = body({ ...form, includeDiagnostics: true, email: 'a@b.co' }, diag);
    expect(full.diagnostics).toMatchObject({ link: 'connected', tabs: '12' });
    expect(full.email).toBe('a@b.co');
  });

  it("passes on the Worker's reason, and says offline when unreachable", async () => {
    const refused = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'Please write a little more.' }), { status: 400 }),
    ) as unknown as typeof fetch;
    await expect(sendFeedback(form, diag, refused)).rejects.toThrow('Please write a little more.');
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(sendFeedback(form, diag, offline)).rejects.toThrow('offline');
    const ok = vi.fn(async () => new Response('{"ok":true}')) as unknown as typeof fetch;
    await expect(sendFeedback(form, diag, ok)).resolves.toBeUndefined();
  });

  it('asks Firefox for only what this submission sends', async () => {
    expect(dataCategories({ email: '', includeDiagnostics: false })).toEqual([
      'personalCommunications',
    ]);
    expect(dataCategories({ email: 'a@b.co', includeDiagnostics: true })).toEqual([
      'personalCommunications',
      'personallyIdentifyingInfo',
      'technicalAndInteraction',
    ]);
    expect(await consentToSend(['x'], async () => false)).toBe(false);
    expect(await consentToSend(['x'], async () => true)).toBe(true);
    // Firefox before 140 doesn't know the permission: the click was the consent.
    expect(
      await consentToSend(['x'], async () => {
        throw new Error('Type error for parameter permissions');
      }),
    ).toBe(true);
  });
});
