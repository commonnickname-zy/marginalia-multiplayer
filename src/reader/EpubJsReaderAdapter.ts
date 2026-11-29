import { Book, type Contents, type Rendition } from 'epubjs';
import {
  ReaderError,
  type AnchorMeasurement,
  type AnchorRect,
  type AnchorRequest,
  type OpenOptions,
  type ReaderAdapter,
  type ReaderLocation,
  type ReaderPreferences,
  type ReaderSelection,
  type TocEntry,
  type Unsubscribe,
} from './ReaderAdapter';
import { spineStepOf } from './cfiSection';
import { describeRange } from './selectionContext';
import { flattenToc } from './toc';
import { resolveTocHref } from './tocHref';

const OPEN_TIMEOUT_MS = 30_000;
const SELECTION_DEBOUNCE_MS = 100;
const ALIGN_INTERVAL_MS = 50;
const ALIGN_MAX_ATTEMPTS = 20;
const PREFERENCES_STYLE_ID = 'marginalia-preferences';
const HIGHLIGHT_NAME = 'marginalia-note';

const DEFAULT_PREFERENCES: ReaderPreferences = { fontSizePx: 18, textWidthPx: 680 };

function preferencesCss({ fontSizePx, textWidthPx }: ReaderPreferences): string {
  // !important: EPUB.js sets inline margin/padding on body during layout.
  return `body {
  font-size: ${fontSizePx}px !important;
  max-width: ${textWidthPx}px !important;
  margin: 0 auto !important;
  padding: 0 1rem !important;
}
::highlight(${HIGHLIGHT_NAME}) {
  background-color: rgba(222, 170, 60, 0.4);
  color: inherit;
}`;
}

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
}

/** The parts of EPUB.js's untyped continuous view manager that this adapter touches. */
interface ContinuousManager {
  container?: HTMLElement;
  views?: { find(section: unknown): { element: HTMLElement } | undefined };
}

