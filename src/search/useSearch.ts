import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NoteThread } from '../annotations/threads';
import type { BookMatch, ReaderAdapter } from '../reader/ReaderAdapter';
import { normalizeQuery } from '../reader/textSearch';
import { searchNotes } from './noteSearch';

export const MAX_BOOK_MATCHES = 200;
const HIGHLIGHT_MS = 3000;

export interface BookSearchState {
  status: 'searching' | 'done' | 'stopped' | 'failed';
  matches: BookMatch[];
  /** Chapters searched so far, and in all. */
  done: number;
  total: number;
  unreadable: number;
  truncated: boolean;
}

const STARTING: BookSearchState = {
  status: 'searching',
  matches: [],
  done: 0,
  total: 0,
  unreadable: 0,
  truncated: false,
};

/** Searches the local copy and the loaded notes. The search term is never sent anywhere. */
export function useSearch(adapter: ReaderAdapter | null, threads: NoteThread[]) {
  const [query, setQuery] = useState<string | null>(null);
  const [book, setBook] = useState(STARTING);
  const runRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      runRef.current?.abort();
      clearTimeout(timerRef.current);
    },
    [adapter],
  );

  const run = useCallback(
    (input: string) => {
      const next = input.trim();
      if (!adapter || !normalizeQuery(next)) return;
      runRef.current?.abort();
      const controller = new AbortController();
      runRef.current = controller;
      const { signal } = controller;
      const update = (change: (state: BookSearchState) => BookSearchState) => {
        if (!signal.aborted) setBook(change);
      };
      setQuery(next);
      setBook(STARTING);
      adapter
        .searchText(next, {
          signal,
          limit: MAX_BOOK_MATCHES,
          onProgress: (progress) =>
            update((state) => ({
              ...state,
              matches: [...state.matches, ...progress.matches],
              done: progress.done,
              total: progress.total,
              unreadable: state.unreadable + (progress.unreadable ? 1 : 0),
              truncated: progress.truncated,
            })),
        })
        .then(
          () => update((state) => ({ ...state, status: 'done' })),
          () => update((state) => ({ ...state, status: 'failed' })),
        );
    },
    [adapter],
  );

  const stop = () => {
    runRef.current?.abort();
    setBook((state) => ({ ...state, status: 'stopped' }));
  };

  const close = () => {
    runRef.current?.abort();
    clearTimeout(timerRef.current);
    adapter?.setSearchHighlight(null);
    setQuery(null);
  };

  /** Scrolls to a passage found in the book and marks it for a moment. */
  const show = async (match: BookMatch) => {
    if (!adapter) return;
    clearTimeout(timerRef.current);
    adapter.setSearchHighlight(match.cfiRange);
    await adapter.scrollToCfi(match.cfiRange).catch(() => undefined);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => adapter.setSearchHighlight(null), HIGHLIGHT_MS);
  };

  const noteMatches = useMemo(
    () => (query === null ? [] : searchNotes(threads, normalizeQuery(query))),
    [threads, query],
  );

  return { query, book, noteMatches, run, stop, close, show };
}
