import type { ReaderPreferences } from '../domain/types';
import { toPreferences } from '../reader/preferences';

// Per member, as friends may share a computer. Kept on this device; the server never sees them.
const keyFor = (memberId: string) => `marginalia-reader-settings:${memberId}`;

export function loadReaderSettings(memberId: string): ReaderPreferences {
  try {
    return toPreferences(JSON.parse(localStorage.getItem(keyFor(memberId)) ?? 'null'));
  } catch {
    return toPreferences(null);
  }
}

/** A failure to store is ignored: the settings still apply until the page is closed. */
export function saveReaderSettings(memberId: string, preferences: ReaderPreferences): void {
  try {
    localStorage.setItem(keyFor(memberId), JSON.stringify(preferences));
  } catch {
    // Storage is full or blocked.
  }
}
