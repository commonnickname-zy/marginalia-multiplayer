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
  NewShelfBook,
  PreferencesRepository,
  ShelfListing,
  ShelfRepository,
} from '../src/library/repositories';
import type { MeResponse } from '../shared/api';
import type { ApiClient } from '../src/api/client';
import type {
  AnchorLocation,
  AnchorMeasurement,
  OutlineSection,
  ReaderAdapter,
  ReaderLocation,
  ReaderSelection,
  ScrollMetrics,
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
  outline: OutlineSection[] = [];
  metrics: ScrollMetrics | null = null;
  /** Where `locateAnchors` puts each passage, by id. */
  locations: AnchorLocation[] = [];

  open = vi.fn<ReaderAdapter['open']>(async () => {
    if (this.openError) throw this.openError;
  });
  close = vi.fn();
  getToc = vi.fn(async () => this.toc);
  getLocation = vi.fn((): ReaderLocation | null => null);
  goToHref = vi.fn<ReaderAdapter['goToHref']>(async () => undefined);
  scrollToCfi = vi.fn<ReaderAdapter['scrollToCfi']>(async () => undefined);
  getOutline = vi.fn(async () => this.outline);
  locateAnchors = vi.fn<ReaderAdapter['locateAnchors']>(async (requests) =>
    this.locations.filter((l) => requests.some((r) => r.id === l.id)),
  );
  getScrollMetrics = vi.fn((): ScrollMetrics | null => this.metrics);
  scrollToSectionFraction = vi.fn<ReaderAdapter['scrollToSectionFraction']>(async () => undefined);
  searchText = vi.fn<ReaderAdapter['searchText']>(async () => undefined);
  setSearchHighlight = vi.fn<ReaderAdapter['setSearchHighlight']>();
  setPreferences = vi.fn();
  setColors = vi.fn<ReaderAdapter['setColors']>();
  scrollBy = vi.fn();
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
  private layoutListeners = new Set<() => void>();
  /** Stands for a layout change: tells every subscriber. */
  layoutListener = () => this.layoutListeners.forEach((listener) => listener());
  keyListeners = new Set<(event: KeyboardEvent) => void>();
  onKeyDown = (listener: (event: KeyboardEvent) => void) => {
    this.keyListeners.add(listener);
    return () => void this.keyListeners.delete(listener);
  };
  onSelection = (listener: (s: ReaderSelection | null) => void) => {
    this.selectionListener = listener;
    return () => undefined;
  };
  onLocationChange = (listener: (l: ReaderLocation) => void) => {
    this.locationListener = listener;
    return () => undefined;
  };
  onLayoutChange = (listener: () => void) => {
    this.layoutListeners.add(listener);
    return () => void this.layoutListeners.delete(listener);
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

  async remove(noteId: string): Promise<void> {
    this.notes = this.notes.filter((n) => n.id !== noteId);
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
  offline = false;
  failNextAdd: Error | null = null;

  async list(): Promise<ShelfListing> {
    return { books: [...this.books], offline: this.offline };
  }

  async add(input: NewShelfBook): Promise<ShelfBook> {
    if (this.failNextAdd) {
      const error = this.failNextAdd;
      this.failNextAdd = null;
      throw error;
    }
    // Like the server: one entry per file hash.
    const existing = this.books.find((b) => b.fileSha256 === input.fileSha256);
    if (existing) return existing;
    const book: ShelfBook = {
      id: crypto.randomUUID(),
      title: input.title,
      ...(input.author ? { author: input.author } : {}),
      fileSha256: input.fileSha256,
      addedAt: new Date().toISOString(),
    };
    this.books.push(book);
    return book;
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
    shareThumbnail: vi.fn(async () => false),
  };
}
export type MemoryLibrary = ReturnType<typeof memoryLibrary>;

export const readerMe: MeResponse = {
  member: { id: 'member-1', pseudonym: 'Reader One', role: 'member' },
  library: { id: 'library-1', name: 'Test Library', createdAt: '2030-01-01T00:00:00.000Z' },
};

export const ownerMe: MeResponse = {
  member: { id: 'owner-1', pseudonym: 'Hostess', role: 'owner' },
  library: readerMe.library,
};

/** An API client whose every call resolves to something harmless unless a test overrides it. */
export function fakeApi(me: MeResponse = readerMe) {
  return {
    me: vi.fn<ApiClient['me']>(async () => me),
    setColor: vi.fn<ApiClient['setColor']>(async (color) => ({
      ...me,
      member: { ...me.member, color },
    })),
    redeemInvitation: vi.fn<ApiClient['redeemInvitation']>(async () => me),
    redeemSignInLink: vi.fn<ApiClient['redeemSignInLink']>(async () => me),
    logout: vi.fn<ApiClient['logout']>(async () => undefined),
    listBooks: vi.fn<ApiClient['listBooks']>(async () => []),
    addBook: vi.fn<ApiClient['addBook']>(async () => {
      throw new Error('addBook was not expected');
    }),
    uploadThumbnail: vi.fn<ApiClient['uploadThumbnail']>(async () => undefined),
    createInvitation: vi.fn<ApiClient['createInvitation']>(async () => ({
      id: 'invitation-1',
      token: 'T'.repeat(43),
      expiresAt: '2030-01-08T00:00:00.000Z',
    })),
    listMembers: vi.fn<ApiClient['listMembers']>(async () => []),
    revokeMember: vi.fn<ApiClient['revokeMember']>(async () => undefined),
    createSignInLink: vi.fn<ApiClient['createSignInLink']>(async () => ({
      id: 'invitation-2',
      token: 'S'.repeat(43),
      expiresAt: '2030-01-02T00:00:00.000Z',
    })),
    exportLibrary: vi.fn<ApiClient['exportLibrary']>(async () => ({
      format: 'shared-marginalia-export' as const,
      version: 1 as const,
      exportedAt: '2030-01-01T00:00:00.000Z',
      library: readerMe.library,
      members: [],
      books: [],
    })),
    listAnnotations: vi.fn<ApiClient['listAnnotations']>(async () => []),
    createAnnotation: vi.fn<ApiClient['createAnnotation']>(async () => {
      throw new Error('createAnnotation was not expected');
    }),
    addComment: vi.fn<ApiClient['addComment']>(async () => {
      throw new Error('addComment was not expected');
    }),
    editComment: vi.fn<ApiClient['editComment']>(async () => {
      throw new Error('editComment was not expected');
    }),
    deleteComment: vi.fn<ApiClient['deleteComment']>(async () => {
      throw new Error('deleteComment was not expected');
    }),
  } satisfies ApiClient;
}
