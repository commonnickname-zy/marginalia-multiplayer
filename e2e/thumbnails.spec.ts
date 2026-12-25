import type { Page } from '@playwright/test';
import { ORIGIN, expect, joinAsMember, test } from './fixtures';
import { coveredFixturePath, epubLeaks, watchRequests } from './helpers';

const card = (page: Page) =>
  page
    .getByRole('list', { name: 'Books' })
    .getByRole('button', { name: /The Lantern Index \(Covered\)/ });

test('shares a small cover picture, greyed out without a local copy', async ({
  page,
  context,
  browser,
}) => {
  const seen = watchRequests(page);
  const uploads: Buffer[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/thumbnail')) {
      uploads.push(request.postDataBuffer()!);
    }
  });

  await page.goto('/');
  await page.getByLabel('EPUB file', { exact: true }).setInputFiles(coveredFixturePath);
  await expect.poll(() => uploads.length).toBe(1);
  expect([...uploads[0]!.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  await page.getByRole('button', { name: /shelf/i }).click();
  const picture = card(page).locator('img');
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]))
    .toEqual([240, 360]);
  await expect(card(page).locator('.cover--away')).toHaveCount(0);
  const src = (await picture.getAttribute('src'))!;

  const { context: other, page: friend } = await joinAsMember(browser, context, 'Friend');
  const friendSeen = watchRequests(friend);
  await friend.goto('/');
  const greyed = card(friend).locator('.cover--away img');
  await expect.poll(() => greyed.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(240);
  await card(friend).click();
  await friend
    .getByLabel('Your copy of The Lantern Index (Covered)')
    .setInputFiles(coveredFixturePath);
  await expect(card(friend).locator('.cover--away')).toHaveCount(0);
  await expect(card(friend).locator('img')).toBeVisible();

  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(`${ORIGIN}${src}`)).status()).toBe(401);

  expect(uploads).toHaveLength(1);
  expect(friendSeen.filter((r) => r.method === 'POST')).toEqual([]);
  expect(epubLeaks(seen)).toEqual([]);
  expect(epubLeaks(friendSeen)).toEqual([]);
  await anonymous.close();
  await other.close();
});
