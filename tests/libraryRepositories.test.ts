// @vitest-environment node
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { IndexedDbNoteRepository } from '../src/annotations/noteRepository';
import type { LocalNote, ShelfBook } from '../src/domain/types';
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

const note = (id: string, fileSha256: string): LocalNote => ({
  id,
  fileSha256,
  cfiRange: 'epubcfi(/6/2!/4/2,/1:0,/1:5)',
  quote: 'quote',
  pseudonym: 'You',
  body: 'body',
  createdAt: '2024-01-01T00:00:00.000Z',
  replies: [],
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
  it('keeps settings per book', async () => {
    const repo = new IndexedDbPreferencesRepository(freshName());
    await repo.put({ fileSha256: 'h1', fontSizePx: 20, textWidthPx: 600, lastLocationCfi: 'c1' });
    await repo.put({ fileSha256: 'h2', fontSizePx: 24, textWidthPx: 500 });
    await repo.put({ fileSha256: 'h1', fontSizePx: 22, textWidthPx: 600, lastLocationCfi: 'c2' });

    expect(await repo.get('h1')).toMatchObject({ fontSizePx: 22, lastLocationCfi: 'c2' });
    expect(await repo.get('h2')).toMatchObject({ fontSizePx: 24 });
    expect(await repo.get('h3')).toBeUndefined();
  });
});

describe('note counts', () => {
  it('counts notes per file hash and omits books without notes', async () => {
    const repo = new IndexedDbNoteRepository(freshName());
    await repo.add(note('1', 'h1'));
    await repo.add(note('2', 'h1'));
    await repo.add(note('3', 'h2'));
    expect(await repo.countsByBook()).toEqual({ h1: 2, h2: 1 });
  });
});

describe('database migration', () => {
  it('keeps Stage 2 notes when upgrading from version 1', async () => {
    const name = freshName();
    const v1 = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('notes', { keyPath: 'id' }).createIndex('by-book', 'fileSha256');
      },
    });
    await v1.add('notes', note('old', 'h1'));
    v1.close();

    const upgraded = await openMarginaliaDb(name);
    expect([...upgraded.objectStoreNames].sort()).toEqual([
      'books',
      'notes',
      'preferences',
      'shelf',
    ]);
    expect((await upgraded.get('notes', 'old'))?.fileSha256).toBe('h1');
    upgraded.close();
  });
});
