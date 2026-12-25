// Playwright's backend: a throwaway local D1 (migrated and seeded) behind `wrangler dev` on :8787.
// The database lives in .wrangler/e2e (gitignored) and is wiped on every run, so it can never
// touch the database used by `npm run dev:api`. It also builds the app into dist/, which the same
// Worker serves with the headers from public/_headers: that is the production-like origin the
// `production` Playwright project tests (http://127.0.0.1:8787).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runWrangler } from '../scripts/wrangler.mjs';
import { seedSql } from './support/slots.mjs';

const persist = '.wrangler/e2e';
rmSync(persist, { recursive: true, force: true });
mkdirSync(path.join(persist, 'claims'), { recursive: true });

function wrangler(args) {
  const result = runWrangler(args, { stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    process.exit(result.status ?? 1);
  }
}

wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persist]);

const directory = mkdtempSync(path.join(tmpdir(), 'marginalia-e2e-'));
try {
  const file = path.join(directory, 'seed.sql');
  writeFileSync(file, seedSql());
  wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--file', file]);
} finally {
  rmSync(directory, { recursive: true, force: true });
}

const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  encoding: 'utf8',
});
if (build.status !== 0) {
  console.error(build.stdout, build.stderr);
  process.exit(build.status ?? 1);
}

const child = spawn(
  process.execPath,
  ['scripts/dev-api.mjs', '--persist-to', persist, '--no-ip-rate-limit'],
  { stdio: 'inherit' },
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
