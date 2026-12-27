import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { LocalBook, LocalPreferences, ShelfBook } from '../domain/types';

interface MarginaliaDb extends DBSchema {
  /** Shelf metadata: what is known about a book, whether or not this device holds the file. */
  shelf: {
    key: string;
    value: ShelfBook;
    indexes: { 'by-sha': string };
  };
  /** Content held on this device, keyed by file hash. Never leaves the browser. */
  books: {
    key: string;
    value: LocalBook;
  };
  preferences: {
    key: string;
    value: LocalPreferences;
  };
}

export type MarginaliaDatabase = IDBPDatabase<MarginaliaDb>;

// The app's first name. Under a new one, browsers would lose the books and positions they hold.
const DB_NAME = 'shared-marginalia';
const DB_VERSION = 2;

/** Opens the device-local database, creating stores on first use. Add new stores per version. */
export function openMarginaliaDb(name = DB_NAME): Promise<MarginaliaDatabase> {
  return openDB<MarginaliaDb>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      // Version 1 was a store `notes`, for private notes. The app no longer has those, but a browser
      // that kept some still holds them there: they are its owner's writing, and nowhere else.
      if (oldVersion < 2) {
        const shelf = db.createObjectStore('shelf', { keyPath: 'id' });
        shelf.createIndex('by-sha', 'fileSha256', { unique: true });
        db.createObjectStore('books', { keyPath: 'fileSha256' });
        db.createObjectStore('preferences', { keyPath: 'fileSha256' });
      }
    },
  });
}

/** Opens the database on first use and shares the connection afterwards. */
export function lazyMarginaliaDb(name?: string): () => Promise<MarginaliaDatabase> {
  let db: Promise<MarginaliaDatabase> | null = null;
  return () => (db ??= openMarginaliaDb(name));
}
