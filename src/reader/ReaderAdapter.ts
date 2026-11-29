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

export interface OpenOptions {
  /** Where to start reading; an unresolvable value falls back to the beginning. */
  startCfi?: string;
}

export interface AnchorRequest {
  id: string;
  cfiRange: string;
}

/** Viewport (client) coordinates of the outer document, already translated out of the iframe. */
export interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * `unmounted`: the chapter is not currently rendered (normal, not an error).
 * `unresolved`: the chapter is rendered but the CFI does not resolve to visible text.
 */
export type AnchorMeasurement =
  | { id: string; status: 'placed'; rect: AnchorRect }
  | { id: string; status: 'unmounted' | 'unresolved' };

/**
 * The only module boundary allowed to touch EPUB.js internals and iframe DOM.
 */
export interface ReaderAdapter {
  /** Opens EPUB bytes in a scrolled, single-column flow with scripted content disabled. */
  open(epub: Blob, container: HTMLElement, options?: OpenOptions): Promise<void>;
  /** Releases the book and listeners; cancels an in-flight `open`. Safe to call when not open. */
  close(): void;

  getToc(): Promise<TocEntry[]>;
  getLocation(): ReaderLocation | null;
  goToHref(href: string): Promise<void>;
  scrollToCfi(cfi: string): Promise<void>;
  setPreferences(preferences: ReaderPreferences): void;

  /** Emits null when the selection is cleared. */
  onSelection(listener: (selection: ReaderSelection | null) => void): Unsubscribe;
  clearSelection(): void;
  onLocationChange(listener: (location: ReaderLocation) => void): Unsubscribe;

  /** Replaces the set of highlighted passages. Highlights follow reflow and chapter remounts. */
  setHighlights(highlights: readonly AnchorRequest[]): void;
  /** Measures the first visual line of each passage that is currently rendered. */
  measureAnchors(requests: readonly AnchorRequest[]): AnchorMeasurement[];
  /**
   * Fires (at most once per animation frame) when anchor positions may have changed: scroll,
   * chapter mount, reflow, font or width change, and host resize.
   */
  onLayoutChange(listener: () => void): Unsubscribe;
}
