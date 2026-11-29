import type { LocalPreferences } from '../domain/types';

/** Reader-facing typography settings; a subset of the device-local preferences. */
export type ReaderPreferences = Pick<LocalPreferences, 'fontSizePx' | 'textWidthPx'>;

export interface ReaderSelection {
  cfiRange: string;
  quote: string;
  prefix?: string;
  suffix?: string;
}

export interface ReaderLocation {
  cfi: string;
  chapterHref?: string;
}

export interface TocEntry {
  label: string;
  href: string;
  depth: number;
}

export type ReaderErrorCode = 'corrupt' | 'not-open';

export class ReaderError extends Error {
  readonly code: ReaderErrorCode;

  constructor(code: ReaderErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ReaderError';
    this.code = code;
  }
}

export type Unsubscribe = () => void;

/**
 * The only module boundary allowed to touch EPUB.js internals and iframe DOM. Stage 2 extends it
 * with highlights, anchor measurement, and layout-change notifications.
 */
export interface ReaderAdapter {
  /** Opens EPUB bytes in a scrolled, single-column flow with scripted content disabled. */
  open(epub: Blob, container: HTMLElement): Promise<void>;
  /** Releases the book and listeners; cancels an in-flight `open`. Safe to call when not open. */
  close(): void;

  getToc(): Promise<TocEntry[]>;
  getLocation(): ReaderLocation | null;
  goToHref(href: string): Promise<void>;
  scrollToCfi(cfi: string): Promise<void>;
  setPreferences(preferences: ReaderPreferences): void;

  /** Emits null when the selection is cleared. */
  onSelection(listener: (selection: ReaderSelection | null) => void): Unsubscribe;
  onLocationChange(listener: (location: ReaderLocation) => void): Unsubscribe;
}
