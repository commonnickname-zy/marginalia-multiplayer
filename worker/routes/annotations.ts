import {
  parseCreateAnnotationRequest,
  parseCreateCommentRequest,
  parseEditCommentRequest,
  type AnnotationDto,
  type AnnotationsResponse,
  type CommentDto,
  type CommentResponse,
  type CreateAnnotationResponse,
  type DeleteCommentResponse,
  type ImageDto,
} from '../../shared/api';
import { requireMember, requireMemberToWrite, type Principal } from '../auth';
import { HttpError, NOTE_BODY_BYTES, json, readJson, type Clock, type Env } from '../http';
import { decodeImage, insertImages } from './images';

interface AnnotationRow {
  id: string;
  book_id: string;
  created_by: string;
  cfi_range: string;
  quote: string;
  prefix: string | null;
  suffix: string | null;
  created_at: string;
}

interface CommentRow {
  id: string;
  annotation_id: string;
  author_id: string;
  pseudonym: string;
  color: string | null;
  body: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  annotation_deleted_at: string | null;
}

interface ImageRow extends ImageDto {
  comment_id: string;
}

const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found.`);
const idInUse = () => new HttpError(409, 'conflict', 'That id is already in use.');

const toCommentDto = (row: CommentRow, images: ImageRow[]): CommentDto => ({
  id: row.id,
  authorId: row.author_id,
  pseudonym: row.pseudonym,
  ...(row.color ? { color: row.color } : {}),
  // A tombstone never carries text, whatever the row holds.
  body: row.deleted_at ? '' : row.body,
  ...(images.length > 0
    ? { images: images.map(({ id, width, height }) => ({ id, width, height })) }
    : {}),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  version: row.version,
  deleted: row.deleted_at !== null,
});

const COMMENT_COLUMNS = `c.id, c.annotation_id, c.author_id, m.pseudonym, m.color, c.body, c.version,
       c.created_at, c.updated_at, c.deleted_at, a.deleted_at AS annotation_deleted_at`;

/** One comment, only if its book belongs to the caller's library. */
async function findComment(
  env: Env,
  libraryId: string,
  commentId: string,
): Promise<CommentRow | null> {
  return env.DB.prepare(
    `SELECT ${COMMENT_COLUMNS}
       FROM comment c
       JOIN annotation a ON a.id = c.annotation_id
       JOIN book b ON b.id = a.book_id
       JOIN member m ON m.id = c.author_id
      WHERE c.id = ?1 AND b.library_id = ?2`,
  )
    .bind(commentId, libraryId)
    .first<CommentRow>();
}

/** The comment as a reply to a write shows it. */
async function describeComment(env: Env, row: CommentRow): Promise<CommentDto> {
  const { results } = await env.DB.prepare(
    `SELECT id, comment_id, width, height FROM comment_image
      WHERE comment_id = ?1 ORDER BY position`,
  )
    .bind(row.id)
    .all<ImageRow>();
  return toCommentDto(row, results);
}

/** Threads for one book (or one thread), always scoped to the caller's library. */
async function loadThreads(
  env: Env,
  libraryId: string,
  bookId: string,
  annotationId?: string,
): Promise<AnnotationDto[]> {
  const filter = annotationId === undefined ? '' : 'AND a.id = ?3';
  const bindings =
    annotationId === undefined ? [libraryId, bookId] : [libraryId, bookId, annotationId];
  const [annotations, comments, images] = await env.DB.batch<AnnotationRow | CommentRow | ImageRow>(
    [
      env.DB.prepare(
        `SELECT a.id, a.book_id, a.created_by, a.cfi_range, a.quote, a.prefix, a.suffix, a.created_at
         FROM annotation a JOIN book b ON b.id = a.book_id
        WHERE b.library_id = ?1 AND a.book_id = ?2 AND a.deleted_at IS NULL ${filter}
        ORDER BY a.created_at, a.id`,
      ).bind(...bindings),
      env.DB.prepare(
        `SELECT ${COMMENT_COLUMNS}
         FROM comment c
         JOIN annotation a ON a.id = c.annotation_id
         JOIN book b ON b.id = a.book_id
         JOIN member m ON m.id = c.author_id
        WHERE b.library_id = ?1 AND a.book_id = ?2 AND a.deleted_at IS NULL ${filter}
        ORDER BY c.parent_id IS NOT NULL, c.created_at, c.id`,
      ).bind(...bindings),
      env.DB.prepare(
        `SELECT i.id, i.comment_id, i.width, i.height
         FROM comment_image i
         JOIN comment c ON c.id = i.comment_id
         JOIN annotation a ON a.id = c.annotation_id
         JOIN book b ON b.id = a.book_id
        WHERE b.library_id = ?1 AND a.book_id = ?2 AND a.deleted_at IS NULL ${filter}
        ORDER BY i.position`,
      ).bind(...bindings),
    ],
  );

  const byComment = new Map<string, ImageRow[]>();
  for (const row of (images?.results ?? []) as ImageRow[]) {
    byComment.set(row.comment_id, [...(byComment.get(row.comment_id) ?? []), row]);
  }
  const byAnnotation = new Map<string, CommentDto[]>();
  for (const row of (comments?.results ?? []) as CommentRow[]) {
    const list = byAnnotation.get(row.annotation_id) ?? [];
    list.push(toCommentDto(row, byComment.get(row.id) ?? []));
    byAnnotation.set(row.annotation_id, list);
  }
  return ((annotations?.results ?? []) as AnnotationRow[]).map((row) => ({
    id: row.id,
    bookId: row.book_id,
    authorId: row.created_by,
    cfiRange: row.cfi_range,
    quote: row.quote,
    ...(row.prefix ? { prefix: row.prefix } : {}),
    ...(row.suffix ? { suffix: row.suffix } : {}),
    createdAt: row.created_at,
    comments: byAnnotation.get(row.id) ?? [],
  }));
}

export async function requireBook(env: Env, principal: Principal, bookId: string): Promise<void> {
  const book = await env.DB.prepare('SELECT id FROM book WHERE id = ?1 AND library_id = ?2')
    .bind(bookId, principal.libraryId)
    .first();
  if (!book) throw notFound('Book');
}

export async function listAnnotations(
  request: Request,
  env: Env,
  clock: Clock,
  bookId: string,
): Promise<Response> {
  const principal = await requireMember(request, env, clock);
  await requireBook(env, principal, bookId);
  const body: AnnotationsResponse = {
    annotations: await loadThreads(env, principal.libraryId, bookId),
  };
  return json(body);
}

/** Atomically creates a thread and its root comment. A retry by the same member returns the first. */
export async function createAnnotation(
  request: Request,
  env: Env,
  clock: Clock,
  bookId: string,
): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  const parsed = parseCreateAnnotationRequest(await readJson(request, NOTE_BODY_BYTES));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  const input = parsed.value;
  const images = (input.images ?? []).map((upload, position) => ({
    ...decodeImage(upload),
    position,
  }));
  await requireBook(env, principal, bookId);

  const respondExisting = async (): Promise<Response | null> => {
    const existing = await env.DB.prepare(
      'SELECT book_id, created_by FROM annotation WHERE id = ?1',
    )
      .bind(input.id)
      .first<{ book_id: string; created_by: string }>();
    if (!existing) return null;
    if (existing.created_by !== principal.memberId || existing.book_id !== bookId) {
      throw idInUse();
    }
    const [annotation] = await loadThreads(env, principal.libraryId, bookId, input.id);
    if (!annotation) throw idInUse(); // the same member deleted it; ids are never reused
    const body: CreateAnnotationResponse = { annotation, created: false };
    return json(body, 200);
  };

  const replay = await respondExisting();
  if (replay) return replay;

  const now = clock().toISOString();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO annotation (id, book_id, created_by, cfi_range, quote, prefix, suffix, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      ).bind(
        input.id,
        bookId,
        principal.memberId,
        input.cfiRange,
        input.quote,
        input.prefix ?? null,
        input.suffix ?? null,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO comment (id, annotation_id, author_id, parent_id, body, version, created_at, updated_at)
         VALUES (?1, ?2, ?3, NULL, ?4, 1, ?5, ?5)`,
      ).bind(input.commentId, input.id, principal.memberId, input.body, now),
      ...insertImages(env, input.commentId, images),
    ]);
  } catch {
    // Two identical requests can race; the loser finds the winner's row.
    const raced = await respondExisting();
    if (raced) return raced;
    throw idInUse();
  }

  const [annotation] = await loadThreads(env, principal.libraryId, bookId, input.id);
  if (!annotation) throw new HttpError(500, 'internal', 'Could not save the note.');
  const body: CreateAnnotationResponse = { annotation, created: true };
  return json(body, 201);
}

