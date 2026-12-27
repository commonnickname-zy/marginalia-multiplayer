// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  call,
  createWorld,
  invite,
  join,
  seedLibrary,
  sessionCookieOf,
  sha,
  type World,
} from './helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

// Some tests start a Worker and database of their own, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let world: World;
let ownerToken: string;
let owner: string;

beforeAll(async () => {
  world = await createWorld();
  ({ ownerToken } = await seedLibrary(world));
  owner = await join(world, ownerToken, 'Hostess');
}, 30_000);

afterAll(async () => {
  await world.dispose();
});

async function newMember(pseudonym: string): Promise<string> {
  return join(world, await invite(world, owner), pseudonym);
}

describe('invitations and sessions', () => {
  it('redeems the owner invitation into an HttpOnly, Secure, SameSite=Strict session', async () => {
    const fresh = await createWorld();
    try {
      const { ownerToken: token } = await seedLibrary(fresh);
      const response = await call(fresh, 'POST', '/api/invitations/redeem', {
        body: { token, pseudonym: 'Ada' },
      });
      expect(response.status).toBe(201);
      const cookie = response.headers.get('Set-Cookie') ?? '';
      expect(cookie).toMatch(/^__Host-session=[A-Za-z0-9_-]{43};/);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Strict');
      expect(cookie).toContain('Path=/');
      expect(cookie).not.toContain('Domain');
      const body = (await response.json()) as { member: { role: string; pseudonym: string } };
      expect(body.member).toMatchObject({ role: 'owner', pseudonym: 'Ada' });
    } finally {
      await fresh.dispose();
    }
  });

  it('reports the signed-in member and library', async () => {
    const response = await call(world, 'GET', '/api/me', { cookie: owner });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      member: { pseudonym: 'Hostess', role: 'owner' },
      library: { name: 'Test Library' },
    });
  });

  it('only lets an invitation be used once', async () => {
    const token = await invite(world, owner);
    await join(world, token, 'Once');
    const again = await call(world, 'POST', '/api/invitations/redeem', {
      body: { token, pseudonym: 'Twice' },
    });
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: { code: 'invalid_invitation' } });
  });

  it('gives the same answer for unknown, used and expired invitations', async () => {
    const used = await invite(world, owner);
    await join(world, used, 'Burned');
    const expired = await invite(world, owner);
    const unknown = 'A'.repeat(43);

    world.now.value = new Date(world.now.value.getTime() + 8 * DAY_MS);
    const messages = new Set<string>();
    try {
      for (const token of [used, expired, unknown]) {
        const response = await call(world, 'POST', '/api/invitations/redeem', {
          body: { token, pseudonym: 'Nobody' },
        });
        expect(response.status).toBe(400);
        const body = (await response.json()) as { error: { code: string; message: string } };
        expect(body.error.code).toBe('invalid_invitation');
        messages.add(body.error.message);
      }
    } finally {
      world.now.value = new Date(world.now.value.getTime() - 8 * DAY_MS);
    }
    expect(messages.size).toBe(1);
  });

  it('rejects malformed tokens and pseudonyms', async () => {
    for (const body of [
      { token: 'short', pseudonym: 'Fine' },
      { token: 'A'.repeat(43), pseudonym: 'x' },
      { token: 'A'.repeat(43), pseudonym: 'y'.repeat(33) },
      { token: 'A'.repeat(43), pseudonym: 'bad\u0000name' },
      { token: 'A'.repeat(43), pseudonym: null },
      'nope',
    ]) {
      const response = await call(world, 'POST', '/api/invitations/redeem', { body });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'invalid_request' } });
    }
  });

  it('does not burn the invitation when the pseudonym is taken (case-insensitive)', async () => {
    const token = await invite(world, owner);
    const taken = await call(world, 'POST', '/api/invitations/redeem', {
      body: { token, pseudonym: 'hOsTeSs' },
    });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ error: { code: 'pseudonym_taken' } });
    expect(taken.headers.get('Set-Cookie')).toBeNull();

    const retry = await call(world, 'POST', '/api/invitations/redeem', {
      body: { token, pseudonym: 'Fresh Name' },
    });
    expect(retry.status).toBe(201);
  });

  it('stores only hashes of tokens', async () => {
    const token = await invite(world, owner);
    const cookie = await join(world, token, 'Hashed');
    const sessionToken = cookie.split('=')[1]!;
    for (const secret of [token, sessionToken, ownerToken]) {
      for (const table of ['invitation', 'session']) {
        const hit = await world.env.DB.prepare(
          `SELECT COUNT(*) AS n FROM ${table} WHERE token_hash = ?1`,
        )
          .bind(secret)
          .first<{ n: number }>();
        expect(hit?.n).toBe(0);
      }
    }
  });

  it('ends a session at logout and clears the cookie', async () => {
    const cookie = await newMember('Leaver');
    const out = await call(world, 'POST', '/api/logout', { cookie });
    expect(out.status).toBe(204);
    expect(out.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
    expect((await call(world, 'GET', '/api/me', { cookie })).status).toBe(401);
  });

  it('expires sessions 90 days after the last visit', async () => {
    const cookie = await newMember('Fleeting');
    const original = world.now.value;
    const visit = (day: number) => {
      world.now.value = new Date(original.getTime() + day * DAY_MS);
      return call(world, 'GET', '/api/me', { cookie });
    };
    try {
      // At most once a day, so that most visits write nothing.
      expect((await visit(0.5)).headers.get('Set-Cookie')).toBeNull();
      for (const day of [89, 178]) {
        const response = await visit(day);
        expect(response.status).toBe(200);
        // The same session, for the browser to keep for as long again.
        expect(sessionCookieOf(response)).toBe(cookie);
        expect(response.headers.get('Set-Cookie')).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
      }
      const late = await visit(178 + 91);
      expect(late.status).toBe(401);
      expect(late.headers.get('Set-Cookie')).toBeNull();
    } finally {
      world.now.value = original;
    }
  });
});

