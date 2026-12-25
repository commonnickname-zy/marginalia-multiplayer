import { THUMBNAIL } from '../../shared/api';
import { requireMember, requireMemberToWrite } from '../auth';
import { HttpError, image, noContent, type Clock, type Env } from '../http';
import { jpegSize } from '../jpeg';
import { requireBook } from './annotations';

const tooLarge = () => new HttpError(413, 'payload_too_large', 'The picture is too large.');

async function readThumbnail(request: Request): Promise<Uint8Array> {
  if (request.headers.get('Content-Type') !== THUMBNAIL.type) {
    throw new HttpError(415, 'unsupported_media_type', `Send ${THUMBNAIL.type}.`);
  }
  if (Number(request.headers.get('Content-Length') ?? 0) > THUMBNAIL.maxBytes) throw tooLarge();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > THUMBNAIL.maxBytes) throw tooLarge();
  const size = jpegSize(bytes);
  if (!size || size.width > THUMBNAIL.maxWidth || size.height > THUMBNAIL.maxHeight) {
    throw new HttpError(
      400,
      'invalid_request',
      `Expected a JPEG of at most ${THUMBNAIL.maxWidth} by ${THUMBNAIL.maxHeight} pixels.`,
    );
  }
  return bytes;
}

/** Stores a book's cover picture. The first upload wins; later ones are ignored. */
export async function addThumbnail(
  request: Request,
  env: Env,
  clock: Clock,
  bookId: string,
): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  await requireBook(env, principal, bookId);
  const bytes = await readThumbnail(request);
  await env.DB.prepare(
    `INSERT INTO book_thumbnail (book_id, data, added_by, created_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (book_id) DO NOTHING`,
  )
    .bind(bookId, bytes, principal.memberId, clock().toISOString())
    .run();
  return noContent();
}

export async function getThumbnail(
  request: Request,
  env: Env,
  clock: Clock,
  bookId: string,
): Promise<Response> {
  const principal = await requireMember(request, env, clock);
  const row = await env.DB.prepare(
    `SELECT t.data, t.created_at FROM book_thumbnail t JOIN book b ON b.id = t.book_id
      WHERE t.book_id = ?1 AND b.library_id = ?2`,
  )
    .bind(bookId, principal.libraryId)
    .first<{ data: ArrayBuffer | number[]; created_at: string }>();
  if (!row) throw new HttpError(404, 'not_found', 'This book has no picture.');
  return image(
    request,
    new Uint8Array(row.data),
    THUMBNAIL.type,
    `"${Date.parse(row.created_at)}"`,
  );
}
