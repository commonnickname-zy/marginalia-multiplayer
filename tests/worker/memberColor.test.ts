// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AnnotationsResponse, BookDto, LibraryExport, MeResponse } from '../../shared/api';
import { call, createWorld, invite, join, seedLibrary, sha, type World } from './helpers';

vi.setConfig({ testTimeout: 30_000 });

let world: World;
let owner: string;
let ada: string;

beforeAll(async () => {
  world = await createWorld();
  owner = await join(world, (await seedLibrary(world)).ownerToken, 'Hostess');
  ada = await join(world, await invite(world, owner), 'Ada');
}, 30_000);

afterAll(async () => {
  await world.dispose();
});

const setColor = (cookie: string, body: unknown) =>
  call(world, 'PATCH', '/api/me', { cookie, body });
const me = async (cookie: string) =>
  (await (await call(world, 'GET', '/api/me', { cookie })).json()) as MeResponse;

it('stores the caller’s own colour, and nobody else’s', async () => {
  expect((await me(ada)).member).not.toHaveProperty('color');
  const other = (await me(owner)).member.id;
  // An id in the request is not looked at: the member comes from the session.
  const response = await setColor(ada, { color: '#AABB01', id: other, memberId: other });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ member: { pseudonym: 'Ada', color: '#aabb01' } });
  expect((await me(ada)).member.color).toBe('#aabb01');
  expect((await me(owner)).member).not.toHaveProperty('color');
});

it('refuses anything but a plain colour', async () => {
  const before = (await me(ada)).member.color;
  for (const color of ['red', '#abc', '#aabb0', '#aabb0011', 'url(x)', ' #aabbcc', null, 7]) {
    expect((await setColor(ada, { color })).status, String(color)).toBe(400);
  }
  expect((await setColor(ada, [])).status).toBe(400);
  expect((await me(ada)).member.color).toBe(before);
});

it('is on the member’s notes for everyone, in the members list and in the export', async () => {
  await setColor(ada, { color: '#123456' });
  const added = await call(world, 'POST', '/api/books', {
    cookie: owner,
    body: { title: 'A Book', fileSha256: sha('c1') },
  });
  const { id: bookId } = ((await added.json()) as { book: BookDto }).book;
  const path = `/api/books/${bookId}/annotations`;
  const annotation = (body: string) => ({
    id: crypto.randomUUID(),
    commentId: crypto.randomUUID(),
    cfiRange: 'epubcfi(/6/8!/4/2/4,/1:0,/1:12)',
    quote: 'a passage',
    body,
  });
  await call(world, 'POST', path, { cookie: ada, body: annotation('Hello') });

  const seen = async () => {
    const response = await call(world, 'GET', path, { cookie: owner });
    return ((await response.json()) as AnnotationsResponse).annotations[0]!.comments[0]!.color;
  };
  expect(await seen()).toBe('#123456');
  await setColor(ada, { color: '#654321' });
  expect(await seen()).toBe('#654321'); // notes written earlier follow

  const find = (members: { pseudonym: string; color?: string }[]) =>
    Object.fromEntries(members.map(({ pseudonym, color }) => [pseudonym, color]));
  const expected = { Hostess: undefined, Ada: '#654321' };
  const listed = await call(world, 'GET', '/api/members', { cookie: owner });
  expect(find(((await listed.json()) as { members: [] }).members)).toEqual(expected);
  const exported = await call(world, 'GET', '/api/library/export', { cookie: owner });
  expect(find(((await exported.json()) as LibraryExport).members)).toEqual(expected);
});
