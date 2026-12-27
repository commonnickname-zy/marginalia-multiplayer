// The built app, served by the Worker with the headers from public/_headers, on one origin: this is
// what a deployment serves. (Stage 7 repeats the essentials against the real Cloudflare edge.)
import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { PRODUCTION_ORIGIN, expect, joinAsMember, test } from '../fixtures';
import {
  CH1_FIRST,
  HOSTILE_HOST,
  epubLeaks,
  importFixture,
  openHostileBook,
  pastePicture,
  renderedText,
  selectParagraph,
  setReader,
  setTheme,
  watchRequests,
} from '../helpers';

const P1 = 'At the edge of the salt marsh';
const IGNORED_CONSOLE = /unload is not allowed/; // EPUB.js registers an unload handler in each frame

/** Console errors (which is where CSP violations are reported) and uncaught exceptions. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !IGNORED_CONSOLE.test(message.text())) {
      errors.push(message.text());
    }
  });
  return errors;
}

const directives = (policy: string): Map<string, string[]> =>
  new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...values]) => [name!, values] as const),
  );

test('the check of a live deployment passes', () => {
  const output = execFileSync('node', ['scripts/check-live.mjs', PRODUCTION_ORIGIN], {
    encoding: 'utf8',
  });
  expect(output).toContain('All good.');
});

test.describe('security headers on the built app', () => {
  test('the app shell is served with a strict CSP and hardening headers', async ({ request }) => {
    for (const path of ['/', '/join', '/anything/else']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(await response.text(), path).toContain('<div id="root">');
      const headers = response.headers();

      const csp = directives(headers['content-security-policy'] ?? '');
      expect(csp.get('default-src'), path).toEqual(["'none'"]);
      expect(csp.get('script-src'), path).toEqual(["'self'"]); // no inline script, no eval
      expect(csp.get('frame-ancestors'), path).toEqual(["'none'"]);
      expect(csp.get('object-src'), path).toEqual(["'none'"]);
      expect(csp.get('connect-src'), path).toEqual(["'self'"]);
      expect(headers['x-content-type-options'], path).toBe('nosniff');
      expect(headers['x-frame-options'], path).toBe('DENY');
      expect(headers['referrer-policy'], path).toBe('no-referrer');
      expect(headers['permissions-policy'], path).toContain('camera=()');
    }
  });

  test('hashed assets are cacheable forever, and the API stays uncacheable and locked down', async ({
    request,
  }) => {
    const html = await (await request.get('/')).text();
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script, 'the page loads one bundled script').toBeTruthy();
    const asset = await request.get(script!);
    expect(asset.headers()['cache-control']).toContain('immutable');
    expect(asset.headers()['content-type']).toContain('javascript');

    // The tab icon: a missing file would be answered with the page itself.
    const icon = /rel="icon" href="([^"]+)"/.exec(html)?.[1];
    expect((await request.get(icon!)).headers()['content-type']).toContain('image/svg+xml');

    const api = await request.get('/api/me');
    expect(api.status()).toBe(401);
    expect(api.headers()['cache-control']).toBe('no-store');
    expect(api.headers()['content-security-policy']).toContain("default-src 'none'");
    expect(api.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  });
});

test.describe('the app under its production policy', () => {
  test('a chosen font loads in the book', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await setReader(page, { Font: 'literata' });
    const loaded = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('iframe')].some((frame) =>
          [...(frame.contentDocument?.fonts ?? [])].some((font) => font.status === 'loaded'),
        ),
      );
    await expect.poll(loaded).toBe(true);
    expect(errors).toEqual([]);
  });

  test('themes are on the server, with their licences, and colour the page and the book', async ({
    page,
    request,
  }) => {
    const errors = trackErrors(page);
    const licences = await request.get('/themes/LICENSES.txt');
    expect(licences.headers()['content-type']).toContain('text/plain');
    expect(await licences.text()).toContain('Permission is hereby granted');

    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await setTheme(page, 'Nord');
    await page.reload();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(46, 52, 64)');
    expect(errors).toEqual([]);
  });

  test('reading, posting and syncing notes works with no policy violations', async ({
    page,
    browser,
  }) => {
    const errors = trackErrors(page);
    const requests = watchRequests(page);
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    await selectParagraph(page, P1);
    await page.getByRole('button', { name: 'Add note' }).click();
    const composer = page.getByRole('dialog', { name: 'New note' });
    await composer.getByRole('textbox', { name: 'Your note' }).fill('Why a single lantern?');
    await pastePicture(page, { width: 200, height: 100 });
    await expect(composer.getByRole('img', { name: 'Picture 1' })).toBeVisible();
    await composer.getByRole('button', { name: 'Post note' }).click();
    await expect(composer).toHaveCount(0);
    await expect(
      page.locator('.margin-preview', { hasText: 'Why a single lantern?' }),
    ).toBeVisible();

    // A second reader, on their own device storage, sees it beside the same passage and replies.
    const { context, page: friend } = await joinAsMember(
      browser,
      page.context(),
      'Marta',
      PRODUCTION_ORIGIN,
    );
    const friendErrors = trackErrors(friend);
    await friend.goto('/');
    await importFixture(friend);
    const preview = friend.locator('.margin-preview', { hasText: 'Why a single lantern?' });
    await expect(preview).toBeVisible();
    await preview.click();
    const thread = friend.getByRole('dialog', { name: 'Note thread' });
    const picture = thread.getByRole('img', { name: /^Picture from/ });
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(200);
    await thread.getByRole('textbox', { name: 'Reply' }).fill('Because it never goes out.');
    await thread.getByRole('button', { name: 'Post reply' }).click();
    await expect(thread.getByText('Because it never goes out.')).toBeVisible();

    expect(errors, 'owner console').toEqual([]);
    expect(friendErrors, 'friend console').toEqual([]);
    // Everything the page fetched came from its own origin or from blob:/data: URLs.
    const foreign = requests.filter(
      (request) =>
        !/^(blob:|data:)/.test(request.url) && !request.url.startsWith(PRODUCTION_ORIGIN),
    );
    expect(foreign).toEqual([]);
    expect(epubLeaks(requests)).toEqual([]);
    await context.close();
  });

  test('a hostile book can neither run script nor reach another origin', async ({ page }) => {
    const errors = trackErrors(page);
    const { contacted, markers } = await openHostileBook(page);

    expect(markers.top, 'no script reached the reader window').toBeNull();
    expect(markers.frames.every((frame) => frame.self === null)).toBe(true);
    expect(contacted, `nothing reached ${HOSTILE_HOST}`).toEqual([]);

    // Its remote image, stylesheet, frame and object were refused by the policy, loudly.
    expect(errors.some((message) => /Content Security Policy/i.test(message))).toBe(true);
    // The book's metadata is shown as text, never parsed as markup.
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
  });
});