/** Adds a reply to a thread. A retry by the same member returns the first. */
export async function createComment(
  request: Request,
  env: Env,
  clock: Clock,
  annotationId: string,
): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  const parsed = parseCreateCommentRequest(await readJson(request, NOTE_BODY_BYTES));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  const input = parsed.value;
  const images = (input.images ?? []).map((upload, position) => ({
    ...decodeImage(upload),
    position,
  }));

  const thread = await env.DB.prepare(
    `SELECT a.id, a.deleted_at FROM annotation a JOIN book b ON b.id = a.book_id
      WHERE a.id = ?1 AND b.library_id = ?2`,
  )
    .bind(annotationId, principal.libraryId)
    .first<{ id: string; deleted_at: string | null }>();
  if (!thread || thread.deleted_at) throw notFound('Note');

  const respondExisting = async (): Promise<Response | null> => {
    const existing = await env.DB.prepare(
      'SELECT annotation_id, author_id FROM comment WHERE id = ?1',
    )
      .bind(input.id)
      .first<{ annotation_id: string; author_id: string }>();
    if (!existing) return null;
    if (existing.author_id !== principal.memberId || existing.annotation_id !== annotationId) {
      throw idInUse();
    }
    const row = await findComment(env, principal.libraryId, input.id);
    if (!row) throw idInUse();
    const body: CommentResponse = { comment: await describeComment(env, row), created: false };
    return json(body, 200);
  };

  const replay = await respondExisting();
  if (replay) return replay;

  const now = clock().toISOString();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO comment (id, annotation_id, author_id, parent_id, body, version, created_at, updated_at)
         SELECT ?1, ?2, ?3, root.id, ?4, 1, ?5, ?5
           FROM comment root WHERE root.annotation_id = ?2 AND root.parent_id IS NULL`,
      ).bind(input.id, annotationId, principal.memberId, input.body, now),
      ...insertImages(env, input.id, images),
    ]);
  } catch {
    const raced = await respondExisting();
    if (raced) return raced;
    throw idInUse();
  }

  const row = await findComment(env, principal.libraryId, input.id);
  if (!row) throw new HttpError(500, 'internal', 'Could not save the reply.');
  const body: CommentResponse = { comment: await describeComment(env, row), created: true };
  return json(body, 201);
}

/** Edits the caller's own comment. The edit must start from the version the caller last saw. */
export async function editComment(
  request: Request,
  env: Env,
  clock: Clock,
  commentId: string,
): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  const parsed = parseEditCommentRequest(await readJson(request, NOTE_BODY_BYTES));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  const { body: text, version, images } = parsed.value;
  const added = (images ?? []).flatMap((image, position) =>
    'data' in image ? [{ ...decodeImage(image), position }] : [],
  );

  const row = await findComment(env, principal.libraryId, commentId);
  if (!row || row.annotation_deleted_at) throw notFound('Comment');
  if (row.author_id !== principal.memberId) {
    throw new HttpError(403, 'forbidden', 'You can only edit your own comments.');
  }
  if (row.deleted_at) throw new HttpError(409, 'conflict', 'This comment was deleted.');
  const present = (await describeComment(env, row)).images ?? [];
  if (images?.some((i) => !('data' in i) && !present.some(({ id }) => id === i.id))) {
    throw new HttpError(409, 'conflict', 'A picture is no longer there. Refresh and try again.');
  }

  // One transaction. The pictures go first, while the comment still has the version the edit started
  // from: if it has moved on, none of these statements does anything.
  const results = await env.DB.batch([
    ...(images === undefined ? [] : keepImages(env, commentId, version, images)),
    ...insertImages(env, commentId, added, version),
    env.DB.prepare(
      `UPDATE comment SET body = ?1, version = version + 1, updated_at = ?2
        WHERE id = ?3 AND version = ?4 AND deleted_at IS NULL`,
    ).bind(text, clock().toISOString(), commentId, version),
  ]).catch((cause: unknown) => {
    if (cause instanceof Error && /UNIQUE constraint failed/i.test(cause.message)) throw idInUse();
    throw cause;
  });
  if (results.at(-1)?.meta.changes !== 1) {
    throw new HttpError(
      409,
      'conflict',
      'This comment changed since you loaded it. Refresh and try again.',
    );
  }
  const updated = await findComment(env, principal.libraryId, commentId);
  if (!updated) throw new HttpError(500, 'internal', 'Could not save the edit.');
  const body: CommentResponse = { comment: await describeComment(env, updated), created: false };
  return json(body);
}

/** Erases the comment's pictures that are not in `images`, and puts the others in its order. */
function keepImages(
  env: Env,
  commentId: string,
  version: number,
  images: ReadonlyArray<{ id: string }>,
): D1PreparedStatement[] {
  const current = `comment_id = ?1
    AND EXISTS (SELECT 1 FROM comment WHERE id = ?1 AND version = ?2 AND deleted_at IS NULL)`;
  const slots = images.map((_, index) => `?${index + 3}`).join(', ');
  return [
    env.DB.prepare(`DELETE FROM comment_image WHERE ${current} AND id NOT IN (${slots})`).bind(
      commentId,
      version,
      ...images.map((image) => image.id),
    ),
    ...images.map((image, position) =>
      env.DB.prepare(`UPDATE comment_image SET position = ?3 WHERE ${current} AND id = ?4`).bind(
        commentId,
        version,
        position,
        image.id,
      ),
    ),
  ];
}

/**
 * Tombstones a comment: its text and pictures are erased but the row stays, so the thread keeps its shape. The
 * author may delete their own; the owner may delete anyone's in their library (moderation). When
 * no live comment is left the whole thread disappears.
 */
export async function deleteComment(
  request: Request,
  env: Env,
  clock: Clock,
  commentId: string,
): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  const row = await findComment(env, principal.libraryId, commentId);
  if (!row) throw notFound('Comment');
  if (row.author_id !== principal.memberId && principal.role !== 'owner') {
    throw new HttpError(403, 'forbidden', 'You can only delete your own comments.');
  }

  if (row.deleted_at) {
    const body: DeleteCommentResponse = {
      comment: toCommentDto(row, []),
      annotationRemoved: row.annotation_deleted_at !== null,
    };
    return json(body);
  }

  const now = clock().toISOString();
  const [, annotation] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE comment SET body = '', deleted_at = ?1, updated_at = ?1, version = version + 1
        WHERE id = ?2 AND deleted_at IS NULL`,
    ).bind(now, commentId),
    env.DB.prepare(
      `UPDATE annotation SET deleted_at = ?1, quote = '', prefix = NULL, suffix = NULL
        WHERE id = ?2 AND deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM comment WHERE annotation_id = ?2 AND deleted_at IS NULL)`,
    ).bind(now, row.annotation_id),
    env.DB.prepare('DELETE FROM comment_image WHERE comment_id = ?1').bind(commentId),
  ]);
  const updated = await findComment(env, principal.libraryId, commentId);
  if (!updated) throw new HttpError(500, 'internal', 'Could not delete the comment.');
  const body: DeleteCommentResponse = {
    comment: toCommentDto(updated, []),
    annotationRemoved: annotation?.meta.changes === 1,
  };
  return json(body);
}
