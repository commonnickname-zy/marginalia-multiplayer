import {
  parseRedeemRequest,
  parseSetColorRequest,
  type LibraryDto,
  type MeResponse,
  type MemberDto,
  type Role,
} from '../../shared/api';
import {
  authenticate,
  clearedSessionCookie,
  readSessionToken,
  renewSession,
  requireMember,
  requireMemberToWrite,
  sessionCookie,
  sessionExpiry,
  type Principal,
} from '../auth';
import { HttpError, json, noContent, readJson, type Clock, type Env } from '../http';
import { assertBelowLimit, clientSubject, consume, LIMITS } from '../rateLimit';
import { hashToken, newId, randomToken } from '../tokens';

interface LibraryRow {
  id: string;
  name: string;
  created_at: string;
}

const toLibraryDto = (row: LibraryRow): LibraryDto => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at,
});

async function loadLibrary(env: Env, libraryId: string): Promise<LibraryDto> {
  const row = await env.DB.prepare('SELECT id, name, created_at FROM library WHERE id = ?1')
    .bind(libraryId)
    .first<LibraryRow>();
  if (!row) throw new HttpError(404, 'not_found', 'Library not found.');
  return toLibraryDto(row);
}

const invalidLink = (name: 'invitation' | 'sign-in link') =>
  new HttpError(
    400,
    'invalid_invitation',
    `This ${name} is not valid. It may have expired or already been used.`,
  );

/**
 * Public. Redeems a one-use link and starts a session: an invitation creates the member, a sign-in
 * link brings back the member it was made for. Failed attempts count against a per-address
 * allowance; successful sign-ins do not.
 */
export async function redeemInvitation(
  request: Request,
  env: Env,
  clock: Clock,
): Promise<Response> {
  const limited = env.DEV_NO_IP_RATE_LIMIT !== 'true';
  const subject = await clientSubject(request);
  if (limited) await assertBelowLimit(env, clock, LIMITS.redeemFailure, subject);
  try {
    return await redeem(request, env, clock);
  } catch (error) {
    if (limited && error instanceof HttpError && error.status < 500) {
      await consume(env, clock, LIMITS.redeemFailure, subject);
    }
    throw error;
  }
}

async function redeem(request: Request, env: Env, clock: Clock): Promise<Response> {
  const parsed = parseRedeemRequest(await readJson(request));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  const { token, pseudonym } = parsed.value;

  const now = clock();
  const sessionToken = randomToken();
  const attempt: Attempt = {
    nowIso: now.toISOString(),
    tokenHash: await hashToken(token),
    sessionId: newId(),
    sessionHash: await hashToken(sessionToken),
    sessionExpires: sessionExpiry(now).toISOString(),
  };
  if (pseudonym === undefined) await signBackIn(env, attempt);
  else await joinAs(env, attempt, pseudonym);

  const row = await env.DB.prepare(
    `SELECT m.id, m.pseudonym, m.role, m.color, l.id AS library_id, l.name, l.created_at
       FROM session s JOIN member m ON m.id = s.member_id JOIN library l ON l.id = m.library_id
      WHERE s.id = ?1`,
  )
    .bind(attempt.sessionId)
    .first<{
      id: string;
      pseudonym: string;
      role: Role;
      color: string | null;
      library_id: string;
      name: string;
      created_at: string;
    }>();
  if (!row) throw new HttpError(500, 'internal', 'Could not complete sign-in.');

  const body: MeResponse = {
    member: {
      id: row.id,
      pseudonym: row.pseudonym,
      role: row.role,
      ...(row.color ? { color: row.color } : {}),
    },
    library: { id: row.library_id, name: row.name, createdAt: row.created_at },
  };
  return json(body, 201, { 'Set-Cookie': sessionCookie(env, sessionToken) });
}

interface Attempt {
  nowIso: string;
  tokenHash: string;
  sessionId: string;
  sessionHash: string;
  sessionExpires: string;
}

/**
 * One transaction: the member is only created if the invitation is still usable, and the invitation
 * is only consumed together with it, so a taken pseudonym does not burn the invite.
 */