function destroySession(session: Session): void {
  try {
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
  private highlights: readonly AnchorRequest[] = [];
  // Ranges stay valid across reflow; failures are cached too (null) until the document goes away.
  private rangeCache = new WeakMap<Document, Map<string, Range | null>>();
  private layoutFrame: number | null = null;
  private layoutListeners = new Set<() => void>();
  private selectionDoc: Document | null = null;
  private selectionTimers = new Set<ReturnType<typeof setTimeout>>();
  private positionTimer: ReturnType<typeof setTimeout> | null = null;
  private selectionListeners = new Set<(selection: ReaderSelection | null) => void>();
  private locationListeners = new Set<(location: ReaderLocation) => void>();

  async open(epub: Blob, container: HTMLElement, options: OpenOptions = {}): Promise<void> {
    this.close();
    const session: Session = {
      book: new Book(),
      // Each open renders into its own element so a cancelled open cannot disturb the next one.
      mount: document.createElement('div'),
      cancelled: false,
      settled: false,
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
    if (this.positionTimer !== null) clearTimeout(this.positionTimer);
    this.positionTimer = null;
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

    // Anything that resizes the host or a chapter frame, or scrolls the reading container, can move
    // anchors. Scroll does not bubble, so listen in the capture phase on the mount.
    const resizeObserver = new ResizeObserver(() => this.scheduleLayout(session));
    resizeObserver.observe(mount);
    session.resizeObserver = resizeObserver;
    mount.addEventListener(
      'scroll',
      () => {
        this.scheduleLayout(session);
        this.schedulePosition(session);
      },
      {
        capture: true,
        passive: true,
      },
    );

    rendition.hooks.content.register((contents: Contents) => {
      this.applyPreferences(contents);
      this.paintHighlights(contents);
      if (session.cancelled) return;
      this.trackSelection(contents);
      this.trackLayout(session, contents);
    });
    rendition.on('relocated', (located: { start: { cfi: string; href: string } }) => {
      if (session.cancelled) return;
      this.location = { cfi: located.start.cfi, chapterHref: located.start.href };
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
      try {
        await rendition.display(startCfi);
        await this.alignToCfi(session, startCfi);
        return;
      } catch {
        // A stored position that no longer resolves must not keep the book from opening.
      }
    }
    await rendition.display();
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
    await this.requireRendition().display(href);
    if (!href.includes('#')) await this.alignToSectionStart(session, session.book.spine.get(href));
  }

  /**
   * After display() the continuous manager keeps adding/trimming neighbouring chapters and iframes
   * keep resizing, which can leave the view part-way through the chapter. Re-apply the chapter
   * start as scroll target until its position has been stable for a few checks (bounded).
   */
  private async alignToSectionStart(session: Session, section: unknown): Promise<void> {
    // EPUB.js does not type the manager.
    const manager = (session.rendition as unknown as { manager?: ContinuousManager } | undefined)
      ?.manager;
    if (!section || !manager?.container || !manager.views) return;

    let stableChecks = 0;
    for (let attempt = 0; attempt < ALIGN_MAX_ATTEMPTS && stableChecks < 3; attempt += 1) {
      const view = manager.views.find(section);
      if (session.cancelled || !view) return;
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
    await this.requireRendition().display(cfi);
  }

  /**
   * Like alignToSectionStart, for a position inside a chapter: display(cfi) computes its scroll
   * offset before neighbouring chapters have been laid out, and can end up in the wrong place.
   * Scroll the passage to the top of the reading surface until that holds for a few checks.
   */
  private async alignToCfi(session: Session, cfi: string): Promise<void> {
    const manager = (session.rendition as unknown as { manager?: ContinuousManager } | undefined)
      ?.manager;
    const step = spineStepOf(cfi);
    const section = session.book.spine.get(cfi);
    if (step === null || !section || !manager?.container || !manager.views) return;

    let stableChecks = 0;
    for (let attempt = 0; attempt < ALIGN_MAX_ATTEMPTS && stableChecks < 3; attempt += 1) {
      const view = manager.views.find(section);
      const contents = this.mountedContents().find((c) => spineStepOf(c.cfiBase) === step);
      if (session.cancelled || !view || !contents) return;
      const range = this.rangeFor(contents, cfi);
      if (!range) return;
      // A CFI to a whole element resolves to a collapsed range, which has no geometry of its own.
      const start = range.startContainer;
      const anchor =
        start.nodeType === Node.ELEMENT_NODE ? (start as Element) : start.parentElement;
      if (!anchor) return;
      const target = view.element.offsetTop + anchor.getBoundingClientRect().top;
      if (Math.abs(manager.container.scrollTop - target) > 1) {
        manager.container.scrollTop = target;
        stableChecks = 0;
      } else {
        stableChecks += 1;
      }
      await new Promise((resolve) => setTimeout(resolve, ALIGN_INTERVAL_MS));
    }
  }

  setPreferences(preferences: ReaderPreferences): void {
    this.preferences = preferences;
    this.mountedContents().forEach((c) => this.applyPreferences(c));
    this.scheduleLayout(this.session);
  }

  clearSelection(): void {
    const doc = this.selectionDoc;
    if (!doc) return;
    this.selectionDoc = null;
    doc.getSelection()?.removeAllRanges();
    // Don't wait for the debounced selectionchange: stale selection UI would displace new notes.
    this.emitSelection(null);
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
    const ranges: Range[] = [];
    for (const { cfiRange } of this.highlights) {
      if (spineStepOf(cfiRange) !== step) continue;
      const range = this.rangeFor(contents, cfiRange);
      if (range) ranges.push(range);
    }
    if (ranges.length > 0) registry.set(HIGHLIGHT_NAME, new win.Highlight(...ranges));
    else registry.delete(HIGHLIGHT_NAME);
  }

  private trackLayout(session: Session, contents: Contents): void {
    const frame = contents.window.frameElement;
    if (frame) session.resizeObserver?.observe(frame);
    // Reflow inside the chapter (font/width change) can move text without resizing the frame.
    const win = contents.window as unknown as typeof globalThis;
    new win.ResizeObserver(() => this.scheduleLayout(session)).observe(contents.document.body);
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

  private updatePosition(session: Session): void {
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
        'p, h1, h2, h3, h4, h5, h6, li, blockquote',
      );
      for (const block of blocks) {
        if (frameTop + block.getBoundingClientRect().bottom <= top + 2) continue;
        const href = session.book.spine.get(contents.sectionIndex)?.href;
        // A CFI to a text point, not a bare element: EPUB.js's display() throws on element CFIs.
        const text = contents.document
          .createTreeWalker(block, NodeFilter.SHOW_TEXT, {
            acceptNode: (node) =>
              node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
          })
          .nextNode();
        if (!text) continue;
        const point = contents.document.createRange();
        point.setStart(text, 0);
        point.collapse(true);
        const cfi = contents.cfiFromRange(point);
        if (!href || !cfi || cfi === this.location?.cfi) return;
        this.location = { cfi, chapterHref: href };
        this.locationListeners.forEach((listener) => listener(this.location!));
        return;
      }
    }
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
    style.textContent = preferencesCss(this.preferences);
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
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const description = range && !range.collapsed ? describeRange(range) : null;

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
