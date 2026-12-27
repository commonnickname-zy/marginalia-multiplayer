// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BooksResponse, LibraryExport, MemberOverview } from '../../shared/api';
import { handleRequest } from '../../worker';
import { jpegSize } from '../../worker/jpeg';
import { call, createWorld, join, seedLibrary, type World } from './helpers';

const ORIGIN = 'https://marginalia.test';

/** Just enough JPEG for the server's check: a frame header, a scan marker and the end marker. */
const jpeg = (width: number, height: number, padding = 0) =>
  new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08,
    height >> 8, height & 0xff, width >> 8, width & 0xff,
    0x01, 0x01, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x02,
    ...new Array<number>(padding).fill(0),
    0xff, 0xd9,
  ]); // prettier-ignore

let world: World;
let owner: string;
let member: string;
let bookId: string;

const invite = async (world: World, cookie: string) => {
  const response = await call(world, 'POST', '/api/invitations', { cookie, body: {} });
  return ((await response.json()) as { invitation: { token: string } }).invitation.token;
};

const upload = (
  cookie: string | undefined,
  body: Uint8Array,
  { type = 'image/jpeg', origin = ORIGIN, id = bookId } = {},
) =>
  handleRequest(
    new Request(`${ORIGIN}/api/books/${id}/thumbnail`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}) },
      body,
    }),
    world.env,
    () => world.now.value,
  );

const fetchPicture = (cookie?: string, etag?: string, id = bookId) =>
  handleRequest(
    new Request(`${ORIGIN}/api/books/${id}/thumbnail`, {
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
    }),
    world.env,
    () => world.now.value,
  );

const listed = async (cookie: string) =>
  ((await (await call(world, 'GET', '/api/books', { cookie })).json()) as BooksResponse).books[0]!;

beforeAll(async () => {
  world = await createWorld();
  const { ownerToken } = await seedLibrary(world);
  owner = await join(world, ownerToken, 'Owner');
  member = await join(world, await invite(world, owner), 'Member');
  const added = await call(world, 'POST', '/api/books', {
    cookie: owner,
    body: { title: 'Covered', fileSha256: 'a'.repeat(64) },
  });
  bookId = ((await added.json()) as { book: { id: string } }).book.id;
}, 30_000);

afterAll(() => world.dispose());

describe('cover pictures', () => {
  it('reads the size of a whole JPEG and nothing else', () => {
    expect(jpegSize(jpeg(240, 360))).toEqual({ width: 240, height: 360 });
    expect(jpegSize(jpeg(240, 360).slice(0, -2))).toBeNull();
    expect(
      jpegSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBeNull();
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBeNull();
    expect(jpegSize(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });

  it('refuses anything that is not a small JPEG from a signed-in member of this origin', async () => {
    const cases: Array<[Promise<Response>, number]> = [
      [upload(undefined, jpeg(10, 10)), 401],
      [upload(member, jpeg(10, 10), { origin: 'https://evil.test' }), 403],
      [upload(member, jpeg(10, 10), { type: 'image/svg+xml' }), 415],
      [upload(member, jpeg(10, 10), { type: 'image/png' }), 415],
      [upload(member, new TextEncoder().encode('PK\u0003\u0004 an EPUB is a zip')), 400],
      [upload(member, jpeg(241, 100)), 400],
      [upload(member, jpeg(100, 481)), 400],
      [upload(member, jpeg(10, 10, 64 * 1024)), 413],
      [upload(member, jpeg(10, 10), { id: crypto.randomUUID() }), 404],
    ];
    for (const [response, status] of cases) expect((await response).status).toBe(status);
    expect((await listed(member)).hasThumbnail).toBeUndefined();
    expect((await fetchPicture(member)).status).toBe(404);
  });

  it('keeps the first picture and serves it privately to members', async () => {
    expect((await upload(member, jpeg(240, 360))).status).toBe(204);
    expect((await upload(owner, jpeg(100, 100))).status).toBe(204);
    expect((await listed(owner)).hasThumbnail).toBe(true);

    const response = await fetchPicture(owner);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/jpeg');
    expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg(240, 360));

    const etag = response.headers.get('ETag')!;
    expect((await fetchPicture(owner, etag)).status).toBe(304);
    expect((await fetchPicture(undefined, etag)).status).toBe(401);
  });

  it('says in the export which books have a picture', async () => {
    const response = await call(world, 'GET', '/api/library/export', { cookie: owner });
    const exported = (await response.json()) as LibraryExport;
    expect(exported.books[0]!.thumbnail).toMatchObject({ bytes: jpeg(240, 360).length });
  });

  it('is closed to other libraries and to revoked members', async () => {
    const { ownerToken } = await seedLibrary(world, 'Elsewhere');
    const outsider = await join(world, ownerToken, 'Outsider');
    expect((await fetchPicture(outsider)).status).toBe(404);
    expect((await upload(outsider, jpeg(10, 10))).status).toBe(404);

    const members = await call(world, 'GET', '/api/members', { cookie: owner });
    const leaver = ((await members.json()) as { members: MemberOverview[] }).members.find(
      (m) => m.pseudonym === 'Member',
    )!;
    await call(world, 'POST', `/api/members/${leaver.id}/revoke`, { cookie: owner, body: {} });
    expect((await fetchPicture(member)).status).toBe(401);
  });

  it('counts uploads against the member’s write allowance', async () => {
    let status = 204;
    for (let i = 0; i < 130 && status === 204; i += 1) {
      status = (await upload(owner, jpeg(10, 10))).status;
    }
    expect(status).toBe(429);
  }, 60_000);
});
