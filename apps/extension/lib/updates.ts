// Extension updates (the browser installs them; background.ts applies a downloaded one at
// once instead of waiting for a browser restart). The popup says "Updated to x.y.z" once.

import { browser } from 'wxt/browser';

/** `storage.local`: the extension was just updated; cleared once the popup showed it. */
export const UPDATED_KEY = 'decay.updated';

export interface UpdatedNote {
  from: string;
  to?: string;
  at: number;
}

/** Shown for a week at most (someone who never opens the popup needn't see it later). */
const SHOW_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/** The version this extension was just updated to, if the popup should say so. */
export async function recentUpdate(version: string, now = Date.now()): Promise<UpdatedNote | null> {
  const got = (await browser.storage.local.get(UPDATED_KEY))[UPDATED_KEY] as
    | UpdatedNote
    | undefined;
  if (!got || typeof got.at !== 'number' || now - got.at > SHOW_FOR_MS) return null;
  // Written just before the reload (`to` unknown then): about this version once it runs.
  if (got.to !== undefined && got.to !== version) return null;
  if (got.from === version) return null;
  return { ...got, to: version };
}

export async function dismissUpdate(): Promise<void> {
  await browser.storage.local.remove(UPDATED_KEY);
}
