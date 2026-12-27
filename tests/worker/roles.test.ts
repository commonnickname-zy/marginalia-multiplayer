// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApiErrorBody, MemberOverview, MeResponse, Role } from '../../shared/api';
import { call, createWorld, invite, join, seedLibrary, type World } from './helpers';

vi.setConfig({ testTimeout: 30_000 });

let world: World;
let hostess: string;

beforeAll(async () => {
  world = await createWorld();
  hostess = await join(world, (await seedLibrary(world)).ownerToken, 'Hostess');
}, 30_000);

afterAll(() => world.dispose());

const me = async (cookie: string) =>
  ((await (await call(world, 'GET', '/api/me', { cookie })).json()) as MeResponse).member;
const setRole = (cookie: string, id: string, role: unknown) =>
  call(world, 'PATCH', `/api/members/${id}`, { cookie, body: { role } });
const messageOf = async (response: Response) =>
  ((await response.json()) as ApiErrorBody).error.message;

async function newMember(name: string, role: Role = 'member') {
  const cookie = await join(world, await invite(world, hostess), name);
  const { id } = await me(cookie);
  if (role === 'owner') expect((await setRole(hostess, id, 'owner')).status).toBe(204);
  return { cookie, id };
}

describe('the role of a member', () => {
  it('can be made owner, which counts from the next request, and be taken back', async () => {
    const ada = await newMember('Ada');
    expect((await call(world, 'GET', '/api/members', { cookie: ada.cookie })).status).toBe(403);

    expect((await setRole(hostess, ada.id, 'owner')).status).toBe(204);
    expect((await me(ada.cookie)).role).toBe('owner');
    const list = await call(world, 'GET', '/api/members', { cookie: ada.cookie });
    const { members } = (await list.json()) as { members: MemberOverview[] };
    expect(members.find(({ id }) => id === ada.id)?.role).toBe('owner');

    expect((await setRole(hostess, ada.id, 'member')).status).toBe(204);
    expect((await call(world, 'GET', '/api/members', { cookie: ada.cookie })).status).toBe(403);
  });

  it('can only be changed by an owner, and never their own', async () => {
    const bea = await newMember('Bea');
    const cid = await newMember('Cid');
    expect((await setRole(bea.cookie, bea.id, 'owner')).status).toBe(403);
    expect((await setRole(bea.cookie, cid.id, 'owner')).status).toBe(403);

    const own = await setRole(hostess, (await me(hostess)).id, 'member');
    expect(own.status).toBe(400);
    expect(await messageOf(own)).toMatch(/another owner/);
    expect((await me(hostess)).role).toBe('owner');
  });

  it('refuses unknown roles, and people who are revoked, unknown or of another library', async () => {
    const dot = await newMember('Dot');
    for (const role of ['admin', '', null, undefined]) {
      expect((await setRole(hostess, dot.id, role)).status).toBe(400);
    }
    await call(world, 'POST', `/api/members/${dot.id}/revoke`, { cookie: hostess });
    expect((await setRole(hostess, dot.id, 'owner')).status).toBe(404);
    expect((await setRole(hostess, crypto.randomUUID(), 'owner')).status).toBe(404);

    const other = await seedLibrary(world, 'Elsewhere');
    const stranger = await join(world, other.ownerToken, 'Stranger');
    expect((await setRole(hostess, (await me(stranger)).id, 'member')).status).toBe(404);
    expect((await me(stranger)).role).toBe('owner');
  });

  it('leaves an owner even when two take the role from each other at once', async () => {
    for (let round = 0; round < 5; round++) {
      const eve = await newMember(`Eve ${round}`, 'owner');
      const fay = await newMember(`Fay ${round}`, 'owner');
      await Promise.all([
        setRole(eve.cookie, fay.id, 'member'),
        setRole(fay.cookie, eve.id, 'member'),
      ]);
      const roles = [(await me(eve.cookie)).role, (await me(fay.cookie)).role];
      expect(roles).toContain('owner');
    }
  });
});
