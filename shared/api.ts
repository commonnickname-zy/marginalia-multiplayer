// Wire types and request validation shared by the Worker and the browser. Keep this file free of
// DOM and Worker globals.

export type Role = 'owner' | 'member';

export interface MemberDto {
  id: string;
  pseudonym: string;
  role: Role;
  /** The colour they chose for their name, `#rrggbb`. Absent until they choose one. */
  color?: string;
}

export interface LibraryDto {
  id: string;
  name: string;
  createdAt: string;
}

export interface MeResponse {
  member: MemberDto;
  library: LibraryDto;
}

export interface RedeemRequest {
  token: string;
  /** Chosen when joining. Absent when a sign-in link brings back a member who already has one. */
  pseudonym?: string;
}

export interface SetRoleRequest {
  role: Role;
}

export interface SetColorRequest {
  color: string;
}

export interface BookDto {
  id: string;
  title: string;
  author?: string;
  fileSha256: string;
  addedAt: string;
  /** Shared notes on this book (threads that still have a live comment). */
  noteCount: number;
  /** Present when the server holds a cover picture for this book. */
  hasThumbnail?: boolean;
}

/** The only picture a member may upload: a small JPEG made from the book's own cover. */
export const THUMBNAIL = {
  type: 'image/jpeg',
  maxBytes: 64 * 1024,
  maxWidth: 240,
  maxHeight: 480,
} as const;

export const thumbnailPath = (bookId: string): string =>
  `/api/books/${encodeURIComponent(bookId)}/thumbnail`;

export interface BooksResponse {
  books: BookDto[];
}

export interface AddBookRequest {
  title: string;
  author?: string;
  fileSha256: string;
}

export interface AddBookResponse {
  book: BookDto;
  /** False when the library already had a book with this file hash. */
  created: boolean;
}

export interface CreateInvitationRequest {
  expiresInDays?: number;
}

/** Answers a new invitation and a new sign-in link alike. */
export interface CreateInvitationResponse {
  invitation: {
    id: string;
    /** Shown once; only its hash is stored. */
    token: string;
    expiresAt: string;
  };
}

export interface MemberOverview extends MemberDto {
  createdAt: string;
  revokedAt?: string;
}

export interface MembersResponse {
  members: MemberOverview[];
}

export const EXPORT_FORMAT = 'marginalia-multiplayer-export';
export const EXPORT_VERSION = 1;

/**
 * The owner's backup of a library: people, book metadata and every live thread. It holds no EPUB
 * bytes, no cover pictures (it only says which books have one), no invitation or session secrets and
 * no text of deleted comments or threads.
 */
export interface LibraryExport {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  library: LibraryDto;
  members: MemberOverview[];
  books: Array<{
    id: string;
    title: string;
    author?: string;
    /** SHA-256 of the whole EPUB file; the only identity a book has. */
    fileSha256: string;
    addedAt: string;
    addedBy: string;
    thumbnail?: { bytes: number; addedBy: string; addedAt: string };
    annotations: Array<{
      id: string;
      authorId: string;
      /** EPUB CFI range of the passage, plus the quoted text that was selected. */
      cfiRange: string;
      quote: string;
      prefix?: string;
      suffix?: string;
      createdAt: string;
      /** Root note first, replies after it in order. Deleted comments are kept with an empty body. */
      comments: Array<{
        id: string;
        authorId: string;
        body: string;
        /** Which pictures it has. Like covers, the pictures themselves are not in the export. */
        images?: Array<ImageDto & { type: string; bytes: number }>;
        createdAt: string;
        updatedAt: string;
        version: number;
        deleted: boolean;
      }>;
    }>;
  }>;
}

/** The download name for an export made at `now`. */
export const exportFilename = (now: Date): string =>
  `marginalia-export-${now.toISOString().slice(0, 10)}.json`;

/** A picture in a note or reply. Its bytes are at `imagePath(id)`, for members only. */
export interface ImageDto {
  id: string;
  width: number;
  height: number;
}

/** A new picture, inside the request that saves its comment, so that neither is saved alone. */
export interface ImageUpload {
  id: string;
  type: string;
  /** Base64. */
  data: string;
}

