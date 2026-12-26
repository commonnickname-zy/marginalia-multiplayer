import type { AnnotationDto, CommentDto } from '../../shared/api';
import type { NoteImage } from '../domain/types';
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
  /** The version an edit must start from. */
  version: number;
  /** Written by the signed-in member. */
  mine: boolean;
}

/** A passage with its discussion. */
export interface NoteThread extends Author {
  id: string;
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

export function toThreads(annotations: AnnotationDto[], memberId: string): NoteThread[] {
  return annotations.map((annotation) => {
    const comments = annotation.comments.map((comment) => fromComment(comment, memberId));
    return {
      id: annotation.id,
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
