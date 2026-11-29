import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  ReaderError,
  type ReaderAdapter,
  type ReaderLocation,
  type ReaderPreferences,
  type ReaderSelection,
  type TocEntry,
} from './ReaderAdapter';

export type ReaderStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface UseReader {
  containerRef: RefObject<HTMLDivElement | null>;
  /** The adapter for the current book; null until a book is being opened. */
  adapter: ReaderAdapter | null;
  status: ReaderStatus;
  error: string | null;
  /** Set when jumping to a chapter failed; cleared by the next successful jump. */
  navigationError: string | null;
  toc: TocEntry[];
  location: ReaderLocation | null;
  selection: ReaderSelection | null;
  goToHref: (href: string) => void;
}

/** Opens `blob` in a reader rendered into `containerRef`; closes it on change or unmount. */
export function useReader(
  blob: Blob | null,
  preferences: ReaderPreferences,
  createReader: () => ReaderAdapter,
  startCfi?: string,
): UseReader {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const readerRef = useRef<ReaderAdapter | null>(null);
  const preferencesRef = useRef(preferences);
  const startCfiRef = useRef(startCfi);
  const [adapter, setAdapter] = useState<ReaderAdapter | null>(null);
  const [status, setStatus] = useState<ReaderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const [toc, setToc] = useState<TocEntry[]>([]);
  const [location, setLocation] = useState<ReaderLocation | null>(null);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);

  useEffect(() => {
    preferencesRef.current = preferences;
    readerRef.current?.setPreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    setToc([]);
    setLocation(null);
    setSelection(null);
    setError(null);
    setNavigationError(null);
    const container = containerRef.current;
    if (!blob || !container) {
      setStatus('idle');
      return;
    }

    const reader = createReader();
    readerRef.current = reader;
    setAdapter(reader);
    let cancelled = false;
    const unsubscribe = [reader.onSelection(setSelection), reader.onLocationChange(setLocation)];
    setStatus('loading');
    reader.setPreferences(preferencesRef.current);

    reader
      .open(blob, container, startCfiRef.current ? { startCfi: startCfiRef.current } : {})
      .then(async () => {
        if (cancelled) return;
        setToc(await reader.getToc());
        if (!cancelled) setStatus('ready');
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(
          cause instanceof ReaderError ? cause.message : 'Something went wrong opening this book.',
        );
        setStatus('error');
      });

    return () => {
      cancelled = true;
      unsubscribe.forEach((off) => off());
      reader.close();
      readerRef.current = null;
      setAdapter(null);
    };
  }, [blob, createReader]);

  const goToHref = useCallback((href: string) => {
    readerRef.current
      ?.goToHref(href)
      .then(() => setNavigationError(null))
      .catch(() => setNavigationError('Could not jump to that chapter.'));
  }, []);

  return {
    containerRef,
    adapter,
    status,
    error,
    navigationError,
    toc,
    location,
    selection,
    goToHref,
  };
}
