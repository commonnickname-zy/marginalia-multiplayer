// @vitest-environment node
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import type { ShelfBook } from '../src/domain/types';
import { ApiShelfRepository } from '../src/library/apiShelf';
import { IndexedDbShelfCache } from '../src/library/repositories';
import { fakeApi } from './fakeReader';

let counter = 0;
const freshCache = () => new IndexedDbShelfCache(`api-shelf-test-${++counter}`);

const book = (id: string, fileSha256: string): ShelfBook & { noteCount: number } => ({
  id,
  title: `Book ${id}`,
  fileSha256,
  addedAt: `2024-01-0${id}T00:00:00.000Z`,
  noteCount: 0,
});

describe('ApiShelfRepository', () => {
  it('lists from the server and refreshes the local cache', async () => {
    const api = fakeApi();
    api.listBooks.mockResolvedValue([book('1', 'h1'), book('2', 'h2')]);
    const cache = freshCache();
    const shelf = new ApiShelfRepository(api, cache);

    expect(await shelf.list()).toEqual({
      books: [book('1', 'h1'), book('2', 'h2')],
      offline: false,
    });
    expect((await cache.read()).map((b) => b.id)).toEqual(['1', '2']);

    api.listBooks.mockResolvedValue([book('2', 'h2')]);
    await shelf.list();
    expect((await cache.read()).map((b) => b.id)).toEqual(['2']);
  });

  it('falls back to the cached shelf when the server cannot be reached', async () => {
    const api = fakeApi();
    const cache = freshCache();
    await cache.replaceAll([book('1', 'h1')]);
    api.listBooks.mockRejectedValue(new ApiError(0, 'network', 'offline'));

    expect(await new ApiShelfRepository(api, cache).list()).toEqual({
      books: [book('1', 'h1')],
      offline: true,
    });
  });

  it('also falls back when the server itself is failing', async () => {
    const api = fakeApi();
    const cache = freshCache();
    await cache.replaceAll([book('1', 'h1')]);
    api.listBooks.mockRejectedValue(new ApiError(503, 'internal', 'down'));
    expect((await new ApiShelfRepository(api, cache).list()).offline).toBe(true);
  });

  it('wipes the cache and rejects when the session is gone', async () => {
    const api = fakeApi();
    const cache = freshCache();
    await cache.replaceAll([book('1', 'h1')]);
    api.listBooks.mockRejectedValue(new ApiError(401, 'unauthenticated', 'no'));

    await expect(new ApiShelfRepository(api, cache).list()).rejects.toMatchObject({ status: 401 });
    expect(await cache.read()).toEqual([]);
  });

  it('does not serve cached data for other refusals', async () => {
    const api = fakeApi();
    const cache = freshCache();
    await cache.replaceAll([book('1', 'h1')]);
    api.listBooks.mockRejectedValue(new ApiError(403, 'forbidden', 'no'));
    await expect(new ApiShelfRepository(api, cache).list()).rejects.toBeInstanceOf(ApiError);
  });

  it('adds metadata only, returns the server entry and caches it', async () => {
    const api = fakeApi();
    const stored = book('1', 'h1');
    api.addBook.mockResolvedValue({ book: stored, created: true });
    const cache = freshCache();

    const result = await new ApiShelfRepository(api, cache).add({
      title: 'Book 1',
      author: 'A. Writer',
      fileSha256: 'h1',
    });

    expect(result).toEqual(stored);
    expect(api.addBook).toHaveBeenCalledExactlyOnceWith({
      title: 'Book 1',
      author: 'A. Writer',
      fileSha256: 'h1',
    });
    expect(await cache.read()).toEqual([stored]);
  });

  it('propagates add failures (nothing is faked locally)', async () => {
    const api = fakeApi();
    api.addBook.mockRejectedValue(new ApiError(0, 'network', 'offline'));
    const cache = freshCache();
    await expect(
      new ApiShelfRepository(api, cache).add({ title: 'T', fileSha256: 'h' }),
    ).rejects.toMatchObject({ code: 'network' });
    expect(await cache.read()).toEqual([]);
  });

  it('still succeeds when only the cache write fails', async () => {
    const api = fakeApi();
    api.addBook.mockResolvedValue({ book: book('1', 'h1'), created: true });
    const cache = freshCache();
    vi.spyOn(cache, 'read').mockRejectedValue(new Error('quota'));
    await expect(
      new ApiShelfRepository(api, cache).add({ title: 'T', fileSha256: 'h1' }),
    ).resolves.toMatchObject({ id: '1' });
  });
});
