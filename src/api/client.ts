import { THUMBNAIL, thumbnailPath } from '../../shared/api';
import { nameAndMessage, oneLine, ReadableError } from '../errors';
import type {
  AddBookRequest,
  AddBookResponse,
  ApiErrorBody,
  AnnotationDto,
  AnnotationsResponse,
  ApiErrorCode,
  BookDto,
  BooksResponse,
  CommentResponse,
  CreateAnnotationRequest,
  CreateAnnotationResponse,
  CreateCommentRequest,
  CreateInvitationResponse,
  DeleteCommentResponse,
  EditCommentRequest,
  LibraryExport,
  MemberOverview,
  MembersResponse,
  MeResponse,
  Role,
} from '../../shared/api';

export type ApiFailureCode = ApiErrorCode | 'network' | 'unexpected_response';

/** A failed API call. `network` means the server could not be reached at all (status 0). */
export class ApiError extends ReadableError {
  constructor(
    readonly status: number,
    readonly code: ApiFailureCode,
    message: string,
    details?: string,
  ) {
    super(message, details);
    this.name = 'ApiError';
  }
}

export const isApiError = (cause: unknown, code?: ApiFailureCode): cause is ApiError =>
  cause instanceof ApiError && (code === undefined || cause.code === code);

export interface ApiClient {
  /** Rejects with `unauthenticated` when there is no valid session. */
  me(): Promise<MeResponse>;
  /** Changes the caller's own colour (`#rrggbb`), which everyone in the library sees. */
  setColor(color: string): Promise<MeResponse>;
  redeemInvitation(token: string, pseudonym: string): Promise<MeResponse>;
  /** Signs in as the member the link was made for. */
  redeemSignInLink(token: string): Promise<MeResponse>;
  logout(): Promise<void>;
  listBooks(): Promise<BookDto[]>;
  addBook(book: AddBookRequest): Promise<AddBookResponse>;
  /** Sends the small cover picture, the only binary the app ever uploads. */
  uploadThumbnail(bookId: string, picture: Blob): Promise<void>;
  createInvitation(expiresInDays?: number): Promise<CreateInvitationResponse['invitation']>;
  listMembers(): Promise<MemberOverview[]>;
  revokeMember(memberId: string): Promise<void>;
  /** Owner only, and not for oneself. */
  setRole(memberId: string, role: Role): Promise<void>;
  /** Owner only. Cancels the member's earlier unused link. */
  createSignInLink(memberId: string): Promise<CreateInvitationResponse['invitation']>;
  /** Owner only: everything shared in the library, without any EPUB bytes. */
  exportLibrary(): Promise<LibraryExport>;
  listAnnotations(bookId: string): Promise<AnnotationDto[]>;
  createAnnotation(
    bookId: string,
    note: CreateAnnotationRequest,
  ): Promise<CreateAnnotationResponse>;
  addComment(annotationId: string, comment: CreateCommentRequest): Promise<CommentResponse>;
  editComment(commentId: string, edit: EditCommentRequest): Promise<CommentResponse>;
  deleteComment(commentId: string): Promise<DeleteCommentResponse>;
}

/** Refusals that say all there is to know. Any other failure is a fault, and gets details. */
const EXPLAINED: ReadonlySet<ApiFailureCode> = new Set<ApiFailureCode>([
  'unauthenticated',
  'forbidden',
  'not_found',
  'invalid_invitation',
  'pseudonym_taken',
  'conflict',
  'rate_limited',
]);

/**
 * What came instead of the reply this app expects. JSON is not quoted, as it may hold a link's
 * secret and the details are there to be passed on.
 */