export const imagePath = (imageId: string): string => `/api/images/${encodeURIComponent(imageId)}`;

/** Limits on pictures in notes. The browser redraws what is pasted until it fits. */
export const NOTE_IMAGE = {
  types: ['image/png', 'image/jpeg'],
  maxBytes: 100 * 1024,
  /** Either side, in pixels: a small file can still unpack to a huge picture. */
  maxSide: 4096,
  maxPerComment: 4,
} as const;

/** One note or reply. A deleted comment keeps its place in the thread but has no text. */
export interface CommentDto {
  id: string;
  authorId: string;
  pseudonym: string;
  /** The writer's chosen colour, as in `MemberDto`. */
  color?: string;
  /** Plain text only; never render as HTML. Empty when `deleted`, and may be beside pictures. */
  body: string;
  /** In order. Absent when there are none. */
  images?: ImageDto[];
  createdAt: string;
  updatedAt: string;
  /** Bumped by every edit; an edit must quote the version it started from. */
  version: number;
  deleted: boolean;
}

/** A passage-anchored thread. `comments[0]` is the root note, replies follow in order. */
export interface AnnotationDto {
  id: string;
  bookId: string;
  authorId: string;
  cfiRange: string;
  quote: string;
  prefix?: string;
  suffix?: string;
  createdAt: string;
  comments: CommentDto[];
}

export interface AnnotationsResponse {
  annotations: AnnotationDto[];
}

/** The ids are chosen by the client, so a retried request is recognised rather than duplicated. */
export interface CreateAnnotationRequest {
  id: string;
  commentId: string;
  cfiRange: string;
  quote: string;
  prefix?: string;
  suffix?: string;
  body: string;
  images?: ImageUpload[];
}

export interface CreateAnnotationResponse {
  annotation: AnnotationDto;
  /** False when this annotation id had already been saved by the same member. */
  created: boolean;
}

export interface CreateCommentRequest {
  id: string;
  body: string;
  images?: ImageUpload[];
}

export interface CommentResponse {
  comment: CommentDto;
  /** False when this comment id had already been saved by the same member. */
  created: boolean;
}

export interface EditCommentRequest {
  body: string;
  /** All the pictures it should have now: new ones, and those to keep by id. Absent: no change. */
  images?: Array<ImageUpload | { id: string }>;
  /** The `version` the edit started from. */
  version: number;
}

export interface DeleteCommentResponse {
  comment: CommentDto;
  /** True when that was the last live comment, so the whole thread is gone. */
  annotationRemoved: boolean;
}

export type ApiErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'invalid_request'
  | 'invalid_invitation'
  | 'pseudonym_taken'
  | 'conflict'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'bad_origin'
  | 'rate_limited'
  | 'internal';

export interface ApiErrorBody {
  /** `reference` finds a fault (`internal`) in the server's log. */
  error: { code: ApiErrorCode; message: string; reference?: string };
}

export const LIMITS = {
  pseudonymMin: 2,
  pseudonymMax: 32,
  titleMax: 200,
  authorMax: 200,
  noteBodyMax: 4000,
  quoteMax: 2000,
  contextMax: 200,
  cfiMax: 1000,
  invitationDaysMax: 30,
  invitationDaysDefault: 7,
  signInLinkHours: 24,
} as const;

/** An invitation or session secret: 32 random bytes, base64url without padding. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Normalizes, collapses whitespace and rejects control/format characters (plain text only). */
function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  return /\p{C}/u.test(text) ? null : text;
}

/**
 * Text taken from a book in the form the server accepts: one line, without the characters that
 * `cleanText` refuses. Books are full of them (soft hyphens, zero-width spaces).
 */
export const plainText = (text: string): string =>
  text.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim();

const length = (text: string) => [...text].length;

export function parsePseudonym(value: unknown): Parsed<string> {
  const text = cleanText(value);
  if (text === null) return fail('Pseudonym must be plain text.');
  const size = length(text);
  if (size < LIMITS.pseudonymMin || size > LIMITS.pseudonymMax) {
    return fail(
      `Pseudonym must be ${LIMITS.pseudonymMin} to ${LIMITS.pseudonymMax} characters long.`,
    );
  }
  return { ok: true, value: text };
}

