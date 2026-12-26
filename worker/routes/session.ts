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

const invalidInvitation = () =>
  new HttpError(
    400,
    'invalid_invitation',
    'This invitation is not valid. It may have expired or already been used.',
  );

/**
 * Public. Redeems a one-use invitation, creates the member and starts a session. Failed attempts
 * count against a per-address allowance; successful sign-ins do not.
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
  const nowIso = now.toISOString();
  const tokenHash = await hashToken(token);
  const memberId = newId();
  const sessionToken = randomToken();

  // One transaction: the member is only created if the invitation is still usable, and the
  // invitation is only consumed together with it, so a taken pseudonym does not burn the invite.
  let results;
  try {
    results = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO member (id, library_id, pseudonym, role, created_at)
         SELECT ?1, library_id, ?2, role, ?3 FROM invitation
          WHERE token_hash = ?4 AND redeemed_at IS NULL AND expires_at > ?3`,
      ).bind(memberId, pseudonym, nowIso, tokenHash),
      env.DB.prepare(
        `UPDATE invitation SET redeemed_at = ?1, redeemed_by = ?2
          WHERE token_hash = ?3 AND redeemed_at IS NULL AND expires_at > ?1
            AND EXISTS (SELECT 1 FROM member WHERE id = ?2)`,
      ).bind(nowIso, memberId, tokenHash),
      env.DB.prepare(
        `INSERT INTO session (id, member_id, token_hash, created_at, expires_at)
         SELECT ?1, id, ?2, ?3, ?4 FROM member WHERE id = ?5`,
      ).bind(
        newId(),
        await hashToken(sessionToken),
        nowIso,
        sessionExpiry(now).toISOString(),
        memberId,
      ),
    ]);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new HttpError(409, 'pseudonym_taken', 'That pseudonym is already taken.');
    }
    throw error;
  }
  if (results[0]?.meta.changes !== 1) throw invalidInvitation();

  const row = await env.DB.prepare(
    `SELECT m.id, m.pseudonym, m.role, l.id AS library_id, l.name, l.created_at
       FROM member m JOIN library l ON l.id = m.library_id WHERE m.id = ?1`,
  )
    .bind(memberId)
    .first<{
      id: string;
      pseudonym: string;
      role: Role;
      library_id: string;
      name: string;
      created_at: string;
    }>();
  if (!row) throw new HttpError(500, 'internal', 'Could not complete sign-in.');

  const body: MeResponse = {
    member: { id: row.id, pseudonym: row.pseudonym, role: row.role },
    library: { id: row.library_id, name: row.name, createdAt: row.created_at },
  };
  return json(body, 201, { 'Set-Cookie': sessionCookie(env, sessionToken) });
}

async function describeSelf(env: Env, principal: Principal): Promise<Response> {
  const member: MemberDto = {
    id: principal.memberId,
    pseudonym: principal.pseudonym,
    role: principal.role,
    ...(principal.color ? { color: principal.color } : {}),
  };
  const body: MeResponse = { member, library: await loadLibrary(env, principal.libraryId) };
  return json(body);
}

export async function getMe(request: Request, env: Env, clock: Clock): Promise<Response> {
  return describeSelf(env, await requireMember(request, env, clock));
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
