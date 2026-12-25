import { parseAddBookRequest, type AddBookResponse, type BookDto } from '../../shared/api';
import { requireMember, requireMemberToWrite } from '../auth';
import { HttpError, json, readJson, type Clock, type Env } from '../http';
import { newId } from '../tokens';

interface BookRow {
  id: string;
  title: string;
  author: string | null;
  file_sha256: string;
  created_at: string;
  note_count: number;
  has_thumbnail: number;
}

const SELECT_BOOKS = `SELECT id, title, author, file_sha256, created_at,
    (SELECT COUNT(*) FROM annotation a WHERE a.book_id = book.id AND a.deleted_at IS NULL)
      AS note_count,
    EXISTS (SELECT 1 FROM book_thumbnail t WHERE t.book_id = book.id) AS has_thumbnail
  FROM book`;

const toBookDto = (row: BookRow): BookDto => ({
  id: row.id,
  title: row.title,
  ...(row.author ? { author: row.author } : {}),
  fileSha256: row.file_sha256,
  addedAt: row.created_at,
  noteCount: row.note_count,
  ...(row.has_thumbnail ? { hasThumbnail: true } : {}),
});

export async function listBooks(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireMember(request, env, clock);
  const { results } = await env.DB.prepare(
    `${SELECT_BOOKS} WHERE library_id = ?1 ORDER BY created_at, id`,
  )
    .bind(principal.libraryId)
    .all<BookRow>();
  return json({ books: results.map(toBookDto) });
}

/** Adds shelf metadata. If the library already has this file hash, returns the existing book. */
export async function addBook(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  const parsed = parseAddBookRequest(await readJson(request));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  const { title, author, fileSha256 } = parsed.value;

  const insert = await env.DB.prepare(
    `INSERT INTO book (id, library_id, title, author, file_sha256, added_by, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT (library_id, file_sha256) DO NOTHING`,
  )
    .bind(
      newId(),
      principal.libraryId,
      title,
      author ?? null,
      fileSha256,
      principal.memberId,
      clock().toISOString(),
    )
    .run();

  const row = await env.DB.prepare(`${SELECT_BOOKS} WHERE library_id = ?1 AND file_sha256 = ?2`)
    .bind(principal.libraryId, fileSha256)
    .first<BookRow>();
  if (!row) throw new HttpError(500, 'internal', 'Could not save the book.');

  const created = insert.meta.changes === 1;
  const body: AddBookResponse = { book: toBookDto(row), created };
  return json(body, created ? 201 : 200);
}
