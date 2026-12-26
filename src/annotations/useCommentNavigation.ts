import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { spineStepOf } from '../reader/cfiSection';
import type { ReaderAdapter, ScrollMetrics } from '../reader/ReaderAdapter';
import { inDocumentOrder, indexFromPosition, stepIndex, type Direction } from './commentOrder';
import type { NoteThread } from './threads';

const EMPHASIS_MS = 2000;
const TEXT_ENTRY = 'textarea, input:not([type]), input[type="text"], [contenteditable]';

export interface OpenRequest {
  threadId: string;
  /** Distinguishes repeated requests for the same thread. */
  nonce: number;
}

function onSurface(adapter: ReaderAdapter, thread: NoteThread, metrics: ScrollMetrics): boolean {
  const [measurement] = adapter.measureAnchors([{ id: thread.id, cfiRange: thread.cfiRange }]);
  return (
    measurement?.status === 'placed' &&
    measurement.rect.bottom > metrics.viewportTop &&
    measurement.rect.top < metrics.viewportTop + metrics.viewportHeight
  );
}

/** Which notes lie above the reading surface, including those in chapters that are not rendered. */
function behindSurface(adapter: ReaderAdapter, threads: readonly NoteThread[]): boolean[] {
  const metrics = adapter.getScrollMetrics();
  if (!metrics) return threads.map(() => false);
  const topChapter = [...metrics.sections]
    .reverse()
    .find((section) => section.top <= metrics.scrollTop + 1)?.index;
  const measurements = adapter.measureAnchors(
    threads.map(({ id, cfiRange }) => ({ id, cfiRange })),
  );
  return threads.map((thread, i) => {
    const measurement = measurements[i];
    if (measurement?.status === 'placed') return measurement.rect.bottom <= metrics.viewportTop;
    const step = spineStepOf(thread.cfiRange);
    return step !== null && topChapter !== undefined && step / 2 - 1 < topChapter;
  });
}

/**
 * Previous/next through every note in document order, stopping at the first and the last. While the last visited
 * note is still on screen (or nothing has scrolled since the jump) stepping continues from it,
 * otherwise from the reading position. Alt+Shift+N and Alt+Shift+P do the same.
 */
export function useCommentNavigation(
  adapter: ReaderAdapter | null,
  ready: boolean,
  threads: NoteThread[],
) {
  const ordered = useMemo(() => inDocumentOrder(threads), [threads]);
  const orderedRef = useRef(ordered);
  orderedRef.current = ordered;

  const [cursorId, setCursorId] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [hasPrevious, setHasPrevious] = useState(false);
  const [hasNext, setHasNext] = useState(false);
  const [emphasisId, setEmphasisId] = useState<string | null>(null);
  const [openRequest, setOpenRequest] = useState<OpenRequest | null>(null);
  const cursorRef = useRef<string | null>(null);
  const restingRef = useRef<number | null>(null);
  const jumpingRef = useRef(false);
  const queuedRef = useRef<string | null>(null);
  const openAfterRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const holdsCursor = useCallback((): boolean => {
    const thread = orderedRef.current.find((t) => t.id === cursorRef.current);
    if (!adapter || !thread) return false;
    if (jumpingRef.current) return true;
    const metrics = adapter.getScrollMetrics();
    if (!metrics) return false;
    const unmoved =
      restingRef.current !== null && Math.abs(metrics.scrollTop - restingRef.current) <= 2;
    return unmoved || onSurface(adapter, thread, metrics);
  }, [adapter]);

  /** The notes that previous and next would go to from here. */
  const targets = useCallback((): Record<Direction, NoteThread | null> => {
    const list = orderedRef.current;
    if (!adapter || list.length === 0) return { [-1]: null, 1: null };
    const at = list.findIndex((t) => t.id === cursorRef.current);
    const behind = at >= 0 && holdsCursor() ? null : behindSurface(adapter, list);
    const target = (direction: Direction) => {
      const index = behind
        ? indexFromPosition(behind, direction)
        : stepIndex(at, direction, list.length);
      return index === null ? null : (list[index] ?? null);
    };
    return { [-1]: target(-1), 1: target(1) };
  }, [adapter, holdsCursor]);

  const refresh = useCallback(() => {
    const { [-1]: previous, 1: next } = targets();
    setShown(holdsCursor());
    setHasPrevious(previous !== null);
    setHasNext(next !== null);
  }, [holdsCursor, targets]);

  // Notes come and go too, which moves the first and the last.
  useEffect(() => {
    if (!adapter || !ready) return;
    refresh();
    return adapter.onLayoutChange(refresh);
  }, [adapter, ready, refresh, ordered]);

  const requestOpen = useCallback(
    (threadId: string) => setOpenRequest((last) => ({ threadId, nonce: (last?.nonce ?? 0) + 1 })),
    [],
  );

  const jump = useCallback(
    async (thread: NoteThread) => {
      if (!adapter) return;
      cursorRef.current = thread.id;
      setCursorId(thread.id);
      // One scroll at a time: concurrent ones would fight over the position.
      if (jumpingRef.current) {
        queuedRef.current = thread.cfiRange;
        refresh();
        return;
      }
      jumpingRef.current = true;
      refresh();
      let target: string | null = thread.cfiRange;
      while (target !== null) {
        queuedRef.current = null;
        // A passage that no longer resolves is still counted; the next step moves past it.
        await adapter.scrollToCfi(target).catch(() => undefined);
        target = queuedRef.current;
      }
      jumpingRef.current = false;
      restingRef.current = adapter.getScrollMetrics()?.scrollTop ?? null;
      clearTimeout(timerRef.current);
      setEmphasisId(cursorRef.current);
      timerRef.current = setTimeout(() => setEmphasisId(null), EMPHASIS_MS);
      if (openAfterRef.current && openAfterRef.current === cursorRef.current) {
        requestOpen(openAfterRef.current);
      }
      openAfterRef.current = null;
    },
    [adapter, requestOpen, refresh],
  );

  const step = useCallback(
    (direction: Direction) => {
      if (!ready) return;
      const thread = targets()[direction];
      if (!thread) return;
      openAfterRef.current = null;
      void jump(thread);
    },
    [ready, targets, jump],
  );

  useEffect(() => {
    if (!adapter) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
      const direction = event.code === 'KeyN' ? 1 : event.code === 'KeyP' ? -1 : null;
      if (direction === null) return;
      // The target may be inside a chapter frame, so no instanceof checks.
      if ((event.target as Element | null)?.closest?.(TEXT_ENTRY)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      step(direction);
    };
    window.addEventListener('keydown', onKeyDown);
    const unsubscribe = adapter.onKeyDown(onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
    };
  }, [adapter, step]);

  const index = ordered.findIndex((t) => t.id === cursorId);
  const position = shown && index >= 0 ? index + 1 : null;

  return {
    count: ordered.length,
    /** 1-based place of the current note, or null when the reader has moved away from it. */
    position,
    hasPrevious,
    hasNext,
    emphasisId,
    openRequest,
    previous: () => step(-1),
    next: () => step(1),
    /** Jumps to one note and then opens its thread. */
    show: (threadId: string) => {
      const thread = orderedRef.current.find((t) => t.id === threadId);
      if (!thread) return;
      openAfterRef.current = threadId;
      void jump(thread);
    },
  };
}
