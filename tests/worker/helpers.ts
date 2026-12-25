import { readdirSync, readFileSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { handleRequest } from '../../worker';
import type { Env } from '../../worker/http';
import { hashToken, newId, randomToken } from '../../worker/tokens';

const ORIGIN = 'https://marginalia.test';
const MIGRATIONS = new URL('../../migrations/', import.meta.url);

export interface World {
  env: Env;
  /** The current test time; assign to move the clock. */
  now: { value: Date };
  dispose: () => Promise<void>;
}

export interface CallOptions {
  body?: unknown;
  cookie?: string | undefined;
  origin?: string | null;
  contentType?: string | null;
  rawBody?: string;
  /** Sets CF-Connecting-IP, as Cloudflare's edge does. */
  ip?: string;
}

/** A real (local) D1 database from Miniflare, migrated with the repository's SQL files. */
export async function createWorld(extraEnv: Partial<Env> = {}): Promise<World> {
  const mf = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("ok"); } }',
    d1Databases: { DB: 'test-db' },
  });
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  const files = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = readFileSync(new URL(file, MIGRATIONS), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    for (const statement of sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await DB.prepare(statement).run();
    }
  }
  return {
    env: { DB, ...extraEnv },
    now: { value: new Date('2030-01-01T12:00:00.000Z') },
    dispose: () => mf.dispose(),
  };
}

export async function call(
  world: World,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  options: CallOptions = {},
): Promise<Response> {
  const headers = new Headers();
  if (options.origin !== null && (method !== 'GET' || options.origin)) {
    headers.set('Origin', options.origin ?? ORIGIN);
  }
  if (options.cookie) headers.set('Cookie', options.cookie);
  if (options.ip) headers.set('CF-Connecting-IP', options.ip);
  const raw =
    options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  if (raw !== undefined && options.contentType !== null) {
    headers.set('Content-Type', options.contentType ?? 'application/json');
  }
  const request = new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(raw !== undefined ? { body: raw } : {}),
  });
  return handleRequest(request, world.env, () => world.now.value);
}

/** Creates a library and an owner invitation, as scripts/bootstrap-owner.mjs does. */
export async function seedLibrary(
  world: World,
  name = 'Test Library',
  expiresAt = '2031-01-01T00:00:00.000Z',
): Promise<{ libraryId: string; ownerToken: string }> {
  const libraryId = newId();
  const ownerToken = randomToken();
  await world.env.DB.batch([
    world.env.DB.prepare('INSERT INTO library (id, name, created_at) VALUES (?1, ?2, ?3)').bind(
      libraryId,
      name,
      world.now.value.toISOString(),
    ),
    world.env.DB.prepare(
      `INSERT INTO invitation (id, library_id, token_hash, role, expires_at, created_at)
       VALUES (?1, ?2, ?3, 'owner', ?4, ?5)`,
    ).bind(
      newId(),
      libraryId,
      await hashToken(ownerToken),
      expiresAt,
      world.now.value.toISOString(),
    ),
  ]);
  return { libraryId, ownerToken };
}

/** Redeems `token` and returns the session cookie header value (`name=value`). */
export async function join(world: World, token: string, pseudonym: string): Promise<string> {
  const response = await call(world, 'POST', '/api/invitations/redeem', {
    body: { token, pseudonym },
  });
  if (response.status !== 201) {
    throw new Error(`redeem failed: ${response.status} ${await response.text()}`);
  }
  return sessionCookieOf(response)!;
}

export function sessionCookieOf(response: Response): string | undefined {
  return response.headers.get('Set-Cookie')?.split(';')[0];
}

export async function invite(world: World, ownerCookie: string): Promise<string> {
  const response = await call(world, 'POST', '/api/invitations', {
    cookie: ownerCookie,
    body: {},
  });
  const { invitation } = (await response.json()) as { invitation: { token: string } };
  return invitation.token;
}

export const sha = (seed: string) => seed.padEnd(64, '0').slice(0, 64);
