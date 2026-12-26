import type { Role } from '../shared/api';
import { HttpError, type Clock, type Env } from './http';
import { consume, LIMITS } from './rateLimit';
import { hashToken } from './tokens';

export const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The authenticated caller. Always derived from the session, never from the request body. */
export interface Principal {
  sessionId: string;
  memberId: string;
  libraryId: string;
  pseudonym: string;
  role: Role;
  color: string | null;
}

const insecure = (env: Env) => env.DEV_INSECURE_COOKIES === 'true';

// The __Host- prefix makes browsers insist on Secure, Path=/ and no Domain attribute.
const cookieName = (env: Env) => (insecure(env) ? 'session' : '__Host-session');

export function sessionCookie(env: Env, token: string): string {
  return [
    `${cookieName(env)}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    ...(insecure(env) ? [] : ['Secure']),
    `Max-Age=${(SESSION_DAYS * DAY_MS) / 1000}`,
  ].join('; ');
}

export function clearedSessionCookie(env: Env): string {
  return [
    `${cookieName(env)}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    ...(insecure(env) ? [] : ['Secure']),
    'Max-Age=0',
  ].join('; ');
}

export const sessionExpiry = (now: Date): Date => new Date(now.getTime() + SESSION_DAYS * DAY_MS);

export function readSessionToken(request: Request, env: Env): string | null {
  const name = cookieName(env);
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=') || null;
  }
  return null;
}

interface PrincipalRow {
  session_id: string;
  member_id: string;
  library_id: string;
  pseudonym: string;
  role: Role;
  color: string | null;
}

export async function authenticate(
  request: Request,
  env: Env,
  clock: Clock,
): Promise<Principal | null> {
  const token = readSessionToken(request, env);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, m.id AS member_id, m.library_id, m.pseudonym, m.role, m.color
       FROM session s JOIN member m ON m.id = s.member_id
      WHERE s.token_hash = ?1 AND s.revoked_at IS NULL AND s.expires_at > ?2
        AND m.revoked_at IS NULL`,
  )
    .bind(await hashToken(token), clock().toISOString())
    .first<PrincipalRow>();
  if (!row) return null;
  return {
    sessionId: row.session_id,
    memberId: row.member_id,
    libraryId: row.library_id,
    pseudonym: row.pseudonym,
    role: row.role,
    color: row.color,
  };
}

export async function requireMember(request: Request, env: Env, clock: Clock): Promise<Principal> {
  const principal = await authenticate(request, env, clock);
  if (!principal) throw new HttpError(401, 'unauthenticated', 'Sign-in required.');
  return principal;
}

export async function requireOwner(request: Request, env: Env, clock: Clock): Promise<Principal> {
  const principal = await requireMember(request, env, clock);
  if (principal.role !== 'owner') {
    throw new HttpError(403, 'forbidden', 'Only the library owner can do this.');
  }
  return principal;
}

/** Like `requireMember`, and counts the request against the member's write allowance. */
export async function requireMemberToWrite(
  request: Request,
  env: Env,
  clock: Clock,
): Promise<Principal> {
  const principal = await requireMember(request, env, clock);
  await consume(env, clock, LIMITS.write, principal.memberId);
  return principal;
}

export async function requireOwnerToWrite(
  request: Request,
  env: Env,
  clock: Clock,
): Promise<Principal> {
  const principal = await requireOwner(request, env, clock);
  await consume(env, clock, LIMITS.write, principal.memberId);
  return principal;
}
