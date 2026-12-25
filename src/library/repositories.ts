import type { LocalBook, LocalPreferences, ShelfBook } from '../domain/types';
import { lazyMarginaliaDb } from '../storage/db';

/** What the shared shelf needs to create an entry; the server assigns the id and timestamp. */
export interface NewShelfBook {
  title: string;
  author?: string;
  fileSha256: string;
}

export interface ShelfListing {
  /** Oldest first. */
  books: ShelfBook[];
  /** True when the shared shelf could not be reached and these are the last copies seen here. */
  offline: boolean;
}

/** Shared shelf metadata. Independent of whether this device holds the file. */
export interface ShelfRepository {
  list(): Promise<ShelfListing>;
  /** Returns the existing entry if the shelf already has a book with this file hash. */
  add(book: NewShelfBook): Promise<ShelfBook>;
}

/** Device-local copy of the shared shelf, so previously seen books stay readable offline. */
export interface ShelfCache {
  read(): Promise<ShelfBook[]>;
  replaceAll(books: ShelfBook[]): Promise<void>;
  clear(): Promise<void>;
}

/** EPUB blobs held on this device, keyed by file hash. */
export interface LocalBookRepository {
  get(fileSha256: string): Promise<LocalBook | undefined>;
  /** Hashes of every book held on this device; does not read the blobs. */
  listHashes(): Promise<string[]>;
  put(book: LocalBook): Promise<void>;
  delete(fileSha256: string): Promise<void>;
}

/** Per-book reading position and typography; never synchronized. */
export interface PreferencesRepository {
  get(fileSha256: string): Promise<LocalPreferences | undefined>;
  put(preferences: LocalPreferences): Promise<void>;
}

export class IndexedDbShelfCache implements ShelfCache {
  private readonly db: ReturnType<typeof lazyMarginaliaDb>;

  constructor(databaseName?: string) {
    this.db = lazyMarginaliaDb(databaseName);
  }

  async read(): Promise<ShelfBook[]> {
    const books = await (await this.db()).getAll('shelf');
    return books.sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));
  }

  async replaceAll(books: ShelfBook[]): Promise<void> {
    const tx = (await this.db()).transaction('shelf', 'readwrite');
    await tx.store.clear();
    await Promise.all(books.map((book) => tx.store.put(book)));
    await tx.done;
  }

  async clear(): Promise<void> {
    await (await this.db()).clear('shelf');
  }
}

export class IndexedDbLocalBookRepository implements LocalBookRepository {
  private readonly db: ReturnType<typeof lazyMarginaliaDb>;

  constructor(databaseName?: string) {
    this.db = lazyMarginaliaDb(databaseName);
  }

  async get(fileSha256: string): Promise<LocalBook | undefined> {
    return (await this.db()).get('books', fileSha256);
  }

  async listHashes(): Promise<string[]> {
    return (await this.db()).getAllKeys('books');
  }

  async put(book: LocalBook): Promise<void> {
    await (await this.db()).put('books', book);
  }

  async delete(fileSha256: string): Promise<void> {
    await (await this.db()).delete('books', fileSha256);
  }
}

export class IndexedDbPreferencesRepository implements PreferencesRepository {
  private readonly db: ReturnType<typeof lazyMarginaliaDb>;

  constructor(databaseName?: string) {
    this.db = lazyMarginaliaDb(databaseName);
  }

  async get(fileSha256: string): Promise<LocalPreferences | undefined> {
    return (await this.db()).get('preferences', fileSha256);
  }

  async put(preferences: LocalPreferences): Promise<void> {
    await (await this.db()).put('preferences', preferences);
  }
}
