import type { Page } from '@playwright/test';
import { expect, joinAsMember, test } from './fixtures';
import {
  CH1_FIRST,
  epubLeaks,
  importFixture,
  pastePicture,
  renderedText,
  selectParagraph,
  watchRequests,
} from './helpers';

const LIMIT = 100 * 1024;

async function openBook(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
}

async function compose(page: Page) {
  await selectParagraph(page, CH1_FIRST);
  await page.getByRole('button', { name: 'Add note' }).click();
  const composer = page.getByRole('dialog', { name: 'New note' });
  await composer.getByRole('textbox', { name: 'Your note' }).click();
  return composer;
}

/** The pictures of the open thread as the page shows them, with the size of their files. */
const shown = (page: Page) =>
  page
    .getByRole('dialog', { name: 'Note thread' })
    .getByRole('img')
    .evaluateAll((images) =>
      Promise.all(
        (images as HTMLImageElement[]).map(async (img) => {
          await img.decode();
          const file = await (await fetch(img.src)).blob();
          const { width } = img.getBoundingClientRect();
          return {
            ...{ width: img.naturalWidth, height: img.naturalHeight },
            ...{ type: file.type, bytes: file.size, shownWidth: width },
          };
        }),
      ),
    );

test('pictures are pasted into a note, small ones as they are and large ones shrunk', async ({
  page,
  browser,
}) => {
  const requests = watchRequests(page);
  await openBook(page);
  const composer = await compose(page);
  await pastePicture(page, { width: 320, height: 200 });
  await expect(composer.getByRole('img', { name: 'Picture 1' })).toBeVisible();
  await pastePicture(page, { width: 2400, height: 1600, noise: true });
  await expect(composer.getByRole('img', { name: 'Picture 2' })).toBeVisible();
  await composer.getByRole('button', { name: 'Post to group' }).click();
  await expect(composer).toHaveCount(0);

  // The margin says so where there is no text.
  const preview = page.locator('.margin-preview');
  await expect(preview).toContainText('2 pictures');
  await preview.click();
  const [small, large] = await shown(page);
  expect(small).toMatchObject({ width: 320, height: 200, type: 'image/png' });
  expect(large).toMatchObject({ type: 'image/jpeg' });
  expect(large!.bytes).toBeLessThanOrEqual(LIMIT);
  // Not smaller than it had to be, and not distorted.
  expect(large!.bytes).toBeGreaterThan(LIMIT / 3);
  expect(large!.width / large!.height).toBeCloseTo(1.5, 1);
  // It fits the window, which does not scroll sideways.
  const dialog = page.getByRole('dialog', { name: 'Note thread' });
  expect(large!.shownWidth).toBeLessThan((await dialog.boundingBox())!.width);
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);

  const { context, page: friend } = await joinAsMember(browser, page.context(), 'Marta');
  await openBook(friend);
  await friend.locator('.margin-preview').click();
  expect(await shown(friend)).toHaveLength(2);
  // At full size in a tab of its own.
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    friend.getByRole('img', { name: 'Picture from Owner' }).first().click(),
  ]);
  await expect
    .poll(() => tab.evaluate(() => document.querySelector('img')?.naturalWidth))
    .toBe(320);

  // Taking one out by editing.
  await dialog.getByRole('button', { name: 'Edit comment by Owner' }).click();
  await dialog.getByRole('button', { name: 'Remove picture 2' }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('(edited)')).toBeVisible();
  expect(await shown(page)).toHaveLength(1);

  // Only pictures went out, never anything of the book.
  expect(requests.some((r) => r.url.endsWith('/annotations') && r.method === 'POST')).toBe(true);
  expect(epubLeaks(requests)).toEqual([]);
  await context.close();
});

test('a GIF is refused, and copied text is pasted as text', async ({ page }) => {
  await openBook(page);
  const composer = await compose(page);
  await pastePicture(page, { width: 20, height: 20, type: 'image/gif' });
  await expect(composer.getByRole('alert')).toContainText('GIFs cannot be added yet');
  // An office program sends a picture of the text along; it is not taken.
  await pastePicture(page, { width: 20, height: 20, text: 'a cell' });
  await expect(composer.getByRole('img')).toHaveCount(0);
});

test('a private note keeps its picture on the device until it is published', async ({ page }) => {
  const requests = watchRequests(page);
  await openBook(page);
  const composer = await compose(page);
  await composer.getByRole('textbox', { name: 'Your note' }).fill('Mine for now');
  await pastePicture(page, { width: 300, height: 100 });
  await expect(composer.getByRole('img')).toBeVisible();
  await composer.getByRole('button', { name: 'Save privately' }).click();
  await expect(composer).toHaveCount(0);
  const writes = () =>
    requests.filter((r) => r.method === 'POST' && r.url.endsWith('/annotations'));
  expect(writes()).toEqual([]);

  await page.reload();
  await page.getByRole('button', { name: /Lantern/ }).click();
  await page.getByRole('button', { name: 'Read' }).click();
  const preview = page.locator('.margin-preview', { hasText: 'Mine for now' });
  await preview.click();
  const expected = { width: 300, height: 100, type: 'image/png' };
  await expect.poll(async () => (await shown(page))[0]).toMatchObject(expected);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Publish 1 private note…' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.locator('.margin-preview[data-source="shared"]')).toBeVisible();
  await preview.click();
  await expect.poll(async () => (await shown(page))[0]).toMatchObject(expected);
  expect(writes()).toHaveLength(1);
});
