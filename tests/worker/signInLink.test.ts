// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { CreateInvitationResponse, MemberOverview, MeResponse } from '../../shared/api';
import {
  call,
  createWorld,
  invite,
  join,
  seedLibrary,
  sessionCookieOf,
  type World,
} from './helpers';

vi.setConfig({ testTimeout: 30_000 });

const START = new Date('2030-01-01T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

let world: World;
let owner: string;
let ada: string;
let ids: Record<string, string>;

beforeAll(async () => {
  world = await createWorld();
  owner = await join(world, (await seedLibrary(world)).ownerToken, 'Hostess');
  ada = await join(world, await invite(world, owner), 'Ada');
  await join(world, await invite(world, owner), 'Leaver');
  const response = await call(world, 'GET', '/api/members', { cookie: owner });
  const { members } = (await response.json()) as { members: MemberOverview[] };
  ids = Object.fromEntries(members.map((member) => [member.pseudonym, member.id]));
}, 30_000);

afterAll(() => world.dispose());

const requestLink = (cookie: string, memberId: string) =>
  call(world, 'POST', `/api/members/${memberId}/sign-in-link`, { cookie });

async function link(pseudonym: string): Promise<string> {
  const response = await requestLink(owner, ids[pseudonym]!);
  expect(response.status).toBe(201);
  return ((await response.json()) as CreateInvitationResponse).invitation.token;
}

const redeem = (body: Record<string, unknown>) =>
  call(world, 'POST', '/api/invitations/redeem', { body });

async function expectRefused(token: string) {
  const response = await redeem({ token });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: 'invalid_invitation' } });
  expect(response.headers.get('Set-Cookie')).toBeNull();
}

const memberCount = () =>
  world.env.DB.prepare('SELECT count(*) AS n FROM member').first<number>('n');

it('brings a member back as themselves, once', async () => {
  await call(world, 'PATCH', '/api/me', { cookie: ada, body: { color: '#123456' } });
  await call(world, 'POST', '/api/logout', { cookie: ada });
  expect((await call(world, 'GET', '/api/me', { cookie: ada })).status).toBe(401);

  const before = await memberCount();
  const token = await link('Ada');
  const response = await redeem({ token });
  expect(response.status).toBe(201);
  const expected = {
    member: { id: ids['Ada'], pseudonym: 'Ada', role: 'member', color: '#123456' },
  };
  expect(await response.json()).toMatchObject(expected);
  expect(response.headers.get('Set-Cookie')).toMatch(/HttpOnly.*SameSite=Strict/);
  const cookie = sessionCookieOf(response)!;
  expect(await (await call(world, 'GET', '/api/me', { cookie })).json()).toMatchObject(expected);
  expect(await memberCount()).toBe(before);

  await expectRefused(token);
});

it('starts one session when a link is redeemed twice at the same moment', async () => {
  const token = await link('Ada');
  const statuses = (await Promise.all([redeem({ token }), redeem({ token })])).map(
    (response) => response.status,
  );
  expect(statuses.sort()).toEqual([201, 400]);
});

it('keeps the role of the member, whoever made the link', async () => {
  const response = await redeem({ token: await link('Hostess') });
  expect(((await response.json()) as MeResponse).member).toMatchObject({
    pseudonym: 'Hostess',
    role: 'owner',
  });
});

it('does not take the member from the request', async () => {
  const response = await redeem({ token: await link('Ada'), memberId: ids['Hostess'] });
  expect(((await response.json()) as MeResponse).member.pseudonym).toBe('Ada');
});

it('does not mix up the two kinds of link', async () => {
  // A sign-in link makes no new member, and trying does not use it up.
  const token = await link('Ada');
  const before = await memberCount();
  expect((await redeem({ token, pseudonym: 'Impostor' })).status).toBe(400);
  expect(await memberCount()).toBe(before);
  expect((await redeem({ token })).status).toBe(201);
  // An invitation signs nobody in without a pseudonym, and is not used up either.
  const invitation = await invite(world, owner);
  await expectRefused(invitation);
  expect((await redeem({ token: invitation, pseudonym: 'Newcomer' })).status).toBe(201);
});

it('expires after a day, and a new link cancels the last', async () => {
  const first = await link('Ada');
  const second = await link('Ada');
  await expectRefused(first);
  world.now.value = new Date(START.getTime() + 24 * HOUR);
  await expectRefused(second);
  const third = await link('Ada');
  world.now.value = new Date(START.getTime() + 47 * HOUR);
  // Another member's link leaves it alone.
  await link('Hostess');
  expect((await redeem({ token: third })).status).toBe(201);
  world.now.value = START;
});

it('is of no use once the member is revoked', async () => {
  const token = await link('Leaver');
  await call(world, 'POST', `/api/members/${ids['Leaver']}/revoke`, { cookie: owner });
  await expectRefused(token);
  expect((await requestLink(owner, ids['Leaver']!)).status).toBe(404);
});

it('is made only by an owner, only for their own library', async () => {
  const member = await join(world, await invite(world, owner), 'Curious');
  expect((await requestLink(member, ids['Hostess']!)).status).toBe(403);
  expect((await requestLink(owner, crypto.randomUUID())).status).toBe(404);

  const stranger = await join(world, (await seedLibrary(world, 'Elsewhere')).ownerToken, 'Zed');
  const token = await link('Ada');
  expect((await requestLink(stranger, ids['Ada']!)).status).toBe(404);
  // Nor could the stranger cancel it.
  expect((await redeem({ token })).status).toBe(201);
});

it('stores only the hash of the secret, and leaves links out of the export', async () => {
  const token = await link('Ada');
  const rows = await world.env.DB.prepare('SELECT * FROM invitation').all();
  expect(JSON.stringify(rows.results)).not.toContain(token);
  const text = await (await call(world, 'GET', '/api/library/export', { cookie: owner })).text();
  expect(text).toContain('Ada');
  expect(text).not.toMatch(/invitation|token|sign-?in/i);
});
