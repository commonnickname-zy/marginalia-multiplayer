import { isApiError, type ApiClient } from '../api/client';
import type { ShelfBook } from '../domain/types';
import type { NewShelfBook, ShelfCache, ShelfListing, ShelfRepository } from './repositories';

/** Failures that mean "the server is not available", as opposed to "the server said no". */
export const unavailable = (cause: unknown) =>
  isApiError(cause) && (cause.code === 'network' || cause.status >= 500);

/**
 * The shared shelf, read through the API. Every successful read refreshes a local cache, and the
 * cache is what the shelf shows when the server cannot be reached, so reading never needs a
 * connection. Only metadata is ever sent; EPUB bytes never leave the device.
 */
export class ApiShelfRepository implements ShelfRepository {
  constructor(
    private readonly api: ApiClient,
    private readonly cache: ShelfCache,
  ) {}

  async list(): Promise<ShelfListing> {
    try {
      const books = await this.api.listBooks();
      await this.cache.replaceAll(books).catch(() => undefined);
      return { books, offline: false };
    } catch (cause) {
      if (unavailable(cause)) return { books: await this.cache.read(), offline: true };
      // Signed out (or revoked): never leave a stale copy of the shared shelf on this device.
      if (isApiError(cause, 'unauthenticated')) await this.cache.clear().catch(() => undefined);
      throw cause;
    }
  }

  async add(book: NewShelfBook): Promise<ShelfBook> {
    const { book: stored } = await this.api.addBook({
      title: book.title,
      ...(book.author ? { author: book.author } : {}),
      fileSha256: book.fileSha256,
    });
    try {
      const cached = await this.cache.read();
      if (!cached.some((b) => b.id === stored.id)) {
        await this.cache.replaceAll([...cached, stored]);
      }
    } catch {
      // The cache is a convenience; the shared shelf already has the book.
    }
    return stored;
  }
}
