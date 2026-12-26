export const DEFAULT_NOTES_WIDTH = 320;
export const MIN_NOTES_WIDTH = 200;
/** Always left for the text. Also in base.css, for windows too small for the stored width. */
export const MIN_TEXT_WIDTH = 384;

// Per member and on this device, like the reader settings.
const keyFor = (memberId: string) => `marginalia-notes-width:${memberId}`;

export function loadNotesWidth(memberId: string): number {
  try {
    const stored = Number(localStorage.getItem(keyFor(memberId)));
    return stored >= MIN_NOTES_WIDTH && Number.isFinite(stored) ? stored : DEFAULT_NOTES_WIDTH;
  } catch {
    return DEFAULT_NOTES_WIDTH;
  }
}

/** A failure to store is ignored: the width still applies until the page is closed. */
export function saveNotesWidth(memberId: string, width: number): void {
  try {
    localStorage.setItem(keyFor(memberId), String(width));
  } catch {
    // Storage is full or blocked.
  }
}
