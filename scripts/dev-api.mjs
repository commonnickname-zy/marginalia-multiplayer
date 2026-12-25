// Runs the Worker locally on :8787 (Vite proxies /api to it). Local-only settings are passed as
// per-process variables so they can never end up in a deployed configuration.
//
//   npm run dev:api [-- --persist-to <dir>]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '8787' },
    'persist-to': { type: 'string' },
    origin: { type: 'string', default: 'http://localhost:5173' },
    // Every test shares one address, so the per-address limit on failed sign-ins is switched off.
    'no-ip-rate-limit': { type: 'boolean', default: false },
  },
});

// `wrangler dev` refuses to start with an [assets] block whose directory does not exist.
mkdirSync('dist', { recursive: true });

const require = createRequire(import.meta.url);
const pkgPath = require.resolve('wrangler/package.json');
const bin = require(pkgPath).bin;
const wranglerJs = path.resolve(
  path.dirname(pkgPath),
  typeof bin === 'string' ? bin : bin.wrangler,
);

const args = [
  wranglerJs,
  'dev',
  '--port',
  values.port,
  '--ip',
  '127.0.0.1',
  '--var',
  'DEV_INSECURE_COOKIES:true',
  '--var',
  `ALLOWED_ORIGINS:${values.origin}`,
];
if (values['persist-to']) args.push('--persist-to', values['persist-to']);
if (values['no-ip-rate-limit']) args.push('--var', 'DEV_NO_IP_RATE_LIMIT:true');

const child = spawn(process.execPath, args, { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
