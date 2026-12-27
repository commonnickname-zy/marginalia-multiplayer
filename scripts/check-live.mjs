// Checks a deployment from outside, without signing in. Changes nothing there.
//
//   node scripts/check-live.mjs https://your-domain.example
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = '00000000-0000-4000-8000-000000000000';

/** Every route that needs a session; a test compares this with the Worker's own table. */
export const PRIVATE_ROUTES = [
  ['GET', '/api/me'],
  ['PATCH', '/api/me'],
  ['GET', '/api/library'],
  ['GET', '/api/library/export'],
  ['GET', '/api/books'],
  ['POST', '/api/books'],
  ['GET', `/api/books/${ID}/thumbnail`],
  ['POST', `/api/books/${ID}/thumbnail`],
  ['GET', `/api/books/${ID}/annotations`],
  ['POST', `/api/books/${ID}/annotations`],
  ['POST', `/api/annotations/${ID}/comments`],
  ['PATCH', `/api/comments/${ID}`],
  ['DELETE', `/api/comments/${ID}`],
  ['GET', `/api/images/${ID}`],
  ['POST', '/api/invitations'],
  ['GET', '/api/members'],
  ['PATCH', `/api/members/${ID}`],
  ['POST', `/api/members/${ID}/revoke`],
  ['POST', `/api/members/${ID}/sign-in-link`],
];

const PAGE_HEADERS = {
  'content-security-policy': /default-src 'none'; script-src 'self';.*frame-ancestors 'none'/,
  'x-content-type-options': /^nosniff$/,
  'x-frame-options': /^DENY$/,
  'referrer-policy': /^no-referrer$/,
  'cross-origin-opener-policy': /^same-origin$/,
};

async function check(origin) {
  let failures = 0;
  const report = (ok, what, found = '') => {
    if (!ok) failures += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !found ? '' : `: ${found}`}`);
  };
  const get = (url, init) => fetch(url, { redirect: 'manual', ...init });

  for (const page of ['/', '/join']) {
    const response = await get(origin + page);
    const html = await response.text();
    report(
      response.status === 200 && html.includes('id="root"'),
      `${page} serves the app`,
      `HTTP ${response.status}`,
    );
    for (const [name, expected] of Object.entries(PAGE_HEADERS)) {
      const value = response.headers.get(name) ?? 'missing';
      report(expected.test(value), `${page} has ${name}`, value);
    }
  }

  // An invented session, so that the Worker has to look in the database: this also shows that the
  // database is there and has its tables.
  const headers = { Origin: origin, Cookie: '__Host-session=not-a-session' };
  for (const [method, route] of PRIVATE_ROUTES) {
    const response = await get(origin + route, { method, headers });
    const body = await response.text();
    report(
      response.status === 401,
      `${method} ${route} needs a session`,
      `HTTP ${response.status} ${body.slice(0, 200)}`,
    );
  }

  const foreign = await get(`${origin}/api/logout`, {
    method: 'POST',
    headers: { Origin: 'https://elsewhere.example' },
  });
  report(
    foreign.status === 403,
    'a request from another site is refused',
    `HTTP ${foreign.status}`,
  );

  // Browsers never use plain HTTP for a .dev address.
  const { protocol, host, hostname } = new URL(origin);
  if (protocol === 'https:' && !hostname.endsWith('.dev')) {
    const plain = await get(`http://${host}/`);
    report(
      plain.status >= 300 && plain.status < 400,
      'plain HTTP leads to HTTPS',
      `HTTP ${plain.status}; turn on "Always Use HTTPS"`,
    );
  }
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let origin;
  try {
    origin = new URL(process.argv[2] ?? '').origin;
  } catch {
    console.error('Usage: node scripts/check-live.mjs https://your-domain.example');
    process.exit(2);
  }
  const failures = await check(origin).catch((error) => {
    console.error(`Could not reach ${origin}: ${error.cause?.code ?? error.message}`);
    process.exit(1);
  });
  console.log(failures ? `\n${failures} failed.` : '\nAll good.');
  process.exitCode = failures ? 1 : 0;
}
