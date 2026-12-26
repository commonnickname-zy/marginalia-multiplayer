// @vitest-environment node
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import type { ShelfBook } from '../src/domain/types';
import {
  IndexedDbLocalBookRepository,
  IndexedDbPreferencesRepository,
  IndexedDbShelfCache,
} from '../src/library/repositories';
import { openMarginaliaDb } from '../src/storage/db';

let counter = 0;
const freshName = () => `library-test-db-${++counter}`;

const shelfBook = (id: string, fileSha256: string, addedAt: string): ShelfBook => ({
  id,
  title: `Book ${id}`,
  fileSha256,
  addedAt,
});

describe('IndexedDbShelfCache', () => {
  it('reads books oldest first and persists across instances', async () => {
    const name = freshName();
    await new IndexedDbShelfCache(name).replaceAll([
      shelfBook('b', 'h2', '2024-01-02T00:00:00.000Z'),
      shelfBook('a', 'h1', '2024-01-01T00:00:00.000Z'),
    ]);

    const again = new IndexedDbShelfCache(name);
    expect((await again.read()).map((b) => b.id)).toEqual(['a', 'b']);
  });

  it('replaces the whole cached shelf, dropping books the server no longer lists', async () => {
    const cache = new IndexedDbShelfCache(freshName());
    await cache.replaceAll([shelfBook('a', 'h1', '2024-01-01T00:00:00.000Z')]);
    await cache.replaceAll([shelfBook('b', 'h2', '2024-01-02T00:00:00.000Z')]);
    expect((await cache.read()).map((b) => b.id)).toEqual(['b']);
  });

  it('clears the cache', async () => {
    const cache = new IndexedDbShelfCache(freshName());
    await cache.replaceAll([shelfBook('a', 'h1', '2024-01-01T00:00:00.000Z')]);
    await cache.clear();
    expect(await cache.read()).toEqual([]);
  });
});

describe('IndexedDbLocalBookRepository', () => {
  it('stores, lists, reads and deletes books by hash', async () => {
    const repo = new IndexedDbLocalBookRepository(freshName());
    const epubBlob = new Blob(['epub bytes']);
    await repo.put({ fileSha256: 'h1', epubBlob, importedAt: '2024-01-01T00:00:00.000Z' });
    await repo.put({ fileSha256: 'h2', epubBlob, importedAt: '2024-01-01T00:00:00.000Z' });

    expect((await repo.listHashes()).sort()).toEqual(['h1', 'h2']);
    expect((await repo.get('h1'))?.fileSha256).toBe('h1');
    await repo.delete('h1');
    expect(await repo.get('h1')).toBeUndefined();
    expect(await repo.listHashes()).toEqual(['h2']);
  });
});

describe('IndexedDbPreferencesRepository', () => {
  it('keeps the position per book', async () => {
    const repo = new IndexedDbPreferencesRepository(freshName());
    await repo.put({ fileSha256: 'h1', lastLocationCfi: 'c1' });
    await repo.put({ fileSha256: 'h2', lastLocationCfi: 'other' });
    await repo.put({ fileSha256: 'h1', lastLocationCfi: 'c2' });

    expect(await repo.get('h1')).toMatchObject({ lastLocationCfi: 'c2' });
    expect(await repo.get('h2')).toMatchObject({ lastLocationCfi: 'other' });
    expect(await repo.get('h3')).toBeUndefined();
  });
});

describe('database migration', () => {
  it('adds the library stores to a version 1 database, leaving its private notes alone', async () => {
    const name = freshName();
    const v1 = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('notes', { keyPath: 'id' }).createIndex('by-book', 'fileSha256');
      },
    });
    await v1.add('notes', { id: 'old', fileSha256: 'h1', body: 'mine' });
    v1.close();

    (await openMarginaliaDb(name)).close();
    // Read back without the app's schema, which no longer knows the store.
    const plain = await openDB(name);
    expect([...plain.objectStoreNames].sort()).toEqual(['books', 'notes', 'preferences', 'shelf']);
    expect(await plain.get('notes', 'old')).toMatchObject({ body: 'mine' });
    plain.close();
  });

  it('keeps no store for private notes in a new browser', async () => {
    const db = await openMarginaliaDb(freshName());
    expect([...db.objectStoreNames].sort()).toEqual(['books', 'preferences', 'shelf']);
    db.close();
  });
});
