// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  ApiErrorBody,
  BookDto,
  CreateAnnotationResponse,
  LibraryExport,
  MemberOverview,
} from '../../shared/api';
import { routes } from '../../worker';
import { PRIVATE_ROUTES } from '../../scripts/check-live.mjs';
import { LIMITS } from '../../worker/rateLimit';
import { call, createWorld, invite, join, seedLibrary, sha, type World } from './helpers';

// Some tests start a Worker and database of their own, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let world: World;
let owner: string;
let ada: string;
let adaId: string;
let bookId: string;

const uuid = () => crypto.randomUUID();
const CFI = 'epubcfi(/6/8!/4/2/4,/1:0,/1:12)';

beforeAll(async () => {
  world = await createWorld();
  const { ownerToken } = await seedLibrary(world);
  owner = await join(world, ownerToken, 'Hostess');
  ada = await join(world, await invite(world, owner), 'Ada');
  const members = await call(world, 'GET', '/api/members', { cookie: owner });
  const list = ((await members.json()) as { members: MemberOverview[] }).members;
  adaId = list.find((member) => member.pseudonym === 'Ada')!.id;
  const added = await call(world, 'POST', '/api/books', {
    cookie: owner,
    body: { title: 'A Book', author: 'Someone', fileSha256: sha('b1') },
  });
  bookId = ((await added.json()) as { book: BookDto }).book.id;
}, 30_000);

afterAll(async () => {
  await world.dispose();
});

const post = (cookie: string, path: string, body: unknown) =>
  call(world, 'POST', path, { cookie, body });

async function note(cookie: string, text: string, quote = 'a quoted passage') {
  world.now.value = new Date(world.now.value.getTime() + 1000); // keeps creation order unambiguous
  const response = await post(cookie, `/api/books/${bookId}/annotations`, {
    id: uuid(),
    commentId: uuid(),
    cfiRange: CFI,
    quote,
    body: text,
  });
  expect(response.status).toBe(201);
  return (await response.json()) as CreateAnnotationResponse;
}

describe('a fault in the server', () => {
  it('is logged under a reference that the reply carries, without its cause or any token', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const DB = {
      prepare: () => {
        throw new Error('D1_ERROR: no such table');
      },
    };
    const broken = { ...world, env: { ...world.env, DB: DB as unknown as D1Database } };
    const response = await call(broken, 'GET', `/api/books/${bookId}/annotations`, { cookie: ada });
    const logged = log.mock.calls.flat().join(' ');
    log.mockRestore();

    expect(response.status).toBe(500);
    const { error } = (await response.json()) as ApiErrorBody;
    expect(error).toEqual({
      code: 'internal',
      message: 'Something went wrong.',
      reference: expect.stringMatching(/^[0-9a-f]{8}$/) as string,
    });
    expect(logged).toBe(
      `Server error ${error.reference} GET /api/books/${bookId}/annotations D1_ERROR: no such table`,
    );
  });

  it('has no reference when the request was simply refused', async () => {
    const response = await call(world, 'GET', '/api/me');
    expect(((await response.json()) as ApiErrorBody).error).not.toHaveProperty('reference');
  });
});

describe('the check of a live deployment', () => {
  it('knows every private route', () => {
    const matching = routes.map((route) =>
      PRIVATE_ROUTES.filter(
        ([method, path]) => method === route.method && route.pattern.test(path),
      ),
    );
    expect(matching.map((found) => found.length)).toEqual(routes.map((r) => (r.public ? 0 : 1)));
    expect(PRIVATE_ROUTES).toHaveLength(matching.flat().length);
  });
});

