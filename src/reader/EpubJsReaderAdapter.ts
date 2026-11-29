import { Book, type Contents, type Rendition } from 'epubjs';
import {
  ReaderError,
  type ReaderAdapter,
  type ReaderLocation,
  type ReaderPreferences,
  type ReaderSelection,
  type TocEntry,
  type Unsubscribe,
} from './ReaderAdapter';
import { describeRange } from './selectionContext';
import { flattenToc } from './toc';

const OPEN_TIMEOUT_MS = 30_000;
const SELECTION_DEBOUNCE_MS = 100;
const ALIGN_INTERVAL_MS = 50;
const ALIGN_MAX_ATTEMPTS = 20;
const PREFERENCES_STYLE_ID = 'marginalia-preferences';

const DEFAULT_PREFERENCES: ReaderPreferences = { fontSizePx: 18, textWidthPx: 680 };

function preferencesCss({ fontSizePx, textWidthPx }: ReaderPreferences): string {
  // !important: EPUB.js sets inline margin/padding on body during layout.
  return `body {
  font-size: ${fontSizePx}px !important;
  max-width: ${textWidthPx}px !important;
  margin: 0 auto !important;
  padding: 0 1rem !important;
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

/** One open() call's EPUB.js objects. */
interface Session {
  book: Book;
  mount: HTMLElement;
  rendition?: Rendition;
  /** Set by close(); the open() call that owns the session must then tear it down. */
  cancelled: boolean;
  /** True once EPUB.js has no work in flight for this session (safe to destroy). */
  settled: boolean;
}

/** The parts of EPUB.js's untyped continuous view manager that this adapter touches. */
interface ContinuousManager {
  container?: HTMLElement;
  views?: { find(section: unknown): { element: HTMLElement } | undefined };
}

function destroySession(session: Session): void {
  try {
    session.rendition?.destroy();
    session.book.destroy();
  } finally {
    session.mount.remove();
  }
}

export class EpubJsReaderAdapter implements ReaderAdapter {
  private session: Session | null = null;
  private location: ReaderLocation | null = null;
  private preferences: ReaderPreferences = DEFAULT_PREFERENCES;
  private selectionDoc: Document | null = null;
  private selectionTimers = new Set<ReturnType<typeof setTimeout>>();
  private selectionListeners = new Set<(selection: ReaderSelection | null) => void>();
  private locationListeners = new Set<(location: ReaderLocation) => void>();

  async open(epub: Blob, container: HTMLElement): Promise<void> {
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
      await this.load(session, epub, container);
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

  private async load(session: Session, epub: Blob, container: HTMLElement): Promise<void> {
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

    rendition.hooks.content.register((contents: Contents) => {
      this.applyPreferences(contents);
      if (!session.cancelled) this.trackSelection(contents);
    });
    rendition.on('relocated', (located: { start: { cfi: string; href: string } }) => {
      if (session.cancelled) return;
      this.location = { cfi: located.start.cfi, chapterHref: located.start.href };
      this.locationListeners.forEach((listener) => listener(this.location!));
    });

    await rendition.display();
  }

  async getToc(): Promise<TocEntry[]> {
    const navigation = await this.requireSession().book.loaded.navigation;
    return flattenToc(navigation.toc);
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

  setPreferences(preferences: ReaderPreferences): void {
    this.preferences = preferences;
    // EPUB.js types getContents() as a single Contents; it returns an array.
    const contents = this.session?.rendition?.getContents() as unknown as Contents[] | undefined;
    contents?.forEach((c) => this.applyPreferences(c));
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
