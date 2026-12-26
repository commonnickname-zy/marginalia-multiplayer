import { useCallback, useEffect, useRef } from 'react';
import type { ReaderLocation } from '../reader/ReaderAdapter';
import type { PreferencesRepository } from './repositories';

const SAVE_DELAY_MS = 400;

/**
 * Saves the reading position in one book, shortly after it stops changing and once more when the
 * reader closes. Write failures are ignored: this state is a convenience.
 */
export function usePersistedReading(
  repository: PreferencesRepository,
  fileSha256: string,
  location: ReaderLocation | null,
  initialCfi: string | undefined,
): void {
  const latest = useRef(initialCfi);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!dirty.current) return;
    dirty.current = false;
    const cfi = latest.current;
    void repository
      .put({ fileSha256, ...(cfi ? { lastLocationCfi: cfi } : {}) })
      .catch(() => undefined);
  }, [repository, fileSha256]);

  const cfi = location?.cfi;
  useEffect(() => {
    latest.current = cfi ?? latest.current;
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  }, [cfi, flush]);

  useEffect(() => flush, [flush]);
}
