import type { AnnotationDto, CommentDto, MeResponse } from '../shared/api';
import { ApiError } from '../src/api/client';
import { fakeApi } from './fakeReader';

interface Person {
  id: string;
  pseudonym: string;
}

export interface SeedThread {
  id: string;
  cfiRange: string;
  author: Person;
  body: string;
  quote?: string;
  replies?: Array<{ id: string; author: Person; body: string }>;
}

/**
 * A fake API with a working in-memory annotation server behind it, so UI tests can post, reply,
 * edit and delete and then see the result. `server.offline = true` makes every annotation call
 * fail like a lost connection.
 */
export function fakeSharedServer(me: MeResponse) {
  const server = { annotations: [] as AnnotationDto[], offline: false, tick: 0 };
  // The real server reads the size from the picture; no test here looks at it.
  const toImage = ({ id }: { id: string }) => ({ id, width: 40, height: 30 });
  const stamp = () => new Date(Date.UTC(2030, 0, 1, 0, 0, server.tick++)).toISOString();
  const guard = () => {
    if (server.offline) {
      throw new ApiError(0, 'network', 'Could not reach the server. Check your connection.');
    }
  };
  const comment = (
    id: string,
    author: Person,
    body: string,
    images: ReadonlyArray<{ id: string }> = [],
  ): CommentDto => {
    const at = stamp();
    return {
      id,
      authorId: author.id,
      pseudonym: author.pseudonym,
      body,
      ...(images.length > 0 ? { images: images.map(toImage) } : {}),
      createdAt: at,
      updatedAt: at,
      version: 1,
      deleted: false,
    };
  };
  const self: Person = { id: me.member.id, pseudonym: me.member.pseudonym };
  const findComment = (id: string) => {
    for (const annotation of server.annotations) {
      const found = annotation.comments.find((c) => c.id === id);
      if (found) return { annotation, comment: found };
    }
    return undefined;
  };
  const missing = () => new ApiError(404, 'not_found', 'Comment not found.');

  const api = fakeApi(me);
  api.listAnnotations.mockImplementation(async () => {
    guard();
    return structuredClone(server.annotations);
  });
  api.createAnnotation.mockImplementation(async (bookId, request) => {
    guard();
    const existing = server.annotations.find((a) => a.id === request.id);
    if (existing) return { annotation: structuredClone(existing), created: false };
    const annotation: AnnotationDto = {
      id: request.id,
      bookId,
      authorId: self.id,
      cfiRange: request.cfiRange,
      quote: request.quote,
      ...(request.prefix ? { prefix: request.prefix } : {}),
      ...(request.suffix ? { suffix: request.suffix } : {}),
      createdAt: stamp(),
      comments: [comment(request.commentId, self, request.body, request.images)],
    };
    server.annotations.push(annotation);
    return { annotation: structuredClone(annotation), created: true };
  });
  api.addComment.mockImplementation(async (annotationId, request) => {
    guard();
    const annotation = server.annotations.find((a) => a.id === annotationId);
    if (!annotation) throw new ApiError(404, 'not_found', 'Note not found.');
    const existing = annotation.comments.find((c) => c.id === request.id);
    if (existing) return { comment: structuredClone(existing), created: false };
    const added = comment(request.id, self, request.body, request.images);
    annotation.comments.push(added);
    return { comment: structuredClone(added), created: true };
  });
  api.editComment.mockImplementation(async (commentId, request) => {
    guard();
    const found = findComment(commentId);
    if (!found) throw missing();
    if (found.comment.authorId !== self.id) {
      throw new ApiError(403, 'forbidden', 'You can only edit your own comments.');
    }
    if (found.comment.deleted || found.comment.version !== request.version) {
      throw new ApiError(409, 'conflict', 'This comment changed since you loaded it.');
    }
    found.comment.body = request.body;
    if (request.images) found.comment.images = request.images.map(toImage);
    found.comment.version += 1;
    found.comment.updatedAt = stamp();
    return { comment: structuredClone(found.comment), created: false };
  });
  api.deleteComment.mockImplementation(async (commentId) => {
    guard();
    const found = findComment(commentId);
    if (!found) throw missing();
    if (found.comment.authorId !== self.id && me.member.role !== 'owner') {
      throw new ApiError(403, 'forbidden', 'You can only delete your own comments.');
    }
    found.comment.body = '';
    found.comment.deleted = true;
    found.comment.version += 1;
    const annotationRemoved = found.annotation.comments.every((c) => c.deleted);
    if (annotationRemoved) {
      server.annotations = server.annotations.filter((a) => a !== found.annotation);
    }
    return { comment: structuredClone(found.comment), annotationRemoved };
  });

  /** A thread written by somebody else (or by `me`), as if saved earlier. */
  const seed = (thread: SeedThread) => {
    server.annotations.push({
      id: thread.id,
      bookId: 'book',
      authorId: thread.author.id,
      cfiRange: thread.cfiRange,
      quote: thread.quote ?? `quote of ${thread.id}`,
      createdAt: stamp(),
      comments: [
        comment(`${thread.id}-root`, thread.author, thread.body),
        ...(thread.replies ?? []).map((r) => comment(r.id, r.author, r.body)),
      ],
    });
  };

  return { api, server, seed, self };
}