function describeBody(response: Response, body: string): string {
  if (body.trim() === '') return 'empty reply';
  const type = response.headers.get('Content-Type')?.split(';')[0]?.trim() || 'no content type';
  if (/json/i.test(type) || /^\s*[[{"]/.test(body)) {
    return `${type}, unexpected JSON, ${body.length} characters`;
  }
  const title = /<title[^>]*>([^<]*)/i.exec(body)?.[1];
  const text = body.replace(/<(style|script)\b[\s\S]*?<\/\1>|<[^>]*>/gi, ' ');
  return `${type}: “${oneLine(title?.trim() || text, 120)}”`;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

type Fetch = typeof fetch;

export interface ApiClientOptions {
  fetch?: Fetch;
  /** Called whenever the server says the session is missing, expired or revoked. */
  onUnauthenticated?: () => void;
}

async function request<T>(
  options: ApiClientOptions,
  method: Method,
  path: string,
  body?: unknown,
): Promise<T> {
  const failure = (
    status: number,
    code: ApiFailureCode,
    message: string,
    facts: (string | false | null | undefined)[],
  ) => {
    const details = [
      ...facts,
      // The start of an id is enough to recognise it.
      `${method} ${path.replace(/([0-9a-f]{8})-[0-9a-f-]{27}/g, '$1…')}`,
      new Date().toISOString().replace('T', ' ').replace(/\.\d+/, ''),
    ];
    return new ApiError(
      status,
      code,
      message,
      EXPLAINED.has(code) ? undefined : details.filter(Boolean).join(' · '),
    );
  };

  const fetchImpl = options.fetch ?? ((...args: Parameters<Fetch>) => fetch(...args));
  let response: Response;
  try {
    response = await fetchImpl(path, {
      method,
      // Same-origin only: the session cookie is HttpOnly and never visible to this code.
      credentials: 'same-origin',
      ...(body === undefined
        ? { headers: {} }
        : body instanceof Uint8Array
          ? { headers: { 'Content-Type': THUMBNAIL.type }, body }
          : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch (cause) {
    throw failure(0, 'network', 'Could not reach the server. Check your connection.', [
      nameAndMessage(cause),
      globalThis.navigator?.onLine === false && 'browser is offline',
    ]);
  }

  if (response.status === 401) options.onUnauthenticated?.();
  if (response.status === 204) return undefined as T;

  const status = `HTTP ${response.status} ${response.statusText}`.trim();
  let text = '';
  let broken: string | undefined;
  try {
    text = await response.text();
    const parsed = JSON.parse(text) as unknown;
    if (response.ok) return parsed as T;
    const error = (parsed as Partial<ApiErrorBody> | null)?.error;
    if (typeof error?.code === 'string' && typeof error.message === 'string') {
      throw failure(response.status, error.code, error.message, [
        status,
        error.code,
        error.reference && `reference ${error.reference}`,
      ]);
    }
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    // Not JSON (a proxy's error page, for example), unless the connection broke off.
    if (!(cause instanceof SyntaxError)) broken = nameAndMessage(cause);
  }
  const ray = response.headers.get('CF-Ray');
  throw failure(response.status, 'unexpected_response', 'The server sent an unexpected reply.', [
    status,
    broken ?? describeBody(response, text),
    ray && `Cloudflare ray ${ray}`,
  ]);
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const call = <T>(method: Method, path: string, body?: unknown) =>
    request<T>(options, method, path, body);
  return {
    me: () => call<MeResponse>('GET', '/api/me'),
    setColor: (color) => call<MeResponse>('PATCH', '/api/me', { color }),
    redeemInvitation: (token, pseudonym) =>
      call<MeResponse>('POST', '/api/invitations/redeem', { token, pseudonym }),
    redeemSignInLink: (token) => call<MeResponse>('POST', '/api/invitations/redeem', { token }),
    logout: () => call<void>('POST', '/api/logout'),
    listBooks: async () => (await call<BooksResponse>('GET', '/api/books')).books,
    addBook: (book) => call<AddBookResponse>('POST', '/api/books', book),
    uploadThumbnail: async (bookId, picture) =>
      call<void>('POST', thumbnailPath(bookId), new Uint8Array(await picture.arrayBuffer())),
    createInvitation: async (expiresInDays) =>
      (
        await call<CreateInvitationResponse>(
          'POST',
          '/api/invitations',
          expiresInDays === undefined ? {} : { expiresInDays },
        )
      ).invitation,
    listMembers: async () => (await call<MembersResponse>('GET', '/api/members')).members,
    revokeMember: (memberId) =>
      call<void>('POST', `/api/members/${encodeURIComponent(memberId)}/revoke`),
    setRole: (memberId, role) =>
      call<void>('PATCH', `/api/members/${encodeURIComponent(memberId)}`, { role }),
    createSignInLink: async (memberId) =>
      (
        await call<CreateInvitationResponse>(
          'POST',
          `/api/members/${encodeURIComponent(memberId)}/sign-in-link`,
        )
      ).invitation,
    exportLibrary: () => call<LibraryExport>('GET', '/api/library/export'),
    listAnnotations: async (bookId) =>
      (
        await call<AnnotationsResponse>(
          'GET',
          `/api/books/${encodeURIComponent(bookId)}/annotations`,
        )
      ).annotations,
    createAnnotation: (bookId, note) =>
      call<CreateAnnotationResponse>(
        'POST',
        `/api/books/${encodeURIComponent(bookId)}/annotations`,
        note,
      ),
    addComment: (annotationId, comment) =>
      call<CommentResponse>(
        'POST',
        `/api/annotations/${encodeURIComponent(annotationId)}/comments`,
        comment,
      ),
    editComment: (commentId, edit) =>
      call<CommentResponse>('PATCH', `/api/comments/${encodeURIComponent(commentId)}`, edit),
    deleteComment: (commentId) =>
      call<DeleteCommentResponse>('DELETE', `/api/comments/${encodeURIComponent(commentId)}`),
  };
}