export function parseRedeemRequest(body: unknown): Parsed<RedeemRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const { token } = body;
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    return fail('The invitation token is malformed.');
  }
  if (body['pseudonym'] === undefined) return { ok: true, value: { token } };
  const pseudonym = parsePseudonym(body['pseudonym']);
  if (!pseudonym.ok) return pseudonym;
  return { ok: true, value: { token, pseudonym: pseudonym.value } };
}

export function parseSetRoleRequest(body: unknown): Parsed<SetRoleRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const { role } = body;
  if (role !== 'owner' && role !== 'member') return fail('role must be owner or member.');
  return { ok: true, value: { role } };
}

export function parseSetColorRequest(body: unknown): Parsed<SetColorRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const { color } = body;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) {
    return fail('color must look like #7a3e2b.');
  }
  return { ok: true, value: { color: color.toLowerCase() } };
}

export function parseAddBookRequest(body: unknown): Parsed<AddBookRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const title = cleanText(body['title']);
  if (title === null || title.length === 0 || length(title) > LIMITS.titleMax) {
    return fail(`Title must be 1 to ${LIMITS.titleMax} characters of plain text.`);
  }
  const fileSha256 = typeof body['fileSha256'] === 'string' ? body['fileSha256'].toLowerCase() : '';
  if (!SHA256_PATTERN.test(fileSha256))
    return fail('fileSha256 must be 64 hexadecimal characters.');

  const rawAuthor = body['author'];
  if (rawAuthor === undefined || rawAuthor === null || rawAuthor === '') {
    return { ok: true, value: { title, fileSha256 } };
  }
  const author = cleanText(rawAuthor);
  if (author === null || length(author) > LIMITS.authorMax) {
    return fail(`Author must be at most ${LIMITS.authorMax} characters of plain text.`);
  }
  return { ok: true, value: { title, fileSha256, ...(author ? { author } : {}) } };
}

