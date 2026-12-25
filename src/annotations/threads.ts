import type { AnnotationDto, CommentDto } from '../../shared/api';
import type { LocalNote } from '../domain/types';

/** One note or reply as the margin and the thread panel show it. */
export interface ThreadComment {
  id: string;
  /** Stable id of the writer, used to give each person their own colour. */
  authorKey: string;
  pseudonym: string;
  /** Plain text only; empty when `deleted`. */
  body: string;
  createdAt: string;
  edited: boolean;
  deleted: boolean;
  /** Shared comments only: the version an edit must start from. */
  version: number | null;
  /** Written by the signed-in member. */
  mine: boolean;
}

/** A passage with its discussion, whether it is shared with the group or only on this device. */
export interface NoteThread {
  id: string;
  source: 'shared' | 'private';
  cfiRange: string;
  quote: string;
  authorKey: string;
  pseudonym: string;
  createdAt: string;
  /** `comments[0]` is the root note; it may be deleted while replies remain. */
  comments: ThreadComment[];
}

const fromComment = (comment: CommentDto, memberId: string): ThreadComment => ({
  id: comment.id,
  authorKey: comment.authorId,
  pseudonym: comment.pseudonym,
  body: comment.body,
  createdAt: comment.createdAt,
  edited: comment.version > 1 && !comment.deleted,
  deleted: comment.deleted,
  version: comment.version,
  mine: comment.authorId === memberId,
});

export function sharedToThreads(annotations: AnnotationDto[], memberId: string): NoteThread[] {
  return annotations.map((annotation) => {
    const comments = annotation.comments.map((comment) => fromComment(comment, memberId));
    return {
      id: annotation.id,
      source: 'shared',
      cfiRange: annotation.cfiRange,
      quote: annotation.quote,
      authorKey: annotation.authorId,
      pseudonym: comments[0]?.pseudonym ?? '',
      createdAt: annotation.createdAt,
      comments,
    };
  });
}

/** Private notes are always the signed-in member's own. */
export function privateToThreads(notes: LocalNote[], memberId: string): NoteThread[] {
  return notes.map((note) => {
    const comment = (id: string, pseudonym: string, body: string, createdAt: string) => ({
      id,
      authorKey: memberId,
      pseudonym,
      body,
      createdAt,
      edited: false,
      deleted: false,
      version: null,
      mine: true,
    });
    return {
      id: note.id,
      source: 'private' as const,
      cfiRange: note.cfiRange,
      quote: note.quote,
      authorKey: memberId,
      pseudonym: note.pseudonym,
      createdAt: note.createdAt,
      comments: [
        comment(note.id, note.pseudonym, note.body, note.createdAt),
        ...note.replies.map((r) => comment(r.id, r.pseudonym, r.body, r.createdAt)),
      ],
    };
  });
}

/**
 * Shared threads plus the private notes that have not been published. A private note whose id
 * already exists as a shared thread (published, but the local copy was not removed) is dropped
 * so it is never shown twice.
 */
export function mergeThreads(shared: NoteThread[], priv: NoteThread[]): NoteThread[] {
  const sharedIds = new Set(shared.map((thread) => thread.id));
  return [...shared, ...priv.filter((thread) => !sharedIds.has(thread.id))].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

/** The comment a preview speaks for: the root note, or the first live comment if it was deleted. */
export const leadComment = (thread: NoteThread): ThreadComment | undefined =>
  thread.comments.find((comment) => !comment.deleted) ?? thread.comments[0];

/** Live replies, not counting the comment the preview shows. */
export const replyCount = (thread: NoteThread): number =>
  Math.max(0, thread.comments.filter((comment) => !comment.deleted).length - 1);

export const AUTHOR_COLOR_COUNT = 8;

/** A stable palette slot for a writer (FNV-1a), so one person keeps one colour on every device. */
export function authorColor(authorKey: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < authorKey.length; i++) {
    hash = Math.imul(hash ^ authorKey.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash % AUTHOR_COLOR_COUNT;
}
