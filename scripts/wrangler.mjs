import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

/** Runs the pinned local Wrangler with Node directly (no shell, so no quoting problems). */
export function runWrangler(args, options = {}) {
  const pkgPath = require.resolve('wrangler/package.json');
  const pkg = require(pkgPath);
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.wrangler;
  return spawnSync(process.execPath, [path.resolve(path.dirname(pkgPath), bin), ...args], {
    encoding: 'utf8',
    ...options,
  });
}
