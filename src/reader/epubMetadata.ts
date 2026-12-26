import { Book } from 'epubjs';
import { plainText } from '../../shared/api';
import { ReaderError } from './ReaderAdapter';

export interface EpubMetadata {
  title?: string;
  author?: string;
}

const READ_TIMEOUT_MS = 15_000;
const MAX_FIELD_LENGTH = 200;

const clean = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = Array.from(plainText(value)).slice(0, MAX_FIELD_LENGTH).join('');
  return text || undefined;
};

/** Opens the file just long enough to read something from it. */
async function withBook<T>(epub: Blob, read: (book: Book) => Promise<T>): Promise<T> {
  const book = new Book();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out reading EPUB')), READ_TIMEOUT_MS);
    });
    return await Promise.race([
      (async () => {
        await book.open(await epub.arrayBuffer(), 'binary');
        // Destroying a book while EPUB.js still has work in flight makes that work throw.
        await book.opened;
        return read(book);
      })(),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
    try {
      book.destroy();
    } catch {
      // nothing useful to do if EPUB.js cannot tear down a half-opened book
    }
  }
}

/**
 * Reads the title and author from the package file. Rejects with `ReaderError('corrupt')` if the
 * bytes are not an openable EPUB. The values are untrusted text.
 */
export async function readEpubMetadata(epub: Blob): Promise<EpubMetadata> {
  try {
    const metadata = await withBook(epub, (book) => book.loaded.metadata);
    const title = clean(metadata.title);
    const author = clean(metadata.creator);
    return { ...(title ? { title } : {}), ...(author ? { author } : {}) };
  } catch (cause) {
    throw new ReaderError(
      'corrupt',
      'This file could not be opened as an EPUB. It may be damaged or not an EPUB.',
      { cause },
    );
  }
}

/** The picture the book itself declares as its cover, as stored in the file. */
export const readEpubCover = (epub: Blob): Promise<Blob | null> =>
  withBook(epub, async (book) => {
    const path = await book.loaded.cover;
    return (path ? await book.archive.getBlob(path) : null) ?? null;
  });
