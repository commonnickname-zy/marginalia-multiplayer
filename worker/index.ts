import { assertSameOrigin, errorResponse, HttpError, type Clock, type Env } from './http';
import {
  createAnnotation,
  createComment,
  deleteComment,
  editComment,
  listAnnotations,
} from './routes/annotations';
import { addBook, listBooks } from './routes/books';
import { exportLibrary } from './routes/export';
import { getImage } from './routes/images';
import {
  createInvitation,
  createSignInLink,
  listMembers,
  revokeMember,
  setRole,
} from './routes/members';
import { getLibrary, getMe, logout, redeemInvitation, setColor } from './routes/session';
import { addThumbnail, getThumbnail } from './routes/thumbnails';

type Handler = (request: Request, env: Env, clock: Clock, params: string[]) => Promise<Response>;

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  pattern: RegExp;
  handler: Handler;
  /** Reachable without a session. Only these two may be; a test enforces it. */
  public?: true;
}

const UUID = '([0-9a-f-]{36})';

export const routes: Route[] = [
  {
    method: 'POST',
    pattern: /^\/api\/invitations\/redeem$/,
    handler: redeemInvitation,
    public: true,
  },
  { method: 'GET', pattern: /^\/api\/me$/, handler: getMe },
  { method: 'PATCH', pattern: /^\/api\/me$/, handler: setColor },
  // Clears the cookie and reveals nothing, so it needs no session.
  { method: 'POST', pattern: /^\/api\/logout$/, handler: logout, public: true },
  { method: 'GET', pattern: /^\/api\/library$/, handler: getLibrary },
  { method: 'GET', pattern: /^\/api\/library\/export$/, handler: exportLibrary },
  { method: 'GET', pattern: /^\/api\/books$/, handler: listBooks },
  { method: 'POST', pattern: /^\/api\/books$/, handler: addBook },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/books/${UUID}/thumbnail$`),
    handler: (request, env, clock, [id]) => getThumbnail(request, env, clock, id ?? ''),
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/books/${UUID}/thumbnail$`),
    handler: (request, env, clock, [id]) => addThumbnail(request, env, clock, id ?? ''),
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/books/${UUID}/annotations$`),
    handler: (request, env, clock, [id]) => listAnnotations(request, env, clock, id ?? ''),
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/books/${UUID}/annotations$`),
    handler: (request, env, clock, [id]) => createAnnotation(request, env, clock, id ?? ''),
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/annotations/${UUID}/comments$`),
    handler: (request, env, clock, [id]) => createComment(request, env, clock, id ?? ''),
  },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/api/comments/${UUID}$`),
    handler: (request, env, clock, [id]) => editComment(request, env, clock, id ?? ''),
  },
  {
    method: 'DELETE',
    pattern: new RegExp(`^/api/comments/${UUID}$`),
    handler: (request, env, clock, [id]) => deleteComment(request, env, clock, id ?? ''),
  },
  {
    method: 'GET',
    pattern: new RegExp(`^/api/images/${UUID}$`),
    handler: (request, env, clock, [id]) => getImage(request, env, clock, id ?? ''),
  },
  { method: 'POST', pattern: /^\/api\/invitations$/, handler: createInvitation },
  { method: 'GET', pattern: /^\/api\/members$/, handler: listMembers },
  {
    method: 'PATCH',
    pattern: new RegExp(`^/api/members/${UUID}$`),
    handler: (request, env, clock, [id]) => setRole(request, env, clock, id ?? ''),
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/members/${UUID}/revoke$`),
    handler: (request, env, clock, [id]) => revokeMember(request, env, clock, id ?? ''),
  },
  {
    method: 'POST',
    pattern: new RegExp(`^/api/members/${UUID}/sign-in-link$`),
    handler: (request, env, clock, [id]) => createSignInLink(request, env, clock, id ?? ''),
  },
];

/** Every /api route requires a valid session except redeeming an invitation and logging out. */
export async function handleRequest(
  request: Request,
  env: Env,
  clock: Clock = () => new Date(),
): Promise<Response> {
  try {
    const { pathname } = new URL(request.url);
    let pathMatched = false;
    for (const route of routes) {
      const match = route.pattern.exec(pathname);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== request.method) continue;
      if (request.method !== 'GET') assertSameOrigin(request, env);
      return await route.handler(request, env, clock, match.slice(1));
    }
    if (pathMatched) throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
    throw new HttpError(404, 'not_found', 'Not found.');
  } catch (error) {
    if (error instanceof HttpError && error.status < 500) return errorResponse(error);
    const reference = crypto.randomUUID().slice(0, 8);
    // Only which request it was and what went wrong, never a body or header: those carry tokens.
    console.error(
      'Server error',
      reference,
      request.method,
      new URL(request.url).pathname,
      error instanceof Error ? error.message : 'unknown',
    );
    return errorResponse(
      error instanceof HttpError ? error : new HttpError(500, 'internal', 'Something went wrong.'),
      reference,
    );
  }
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handleRequest(request, env),
};