describe('authorization', () => {
  const protectedRoutes: Array<['GET' | 'POST', string, unknown?]> = [
    ['GET', '/api/me'],
    ['GET', '/api/library'],
    ['GET', '/api/books'],
    ['POST', '/api/books', { title: 'T', fileSha256: sha('a') }],
    ['POST', '/api/invitations', {}],
    ['GET', '/api/members'],
    ['POST', '/api/members/00000000-0000-4000-8000-000000000000/revoke'],
    ['POST', '/api/logout'],
  ];

  it('denies every protected route without a session, revealing nothing', async () => {
    for (const [method, path, body] of protectedRoutes) {
      if (path === '/api/logout') continue;
      const response = await call(world, method, path, body === undefined ? {} : { body });
      expect(response.status, `${method} ${path}`).toBe(401);
      expect(await response.json()).toEqual({
        error: { code: 'unauthenticated', message: expect.any(String) },
      });
    }
  });

  it('rejects garbage or unknown session cookies', async () => {
    for (const cookie of ['__Host-session=nope', `__Host-session=${'A'.repeat(43)}`, 'session=x']) {
      expect((await call(world, 'GET', '/api/me', { cookie })).status).toBe(401);
    }
  });

  it('keeps owner routes away from ordinary members', async () => {
    const member = await newMember('Plain');
    const target = (await (await call(world, 'GET', '/api/me', { cookie: owner })).json()) as {
      member: { id: string };
    };
    expect(
      (await call(world, 'POST', '/api/invitations', { cookie: member, body: {} })).status,
    ).toBe(403);
    expect((await call(world, 'GET', '/api/members', { cookie: member })).status).toBe(403);
    const revoke = await call(world, 'POST', `/api/members/${target.member.id}/revoke`, {
      cookie: member,
    });
    expect(revoke.status).toBe(403);
    // The owner is untouched.
    expect((await call(world, 'GET', '/api/me', { cookie: owner })).status).toBe(200);
  });

  it('lets the owner list members and revoke one, cutting off their sessions at once', async () => {
    const cookie = await newMember('Doomed');
    const members = (await (
      await call(world, 'GET', '/api/members', { cookie: owner })
    ).json()) as {
      members: Array<{ id: string; pseudonym: string; revokedAt?: string }>;
    };
    const doomed = members.members.find((m) => m.pseudonym === 'Doomed')!;

    expect((await call(world, 'GET', '/api/books', { cookie })).status).toBe(200);
    const revoke = await call(world, 'POST', `/api/members/${doomed.id}/revoke`, { cookie: owner });
    expect(revoke.status).toBe(204);
    expect((await call(world, 'GET', '/api/books', { cookie })).status).toBe(401);
    expect((await call(world, 'GET', '/api/me', { cookie })).status).toBe(401);

    const after = (await (await call(world, 'GET', '/api/members', { cookie: owner })).json()) as {
      members: Array<{ pseudonym: string; revokedAt?: string }>;
    };
    expect(after.members.find((m) => m.pseudonym === 'Doomed')?.revokedAt).toBeTruthy();

    // The pseudonym stays reserved.
    const token = await invite(world, owner);
    const reuse = await call(world, 'POST', '/api/invitations/redeem', {
      body: { token, pseudonym: 'Doomed' },
    });
    expect(reuse.status).toBe(409);
  });

  it('does not let the owner revoke themselves, or members of another library', async () => {
    const me = (await (await call(world, 'GET', '/api/me', { cookie: owner })).json()) as {
      member: { id: string };
    };
    expect(
      (await call(world, 'POST', `/api/members/${me.member.id}/revoke`, { cookie: owner })).status,
    ).toBe(400);

    const other = await createWorld();
    try {
      const { ownerToken: otherToken } = await seedLibrary(other, 'Other');
      await join(other, otherToken, 'Stranger');
      const stranger = (await other.env.DB.prepare(
        "SELECT id FROM member WHERE pseudonym = 'Stranger'",
      ).first<{ id: string }>())!;
      // Same ids can never match across libraries: the lookup is scoped to the owner's library.
      const response = await call(world, 'POST', `/api/members/${stranger.id}/revoke`, {
        cookie: owner,
      });
      expect(response.status).toBe(404);
    } finally {
      await other.dispose();
    }
  });
});

