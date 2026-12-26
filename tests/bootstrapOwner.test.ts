// @vitest-environment node
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';

const run = promisify(execFile);
// Runs the real script and Wrangler on a database of its own, never the one used for development.
const persist = mkdtempSync(path.join(tmpdir(), 'marginalia-bootstrap-test-'));
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js';
const wrangler = (...args: string[]) =>
  run(process.execPath, [WRANGLER, 'd1', ...args, '--local', '--persist-to', persist]);
const signInLink = (pseudonym: string) =>
  run(process.execPath, [
    'scripts/bootstrap-owner.mjs',
    ...['--local', '--persist-to', persist, '--member', pseudonym],
  ]);

beforeAll(async () => {
  // Everything in one file, because each start of Wrangler takes seconds.
  const migrations = readdirSync('migrations')
    .sort()
    .map((name) => readFileSync(path.join('migrations', name), 'utf8'));
  const file = path.join(persist, 'setup.sql');
  writeFileSync(
    file,
    `${migrations.join('\n')}
     INSERT INTO library VALUES ('l', 'Library', '2030-01-01');
     INSERT INTO member (id, library_id, pseudonym, role, created_at, revoked_at) VALUES
       ('m1', 'l', 'O''Hara', 'owner', '2030-01-01', NULL),
       ('m2', 'l', 'Gone', 'member', '2030-01-01', '2030-01-02');`,
  );
  await wrangler('execute', 'DB', '--file', file);
}, 120_000);

afterAll(() => rmSync(persist, { recursive: true, force: true }));

it('prints a sign-in link for an existing, active member', async () => {
  const { stdout } = await signInLink("o'hara");
  const token = /http:\/\/localhost:5173\/join#signin=([\w-]{43})\s/.exec(stdout)?.[1];
  expect(token).toBeDefined();
  await expect(signInLink('Gone')).rejects.toMatchObject({
    code: 1,
    stdout: '',
    stderr: expect.stringContaining('no active member called "Gone"') as string,
  });

  const { stdout: json } = await wrangler(
    ...['execute', 'DB', '--json', '--command', 'SELECT * FROM invitation'],
  );
  const [{ results }] = JSON.parse(json) as [{ results: unknown[] }];
  expect(results).toEqual([
    expect.objectContaining({
      member_id: 'm1',
      role: 'owner',
      redeemed_at: null,
      token_hash: createHash('sha256').update(token!).digest('hex'),
    }),
  ]);
}, 120_000);
