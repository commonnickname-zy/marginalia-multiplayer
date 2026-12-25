// Wire types and request validation shared by the Worker and the browser. Keep this file free of
// DOM and Worker globals.

export type Role = 'owner' | 'member';

export interface MemberDto {
  id: string;
  pseudonym: string;
  role: Role;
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
  pseudonym: string;
}

export interface BookDto {
  id: string;
  title: string;
  author?: string;
  fileSha256: string;
  addedAt: string;
}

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

export type ApiErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'invalid_request'
  | 'invalid_invitation'
  | 'pseudonym_taken'
  | 'payload_too_large'
  | 'unsupported_media_type'
  | 'bad_origin'
  | 'internal';

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}

export const LIMITS = {
  pseudonymMin: 2,
  pseudonymMax: 32,
  titleMax: 200,
  authorMax: 200,
  invitationDaysMax: 30,
  invitationDaysDefault: 7,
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
  const pseudonym = parsePseudonym(body['pseudonym']);
  if (!pseudonym.ok) return pseudonym;
  return { ok: true, value: { token, pseudonym: pseudonym.value } };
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
