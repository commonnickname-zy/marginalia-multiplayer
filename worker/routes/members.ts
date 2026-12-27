import {
  LIMITS,
  parseCreateInvitationRequest,
  parseSetRoleRequest,
  type CreateInvitationResponse,
  type MemberOverview,
  type MembersResponse,
  type Role,
} from '../../shared/api';
import { requireOwner, requireOwnerToWrite } from '../auth';
import { HttpError, json, noContent, readJson, type Clock, type Env } from '../http';
import { hashToken, newId, randomToken } from '../tokens';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export async function createInvitation(
  request: Request,
  env: Env,
  clock: Clock,
): Promise<Response> {
  const principal = await requireOwnerToWrite(request, env, clock);
  const parsed = parseCreateInvitationRequest(await readJson(request));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);

  const now = clock();
  const expiresAt = new Date(now.getTime() + parsed.value.expiresInDays * DAY_MS).toISOString();
  const token = randomToken();
  const id = newId();
  await env.DB.prepare(
    `INSERT INTO invitation (id, library_id, token_hash, role, expires_at, created_by, created_at)
     VALUES (?1, ?2, ?3, 'member', ?4, ?5, ?6)`,
  )
    .bind(
      id,
      principal.libraryId,
      await hashToken(token),
      expiresAt,
      principal.memberId,
      now.toISOString(),
    )
    .run();

  const body: CreateInvitationResponse = { invitation: { id, token, expiresAt } };
  return json(body, 201);
}

/**
 * Makes a one-use link that signs a member of the owner's library back in, on a browser that has
 * lost its session. A new link cancels the member's earlier unused one, so that a link sent to the
 * wrong place can be called back.
 */
export async function createSignInLink(
  request: Request,
  env: Env,
  clock: Clock,
  memberId: string,
): Promise<Response> {
  const principal = await requireOwnerToWrite(request, env, clock);
  const now = clock();
  const expiresAt = new Date(now.getTime() + LIMITS.signInLinkHours * HOUR_MS).toISOString();
  const token = randomToken();
  const id = newId();
  const [, created] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE invitation SET expires_at = ?1
        WHERE member_id = ?2 AND library_id = ?3 AND redeemed_at IS NULL AND expires_at > ?1`,
    ).bind(now.toISOString(), memberId, principal.libraryId),
    env.DB.prepare(
      `INSERT INTO invitation
         (id, library_id, token_hash, role, expires_at, created_by, created_at, member_id)
       SELECT ?1, library_id, ?2, role, ?3, ?4, ?5, id FROM member
        WHERE id = ?6 AND library_id = ?7 AND revoked_at IS NULL`,
    ).bind(
      id,
      await hashToken(token),
      expiresAt,
      principal.memberId,
      now.toISOString(),
      memberId,
      principal.libraryId,
    ),
  ]);
  if (created?.meta.changes !== 1) {
    throw new HttpError(404, 'not_found', 'There is no such member, or they were revoked.');
  }

  const body: CreateInvitationResponse = { invitation: { id, token, expiresAt } };
  return json(body, 201);
}

interface MemberRow {
  id: string;
  pseudonym: string;
  role: Role;
  color: string | null;
  created_at: string;
  revoked_at: string | null;
}

export async function listMembers(request: Request, env: Env, clock: Clock): Promise<Response> {
  const principal = await requireOwner(request, env, clock);
  const { results } = await env.DB.prepare(
    `SELECT id, pseudonym, role, color, created_at, revoked_at FROM member
      WHERE library_id = ?1 ORDER BY created_at, id`,
  )
    .bind(principal.libraryId)
    .all<MemberRow>();
  const members: MemberOverview[] = results.map((row) => ({
    id: row.id,
    pseudonym: row.pseudonym,
    role: row.role,
    ...(row.color ? { color: row.color } : {}),
    createdAt: row.created_at,
    ...(row.revoked_at ? { revokedAt: row.revoked_at } : {}),
  }));
  const body: MembersResponse = { members };
  return json(body);
}

/**
 * Makes another member an owner, or an owner an ordinary member. Nobody changes their own role, and
 * whoever changes another's must still be an owner when it is written: so one owner always remains,
 * even if two of them demote each other at the same moment.
 */
export async function setRole(
  request: Request,
  env: Env,
  clock: Clock,
  memberId: string,
): Promise<Response> {
  const principal = await requireOwnerToWrite(request, env, clock);
  const parsed = parseSetRoleRequest(await readJson(request));
  if (!parsed.ok) throw new HttpError(400, 'invalid_request', parsed.message);
  if (memberId === principal.memberId) {
    throw new HttpError(400, 'invalid_request', 'Only another owner can change your role.');
  }
  const { meta } = await env.DB.prepare(
    `UPDATE member SET role = ?1
      WHERE id = ?2 AND library_id = ?3 AND revoked_at IS NULL
        AND EXISTS (SELECT 1 FROM member
                     WHERE id = ?4 AND role = 'owner' AND revoked_at IS NULL)`,
  )
    .bind(parsed.value.role, memberId, principal.libraryId, principal.memberId)
    .run();
  if (meta.changes !== 1) {
    throw new HttpError(404, 'not_found', 'There is no such member, or they were revoked.');
  }
  return noContent();
}

/** Revokes a member and every session they hold. Scoped to the owner's own library. */
export async function revokeMember(
  request: Request,
  env: Env,
  clock: Clock,
  memberId: string,
): Promise<Response> {
  const principal = await requireOwnerToWrite(request, env, clock);
  if (memberId === principal.memberId) {
    throw new HttpError(400, 'invalid_request', 'The owner cannot revoke themselves.');
  }
  const target = await env.DB.prepare('SELECT id FROM member WHERE id = ?1 AND library_id = ?2')
    .bind(memberId, principal.libraryId)
    .first();
  if (!target) throw new HttpError(404, 'not_found', 'Member not found.');

  const now = clock().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE member SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL').bind(
      now,
      memberId,
    ),
    env.DB.prepare(
      'UPDATE session SET revoked_at = ?1 WHERE member_id = ?2 AND revoked_at IS NULL',
    ).bind(now, memberId),
  ]);
  return noContent();
}
