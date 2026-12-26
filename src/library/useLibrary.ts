import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LIMITS, plainText } from '../../shared/api';
import { ApiError } from '../api/client';
import type { NoteRepository } from '../annotations/noteRepository';
import { sha256Hex } from '../books/hash';
import type { ShelfBook } from '../domain/types';
import type { EpubMetadata } from '../reader/epubMetadata';
import { ReaderError } from '../reader/ReaderAdapter';
import type { LocalBookRepository, PreferencesRepository, ShelfRepository } from './repositories';
import type { ShareThumbnail } from './thumbnails';

export interface LibraryServices {
  shelf: ShelfRepository;
  localBooks: LocalBookRepository;
  preferences: PreferencesRepository;
  /** Rejects if the file is not an openable EPUB. */
  readMetadata: (epub: Blob) => Promise<EpubMetadata>;
  /** Gives the group a small cover picture for a book that has none yet. */
  shareThumbnail?: ShareThumbnail;
}

/** What the shelf knows (metadata) next to what this device holds (content). */
export interface ShelfEntry {
  book: ShelfBook;
  /** True when this device holds a copy of the file. */
  onDevice: boolean;
  noteCount: number;
}

export type AddResult =
  | { status: 'added' | 'existing' | 'restored'; book: ShelfBook }
  | { status: 'failed'; message: string };

export type ImportResult = { status: 'imported' } | { status: 'mismatch' };

export interface Library {
  entries: ShelfEntry[];
  loading: boolean;
  /** True when the shared shelf could not be reached and the last copy seen here is shown. */
  offline: boolean;
  /** Set when the shelf could not be read. */
  error: string | null;
  refresh: () => Promise<void>;
  /** Imports a file, adding a shelf entry if its hash is new, and storing it on this device. */
  addFromFile: (file: File) => Promise<AddResult>;
  /** Stores a copy for an existing entry, only if the file's hash is exactly the entry's. */
  importCopy: (book: ShelfBook, file: Blob) => Promise<ImportResult>;
  removeLocalCopy: (book: ShelfBook) => Promise<void>;
  /** Call with a verified local copy. Shares its cover if the server has none. */
  offerThumbnail: (book: ShelfBook, epub: Blob) => Promise<void>;
}

const fallbackTitle = (file: File) =>
  Array.from(plainText(file.name.replace(/\.epub$/i, '')))
    .slice(0, LIMITS.titleMax)
    .join('') || 'Untitled book';

const failureMessage = (cause: unknown, fallback: string) =>
  cause instanceof ReaderError || cause instanceof ApiError ? cause.message : fallback;

export function useLibrary(services: LibraryServices, notes: NoteRepository): Library {
  const { shelf, localBooks, readMetadata } = services;
  const [entries, setEntries] = useState<ShelfEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [listing, hashes, counts] = await Promise.all([
        shelf.list(),
        localBooks.listHashes(),
        notes.countsByBook(),
      ]);
      const held = new Set(hashes);
      if (!mounted.current) return;
      setEntries(
        listing.books.map((book) => ({
          book,
          onDevice: held.has(book.fileSha256),
          noteCount: (book.noteCount ?? 0) + (counts[book.fileSha256] ?? 0),
        })),
      );
      setOffline(listing.offline);
      setError(null);
    } catch (cause) {
      if (mounted.current) {
        setError(failureMessage(cause, 'Could not read the shelf stored in this browser.'));
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [shelf, localBooks, notes]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const offerThumbnail = useCallback(
    async (book: ShelfBook, epub: Blob) => {
      if (await services.shareThumbnail?.(book, epub)) await refresh();
    },
    [services, refresh],
  );

  const addFromFile = useCallback(
    async (file: File): Promise<AddResult> => {
      try {
        const fileSha256 = await sha256Hex(file);
        const existing = (await shelf.list()).books.find((b) => b.fileSha256 === fileSha256);
        let book = existing;
        let status: 'added' | 'existing' | 'restored' = 'existing';

        if (!book) {
          const metadata = await readMetadata(file);
          book = await shelf.add({
            title: metadata.title ?? fallbackTitle(file),
            ...(metadata.author ? { author: metadata.author } : {}),
            fileSha256,
          });
          status = 'added';
        }
        if (!(await localBooks.get(fileSha256))) {
          await localBooks.put({
            fileSha256,
            epubBlob: file,
            importedAt: new Date().toISOString(),
            title: book.title,
            ...(book.author ? { author: book.author } : {}),
          });
          if (status === 'existing') status = 'restored';
        }
        await refresh();
        void offerThumbnail(book, file);
        return { status, book };
      } catch (cause) {
        return { status: 'failed', message: failureMessage(cause, 'Could not add that file.') };
      }
    },
    [shelf, localBooks, readMetadata, refresh, offerThumbnail],
  );

  const importCopy = useCallback(
    async (book: ShelfBook, file: Blob): Promise<ImportResult> => {
      // Never trust the file name or the shelf's say-so: only an exact hash match is attached.
      if ((await sha256Hex(file)) !== book.fileSha256) return { status: 'mismatch' };
      await localBooks.put({
        fileSha256: book.fileSha256,
        epubBlob: file,
        importedAt: new Date().toISOString(),
        title: book.title,
        ...(book.author ? { author: book.author } : {}),
      });
      await refresh();
      void offerThumbnail(book, file);
      return { status: 'imported' };
    },
    [localBooks, refresh, offerThumbnail],
  );

  const removeLocalCopy = useCallback(
    async (book: ShelfBook) => {
      await localBooks.delete(book.fileSha256);
      await refresh();
    },
    [localBooks, refresh],
  );

  return useMemo(
    () => ({
      entries,
      loading,
      offline,
      error,
      refresh,
      addFromFile,
      importCopy,
      removeLocalCopy,
      offerThumbnail,
    }),
    [
      entries,
      loading,
      offline,
      error,
      refresh,
      addFromFile,
      importCopy,
      removeLocalCopy,
      offerThumbnail,
    ],
  );
}
