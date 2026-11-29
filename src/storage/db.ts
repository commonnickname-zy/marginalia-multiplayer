import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { LocalNote } from '../domain/types';

interface MarginaliaDb extends DBSchema {
  notes: {
    key: string;
    value: LocalNote;
    indexes: { 'by-book': string };
  };
}

export type MarginaliaDatabase = IDBPDatabase<MarginaliaDb>;

const DB_NAME = 'shared-marginalia';
const DB_VERSION = 1;

/** Opens the device-local database, creating stores on first use. Add new stores per version. */
export function openMarginaliaDb(name = DB_NAME): Promise<MarginaliaDatabase> {
  return openDB<MarginaliaDb>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const notes = db.createObjectStore('notes', { keyPath: 'id' });
        notes.createIndex('by-book', 'fileSha256');
      }
    },
  });
}