export function parseCreateInvitationRequest(body: unknown): Parsed<{ expiresInDays: number }> {
  if (body === undefined || body === null) {
    return { ok: true, value: { expiresInDays: LIMITS.invitationDaysDefault } };
  }
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const days = body['expiresInDays'] ?? LIMITS.invitationDaysDefault;
  if (
    typeof days !== 'number' ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > LIMITS.invitationDaysMax
  ) {
    return fail(`expiresInDays must be a whole number from 1 to ${LIMITS.invitationDaysMax}.`);
  }
  return { ok: true, value: { expiresInDays: days } };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CFI_PATTERN = /^epubcfi\([^\s\p{C}]+\)$/u;

function parseId(value: unknown, name: string): Parsed<string> {
  const id = typeof value === 'string' ? value.toLowerCase() : '';
  return UUID_PATTERN.test(id) ? { ok: true, value: id } : fail(`${name} must be a UUID.`);
}

/** Note text keeps its line breaks, but control and bidirectional-override characters are refused. */
function parseNoteBody(value: unknown, hasImages: boolean): Parsed<string> {
  if (typeof value !== 'string') return fail('The note must be plain text.');
  const text = value.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (text.length === 0 && !hasImages) return fail('Write something first.');
  if (/[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(text.replace(/[\n\t]/g, ''))) {
    return fail('The note must be plain text.');
  }
  if (length(text) > LIMITS.noteBodyMax) {
    return fail(`Keep it under ${LIMITS.noteBodyMax} characters.`);
  }
  return { ok: true, value: text };
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_DATA_MAX = Math.ceil(NOTE_IMAGE.maxBytes / 3) * 4;

/** Checks the shape only; what the data really is, the server finds out from its bytes. */
function parseImages(value: unknown): Parsed<Array<ImageUpload | { id: string }>> {
  if (value === undefined) return { ok: true, value: [] };
  if (!Array.isArray(value)) return fail('images must be a list.');
  if (value.length > NOTE_IMAGE.maxPerComment) {
    return fail(`At most ${NOTE_IMAGE.maxPerComment} pictures fit in one note.`);
  }
  const images: Array<ImageUpload | { id: string }> = [];
  for (const item of value as unknown[]) {
    if (!isRecord(item)) return fail('A picture must be an object.');
    const id = parseId(item['id'], 'The id of a picture');
    if (!id.ok) return id;
    if (images.some((image) => image.id === id.value)) return fail('A picture is there twice.');
    const { type, data } = item;
    if (data === undefined) {
      images.push({ id: id.value });
      continue;
    }
    if (typeof type !== 'string' || !(NOTE_IMAGE.types as readonly string[]).includes(type)) {
      return fail('A picture must be a PNG or a JPEG.');
    }
    if (typeof data !== 'string' || data.length > IMAGE_DATA_MAX || !BASE64_PATTERN.test(data)) {
      return fail(`A picture must be base64, of at most ${NOTE_IMAGE.maxBytes / 1024} KB.`);
    }
    images.push({ id: id.value, type, data });
  }
  return { ok: true, value: images };
}

/** For a new comment, which has no pictures to keep. */
function parseNewImages(value: unknown): Parsed<ImageUpload[]> {
  const images = parseImages(value);
  if (!images.ok) return images;
  const uploads = images.value.filter((image) => 'data' in image);
  return uploads.length === images.value.length
    ? { ok: true, value: uploads }
    : fail('A new picture needs its data.');
}

function parseContext(value: unknown, name: string): Parsed<string | undefined> {
  if (value === undefined || value === null || value === '') return { ok: true, value: undefined };
  const text = cleanText(value);
  if (text === null || length(text) > LIMITS.contextMax) {
    return fail(`${name} must be at most ${LIMITS.contextMax} characters of plain text.`);
  }
  return { ok: true, value: text || undefined };
}

export function parseCreateAnnotationRequest(body: unknown): Parsed<CreateAnnotationRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const id = parseId(body['id'], 'id');
  if (!id.ok) return id;
  const commentId = parseId(body['commentId'], 'commentId');
  if (!commentId.ok) return commentId;

  const cfiRange = body['cfiRange'];
  if (
    typeof cfiRange !== 'string' ||
    cfiRange.length > LIMITS.cfiMax ||
    !CFI_PATTERN.test(cfiRange)
  ) {
    return fail('cfiRange must be an EPUB CFI range.');
  }
  const quote = cleanText(body['quote']);
  if (quote === null || quote.length === 0 || length(quote) > LIMITS.quoteMax) {
    return fail(`The quoted passage must be 1 to ${LIMITS.quoteMax} characters of plain text.`);
  }
  const prefix = parseContext(body['prefix'], 'prefix');
  if (!prefix.ok) return prefix;
  const suffix = parseContext(body['suffix'], 'suffix');
  if (!suffix.ok) return suffix;
  const images = parseNewImages(body['images']);
  if (!images.ok) return images;
  const text = parseNoteBody(body['body'], images.value.length > 0);
  if (!text.ok) return text;

  return {
    ok: true,
    value: {
      id: id.value,
      commentId: commentId.value,
      cfiRange,
      quote,
      ...(prefix.value ? { prefix: prefix.value } : {}),
      ...(suffix.value ? { suffix: suffix.value } : {}),
      body: text.value,
      images: images.value,
    },
  };
}

export function parseCreateCommentRequest(body: unknown): Parsed<CreateCommentRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const id = parseId(body['id'], 'id');
  if (!id.ok) return id;
  const images = parseNewImages(body['images']);
  if (!images.ok) return images;
  const text = parseNoteBody(body['body'], images.value.length > 0);
  if (!text.ok) return text;
  return { ok: true, value: { id: id.value, body: text.value, images: images.value } };
}

export function parseEditCommentRequest(body: unknown): Parsed<EditCommentRequest> {
  if (!isRecord(body)) return fail('Expected a JSON object.');
  const version = body['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return fail('version must be a positive whole number.');
  }
  const images = parseImages(body['images']);
  if (!images.ok) return images;
  const text = parseNoteBody(body['body'], images.value.length > 0);
  if (!text.ok) return text;
  return {
    ok: true,
    value: {
      body: text.value,
      version,
      ...(body['images'] === undefined ? {} : { images: images.value }),
    },
  };
}

/** Path parameters are matched with a loose pattern in the router; this is the strict check. */
export const isUuid = (value: string): boolean => UUID_PATTERN.test(value);
