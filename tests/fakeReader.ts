import { vi } from 'vitest';
import type {
  LocalBook,
  LocalNote,
  LocalPreferences,
  LocalReply,
  ShelfBook,
} from '../src/domain/types';
import type { NoteRepository } from '../src/annotations/noteRepository';
import type {
  LocalBookRepository,
  PreferencesRepository,
  ShelfRepository,
} from '../src/library/repositories';
import type {
  AnchorMeasurement,
  ReaderAdapter,
  ReaderLocation,
  ReaderSelection,
  TocEntry,
} from '../src/reader/ReaderAdapter';

export class FakeReader implements ReaderAdapter {
  openError: Error | null = null;
  toc: TocEntry[] = [
    { label: 'One', href: 'one.xhtml', depth: 0 },
    { label: 'Two', href: 'two.xhtml', depth: 0 },
  ];
  /** Client-space top of each passage, by CFI. Passages not listed are 'unmounted'. */
  anchorTops = new Map<string, number>();
  /** CFIs that are rendered but do not resolve. */
  unresolvedCfis = new Set<string>();

  open = vi.fn<ReaderAdapter['open']>(async () => {
    if (this.openError) throw this.openError;
  });
  close = vi.fn();
  getToc = vi.fn(async () => this.toc);
  getLocation = vi.fn((): ReaderLocation | null => null);
  goToHref = vi.fn<ReaderAdapter['goToHref']>(async () => undefined);
  scrollToCfi = vi.fn<ReaderAdapter['scrollToCfi']>(async () => undefined);
  setPreferences = vi.fn();
  clearSelection = vi.fn();
  setHighlights = vi.fn<ReaderAdapter['setHighlights']>();
  measureAnchors = vi.fn<ReaderAdapter['measureAnchors']>((requests) =>
    requests.map((request): AnchorMeasurement => {
      if (this.unresolvedCfis.has(request.cfiRange))
        return { id: request.id, status: 'unresolved' };
      const top = this.anchorTops.get(request.cfiRange);
      return top === undefined
        ? { id: request.id, status: 'unmounted' }
        : {
            id: request.id,
            status: 'placed',
            rect: { top, bottom: top + 20, left: 100, right: 400 },
          };
    }),
  );
  selectionListener: ((s: ReaderSelection | null) => void) | undefined;
  locationListener: ((l: ReaderLocation) => void) | undefined;
  layoutListener: (() => void) | undefined;
  onSelection = (listener: (s: ReaderSelection | null) => void) => {
    this.selectionListener = listener;
    return () => undefined;
  };
  onLocationChange = (listener: (l: ReaderLocation) => void) => {
    this.locationListener = listener;
    return () => undefined;
  };
  onLayoutChange = (listener: () => void) => {
    this.layoutListener = listener;
    return () => undefined;
  };
}

export class MemoryNoteRepository implements NoteRepository {
  notes: LocalNote[] = [];
  failNextAdd = false;

  async listForBook(fileSha256: string): Promise<LocalNote[]> {
    return this.notes.filter((n) => n.fileSha256 === fileSha256);
  }

  async add(note: LocalNote): Promise<void> {
    if (this.failNextAdd) {
      this.failNextAdd = false;
      throw new Error('disk full');
    }
    this.notes.push(note);
  }

  async countsByBook(): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const { fileSha256 } of this.notes) counts[fileSha256] = (counts[fileSha256] ?? 0) + 1;
    return counts;
  }

  async addReply(noteId: string, reply: LocalReply): Promise<LocalNote> {
    const index = this.notes.findIndex((n) => n.id === noteId);
    const note = this.notes[index];
    if (!note) throw new Error('That note no longer exists.');
    const updated = { ...note, replies: [...note.replies, reply] };
    this.notes[index] = updated;
    return updated;
  }
}

export class MemoryShelfRepository implements ShelfRepository {
  books: ShelfBook[] = [];

  async list(): Promise<ShelfBook[]> {
    return [...this.books];
  }

  async add(book: ShelfBook): Promise<void> {
    if (this.books.some((b) => b.fileSha256 === book.fileSha256)) throw new Error('duplicate');
    this.books.push(book);
  }
}

export class MemoryLocalBookRepository implements LocalBookRepository {
  books = new Map<string, LocalBook>();

  async get(fileSha256: string): Promise<LocalBook | undefined> {
    return this.books.get(fileSha256);
  }

  async listHashes(): Promise<string[]> {
    return [...this.books.keys()];
  }

  async put(book: LocalBook): Promise<void> {
    this.books.set(book.fileSha256, book);
  }

  async delete(fileSha256: string): Promise<void> {
    this.books.delete(fileSha256);
  }
}

export class MemoryPreferencesRepository implements PreferencesRepository {
  saved = new Map<string, LocalPreferences>();

  async get(fileSha256: string): Promise<LocalPreferences | undefined> {
    return this.saved.get(fileSha256);
  }

  async put(preferences: LocalPreferences): Promise<void> {
    this.saved.set(preferences.fileSha256, preferences);
  }
}

/** In-memory library services; the title comes from the file name. */
export function memoryLibrary() {
  return {
    shelf: new MemoryShelfRepository(),
    localBooks: new MemoryLocalBookRepository(),
    preferences: new MemoryPreferencesRepository(),
    readMetadata: vi.fn(async (blob: Blob) => ({
      title: (blob as File).name.replace(/\.epub$/, ''),
      author: 'A. Writer',
    })),
  };
}
export type MemoryLibrary = ReturnType<typeof memoryLibrary>;
