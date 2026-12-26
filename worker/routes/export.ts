import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  exportFilename,
  type LibraryExport,
  type MemberOverview,
  type Role,
} from '../../shared/api';
import { requireOwner } from '../auth';
import { json, type Clock, type Env } from '../http';
import { consume, LIMITS } from '../rateLimit';

interface LibraryRow {
  id: string;
  name: string;
  created_at: string;
}
interface MemberRow {
  id: string;
  pseudonym: string;
  role: Role;
  color: string | null;
  created_at: string;
  revoked_at: string | null;
}
interface BookRow {
  id: string;
  title: string;
  author: string | null;
  file_sha256: string;
  added_by: string;
  created_at: string;
}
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
  body: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface ImageRow {
  id: string;
  comment_id: string;
  type: string;
  width: number;
  height: number;
  bytes: number;
}

interface ThumbnailRow {
  book_id: string;
  bytes: number;
  added_by: string;
  created_at: string;
}

type ExportedBook = LibraryExport['books'][number];
type ExportedAnnotation = ExportedBook['annotations'][number];

/**
 * Owner only. Everything in the owner's own library, as one JSON document. Rows are selected by
 * library id only; invitation and session tables are never read.
 */
export async function exportLibrary(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireOwner(request, env, clock);
  await consume(env, clock, LIMITS.export, principal.memberId);
  const libraryId = principal.libraryId;

  const [library, members, books, annotations, comments, thumbnails, images] = await env.DB.batch<
    LibraryRow | MemberRow | BookRow | AnnotationRow | CommentRow | ThumbnailRow | ImageRow
  >([
    env.DB.prepare('SELECT id, name, created_at FROM library WHERE id = ?1').bind(libraryId),
    env.DB.prepare(
      `SELECT id, pseudonym, role, color, created_at, revoked_at FROM member
        WHERE library_id = ?1 ORDER BY created_at, id`,
    ).bind(libraryId),
    env.DB.prepare(
      `SELECT id, title, author, file_sha256, added_by, created_at FROM book
        WHERE library_id = ?1 ORDER BY created_at, id`,
    ).bind(libraryId),
    env.DB.prepare(
      `SELECT a.id, a.book_id, a.created_by, a.cfi_range, a.quote, a.prefix, a.suffix, a.created_at
         FROM annotation a JOIN book b ON b.id = a.book_id
        WHERE b.library_id = ?1 AND a.deleted_at IS NULL ORDER BY a.created_at, a.id`,
    ).bind(libraryId),
    env.DB.prepare(
      `SELECT c.id, c.annotation_id, c.author_id, c.body, c.version, c.created_at, c.updated_at,
              c.deleted_at
         FROM comment c
         JOIN annotation a ON a.id = c.annotation_id
         JOIN book b ON b.id = a.book_id
        WHERE b.library_id = ?1 AND a.deleted_at IS NULL
        ORDER BY c.parent_id IS NOT NULL, c.created_at, c.id`,
    ).bind(libraryId),
    env.DB.prepare(
      `SELECT t.book_id, length(t.data) AS bytes, t.added_by, t.created_at
         FROM book_thumbnail t JOIN book b ON b.id = t.book_id WHERE b.library_id = ?1`,
    ).bind(libraryId),
    env.DB.prepare(
      `SELECT i.id, i.comment_id, i.type, i.width, i.height, length(i.data) AS bytes
         FROM comment_image i
         JOIN comment c ON c.id = i.comment_id
         JOIN annotation a ON a.id = c.annotation_id
         JOIN book b ON b.id = a.book_id
        WHERE b.library_id = ?1 AND a.deleted_at IS NULL ORDER BY i.position`,
    ).bind(libraryId),
  ]);
  const thumbnailByBook = new Map(
    ((thumbnails?.results ?? []) as ThumbnailRow[]).map((row) => [
      row.book_id,
      { bytes: row.bytes, addedBy: row.added_by, addedAt: row.created_at },
    ]),
  );

  const imagesByComment = new Map<string, Array<Omit<ImageRow, 'comment_id'>>>();
  for (const { comment_id, ...row } of (images?.results ?? []) as ImageRow[]) {
    imagesByComment.set(comment_id, [...(imagesByComment.get(comment_id) ?? []), row]);
  }

  const libraryRow = (library?.results as LibraryRow[] | undefined)?.[0];
  const commentsByAnnotation = new Map<string, ExportedAnnotation['comments']>();
  for (const row of (comments?.results ?? []) as CommentRow[]) {
    const list = commentsByAnnotation.get(row.annotation_id) ?? [];
    list.push({
      id: row.id,
      authorId: row.author_id,
      body: row.deleted_at ? '' : row.body,
      ...(imagesByComment.has(row.id) ? { images: imagesByComment.get(row.id)! } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
      deleted: row.deleted_at !== null,
    });
    commentsByAnnotation.set(row.annotation_id, list);
  }
  const annotationsByBook = new Map<string, ExportedAnnotation[]>();
  for (const row of (annotations?.results ?? []) as AnnotationRow[]) {
    const list = annotationsByBook.get(row.book_id) ?? [];
    list.push({
      id: row.id,
      authorId: row.created_by,
      cfiRange: row.cfi_range,
      quote: row.quote,
      ...(row.prefix ? { prefix: row.prefix } : {}),
      ...(row.suffix ? { suffix: row.suffix } : {}),
      createdAt: row.created_at,
      comments: commentsByAnnotation.get(row.id) ?? [],
    });
    annotationsByBook.set(row.book_id, list);
  }

  const now = clock();
  const body: LibraryExport = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    library: {
      id: libraryRow?.id ?? libraryId,
      name: libraryRow?.name ?? '',
      createdAt: libraryRow?.created_at ?? '',
    },
    members: ((members?.results ?? []) as MemberRow[]).map((row): MemberOverview => ({
      id: row.id,
      pseudonym: row.pseudonym,
      role: row.role,
      ...(row.color ? { color: row.color } : {}),
      createdAt: row.created_at,
      ...(row.revoked_at ? { revokedAt: row.revoked_at } : {}),
    })),
    books: ((books?.results ?? []) as BookRow[]).map((row): ExportedBook => ({
      id: row.id,
      title: row.title,
      ...(row.author ? { author: row.author } : {}),
      fileSha256: row.file_sha256,
      addedAt: row.created_at,
      addedBy: row.added_by,
      ...(thumbnailByBook.has(row.id) ? { thumbnail: thumbnailByBook.get(row.id)! } : {}),
      annotations: annotationsByBook.get(row.id) ?? [],
    })),
  };
  return json(body, 200, {
    'Content-Disposition': `attachment; filename="${exportFilename(now)}"`,
  });
}
