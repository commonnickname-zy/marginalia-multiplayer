import { NOTE_IMAGE, type ImageDto, type ImageUpload } from '../../shared/api';
import { requireMember } from '../auth';
import { HttpError, image, type Clock, type Env } from '../http';
import { jpegSize } from '../jpeg';
import { pngSize } from '../png';

export interface NoteImage extends ImageDto {
  type: string;
  bytes: Uint8Array;
}

/** Goes by the bytes, not by what the request says about them. */
export function decodeImage({ id, type, data }: ImageUpload): NoteImage {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  } catch {
    throw new HttpError(400, 'invalid_request', 'A picture is not valid base64.');
  }
  if (bytes.length > NOTE_IMAGE.maxBytes) {
    throw new HttpError(413, 'payload_too_large', 'A picture is too large.');
  }
  const size = type === 'image/png' ? pngSize(bytes) : jpegSize(bytes);
  if (!size || size.width > NOTE_IMAGE.maxSide || size.height > NOTE_IMAGE.maxSide) {
    throw new HttpError(
      400,
      'invalid_request',
      `A picture must be a PNG or JPEG of at most ${NOTE_IMAGE.maxSide} pixels a side.`,
    );
  }
  return { id, type, ...size, bytes };
}

/** One statement per picture, to go into the batch that saves the comment. */
export const insertImages = (
  env: Env,
  commentId: string,
  images: ReadonlyArray<NoteImage & { position: number }>,
  /** Only while the comment has this version (see `editComment`). */
  version = 1,
): D1PreparedStatement[] =>
  images.map((picture) =>
    env.DB.prepare(
      `INSERT INTO comment_image (id, comment_id, position, type, width, height, data)
       SELECT ?1, id, ?2, ?3, ?4, ?5, ?6 FROM comment
        WHERE id = ?7 AND version = ?8 AND deleted_at IS NULL`,
    ).bind(
      picture.id,
      picture.position,
      picture.type,
      picture.width,
      picture.height,
      picture.bytes,
      commentId,
      version,
    ),
  );

/** A picture in a note, for members of the library the note is in. */
export async function getImage(
  request: Request,
  env: Env,
  clock: Clock,
  imageId: string,
): Promise<Response> {
  const principal = await requireMember(request, env, clock);
  const row = await env.DB.prepare(
    `SELECT i.type, i.data
       FROM comment_image i
       JOIN comment c ON c.id = i.comment_id
       JOIN annotation a ON a.id = c.annotation_id
       JOIN book b ON b.id = a.book_id
      WHERE i.id = ?1 AND b.library_id = ?2`,
  )
    .bind(imageId, principal.libraryId)
    .first<{ type: string; data: ArrayBuffer | number[] }>();
  if (!row) throw new HttpError(404, 'not_found', 'Picture not found.');
  // An id always stands for the same picture.
  return image(request, new Uint8Array(row.data), row.type, `"${imageId}"`);
}
