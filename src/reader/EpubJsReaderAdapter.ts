import { Book, EpubCFI, type Contents, type Rendition } from 'epubjs';
import {
  ReaderError,
  type AnchorLocation,
  type AnchorMeasurement,
  type AnchorRect,
  type AnchorRequest,
  type BookMatch,
  type ChapterColors,
  type OpenOptions,
  type OutlineSection,
  type ReaderAdapter,
  type ReaderLocation,
  type ReaderPreferences,
  type ReaderSelection,
  type ScrollMetrics,
  type SearchOptions,
  type TocEntry,
  type Unsubscribe,
} from './ReaderAdapter';
import { spineStepOf } from './cfiSection';
import { colorsCss } from './colorsCss';
import { injectHeadStyle } from './injectHeadStyle';
import { parseSection, scanSection, startOfFragment, textOffsetOfRangeStart } from './sectionScan';
import { DEFAULT_PREFERENCES } from './preferences';
import { preferencesCss } from './preferencesCss';
import { describeRange, snapToText } from './selectionContext';
import { excerptAt, findOccurrences, indexSection, normalizeQuery } from './textSearch';
import { flattenToc } from './toc';
import { resolveTocHref } from './tocHref';

const OPEN_TIMEOUT_MS = 30_000;
const SELECTION_DEBOUNCE_MS = 100;
const ALIGN_INTERVAL_MS = 50;
const ALIGN_MAX_ATTEMPTS = 20;
/** How long a position is held for a font that is still downloading. */
const FONT_MAX_ATTEMPTS = 200;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const PREFERENCES_STYLE_ID = 'marginalia-preferences';
const HIGHLIGHT_NAME = 'marginalia-note';
const SEARCH_HIGHLIGHT_NAME = 'marginalia-search';

const DEFAULT_IMAGE_MAX_HEIGHT_PX = 700;
const IMAGE_HEIGHT_MARGIN_PX = 24;

/** The reader's settings, the theme, and the colours of notes and search hits. */
const chapterCss = (
  preferences: ReaderPreferences,
  maxImageHeightPx: number,
  colors: ChapterColors | null,
): string =>
  `${preferencesCss(preferences, maxImageHeightPx)}
${colors ? colorsCss(colors) : ''}
::highlight(${HIGHLIGHT_NAME}) {
  background-color: ${colors?.note ?? 'rgba(222, 170, 60, 0.4)'};
  color: inherit;
}
::highlight(${SEARCH_HIGHLIGHT_NAME}) {
  background-color: ${colors?.searchHit ?? 'rgba(27, 95, 180, 0.35)'};
  color: inherit;
}`;

