import type { LocalBook, LocalPreferences, ShelfBook } from '../domain/types';
import { lazyMarginaliaDb } from '../storage/db';

/** Shelf metadata. Independent of whether this device holds the file. */
export interface ShelfRepository {
  /** Oldest first. */
  list(): Promise<ShelfBook[]>;
  /** Rejects if an entry with the same file hash already exists. */
  add(book: ShelfBook): Promise<void>;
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

export class IndexedDbShelfRepository implements ShelfRepository {
  private readonly db: ReturnType<typeof lazyMarginaliaDb>;

  constructor(databaseName?: string) {
    this.db = lazyMarginaliaDb(databaseName);
  }

  async list(): Promise<ShelfBook[]> {
    const books = await (await this.db()).getAll('shelf');
    return books.sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id));
  }

  async add(book: ShelfBook): Promise<void> {
    await (await this.db()).add('shelf', book);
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
