import { THUMBNAIL, thumbnailPath } from '../../shared/api';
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
} from '../../shared/api';

export type ApiFailureCode = ApiErrorCode | 'network' | 'unexpected_response';

/** A failed API call. `network` means the server could not be reached at all (status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiFailureCode,
    message: string,
  ) {
    super(message);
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
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the server. Check your connection.');
  }

  if (!response.ok) {
    let parsed: ApiErrorBody | undefined;
    try {
      parsed = (await response.json()) as ApiErrorBody;
    } catch {
      // Not our JSON (for example a proxy error page): fall through to the generic error below.
    }
    const error = parsed?.error;
    if (response.status === 401) options.onUnauthenticated?.();
    if (error && typeof error.code === 'string' && typeof error.message === 'string') {
      throw new ApiError(response.status, error.code, error.message);
    }
    throw new ApiError(
      response.status,
      'unexpected_response',
      'The server sent an unexpected reply.',
    );
  }

  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(
      response.status,
      'unexpected_response',
      'The server sent an unexpected reply.',
    );
  }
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