describe('request hygiene', () => {
  it('refuses mutations without a matching Origin', async () => {
    const noOrigin = await call(world, 'POST', '/api/logout', { cookie: owner, origin: null });
    expect(noOrigin.status).toBe(403);
    const wrong = await call(world, 'POST', '/api/logout', {
      cookie: owner,
      origin: 'https://evil.example',
    });
    expect(wrong.status).toBe(403);
    expect((await call(world, 'GET', '/api/me', { cookie: owner })).status).toBe(200);
  });

  it('accepts only configured extra origins', async () => {
    const dev = await createWorld({ ALLOWED_ORIGINS: 'http://localhost:5173' });
    try {
      const { ownerToken: token } = await seedLibrary(dev);
      const response = await call(dev, 'POST', '/api/invitations/redeem', {
        origin: 'http://localhost:5173',
        body: { token, pseudonym: 'Dev' },
      });
      expect(response.status).toBe(201);
    } finally {
      await dev.dispose();
    }
  });

  it('uses a non-Secure session cookie only when explicitly in dev mode', async () => {
    const dev = await createWorld({ DEV_INSECURE_COOKIES: 'true' });
    try {
      const { ownerToken: token } = await seedLibrary(dev);
      const response = await call(dev, 'POST', '/api/invitations/redeem', {
        body: { token, pseudonym: 'Dev' },
      });
      const cookie = response.headers.get('Set-Cookie') ?? '';
      expect(cookie).toMatch(/^session=/);
      expect(cookie).not.toContain('Secure');
      expect(cookie).toContain('HttpOnly');
      expect(sessionCookieOf(response)).toMatch(/^session=/);
    } finally {
      await dev.dispose();
    }
  });

  it('requires JSON bodies and caps their size', async () => {
    const form = await call(world, 'POST', '/api/books', {
      cookie: owner,
      rawBody: 'title=x',
      contentType: 'application/x-www-form-urlencoded',
    });
    expect(form.status).toBe(415);
    const text = await call(world, 'POST', '/api/books', {
      cookie: owner,
      rawBody: '{}',
      contentType: 'text/plain',
    });
    expect(text.status).toBe(415);
    const big = await call(world, 'POST', '/api/books', {
      cookie: owner,
      body: { title: 'x'.repeat(10_000), fileSha256: sha('b') },
    });
    expect(big.status).toBe(413);
    const bad = await call(world, 'POST', '/api/books', { cookie: owner, rawBody: '{nope' });
    expect(bad.status).toBe(400);
  });

  it('returns JSON errors with no-store caching for unknown routes and methods', async () => {
    const missing = await call(world, 'GET', '/api/nothing', { cookie: owner });
    expect(missing.status).toBe(404);
    expect(missing.headers.get('Cache-Control')).toBe('no-store');
    const wrongMethod = await call(world, 'POST', '/api/me', { cookie: owner });
    expect(wrongMethod.status).toBe(405);
    const me = await call(world, 'GET', '/api/me', { cookie: owner });
    expect(me.headers.get('Cache-Control')).toBe('no-store');
    expect(me.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});

describe('shared shelf', () => {
  it('stores metadata only and de-duplicates by file hash', async () => {
    const reader = await newMember('Shelver');
    const first = await call(world, 'POST', '/api/books', {
      cookie: reader,
      body: { title: '  Middlemarch ', author: 'George Eliot', fileSha256: sha('c1') },
    });
    expect(first.status).toBe(201);
    const created = (await first.json()) as {
      created: boolean;
      book: { id: string; title: string; author: string; fileSha256: string };
    };
    expect(created.created).toBe(true);
    expect(created.book).toMatchObject({ title: 'Middlemarch', author: 'George Eliot' });

    const second = await call(world, 'POST', '/api/books', {
      cookie: owner,
      body: { title: 'Another title', fileSha256: sha('c1') },
    });
    expect(second.status).toBe(200);
    const again = (await second.json()) as {
      created: boolean;
      book: { id: string; title: string };
    };
    expect(again.created).toBe(false);
    expect(again.book).toMatchObject({ id: created.book.id, title: 'Middlemarch' });

    const list = (await (await call(world, 'GET', '/api/books', { cookie: owner })).json()) as {
      books: Array<{ fileSha256: string }>;
    };
    expect(list.books.filter((b) => b.fileSha256 === sha('c1'))).toHaveLength(1);
  });

  it('validates book input', async () => {
    for (const body of [
      { title: '', fileSha256: sha('d') },
      { title: 'T', fileSha256: 'not-a-hash' },
      { title: 'x'.repeat(201), fileSha256: sha('d') },
      { title: 'T', author: 'y'.repeat(201), fileSha256: sha('d') },
      { fileSha256: sha('d') },
    ]) {
      const response = await call(world, 'POST', '/api/books', { cookie: owner, body });
      expect(response.status).toBe(400);
    }
  });

  it('never shows one library the books of another', async () => {
    const book = { title: 'Private to A', fileSha256: sha('e1') };
    await call(world, 'POST', '/api/books', { cookie: owner, body: book });

    // A second library inside the same database, as if two groups shared one deployment.
    const { ownerToken: otherToken } = await seedLibrary(world, 'Library B');
    const other = await join(world, otherToken, 'Bee');
    const list = (await (await call(world, 'GET', '/api/books', { cookie: other })).json()) as {
      books: unknown[];
    };
    expect(list.books).toEqual([]);

    const added = await call(world, 'POST', '/api/books', {
      cookie: other,
      body: { title: 'B copy', fileSha256: book.fileSha256 },
    });
    expect(added.status).toBe(201);
    const mine = (await (await call(world, 'GET', '/api/books', { cookie: owner })).json()) as {
      books: Array<{ title: string }>;
    };
    expect(mine.books.map((b) => b.title)).not.toContain('B copy');
    const members = (await (
      await call(world, 'GET', '/api/members', { cookie: other })
    ).json()) as {
      members: Array<{ pseudonym: string }>;
    };
    expect(members.members.map((m) => m.pseudonym)).toEqual(['Bee']);
  });
});
