import type { ReaderPreferences } from '../domain/types';
import { ReadableError } from '../errors';

export type { ReaderPreferences };

export interface ReaderSelection {
  cfiRange: string;
  quote: string;
  prefix?: string;
  suffix?: string;
}

export interface ReaderLocation {
  cfi: string;
  /** File of the table-of-contents entry this place belongs to, or its own file if none does. */
  chapterHref?: string;
}

/** What a theme does to the text of a book. Any CSS colours. */
export interface ChapterColors {
  scheme: 'light' | 'dark';
  ink: string;
  link: string;
  /** Behind passages with notes, and behind the current search result. */
  note: string;
  searchHit: string;
}

export interface TocEntry {
  label: string;
  href: string;
  depth: number;
}

export type ReaderErrorCode = 'corrupt' | 'not-open';

export class ReaderError extends ReadableError {
  readonly code: ReaderErrorCode;

  constructor(code: ReaderErrorCode, message: string, options?: ErrorOptions) {
    super(message, undefined, options);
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

/** One chapter's size, measured on its source text. Index is the position in reading order. */
export interface OutlineSection {
  index: number;
  textLength: number;
  /** Text offset of each image in the chapter, in document order. */
  imageOffsets: number[];
  /**
   * Where chapters of the table of contents start in this file: none for a file that only carries
   * one on, several for a file that holds more than one.
   */
  chapterStarts: ChapterStart[];
}

export interface ChapterStart {
  textOffset: number;
  imagesBefore: number;
}

/** A rendered chapter's place in the scrolling content (px; tops are section-relative). */
export interface SectionMetrics {
  index: number;
  top: number;
  height: number;
  /** Only while the chapter's text is mounted. */
  imageTops?: number[];
}

export interface ScrollMetrics {
  scrollTop: number;
  viewportHeight: number;
  /** Client-coordinate top of the scrolling viewport. */
  viewportTop: number;
  /** Chapters that have been laid out, in reading order. */
  sections: SectionMetrics[];
}

/** Where a passage is in the book without rendering it. */
export interface AnchorLocation {
  id: string;
  index: number;
  /** Text offset of the passage start within its chapter (units of `OutlineSection`). */
  textOffset: number;
}

/** A place in the book text that matches a search. */
export interface BookMatch {
  cfiRange: string;
  /** Table-of-contents label of the chapter it is in; empty before the first entry. */
  chapter: string;
  before: string;
  match: string;
  after: string;
}

export interface SearchProgress {
  done: number;
  total: number;
  /** New matches from the chapter just searched. */
  matches: BookMatch[];
  /** That chapter could not be read. */
  unreadable: boolean;
  /** `limit` was reached and there are further matches. */
  truncated: boolean;
}

export interface SearchOptions {
  signal: AbortSignal;
  limit: number;
  onProgress: (progress: SearchProgress) => void;
}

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
  /** Null leaves the colours to the book. Never moves the text. */
  setColors(colors: ChapterColors | null): void;
  /** Scrolls the text, as the mouse wheel would. For a wheel turned outside the book. */
  scrollBy(deltaPx: number): void;

  /** Emits null when the selection is cleared. */
  onSelection(listener: (selection: ReaderSelection | null) => void): Unsubscribe;
  clearSelection(): void;
  onLocationChange(listener: (location: ReaderLocation) => void): Unsubscribe;
  /** Keys pressed while focus is inside the book text (they do not reach the page). */
  onKeyDown(listener: (event: KeyboardEvent) => void): Unsubscribe;

  /** Replaces the set of highlighted passages. Highlights follow reflow and chapter remounts. */
  setHighlights(highlights: readonly AnchorRequest[]): void;
  /** Measures the first visual line of each passage that is currently rendered. */
  measureAnchors(requests: readonly AnchorRequest[]): AnchorMeasurement[];
  /**
   * Fires (at most once per animation frame) when anchor positions may have changed: scroll,
   * chapter mount, reflow, font or width change, and host resize.
   */
  onLayoutChange(listener: () => void): Unsubscribe;

  /** Text size and image positions of every chapter, read from the local copy. Cached. */
  getOutline(): Promise<OutlineSection[]>;
  /** Positions of passages by text offset, whether or not their chapter is rendered. */
  locateAnchors(requests: readonly AnchorRequest[]): Promise<AnchorLocation[]>;
  /** Null until the book is open. */
  getScrollMetrics(): ScrollMetrics | null;
  /** Scrolls so that `fraction` (0..1) of the chapter's height is at the top of the surface. */
  scrollToSectionFraction(index: number, fraction: number): Promise<void>;

  /** Searches the local copy chapter by chapter; resolves early when the signal aborts. */
  searchText(query: string, options: SearchOptions): Promise<void>;
  /** Marks one passage apart from the note highlights; null removes the mark. */
  setSearchHighlight(cfiRange: string | null): void;
}
