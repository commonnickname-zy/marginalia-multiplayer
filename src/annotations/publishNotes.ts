import { isApiError, type ApiClient } from '../api/client';
import type { LocalNote } from '../domain/types';
import { newImagesForServer } from './images';
import { passageForServer } from './passage';

export interface PublishOutcome {
  /** Private notes now on the server (their local copies are removed). */
  published: number;
  total: number;
  /** Set when the connection was lost, the session lapsed or the rate limit was hit; the rest were not attempted and can be retried. */
  stoppedOffline: boolean;
  /** The reason for the first note that was refused, if any. */
  failure: string | null;
}

/**
 * Publishes private notes to the group, one at a time. Each note keeps its id (and each reply its
 * id) so a repeat after an interruption picks up where it stopped instead of duplicating, and a
 * local copy is removed only once the note and every reply are on the server. A note the server
 * refuses is skipped (and reported); a lost connection, a lapsed session or a rate limit stops
 * the run, since every later note would fail the same way.
 */
export async function publishNotes(
  api: Pick<ApiClient, 'createAnnotation' | 'addComment'>,
  bookId: string,
  notes: LocalNote[],
  removeLocal: (noteId: string) => Promise<void>,
): Promise<PublishOutcome> {
  let published = 0;
  let failure: string | null = null;
  for (const note of notes) {
    try {
      await api.createAnnotation(bookId, {
        id: note.id,
        commentId: crypto.randomUUID(),
        ...passageForServer(note),
        body: note.body,
        ...(await newImagesForServer(note.images)),
      });
      for (const reply of note.replies) {
        await api.addComment(note.id, {
          id: reply.id,
          body: reply.body,
          ...(await newImagesForServer(reply.images)),
        });
      }
      await removeLocal(note.id);
      published += 1;
    } catch (cause) {
      if (
        isApiError(cause, 'network') ||
        isApiError(cause, 'unauthenticated') ||
        isApiError(cause, 'rate_limited')
      ) {
        return {
          published,
          total: notes.length,
          stoppedOffline: isApiError(cause, 'network'),
          failure: isApiError(cause) ? cause.message : null,
        };
      }
      failure ??= cause instanceof Error ? cause.message : 'A note could not be published.';
    }
  }
  return { published, total: notes.length, stoppedOffline: false, failure };
}