describe('private by default', () => {
  const concrete = (pattern: RegExp): string => {
    // Turn the route's regular expression into a real path by filling in a UUID for each group.
    return pattern.source
      .replace(/^\^/, '')
      .replace(/\$$/, '')
      .replace(/\(\[0-9a-f-\]\{36\}\)/g, uuid())
      .replaceAll('\\/', '/');
  };

  it('registers exactly two routes that work without a session', () => {
    const open = routes.filter((route) => route.public).map((route) => route.pattern.source);
    expect(open).toEqual(['^\\/api\\/invitations\\/redeem$', '^\\/api\\/logout$']);
  });

  it.each(
    routes
      .filter((route) => !route.public)
      .map((route) => [route.method, route.pattern.source, route] as const),
  )('%s %s answers 401 to an anonymous caller', async (_method, _pattern, route) => {
    const path = concrete(route.pattern);
    const response = await call(world, route.method, path, {
      body: route.method === 'GET' ? undefined : {},
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
    // Authentication comes first, so an unknown id looks the same as a real one.
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('answers 401 for a revoked member too', async () => {
    const stranger = await join(world, await invite(world, owner), 'Leaver');
    const members = await call(world, 'GET', '/api/members', { cookie: owner });
    const leaver = ((await members.json()) as { members: MemberOverview[] }).members.find(
      (m) => m.pseudonym === 'Leaver',
    )!;
    await post(owner, `/api/members/${leaver.id}/revoke`, {});
    for (const route of routes.filter((r) => !r.public && r.method === 'GET')) {
      const response = await call(world, 'GET', concrete(route.pattern), { cookie: stranger });
      expect(response.status).toBe(401);
    }
  });

  it('does not expose unknown API paths or methods with data', async () => {
    expect((await call(world, 'GET', '/api/nope')).status).toBe(404);
    expect((await call(world, 'DELETE', '/api/me', { cookie: owner })).status).toBe(405);
  });
});

describe('rate limiting', () => {
  it('limits a member’s writes per window and says when to retry', async () => {
    const fresh = await createWorld();
    try {
      const { ownerToken } = await seedLibrary(fresh);
      const cookie = await join(fresh, ownerToken, 'Busy');
      let last = 0;
      for (let i = 0; i < LIMITS.write.max; i++) {
        last = (await call(fresh, 'POST', '/api/books', { cookie, body: {} })).status;
        expect(last).toBe(400); // counted even though invalid
      }
      const blocked = await call(fresh, 'POST', '/api/books', { cookie, body: {} });
      expect(blocked.status).toBe(429);
      expect(await blocked.json()).toMatchObject({ error: { code: 'rate_limited' } });
      const wait = Number(blocked.headers.get('Retry-After'));
      expect(wait).toBeGreaterThanOrEqual(1);
      expect(wait).toBeLessThanOrEqual(LIMITS.write.windowSeconds);

      // Reads are not limited, and the next window starts fresh.
      expect((await call(fresh, 'GET', '/api/books', { cookie })).status).toBe(200);
      fresh.now.value = new Date(fresh.now.value.getTime() + LIMITS.write.windowSeconds * 1000);
      expect((await call(fresh, 'POST', '/api/books', { cookie, body: {} })).status).toBe(400);
    } finally {
      await fresh.dispose();
    }
  }, 30_000);

  it('counts each member separately', async () => {
    const fresh = await createWorld();
    try {
      const { ownerToken } = await seedLibrary(fresh);
      const first = await join(fresh, ownerToken, 'First');
      const second = await join(fresh, await invite(fresh, first), 'Second');
      for (let i = 0; i < LIMITS.write.max; i++) {
        await call(fresh, 'POST', '/api/books', { cookie: first, body: {} });
      }
      expect((await call(fresh, 'POST', '/api/books', { cookie: first, body: {} })).status).toBe(
        429,
      );
      expect((await call(fresh, 'POST', '/api/books', { cookie: second, body: {} })).status).toBe(
        400,
      );
    } finally {
      await fresh.dispose();
    }
  }, 30_000);

  it('blocks an address after too many failed sign-ins, but not other addresses', async () => {
    const fresh = await createWorld();
    try {
      const { ownerToken } = await seedLibrary(fresh);
      const bad = { token: 'A'.repeat(43), pseudonym: 'Guesser' };
      for (let i = 0; i < LIMITS.redeemFailure.max; i++) {
        const response = await call(fresh, 'POST', '/api/invitations/redeem', {
          body: bad,
          ip: '203.0.113.9',
        });
        expect(response.status).toBe(400);
      }
      const blocked = await call(fresh, 'POST', '/api/invitations/redeem', {
        body: { token: ownerToken, pseudonym: 'Hostess' },
        ip: '203.0.113.9',
      });
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get('Retry-After')).toMatch(/^\d+$/);

      // The valid invitation was not burned by the blocked attempt, and another address is fine.
      const elsewhere = await call(fresh, 'POST', '/api/invitations/redeem', {
        body: { token: ownerToken, pseudonym: 'Hostess' },
        ip: '203.0.113.10',
      });
      expect(elsewhere.status).toBe(201);
    } finally {
      await fresh.dispose();
    }
  }, 30_000);

  it('does not count successful sign-ins', async () => {
    const fresh = await createWorld();
    try {
      const { ownerToken } = await seedLibrary(fresh);
      const owner2 = await join(fresh, ownerToken, 'Hostess');
      for (let i = 0; i < LIMITS.redeemFailure.max + 2; i++) {
        const token = await invite(fresh, owner2);
        const response = await call(fresh, 'POST', '/api/invitations/redeem', {
          body: { token, pseudonym: `Guest${i}` },
          ip: '203.0.113.20',
        });
        expect(response.status).toBe(201);
      }
    } finally {
      await fresh.dispose();
    }
  }, 60_000);

  it('can skip the address limit for local end-to-end runs', async () => {
    const fresh = await createWorld({ DEV_NO_IP_RATE_LIMIT: 'true' });
    try {
      for (let i = 0; i < LIMITS.redeemFailure.max + 3; i++) {
        const response = await call(fresh, 'POST', '/api/invitations/redeem', {
          body: { token: 'B'.repeat(43), pseudonym: 'Guesser' },
        });
        expect(response.status).toBe(400);
      }
    } finally {
      await fresh.dispose();
    }
  }, 30_000);

  it('stores no raw network address and sweeps old windows', async () => {
    const fresh = await createWorld();
    try {
      await call(fresh, 'POST', '/api/invitations/redeem', {
        body: { token: 'C'.repeat(43), pseudonym: 'Guesser' },
        ip: '198.51.100.77',
      });
      let rows = await fresh.env.DB.prepare('SELECT bucket FROM rate_limit').all<{
        bucket: string;
      }>();
      expect(rows.results).toHaveLength(1);
      expect(rows.results[0]?.bucket).toMatch(/^redeem:[0-9a-f]{32}$/);
      expect(rows.results[0]?.bucket).not.toContain('198.51.100.77');

      fresh.now.value = new Date(fresh.now.value.getTime() + 3 * 24 * 60 * 60 * 1000);
      await call(fresh, 'POST', '/api/invitations/redeem', {
        body: { token: 'C'.repeat(43), pseudonym: 'Guesser' },
        ip: '198.51.100.78',
      });
      rows = await fresh.env.DB.prepare('SELECT bucket FROM rate_limit').all();
      expect(rows.results).toHaveLength(1);
    } finally {
      await fresh.dispose();
    }
  }, 30_000);
});

describe('export', () => {
  it('is for the owner only', async () => {
    expect((await call(world, 'GET', '/api/library/export')).status).toBe(401);
    const response = await call(world, 'GET', '/api/library/export', { cookie: ada });
    expect(response.status).toBe(403);
  });

  it('contains people, books, threads and tombstones, and nothing secret', async () => {
    const first = await note(ada, 'Ada’s thought', 'quoted by ada');
    const reply = await post(owner, `/api/annotations/${first.annotation.id}/comments`, {
      id: uuid(),
      body: 'A reply',
    });
    expect(reply.status).toBe(201);
    const second = await note(owner, 'Hostess note', 'quoted by hostess');
    const gone = await note(ada, 'secret words', 'secret quote');
    const rootId = gone.annotation.comments[0]!.id;
    expect((await call(world, 'DELETE', `/api/comments/${rootId}`, { cookie: ada })).status).toBe(
      200,
    );
    // A deleted comment inside a live thread stays as a tombstone.
    const reply2 = await post(owner, `/api/annotations/${second.annotation.id}/comments`, {
      id: uuid(),
      body: 'to be removed',
    });
    const reply2Id = ((await reply2.json()) as { comment: { id: string } }).comment.id;
    await call(world, 'DELETE', `/api/comments/${reply2Id}`, { cookie: owner });

    const response = await call(world, 'GET', '/api/library/export', { cookie: owner });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="marginalia-export-2030-01-01\.json"$/,
    );
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const text = await response.text();
    const data = JSON.parse(text) as LibraryExport;

    expect(data).toMatchObject({
      format: 'marginalia-multiplayer-export',
      version: 1,
      exportedAt: expect.stringMatching(/^2030-01-01T12:\d\d:\d\d\.000Z$/) as unknown,
      library: { name: 'Test Library' },
    });
    expect(data.members.map((m) => m.pseudonym)).toEqual(
      expect.arrayContaining(['Hostess', 'Ada', 'Leaver']),
    );
    expect(data.members.find((m) => m.pseudonym === 'Leaver')?.revokedAt).toBeTruthy();
    expect(data.books).toHaveLength(1);
    expect(data.books[0]).toMatchObject({
      title: 'A Book',
      author: 'Someone',
      fileSha256: sha('b1'),
    });

    const threads = data.books[0]!.annotations;
    expect(threads.map((t) => t.quote)).toEqual(['quoted by ada', 'quoted by hostess']);
    expect(threads[0]!.comments.map((c) => c.body)).toEqual(['Ada’s thought', 'A reply']);
    expect(threads[0]!.authorId).toBe(adaId);
    expect(threads[1]!.comments.map((c) => [c.body, c.deleted])).toEqual([
      ['Hostess note', false],
      ['', true],
    ]);

    // A removed thread, and anything that was said in it, is gone entirely.
    expect(text).not.toContain('secret words');
    expect(text).not.toContain('secret quote');
    expect(text).not.toContain('to be removed');
    // No credentials of any kind.
    expect(text).not.toMatch(/token|session|hash/i);
  });

  it('only contains the owner’s own library', async () => {
    const other = await seedLibrary(world, 'Elsewhere');
    const stranger = await join(world, other.ownerToken, 'Stranger');
    const added = await post(stranger, '/api/books', {
      title: 'Their Book',
      fileSha256: sha('c9'),
    });
    expect(added.status).toBe(201);
    const response = await call(world, 'GET', '/api/library/export', { cookie: owner });
    const text = await response.text();
    expect(text).not.toContain('Their Book');
    expect(text).not.toContain('Stranger');
    const theirs = await call(world, 'GET', '/api/library/export', { cookie: stranger });
    const data = (await theirs.json()) as LibraryExport;
    expect(data.library.name).toBe('Elsewhere');
    expect(data.books.map((b) => b.title)).toEqual(['Their Book']);
    expect(data.members.map((m) => m.pseudonym)).toEqual(['Stranger']);
  });

  it('is rate limited', async () => {
    const fresh = await createWorld();
    try {
      const { ownerToken } = await seedLibrary(fresh);
      const cookie = await join(fresh, ownerToken, 'Hostess');
      for (let i = 0; i < LIMITS.export.max; i++) {
        expect((await call(fresh, 'GET', '/api/library/export', { cookie })).status).toBe(200);
      }
      const blocked = await call(fresh, 'GET', '/api/library/export', { cookie });
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get('Retry-After')).toBeTruthy();
    } finally {
      await fresh.dispose();
    }
  }, 30_000);
});

describe('deleting a thread', () => {
  it('erases its quoted passage from the database, not just its comments', async () => {
    const created = await note(ada, 'short-lived', 'a passage that must not linger');
    const rootId = created.annotation.comments[0]!.id;
    await call(world, 'DELETE', `/api/comments/${rootId}`, { cookie: ada });
    const row = await world.env.DB.prepare(
      'SELECT quote, prefix, suffix, deleted_at FROM annotation WHERE id = ?1',
    )
      .bind(created.annotation.id)
      .first<{ quote: string; prefix: string | null; suffix: string | null; deleted_at: string }>();
    expect(row).toMatchObject({ quote: '', prefix: null, suffix: null });
    expect(row?.deleted_at).toBeTruthy();
  });
});