async function joinAs(env: Env, attempt: Attempt, pseudonym: string): Promise<void> {
  const { nowIso, tokenHash, sessionId, sessionHash, sessionExpires } = attempt;
  const memberId = newId();
  let results;
  try {
    results = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO member (id, library_id, pseudonym, role, created_at)
         SELECT ?1, library_id, ?2, role, ?3 FROM invitation
          WHERE token_hash = ?4 AND member_id IS NULL
            AND redeemed_at IS NULL AND expires_at > ?3`,
      ).bind(memberId, pseudonym, nowIso, tokenHash),
      env.DB.prepare(
        `UPDATE invitation SET redeemed_at = ?1, redeemed_by = ?2
          WHERE token_hash = ?3 AND redeemed_at IS NULL AND expires_at > ?1
            AND EXISTS (SELECT 1 FROM member WHERE id = ?2)`,
      ).bind(nowIso, memberId, tokenHash),
      env.DB.prepare(
        `INSERT INTO session (id, member_id, token_hash, created_at, expires_at)
         SELECT ?1, id, ?2, ?3, ?4 FROM member WHERE id = ?5`,
      ).bind(sessionId, sessionHash, nowIso, sessionExpires, memberId),
    ]);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new HttpError(409, 'pseudonym_taken', 'That pseudonym is already taken.');
    }
    throw error;
  }
  if (results[0]?.meta.changes !== 1) throw invalidLink('invitation');
}

/**
 * The link names the member, never the request. One transaction, so the link starts one session at
 * most, and none for a member revoked since it was made.
 */
async function signBackIn(env: Env, attempt: Attempt): Promise<void> {
  const { nowIso, tokenHash, sessionId, sessionHash, sessionExpires } = attempt;
  const [started] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO session (id, member_id, token_hash, created_at, expires_at)
       SELECT ?1, m.id, ?2, ?3, ?4 FROM invitation i JOIN member m ON m.id = i.member_id
        WHERE i.token_hash = ?5 AND i.redeemed_at IS NULL AND i.expires_at > ?3
          AND m.revoked_at IS NULL`,
    ).bind(sessionId, sessionHash, nowIso, sessionExpires, tokenHash),
    env.DB.prepare(
      `UPDATE invitation SET redeemed_at = ?1, redeemed_by = member_id
        WHERE token_hash = ?2 AND EXISTS (SELECT 1 FROM session WHERE id = ?3)`,
    ).bind(nowIso, tokenHash, sessionId),
  ]);
  if (started?.meta.changes !== 1) throw invalidLink('sign-in link');
}

async function describeSelf(
  env: Env,
  principal: Principal,
  headers: HeadersInit = {},
): Promise<Response> {
  const member: MemberDto = {
    id: principal.memberId,
    pseudonym: principal.pseudonym,
    role: principal.role,
    ...(principal.color ? { color: principal.color } : {}),
  };
  const body: MeResponse = { member, library: await loadLibrary(env, principal.libraryId) };
  return json(body, 200, headers);
}

/** The app asks this whenever it is opened, which makes it the place to renew the session. */
export async function getMe(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireMember(request, env, clock);
  return describeSelf(env, principal, await renewSession(request, env, clock, principal));
}

/** Changes the caller's own colour; nobody can change another member's. */
export async function setColor(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireMemberToWrite(request, env, clock);
  const parsed = parseSetColorRequest(await readJson(request));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  const { color } = parsed.value;
  await env.DB.prepare('UPDATE member SET color = ?1 WHERE id = ?2')
    .bind(color, principal.memberId)
    .run();
  return describeSelf(env, { ...principal, color });
}

export async function getLibrary(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireMember(request, env, clock);
  return json(await loadLibrary(env, principal.libraryId));
}

/** Revokes the presented session (if any) and always clears the cookie. */
export async function logout(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await authenticate(request, env, clock);
  const token = readSessionToken(request, env);
  if (principal && token) {
    await env.DB.prepare('UPDATE session SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL')
      .bind(clock().toISOString(), principal.sessionId)
      .run();
  }
  return noContent({ 'Set-Cookie': clearedSessionCookie(env) });
}
