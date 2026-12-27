import { useCallback, useEffect, useRef, useState } from 'react';
import { LIMITS, type AnnotationDto, type CommentDto } from '../../shared/api';
import { isApiError, type ApiClient } from '../api/client';
import { describeError } from '../errors';
import type { NoteImage } from '../domain/types';
import type { ReaderSelection } from '../reader/ReaderAdapter';
import { imagesForServer, newImagesForServer } from './images';
import { passageForServer } from './passage';

export type SharedNotesApi = Pick<
  ApiClient,
  'listAnnotations' | 'createAnnotation' | 'addComment' | 'editComment' | 'deleteComment'
>;

export type SharedStatus = 'loading' | 'ready' | 'offline' | 'error';

export interface UseSharedNotes {
  /** The group's threads for this book, as last read from the server. Never stored on this device. */
  annotations: AnnotationDto[];
  status: SharedStatus;
  /** Why the last refresh failed, when `status` is `error`. */
  error: string | null;
  /** False while the server cannot be reached: shared notes are then read-only. */
  writable: boolean;
  refresh: () => Promise<void>;
  /** Resolves to the new thread's id. Rejects (keeping the writer's draft) if it was not saved. */
  addNote: (selection: ReaderSelection, body: string, images?: NoteImage[]) => Promise<string>;
  addReply: (annotationId: string, body: string, images?: NoteImage[]) => Promise<void>;
  /** `images` are all the pictures the comment should have now. */
  editComment: (
    commentId: string,
    version: number,
    body: string,
    images?: NoteImage[],
  ) => Promise<void>;
  removeComment: (commentId: string) => Promise<void>;
}

/** Trims and checks note text; throws a message fit to show the writer. */
function cleanBody(body: string, images: readonly NoteImage[]): string {
  const trimmed = body.trim();
  if (!trimmed && images.length === 0) throw new Error('Write something first.');
  if (trimmed.length > LIMITS.noteBodyMax) {
    throw new Error(`Keep it under ${LIMITS.noteBodyMax} characters.`);
  }
  return trimmed;
}

/** Events that fire together (focus and visibility) share one refresh. */
const EVENT_REFRESH_GAP_MS = 1000;
/** While the server is out of reach, posting is off: ask again this often, for whoever is waiting. */
const OFFLINE_RETRY_MS = 10_000;

const replaceComment = (annotations: AnnotationDto[], comment: CommentDto): AnnotationDto[] =>
  annotations.map((annotation) =>
    annotation.comments.some((c) => c.id === comment.id)
      ? {
          ...annotation,
          comments: annotation.comments.map((c) => (c.id === comment.id ? comment : c)),
        }
      : annotation,
  );

/**
 * The group's shared notes for one book. Always read fresh from the server (on open, when the
 * window regains focus, and after every write), never cached on the device: when the server
 * cannot be reached the notes already on screen stay visible but become read-only, until it can.
 */
export function useSharedNotes(api: SharedNotesApi, bookId: string): UseSharedNotes {
  const [annotations, setAnnotations] = useState<AnnotationDto[]>([]);
  const [status, setStatus] = useState<SharedStatus>('loading');
  const [error, setError] = useState<string | null>(null);

  const alive = useRef(true);
  /** Identifies the newest refresh; older answers are dropped. */
  const latest = useRef(0);
  /** Counts completed writes; a read that started before a write may not include it. */
  const writes = useRef(0);
  const lastEventRefresh = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    const writesAtStart = writes.current;
    try {
      const list = await api.listAnnotations(bookId);
      if (!alive.current || mine !== latest.current || writesAtStart !== writes.current) return;
      setAnnotations(list);
      setStatus('ready');
      setError(null);
    } catch (cause) {
      if (!alive.current || mine !== latest.current) return;
      if (isApiError(cause, 'network')) {
        setStatus('offline');
        setError(null);
      } else {
        setStatus('error');
        setError(describeError(cause, 'The notes could not be loaded. Try again.'));
      }
    }
  }, [api, bookId]);

  useEffect(() => {
    setAnnotations([]);
    setStatus('loading');
    setError(null);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onEvent = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastEventRefresh.current < EVENT_REFRESH_GAP_MS) return;
      lastEventRefresh.current = now;
      void refresh();
    };
    window.addEventListener('focus', onEvent);
    document.addEventListener('visibilitychange', onEvent);
    return () => {
      window.removeEventListener('focus', onEvent);
      document.removeEventListener('visibilitychange', onEvent);
    };
  }, [refresh]);

  useEffect(() => {
    if (status !== 'offline') return;
    const timer = setInterval(() => void refresh(), OFFLINE_RETRY_MS);
    return () => clearInterval(timer);
  }, [status, refresh]);

  /** Runs a write; a lost connection flips to read-only, any success refreshes the thread list. */
  const write = useCallback(
    async <T>(action: () => Promise<T>, apply: (result: T) => void): Promise<T> => {
      try {
        const result = await action();
        writes.current += 1;
        if (alive.current) {
          apply(result);
          setStatus('ready');
          setError(null);
        }
        void refresh();
        return result;
      } catch (cause) {
        if (alive.current && isApiError(cause, 'network')) setStatus('offline');
        // Someone else changed or removed the thread first: show what it says now.
        if (isApiError(cause, 'conflict') || isApiError(cause, 'not_found')) void refresh();
        throw cause;
      }
    },
    [refresh],
  );

  const addNote = useCallback(
    async (selection: ReaderSelection, text: string, images: NoteImage[] = []) => {
      const body = cleanBody(text, images);
      const pictures = await newImagesForServer(images);
      const id = crypto.randomUUID();
      await write(
        () =>
          api.createAnnotation(bookId, {
            id,
            commentId: crypto.randomUUID(),
            ...passageForServer(selection),
            body,
            ...pictures,
          }),
        ({ annotation }) =>
          setAnnotations((current) => [
            ...current.filter((a) => a.id !== annotation.id),
            annotation,
          ]),
      );
      return id;
    },
    [api, bookId, write],
  );

  const addReply = useCallback(
    async (annotationId: string, text: string, images: NoteImage[] = []) => {
      const body = cleanBody(text, images);
      const pictures = await newImagesForServer(images);
      await write(
        () => api.addComment(annotationId, { id: crypto.randomUUID(), body, ...pictures }),
        ({ comment }) =>
          setAnnotations((current) =>
            current.map((annotation) =>
              annotation.id === annotationId &&
              !annotation.comments.some((c) => c.id === comment.id)
                ? { ...annotation, comments: [...annotation.comments, comment] }
                : annotation,
            ),
          ),
      );
    },
    [api, write],
  );

  const editComment = useCallback(
    async (commentId: string, version: number, text: string, images: NoteImage[] = []) => {
      const body = cleanBody(text, images);
      const pictures = await imagesForServer(images);
      await write(
        () => api.editComment(commentId, { body, version, images: pictures }),
        ({ comment }) => setAnnotations((current) => replaceComment(current, comment)),
      );
    },
    [api, write],
  );

  const removeComment = useCallback(
    async (commentId: string) => {
      await write(
        () => api.deleteComment(commentId),
        ({ comment, annotationRemoved }) =>
          setAnnotations((current) =>
            annotationRemoved
              ? current.filter((a) => !a.comments.some((c) => c.id === comment.id))
              : replaceComment(current, comment),
          ),
      );
    },
    [api, write],
  );

  return {
    annotations,
    status,
    error,
    writable: status !== 'offline',
    refresh,
    addNote,
    addReply,
    editComment,
    removeComment,
  };
}
