// Creates the library (if none exists yet) and prints a one-use owner invitation link.
// The token is shown once and only its SHA-256 hash is stored. Re-running it issues a fresh
// owner invitation, which is the recovery path if the owner loses their session.
//
//   node scripts/bootstrap-owner.mjs --local  [--origin http://localhost:5173]
//   node scripts/bootstrap-owner.mjs --remote --origin https://your-domain.example
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { runWrangler } from './wrangler.mjs';

const { values } = parseArgs({
  options: {
    local: { type: 'boolean', default: false },
    remote: { type: 'boolean', default: false },
    origin: { type: 'string', default: 'http://localhost:5173' },
    'library-name': { type: 'string', default: 'Our Reading Room' },
    'persist-to': { type: 'string' },
  },
});

if (values.local === values.remote) {
  console.error('Pass exactly one of --local or --remote.');
  process.exit(2);
}

let origin;
try {
  origin = new URL(values.origin).origin;
} catch {
  console.error('--origin must be a full URL such as https://reading.example');
  process.exit(2);
}

const sqlString = (text) => `'${text.replaceAll("'", "''")}'`;
const token = randomBytes(32).toString('base64url');
const tokenHash = createHash('sha256').update(token).digest('hex');
const now = new Date();
const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);

const sql = `
INSERT INTO library (id, name, created_at)
  SELECT ${sqlString(randomUUID())}, ${sqlString(values['library-name'])}, ${sqlString(now.toISOString())}
  WHERE NOT EXISTS (SELECT 1 FROM library);
INSERT INTO invitation (id, library_id, token_hash, role, expires_at, created_by, created_at)
  SELECT ${sqlString(randomUUID())}, id, ${sqlString(tokenHash)}, 'owner',
         ${sqlString(expires.toISOString())}, NULL, ${sqlString(now.toISOString())}
  FROM library ORDER BY created_at LIMIT 1;
`;

const directory = mkdtempSync(path.join(tmpdir(), 'marginalia-bootstrap-'));
const file = path.join(directory, 'bootstrap.sql');
try {
  writeFileSync(file, sql);
  const args = ['d1', 'execute', 'DB', values.remote ? '--remote' : '--local', '--file', file];
  if (values['persist-to']) args.push('--persist-to', values['persist-to']);
  const result = runWrangler(args, { stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    console.error(result.stdout);
    console.error(result.stderr);
    console.error('Could not write to the database. Have the migrations been applied?');
    process.exit(result.status ?? 1);
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

console.log('Owner invitation created. It is valid for 24 hours and can be used once:\n');
console.log(`  ${origin}/join#invite=${token}\n`);
