import type { AnnotationDto, CommentDto } from '../../shared/api';
import type { LocalNote, LocalReply, NoteImage } from '../domain/types';
import type { Author } from './authorColors';

/** One note or reply as the margin and the thread panel show it. */
export interface ThreadComment extends Author {
  id: string;
  /** Plain text only; empty when `deleted`, and may be when there are pictures. */
  body: string;
  images?: NoteImage[];
  createdAt: string;
  edited: boolean;
  deleted: boolean;
  /** Shared comments only: the version an edit must start from. */
  version: number | null;
  /** Written by the signed-in member. */
  mine: boolean;
}

/** A passage with its discussion, whether it is shared with the group or only on this device. */
export interface NoteThread extends Author {
  id: string;
  source: 'shared' | 'private';
  cfiRange: string;
  quote: string;
  createdAt: string;
  /** `comments[0]` is the root note; it may be deleted while replies remain. */
  comments: ThreadComment[];
}

const fromComment = (comment: CommentDto, memberId: string): ThreadComment => ({
  id: comment.id,
  authorKey: comment.authorId,
  pseudonym: comment.pseudonym,
  color: comment.color ?? null,
  body: comment.body,
  ...(comment.images ? { images: comment.images } : {}),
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
      color: comments[0]?.color ?? null,
      createdAt: annotation.createdAt,
      comments,
    };
  });
}

/** Private notes are always the signed-in member's own. */
export function privateToThreads(notes: LocalNote[], memberId: string): NoteThread[] {
  return notes.map((note) => {
    const comment = ({ id, pseudonym, body, images, createdAt }: LocalNote | LocalReply) => ({
      id,
      authorKey: memberId,
      pseudonym,
      color: null, // AuthorColorsProvider knows the member's own
      body,
      ...(images ? { images } : {}),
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
      color: null,
      createdAt: note.createdAt,
      comments: [comment(note), ...note.replies.map(comment)],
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

/** One line for a comment where its pictures are not shown. */
export function summaryOf({ deleted, body, images = [] }: ThreadComment): string {
  if (deleted) return 'This comment was deleted.';
  return body || (images.length === 1 ? 'Picture' : `${images.length} pictures`);
}

/** Live replies, not counting the comment the preview shows. */
export const replyCount = (thread: NoteThread): number =>
  Math.max(0, thread.comments.filter((comment) => !comment.deleted).length - 1);