function toReaderError(cause: unknown): ReaderError {
  if (cause instanceof ReaderError) return cause;
  return new ReaderError(
    'corrupt',
    'This file could not be opened as an EPUB. It may be damaged or not an EPUB.',
    { cause },
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out opening EPUB')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const MOUNT_STYLE = 'width:100%;height:100%';
const POSITION_DELAY_MS = 150;
const SCROLL_CHECK_MS = 50;
/** How far past the visible area (in screens) chapters are kept loaded, above and below. */
const LOOKAHEAD_SCREENS = 2;
const MIN_LOOKAHEAD_PX = 1200;

/** One open() call's EPUB.js objects. */
interface Session {
  book: Book;
  mount: HTMLElement;
  rendition?: Rendition;
  /** Set by close(); the open() call that owns the session must then tear it down. */
  cancelled: boolean;
  /** True once EPUB.js has no work in flight for this session (safe to destroy). */
  settled: boolean;
  /** Watches the host and every rendered chapter frame for size changes. */
  resizeObserver?: ResizeObserver;
  /** Pending throttled chapter-loading check, and whether another is due once it finishes. */
  checkTimer?: ReturnType<typeof setTimeout> | undefined;
  checking: boolean;
  checkAgain: boolean;
  /** Identifies the latest jump, typography change or scroll by the reader: each ends earlier holds. */
  holdToken: number;
  /** The line that stays put while the width of the reading surface changes. */
  heldLine?: HeldLine | undefined;
  outline?: Promise<OutlineSection[]>;
  /** Files the table of contents points at, by position in the book. */
  chapters: { index: number; href: string }[];
}

/** The parts of an EPUB.js spine item that this adapter touches. */
interface SpineSection {
  index: number;
  href: string;
  url: string;
  cfiBase: string;
  linear?: boolean;
}

/** The parts of an EPUB.js chapter view that this adapter touches. */
interface ChapterView {
  element: HTMLElement;
  section: { index: number };
  displayed?: boolean;
  contents?: Contents;
  size?(width: number): void;
}

/** A place in the text and how far down the window it was when last put or found there. */
interface HeldLine {
  contents: Contents;
  range: Range;
  y: number;
}

/** The parts of EPUB.js's untyped continuous view manager that this adapter touches. */
interface ContinuousManager {
  container?: HTMLElement;
  views?: {
    find(section: unknown): { element: HTMLElement } | undefined;
    all(): ChapterView[];
  };
  trim?: () => Promise<void>;
  check?: () => Promise<unknown>;
  scrollTop?: number;
  q?: { enqueue(task: () => unknown): Promise<unknown> };
  settings?: { offset?: number };
  stage?: { size(): { width: number; height: number } };
  _stageSize?: { width: number; height: number };
  viewSettings?: { width: number };
  updateLayout?: () => void;
}

function destroySession(session: Session): void {
  try {
    clearTimeout(session.checkTimer);
    session.resizeObserver?.disconnect();
    session.rendition?.destroy();
    session.book.destroy();
  } finally {
    session.mount.remove();
  }
}

function toAnchorRect(range: Range, contents: Contents): AnchorRect | null {
  const frame = contents.window.frameElement as HTMLElement | null;
  if (!frame) return null;
  const lines = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
  // First visual line of the passage: topmost, then leftmost.
  const first = lines.sort((a, b) => a.top - b.top || a.left - b.left)[0];
  if (!first) return null;
  // Iframe-relative coordinates -> outer viewport coordinates.
  const frameRect = frame.getBoundingClientRect();
  const originX = frameRect.left + frame.clientLeft;
  const originY = frameRect.top + frame.clientTop;
  return {
    top: originY + first.top,
    bottom: originY + first.bottom,
    left: originX + first.left,
    right: originX + first.right,
  };
}

export class EpubJsReaderAdapter implements ReaderAdapter {
  private session: Session | null = null;
  private location: ReaderLocation | null = null;
  private preferences: ReaderPreferences = DEFAULT_PREFERENCES;
  /** Distance still to scroll for `scrollBy`, and the frame that will do the next part. */
  private glideLeft = 0;
  private glideFrame: number | null = null;
  private colors: ChapterColors | null = null;
  private maxImageHeightPx = DEFAULT_IMAGE_MAX_HEIGHT_PX;
  private highlights: readonly AnchorRequest[] = [];
  private searchHighlight: string | null = null;
  // Ranges stay valid across reflow; failures are cached too (null) until the document goes away.
  private rangeCache = new WeakMap<Document, Map<string, Range | null>>();
  private layoutFrame: number | null = null;
  private layoutListeners = new Set<() => void>();
  private selectionDoc: Document | null = null;
  private selectionTimers = new Set<ReturnType<typeof setTimeout>>();
  private positionTimer: ReturnType<typeof setTimeout> | null = null;
  private selectionListeners = new Set<(selection: ReaderSelection | null) => void>();
  private locationListeners = new Set<(location: ReaderLocation) => void>();
  private keyListeners = new Set<(event: KeyboardEvent) => void>();

  async open(epub: Blob, container: HTMLElement, options: OpenOptions = {}): Promise<void> {
    this.close();
    const session: Session = {
      book: new Book(),
      // Each open renders into its own element so a cancelled open cannot disturb the next one.
      mount: document.createElement('div'),
      cancelled: false,
      settled: false,
      checking: false,
      checkAgain: false,
      holdToken: 0,
      chapters: [],
    };
    session.mount.style.cssText = MOUNT_STYLE;
    this.session = session;

    let failure: { cause: unknown } | undefined;
    try {
      await this.load(session, epub, container, options);
    } catch (cause) {
      failure = { cause };
    }
    session.settled = true;

    if (session.cancelled) {
      // close() or a newer open() ran meanwhile. EPUB.js has no work in flight now, so tear down
      // (destroying earlier makes its pending work throw).
      destroySession(session);
      return;
    }
    if (failure) {
      this.close();
      throw toReaderError(failure.cause);
    }
  }

  close(): void {
    this.selectionTimers.forEach(clearTimeout);
    this.selectionTimers.clear();
    this.selectionDoc = null;
    this.location = null;
    this.searchHighlight = null;
    if (this.positionTimer !== null) clearTimeout(this.positionTimer);
    this.positionTimer = null;
    this.stopGlide();
    if (this.layoutFrame !== null) cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = null;
    const session = this.session;
    this.session = null;
    if (!session) return;
    session.cancelled = true;
    if (session.settled) {
      destroySession(session);
    } else {
      // Hide the abandoned view; its open() call tears it down once EPUB.js settles.
      session.mount.style.cssText = `${MOUNT_STYLE};position:absolute;visibility:hidden;pointer-events:none`;
    }
  }

  private async load(
    session: Session,
    epub: Blob,
    container: HTMLElement,
    options: OpenOptions,
  ): Promise<void> {
    const { book, mount } = session;
    await book.open(await epub.arrayBuffer(), 'binary');
    // opened can stay pending forever if resource replacement fails inside EPUB.js.
    await withTimeout(book.opened, OPEN_TIMEOUT_MS);
    if (session.cancelled) return;
    if (!book.spine.first()) throw new ReaderError('corrupt', 'This EPUB has no chapters.');

    container.appendChild(mount);
    const rendition = book.renderTo(mount, {
      width: '100%',
      height: '100%',
      flow: 'scrolled',
      manager: 'continuous',
      allowScriptedContent: false,
    });
    session.rendition = rendition;

    // EPUB.js trims chapters scrolled far past and adds them back later. Each trim shifts scrollTop
    // and shrinks the scrollable height, so the scrollbar jumps. Chapters already placed stay placed
    // (EPUB.js still unloads the frames of those far off screen, keeping their height).
    await rendition.started;
    const manager = this.managerOf(session);
    if (manager) this.patchManager(manager);
    this.maxImageHeightPx = this.imageCap(mount);
    this.applyLookahead(session);
    session.chapters = await this.findChapters(session).catch(() => []);

    // Our CSS goes into each chapter before its first layout. Applied afterwards (the content hook),
    // it shrinks images and reflows text in a chapter that is already on screen or above it.
    book.spine.hooks.serialize.register((_output: string, section: { output?: string }) => {
      if (session.cancelled || !section.output) return;
      section.output = injectHeadStyle(
        section.output,
        PREFERENCES_STYLE_ID,
        chapterCss(this.preferences, this.maxImageHeightPx, this.colors),
      );
    });

    // Anything that resizes the host or a chapter frame, or scrolls the reading container, can move
    // anchors. Scroll does not bubble, so listen in the capture phase on the mount.
    const resizeObserver = new ResizeObserver(() => {
      this.fitWidth(session);
      const cap = this.imageCap(mount);
      if (cap !== this.maxImageHeightPx) {
        this.maxImageHeightPx = cap;
        this.mountedContents().forEach((c) => this.applyPreferences(c));
      }
      this.applyLookahead(session);
      this.scheduleLayout(session);
    });
    resizeObserver.observe(mount);
    session.resizeObserver = resizeObserver;
    mount.addEventListener(
      'scroll',
      () => {
        this.scheduleChapterCheck(session);
        this.scheduleLayout(session);
        this.schedulePosition(session);
      },
      {
        capture: true,
        passive: true,
      },
    );

    this.yieldToReader(session, mount);

    rendition.hooks.content.register((contents: Contents) => {
      this.applyPreferences(contents);
      this.paintHighlights(contents);
      if (session.cancelled) return;
      this.yieldToReader(session, contents.document);
      this.trackSelection(contents);
      this.trackLayout(session, contents);
      contents.document.addEventListener('keydown', (event) => {
        if (this.session === session) this.keyListeners.forEach((listener) => listener(event));
      });
    });
    rendition.on('relocated', (located: { start: { cfi: string; href: string } }) => {
      if (session.cancelled) return;
      this.location = {
        cfi: located.start.cfi,
        chapterHref: this.chapterOf(session, located.start.href),
      };
      this.locationListeners.forEach((listener) => listener(this.location!));
      this.scheduleLayout(session);
    });

    await this.displayStart(session, rendition, options.startCfi);
    this.scheduleLayout(session);
  }

  private async displayStart(
    session: Session,
    rendition: Rendition,
    startCfi: string | undefined,
  ): Promise<void> {
    if (startCfi) {
      const token = ++session.holdToken;
      try {
        await this.displayCfi(session, rendition, startCfi);
        await this.alignToCfi(session, startCfi, token);
        return;
      } catch {
        // A stored position that no longer resolves must not keep the book from opening.
      }
    }
    await rendition.display();
  }

  /** EPUB.js cannot display a CFI to an element (a picture); its chapter is shown instead. */
  private async displayCfi(session: Session, rendition: Rendition, cfi: string): Promise<void> {
    try {
      await rendition.display(cfi);
    } catch (cause) {
      const section = session.book.spine.get(cfi);
      if (!section) throw cause;
      await rendition.display(section.href);
    }
  }

  private async findChapters(session: Session): Promise<Session['chapters']> {
    return (await this.getToc()).flatMap(({ href }) => {
      const section = session.book.spine.get(href.split('#')[0]) as SpineSection | null;
      return section ? [{ index: section.index, href: section.href }] : [];
    });
  }

  /** The file that starts the chapter `href` belongs to: a chapter may be split over several. */
  private chapterOf(session: Session, href: string): string {
    const at = (session.book.spine.get(href) as SpineSection | null)?.index ?? -1;
    let chapter: { index: number; href: string } | undefined;
    for (const candidate of session.chapters) {
      if (candidate.index <= at && candidate.index > (chapter?.index ?? -1)) chapter = candidate;
    }
    return chapter?.href ?? href;
  }

  async getToc(): Promise<TocEntry[]> {
    const { book } = this.requireSession();
    const navigation = await book.loaded.navigation;
    const navPath = book.packaging.navPath || book.packaging.ncxPath || undefined;
    return flattenToc(navigation.toc).map((entry) => ({
      ...entry,
      href: resolveTocHref(entry.href, navPath, (candidate) => book.spine.get(candidate)?.href),
    }));
  }

  getLocation(): ReaderLocation | null {
    return this.location;
  }

  async goToHref(href: string): Promise<void> {
    const session = this.requireSession();
    await this.showHref(session, href, ++session.holdToken);
  }

  private async showHref(session: Session, href: string, token: number): Promise<void> {
    await this.requireRendition().display(href);
    if (href.includes('#')) return;
    await this.alignToSectionStart(session, session.book.spine.get(href), token);
  }

  /**
   * Ends any position hold as soon as the reader scrolls. Their input is watched rather than the
   * scroll position, which EPUB.js also moves when it adds a chapter above.
   */
  private yieldToReader(session: Session, target: EventTarget): void {
    const yieldHold = (event: Event) => {
      const { key, altKey, ctrlKey, metaKey } = event as KeyboardEvent;
      if (altKey || ctrlKey || metaKey) return; // a shortcut or a zoom
      if (event.type === 'keydown' && !SCROLL_KEYS.has(key)) return;
      session.holdToken += 1;
    };
    // A chapter's own clicks do not reach the mount, so a pointer there is on the scroll bar.
    const types = ['wheel', 'touchmove', 'keydown'];
    if (target === session.mount) types.push('pointerdown');
    for (const type of types) {
      target.addEventListener(type, yieldHold, { capture: true, passive: true });
    }
  }

  /**
   * After display() the continuous manager keeps adding/trimming neighbouring chapters and iframes
   * keep resizing, which can leave the view part-way through the chapter. Re-apply the chapter
   * start as scroll target until its position has been stable for a few checks (bounded).
   */
  private async alignToSectionStart(
    session: Session,
    section: unknown,
    token: number,
  ): Promise<void> {
    // EPUB.js does not type the manager.
    const manager = (session.rendition as unknown as { manager?: ContinuousManager } | undefined)
      ?.manager;
    if (!section || !manager?.container || !manager.views) return;

    let stableChecks = 0;
    for (let attempt = 0; attempt < ALIGN_MAX_ATTEMPTS && stableChecks < 3; attempt += 1) {
      const view = manager.views.find(section);
      if (session.cancelled || !view || session.holdToken !== token) return;
      const target = view.element.offsetTop;
      if (Math.abs(manager.container.scrollTop - target) > 1) {
        manager.container.scrollTop = target;
        stableChecks = 0;
      } else {
        stableChecks += 1;
      }
      await new Promise((resolve) => setTimeout(resolve, ALIGN_INTERVAL_MS));
    }
  }

  async scrollToCfi(cfi: string): Promise<void> {
    const session = this.requireSession();
    // A newer jump or typography change takes over, so two never fight over the position.
    const token = ++session.holdToken;
    await this.displayCfi(session, this.requireRendition(), cfi);
    await this.alignToCfi(session, cfi, token);
  }

  /**
   * Like alignToSectionStart, for a position inside a chapter: display(cfi) computes its scroll
   * offset before neighbouring chapters have been laid out, and can end up in the wrong place.
   * Scroll the passage to the top of the reading surface until that holds for a few checks.
   * A newer jump or the reader's own scrolling changes the token, which ends the loop.
   */
  private async alignToCfi(session: Session, cfi: string, token: number): Promise<void> {
    const manager = (session.rendition as unknown as { manager?: ContinuousManager } | undefined)
      ?.manager;
    const step = spineStepOf(cfi);
    const section = session.book.spine.get(cfi);
    if (step === null || !section || !manager?.container || !manager.views) return;

    let stableChecks = 0;
    let attempts = ALIGN_MAX_ATTEMPTS;
    for (let attempt = 0; attempt < attempts && stableChecks < 3; attempt += 1) {
      const view = manager.views.find(section);
      const contents = this.mountedContents().find((c) => spineStepOf(c.cfiBase) === step);
      if (session.cancelled || !view || !contents) return;
      if (session.holdToken !== token) return;
      const range = this.rangeFor(contents, cfi);
      if (!range) return;
      // A CFI to a whole element resolves to a collapsed range, which has no geometry of its own.
      const start = range.startContainer;
      const anchor =
        start.nodeType === Node.ELEMENT_NODE ? (start as Element) : start.parentElement;
      if (!anchor) return;
      // A passage (unlike a saved position) lands a quarter down, so it and its context show.
      const line = range.collapsed ? undefined : range.getClientRects()[0];
      const wanted = line
        ? view.element.offsetTop + line.top - manager.container.clientHeight / 4
        : view.element.offsetTop + anchor.getBoundingClientRect().top;
      const limit = manager.container.scrollHeight - manager.container.clientHeight;
      const target = Math.max(0, Math.min(wanted, limit));
      if (Math.abs(manager.container.scrollTop - target) > 1) {
        manager.container.scrollTop = target;
        stableChecks = 0;
      } else {
        stableChecks += 1;
      }
      // Measuring starts the download of a font the text needs, and its arrival moves the text.
      if (contents.document.fonts.status === 'loading') {
        stableChecks = 0;
        attempts = FONT_MAX_ATTEMPTS;
      }
      await new Promise((resolve) => setTimeout(resolve, ALIGN_INTERVAL_MS));
    }
  }

  setPreferences(preferences: ReaderPreferences): void {
    const session = this.session;
    // Changing the text size reflows the chapters above the visible one too. Browser scroll
    // anchoring is off (see base.css), so put the passage that was at the top back there.
    if (session && !session.cancelled) this.updatePosition(session);
    const hold = this.location?.cfi;
    this.preferences = preferences;
    this.mountedContents().forEach((c) => this.applyPreferences(c));
    this.scheduleLayout(session);
    if (session && hold) {
      const token = ++session.holdToken;
      void this.alignToCfi(session, hold, token);
    }
  }

  setColors(colors: ChapterColors | null): void {
    this.colors = colors;
    this.mountedContents().forEach((c) => this.applyPreferences(c));
  }

  scrollBy(deltaPx: number): void {
    const session = this.session;
    const container = session && this.managerOf(session)?.container;
    if (!session || !container) return;
    session.holdToken += 1; // the reader is scrolling: see yieldToReader
    this.glideLeft += deltaPx;
    if (this.glideFrame !== null) return;
    // Spread over a few frames, as browsers do: a wheel notch is too far for a single step. Moves
    // are relative, because EPUB.js shifts the position when it adds a chapter above.
    const glide = () => {
      const left = this.glideLeft;
      const step = Math.sign(left) * Math.min(Math.abs(left), Math.max(1, Math.abs(left) / 4));
      const before = container.scrollTop;
      container.scrollTop = before + step;
      this.glideLeft -= step;
      const stuck = container.scrollTop === before; // at the start or end of the book
      if (stuck || Math.abs(this.glideLeft) < 0.5) this.stopGlide();
      else this.glideFrame = requestAnimationFrame(glide);
    };
    this.glideFrame = requestAnimationFrame(glide);
  }

  private stopGlide(): void {
    if (this.glideFrame !== null) cancelAnimationFrame(this.glideFrame);
    this.glideFrame = null;
    this.glideLeft = 0;
  }

  clearSelection(): void {
    const doc = this.selectionDoc;
    if (!doc) return;
    this.selectionDoc = null;
    doc.getSelection()?.removeAllRanges();
    // Don't wait for the debounced selectionchange: stale selection UI would displace new notes.
    this.emitSelection(null);
  }

  onKeyDown(listener: (event: KeyboardEvent) => void): Unsubscribe {
    this.keyListeners.add(listener);
    return () => void this.keyListeners.delete(listener);
  }

  setHighlights(highlights: readonly AnchorRequest[]): void {
    this.highlights = highlights;
    this.mountedContents().forEach((c) => this.paintHighlights(c));
  }

  measureAnchors(requests: readonly AnchorRequest[]): AnchorMeasurement[] {
    const mounted = this.mountedContents();
    return requests.map(({ id, cfiRange }): AnchorMeasurement => {
      const step = spineStepOf(cfiRange);
      if (step === null) return { id, status: 'unresolved' };
      const contents = mounted.find((c) => spineStepOf(c.cfiBase) === step);
      if (!contents) return { id, status: 'unmounted' };
      const range = this.rangeFor(contents, cfiRange);
      const rect = range ? toAnchorRect(range, contents) : null;
      return rect ? { id, status: 'placed', rect } : { id, status: 'unresolved' };
    });
  }

  onLayoutChange(listener: () => void): Unsubscribe {
    this.layoutListeners.add(listener);
    return () => this.layoutListeners.delete(listener);
  }

  getOutline(): Promise<OutlineSection[]> {
    const session = this.requireSession();
    session.outline ??= this.scanBook(session);
    return session.outline;
  }

  /** Reads every chapter's source from the local archive, yielding between chapters. */
  private async scanBook(session: Session): Promise<OutlineSection[]> {
    const outline: OutlineSection[] = [];
    const fragments = await this.tocFragments(session);
    for (const section of this.flowSections(session)) {
      if (session.cancelled) break;
      const starts = fragments.get(section.index) ?? [];
      let scan: Omit<OutlineSection, 'index'> = {
        textLength: 0,
        imageOffsets: [],
        chapterStarts: starts.length > 0 ? [{ textOffset: 0, imagesBefore: 0 }] : [],
      };
      try {
        // The archive resolves to undefined for a file that is not in it.
        const source = (await session.book.archive.getText(section.url)) as string | undefined;
        if (source) {
          const doc = parseSection(source);
          const chapterStarts = starts.map((fragment) => startOfFragment(doc, fragment));
          scan = { ...scanSection(doc), chapterStarts };
        }
      } catch {
        // An unreadable chapter counts as empty; the overview only estimates.
      }
      outline.push({ index: section.index, ...scan });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return outline;
  }

  /** The fragments (or '' for the whole file) the table of contents names, by file. */
  private async tocFragments(session: Session): Promise<Map<number, string[]>> {
    const fragments = new Map<number, string[]>();
    for (const { href } of await this.getToc().catch(() => [])) {
      const [file, fragment = ''] = href.split('#');
      const section = session.book.spine.get(file) as SpineSection | null;
      if (!section) continue;
      const known = fragments.get(section.index) ?? [];
      fragments.set(section.index, [...known, fragment]);
    }
    return fragments;
  }

  /** The chapters of the scrolled flow, in reading order (non-linear ones are not part of it). */
  private flowSections(session: Session): SpineSection[] {
    const sections: SpineSection[] = [];
    session.book.spine.each((section: SpineSection) => {
      if (section.linear !== false) sections.push(section);
    });
    return sections;
  }

  async searchText(query: string, { signal, limit, onProgress }: SearchOptions): Promise<void> {
    const session = this.requireSession();
    const needle = normalizeQuery(query);
    if (!needle) return;
    const sections = this.flowSections(session);
    const labels = new Map<number, string>();
    for (const { label, href } of await this.getToc()) {
      const target = session.book.spine.get(href.split('#')[0]) as SpineSection | null;
      if (target && !labels.has(target.index)) labels.set(target.index, label);
    }

    let chapter = '';
    let found = 0;
    for (const [position, section] of sections.entries()) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal.aborted || session.cancelled) return;
      chapter = labels.get(section.index) ?? chapter;
      const matches: BookMatch[] = [];
      let unreadable = false;
      let truncated = false;
      try {
        const source = (await session.book.archive.getText(section.url)) as string | undefined;
        if (!source) throw new Error('Missing chapter');
        const { text, folded, rangeAt } = indexSection(parseSection(source));
        // One more than fits, to know whether anything was left out.
        const starts = findOccurrences(folded, needle, limit - found + 1);
        truncated = starts.length > limit - found;
        for (const start of starts.slice(0, limit - found)) {
          const cfi = new EpubCFI(rangeAt(start, needle.length), section.cfiBase);
          matches.push({
            cfiRange: cfi.toString(),
            chapter,
            ...excerptAt(text, start, needle.length),
          });
        }
      } catch {
        unreadable = true;
      }
      if (signal.aborted || session.cancelled) return;
      found += matches.length;
      onProgress({ done: position + 1, total: sections.length, matches, unreadable, truncated });
      if (truncated) return;
    }
  }

  setSearchHighlight(cfiRange: string | null): void {
    this.searchHighlight = cfiRange;
    this.mountedContents().forEach((c) => this.paintHighlights(c));
  }

  async locateAnchors(requests: readonly AnchorRequest[]): Promise<AnchorLocation[]> {
    const session = this.requireSession();
    const located: AnchorLocation[] = [];
    const documents = new Map<number, Document | null>();
    for (const { id, cfiRange } of requests) {
      const step = spineStepOf(cfiRange);
      if (step === null || session.cancelled) continue;
      const index = step / 2 - 1;
      const section = session.book.spine.get(index) as { url: string } | null;
      if (!section) continue;
      let doc = documents.get(index);
      if (doc === undefined) {
        const source = (await session.book.archive.getText(section.url)) as string | undefined;
        doc = source ? parseSection(source) : null;
        documents.set(index, doc);
      }
      if (!doc) continue;
      try {
        const range = new EpubCFI(cfiRange).toRange(doc);
        if (range) located.push({ id, index, textOffset: textOffsetOfRangeStart(doc, range) });
      } catch {
        // A CFI that does not resolve has no place in the overview.
      }
    }
    return located;
  }

  getScrollMetrics(): ScrollMetrics | null {
    const session = this.session;
    const manager = session && !session.cancelled ? this.managerOf(session) : undefined;
    const container = manager?.container;
    const views = manager?.views?.all();
    if (!container || !views) return null;
    const sections = views
      .filter((view) => view.element.offsetHeight > 1)
      .map((view) => {
        const frame = view.contents?.window.frameElement as HTMLElement | null | undefined;
        const imageTops =
          view.displayed && view.contents && frame
            ? Array.from(view.contents.document.querySelectorAll('img, image')).map(
                (image) => image.getBoundingClientRect().top + frame.clientTop,
              )
            : undefined;
        return {
          index: view.section.index,
          top: view.element.offsetTop,
          height: view.element.offsetHeight,
          ...(imageTops ? { imageTops } : {}),
        };
      })
      .sort((a, b) => a.index - b.index);
    return {
      scrollTop: container.scrollTop,
      viewportHeight: container.clientHeight,
      viewportTop: container.getBoundingClientRect().top,
      sections,
    };
  }

  async scrollToSectionFraction(index: number, fraction: number): Promise<void> {
    const session = this.requireSession();
    const section = session.book.spine.get(index) as { href: string } | null;
    if (!section) return;
    const find = () =>
      this.managerOf(session)
        ?.views?.all()
        .find((v) => v.section.index === index);
    const token = ++session.holdToken;
    // A chapter that is already laid out is scrolled to directly; EPUB.js loads what comes into view.
    if (!find() || find()!.element.offsetHeight <= 1) {
      await this.showHref(session, section.href, token);
    }

    // Until the chapters after it are loaded the content can be too short to scroll that far, so
    // finish the jump as they arrive. A newer jump, or the reader scrolling, ends it.
    let lastSet: number | null = null;
    for (let attempt = 0; attempt < ALIGN_MAX_ATTEMPTS; attempt += 1) {
      const view = find();
      const container = this.managerOf(session)?.container;
      if (!container || !view || session.cancelled || session.holdToken !== token) return;
      if (lastSet !== null && Math.abs(container.scrollTop - lastSet) > 2) return;
      const target = view.element.offsetTop + Math.max(0, fraction) * view.element.offsetHeight;
      container.scrollTop = target;
      lastSet = container.scrollTop;
      if (target - lastSet <= 1 || this.atEndOfBook(session)) return;
      await new Promise((resolve) => setTimeout(resolve, ALIGN_INTERVAL_MS));
    }
  }

  /** Whether the last chapter has been laid out, so the content will not get any longer. */
  private atEndOfBook(session: Session): boolean {
    const last = this.flowSections(session).at(-1)?.index;
    const views = this.managerOf(session)?.views?.all() ?? [];
    return views.some((view) => view.section.index === last && view.element.offsetHeight > 1);
  }

  /** EPUB.js types getContents() as a single Contents; it returns an array. */
  private mountedContents(): Contents[] {
    const contents = this.session?.rendition?.getContents() as unknown as Contents[] | undefined;
    return contents ?? [];
  }

  private rangeFor(contents: Contents, cfiRange: string): Range | null {
    let cache = this.rangeCache.get(contents.document);
    if (!cache) {
      cache = new Map();
      this.rangeCache.set(contents.document, cache);
    }
    if (cache.has(cfiRange)) return cache.get(cfiRange) ?? null;
    let range: Range | null = null;
    try {
      range = contents.range(cfiRange) ?? null;
    } catch {
      range = null; // an unresolvable CFI is reported as 'unresolved', never thrown
    }
    cache.set(cfiRange, range);
    return range;
  }

  /** Paints this chapter's highlights with the CSS Custom Highlight API, which tracks reflow. */
  private paintHighlights(contents: Contents): void {
    const win = contents.window as unknown as typeof globalThis;
    const registry = win.CSS?.highlights;
    if (!registry || typeof win.Highlight !== 'function') return;
    const step = spineStepOf(contents.cfiBase);
    const paint = (name: string, cfiRanges: readonly string[], priority: number) => {
      const ranges: Range[] = [];
      for (const cfiRange of cfiRanges) {
        if (spineStepOf(cfiRange) !== step) continue;
        const range = this.rangeFor(contents, cfiRange);
        if (range) ranges.push(range);
      }
      if (ranges.length === 0) return void registry.delete(name);
      const highlight = new win.Highlight(...ranges);
      highlight.priority = priority;
      registry.set(name, highlight);
    };
    paint(
      HIGHLIGHT_NAME,
      this.highlights.map((h) => h.cfiRange),
      0,
    );
    paint(SEARCH_HIGHLIGHT_NAME, this.searchHighlight ? [this.searchHighlight] : [], 1);
  }

  private trackLayout(session: Session, contents: Contents): void {
    const frame = contents.window.frameElement;
    if (frame) session.resizeObserver?.observe(frame);
    // Reflow inside the chapter (font/width change) can move text without resizing the frame.
    const win = contents.window as unknown as typeof globalThis;
    new win.ResizeObserver(() => this.scheduleLayout(session)).observe(contents.document.body);
    // So can a font that arrives late.
    contents.document.fonts.addEventListener('loadingdone', () => this.scheduleLayout(session));
    this.scheduleLayout(session);
  }

  /**
   * EPUB.js's `relocated` event fires per chapter in continuous scroll mode, not per scroll
   * position. Derive the position from the first block that is visible at the top instead.
   */
  private schedulePosition(session: Session): void {
    if (session.cancelled) return;
    if (this.positionTimer !== null) clearTimeout(this.positionTimer);
    this.positionTimer = setTimeout(() => {
      this.positionTimer = null;
      if (!session.cancelled) this.updatePosition(session);
    }, POSITION_DELAY_MS);
  }

  /**
   * Lays the open chapters out for a new width of the reading surface. EPUB.js only follows the
   * window's size, and does so by unloading everything, which would flicker while a border is
   * dragged. (After a window resize EPUB.js has already done its work, and this finds no change.)
   */
  private fitWidth(session: Session): void {
    const manager = this.managerOf(session);
    const before = manager?._stageSize;
    if (session.cancelled || !manager?.stage || !manager.viewSettings || !manager.views) return;
    const size = manager.stage.size();
    if (!before || size.width <= 0 || before.width === size.width) return;

    // The same line for the whole of a drag: a new one each time would creep up through the text,
    // because where lines start changes with the width.
    const yOf = ({ contents, range }: HeldLine) => {
      const frame = contents.window?.frameElement;
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
      return frame?.isConnected ? frame.getBoundingClientRect().top + rect.top : null;
    };
    let line = session.heldLine;
    const now = line && yOf(line);
    if (!line || now == null || Math.abs(now - line.y) > 2) line = this.firstVisibleLine(session);
    session.heldLine = line;

    manager._stageSize = size;
    manager.viewSettings.width = size.width;
    manager.views.all().forEach((view) => view.size?.(size.width));
    manager.updateLayout?.();

    const after = line && yOf(line);
    if (line && after != null && manager.container) {
      manager.container.scrollTop += after - line.y;
      line.y = yOf(line) ?? line.y;
    }
    this.scheduleLayout(session);
  }

  private firstVisibleLine(session: Session): HeldLine | undefined {
    const found = this.firstVisibleBlock(session);
    if (!found) return undefined;
    const { contents, block, frameTop, top } = found;
    const range = contents.document.createRange();
    range.selectNode(block);
    const endsBelowTop = () => frameTop + range.getBoundingClientRect().bottom > top + 2;
    const texts = contents.document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      range.selectNodeContents(node);
      if (!node.textContent?.trim() || !endsBelowTop()) continue;
      // The first character of this text that is not above the surface.
      let low = 0;
      let high = node.textContent.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        range.setStart(node, middle);
        range.setEnd(node, middle + 1);
        if (endsBelowTop()) high = middle;
        else low = middle + 1;
      }
      range.setStart(node, low);
      range.setEnd(node, low + 1);
      break;
    }
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    return { contents, range, y: frameTop + rect.top };
  }

  private updatePosition(session: Session): void {
    const found = this.firstVisibleBlock(session);
    if (!found) return;
    const { contents, block, text } = found;
    const href = session.book.spine.get(contents.sectionIndex)?.href;
    // A CFI to a text point, not a bare element: EPUB.js's display() throws on element CFIs.
    const point = contents.document.createRange();
    if (text) point.setStart(text, 0);
    point.collapse(true);
    const cfi = text ? contents.cfiFromRange(point) : contents.cfiFromNode(block);
    if (!href || !cfi || cfi === this.location?.cfi) return;
    this.location = { cfi, chapterHref: this.chapterOf(session, href) };
    this.locationListeners.forEach((listener) => listener(this.location!));
  }

  /** The first paragraph, heading or picture that reaches into the reading surface. */
  private firstVisibleBlock(session: Session) {
    const top = session.mount.getBoundingClientRect().top;
    const candidates = this.mountedContents()
      .map((contents) => ({
        contents,
        frameTop: (contents.window.frameElement as HTMLElement | null)?.getBoundingClientRect().top,
      }))
      .filter((c): c is { contents: Contents; frameTop: number } => c.frameTop !== undefined)
      .sort((a, b) => a.frameTop - b.frameTop);
    for (const { contents, frameTop } of candidates) {
      const blocks = contents.document.querySelectorAll(
        'p, h1, h2, h3, h4, h5, h6, li, blockquote, img, svg',
      );
      for (const block of blocks) {
        if (frameTop + block.getBoundingClientRect().bottom <= top + 2) continue;
        const text = contents.document
          .createTreeWalker(block, NodeFilter.SHOW_TEXT, {
            acceptNode: (node) =>
              node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
          })
          .nextNode();
        const picture = /^(img|svg)$/i.test(block.localName);
        if (text || picture) return { contents, block, text, frameTop, top };
      }
    }
    return null;
  }

  /** Coalesces layout notifications to one per animation frame. */
  private scheduleLayout(session: Session | null): void {
    if (!session || session.cancelled) return;
    if (this.layoutFrame !== null || this.layoutListeners.size === 0) return;
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = null;
      if (!session.cancelled) this.layoutListeners.forEach((listener) => listener());
    });
  }

  onSelection(listener: (selection: ReaderSelection | null) => void): Unsubscribe {
    this.selectionListeners.add(listener);
    return () => this.selectionListeners.delete(listener);
  }

  onLocationChange(listener: (location: ReaderLocation) => void): Unsubscribe {
    this.locationListeners.add(listener);
    return () => this.locationListeners.delete(listener);
  }

  /** The tallest an image may be: the reading surface, less a margin. */
  private imageCap(mount: HTMLElement): number {
    const height = mount.clientHeight;
    return height > 0
      ? Math.max(200, height - IMAGE_HEIGHT_MARGIN_PX)
      : DEFAULT_IMAGE_MAX_HEIGHT_PX;
  }

  private managerOf(session: Session): ContinuousManager | undefined {
    return (session.rendition as unknown as { manager?: ContinuousManager } | undefined)?.manager;
  }

  private patchManager(manager: ContinuousManager): void {
    manager.trim = () => Promise.resolve();

    // check() reads a scroll position that is only refreshed by scroll events. Right after a chapter
    // is added above, it is stale, and check() keeps adding chapters above that are not needed.
    const check = manager.check?.bind(manager);
    if (check) {
      manager.check = () => {
        if (manager.container) manager.scrollTop = manager.container.scrollTop;
        return check();
      };
    }
  }

  /** EPUB.js loads chapters within `offset` px of the visible area and unloads those beyond it. */
  private applyLookahead(session: Session): void {
    const manager = this.managerOf(session);
    if (!manager?.settings) return;
    manager.settings.offset = Math.max(
      MIN_LOOKAHEAD_PX,
      Math.round(session.mount.clientHeight * LOOKAHEAD_SCREENS),
    );
  }

  /**
   * EPUB.js decides which chapters to load in a handler debounced by 30ms, which never runs while
   * scrolling continues, so chapters ahead only appear once the reader stops. Run the same check
   * at a steady rate during scrolling instead.
   */
  private scheduleChapterCheck(session: Session): void {
    if (session.cancelled) return;
    if (session.checking) {
      session.checkAgain = true;
      return;
    }
    if (session.checkTimer !== undefined) return;
    session.checkTimer = setTimeout(() => {
      session.checkTimer = undefined;
      const manager = this.managerOf(session);
      if (session.cancelled || !manager?.q || !manager.check) return;
      const check = manager.check.bind(manager);
      session.checking = true;
      manager.q
        .enqueue(check)
        .catch(() => undefined)
        .finally(() => {
          session.checking = false;
          if (!session.checkAgain) return;
          session.checkAgain = false;
          this.scheduleChapterCheck(session);
        });
    }, SCROLL_CHECK_MS);
  }

  private requireSession(): Session {
    if (!this.session) throw new ReaderError('not-open', 'No book is open.');
    return this.session;
  }

  private requireRendition(): Rendition {
    const rendition = this.requireSession().rendition;
    if (!rendition) throw new ReaderError('not-open', 'No book is open.');
    return rendition;
  }

  private applyPreferences(contents: Contents): void {
    const doc = contents.document;
    let style = doc.getElementById(PREFERENCES_STYLE_ID);
    if (!style) {
      style = doc.createElement('style');
      style.id = PREFERENCES_STYLE_ID;
      doc.head.appendChild(style);
    }
    style.textContent = chapterCss(this.preferences, this.maxImageHeightPx, this.colors);
  }

  private trackSelection(contents: Contents): void {
    const doc = contents.document;
    doc.addEventListener('selectionchange', () => {
      const timer = setTimeout(() => {
        this.selectionTimers.delete(timer);
        this.handleSelectionChange(contents, doc);
      }, SELECTION_DEBOUNCE_MS);
      this.selectionTimers.add(timer);
    });
  }

  private handleSelectionChange(contents: Contents, doc: Document): void {
    const selection = doc.getSelection();
    const range =
      selection && selection.rangeCount > 0 ? snapToText(selection.getRangeAt(0)) : null;
    const description = range ? describeRange(range) : null;

    if (!range || !description || !description.quote) {
      // Ignore clears from a document that is no longer the active selection.
      if (this.selectionDoc === doc) {
        this.selectionDoc = null;
        this.emitSelection(null);
      }
      return;
    }

    if (this.selectionDoc && this.selectionDoc !== doc) {
      this.selectionDoc.getSelection()?.removeAllRanges();
    }
    this.selectionDoc = doc;
    this.emitSelection({ cfiRange: contents.cfiFromRange(range), ...description });
  }

  private emitSelection(selection: ReaderSelection | null): void {
    this.selectionListeners.forEach((listener) => listener(selection));
  }
}
