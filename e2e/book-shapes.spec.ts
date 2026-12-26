// Things commercial EPUBs do that the plain fixtures do not (see synthetic-split.epub in
// scripts/build-fixture-epub.mjs). Each was first seen failing with a real book.
import type { Page } from '@playwright/test';
import { ORIGIN, expect, test } from './fixtures';
import { renderedText, selectParagraph, splitFixturePath } from './helpers';

const TITLE = 'The Lantern Index (Split)';

async function openBook(page: Page) {
  await page.goto('/');
  await page.getByLabel('EPUB file', { exact: true }).setInputFiles(splitFixturePath);
  await expect.poll(() => renderedText(page)).toContain('Opening line 1.');
}

const chapter = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Chapters' }).getByRole('button', { name });

/** The `alt` of the picture at the top of the reading surface, if a picture is there. */
const pictureAtTop = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector('.reader-host');
    if (!host) return null; // the book is still opening
    const top = host.getBoundingClientRect().top + 4;
    for (const frame of document.querySelectorAll('iframe')) {
      for (const img of frame.contentDocument?.images ?? []) {
        const y = frame.getBoundingClientRect().top + img.getBoundingClientRect().top;
        if (y <= top && y + img.height > top) return img.alt;
      }
    }
    return null;
  });

test('a paragraph followed by a rule, with invisible characters, can be shared', async ({
  page,
}) => {
  await openBook(page);
  await selectParagraph(page, 'The lan');
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill('On the rule');
  await dialog.getByRole('button', { name: 'Post note' }).click();
  await expect(dialog).toHaveCount(0);

  await page.reload();
  await page.getByRole('list', { name: 'Books' }).getByRole('button', { name: TITLE }).click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.locator('.margin-preview', { hasText: 'On the rule' })).toBeVisible();

  const { books } = (await (await page.context().request.get(`${ORIGIN}/api/books`)).json()) as {
    books: { id: string; title: string }[];
  };
  expect(books[0]!.title).toBe(TITLE);
  const { annotations } = (await (
    await page.context().request.get(`${ORIGIN}/api/books/${books[0]!.id}/annotations`)
  ).json()) as { annotations: { quote: string }[] };
  expect(annotations.map((a) => a.quote)).toEqual([
    'The lantern keeper wrote one line and drew a rule beneath it.',
  ]);
});

test('the chapter list follows a chapter that is split over several files', async ({ page }) => {
  await openBook(page);
  await expect(chapter(page, 'Part One')).toHaveAttribute('aria-current', 'location');
  const box = page.getByRole('searchbox', { name: 'Search book and notes' });
  await box.fill('Continued line 9');
  await box.press('Enter');
  await page.getByRole('button', { name: /Continued line 9/ }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const host = document.querySelector('.reader-host')!.getBoundingClientRect();
        return [...document.querySelectorAll('iframe')].some(
          (f) =>
            f.contentDocument?.body.textContent?.includes('Continued line 1.') &&
            f.getBoundingClientRect().top < host.top - 100,
        );
      }),
    )
    .toBe(true);
  await page.waitForTimeout(500); // the position is reported shortly after scrolling stops
  await expect(page.locator('.toc [aria-current]')).toHaveText(['Part One']);
});

test('a position on a page that holds only a picture is kept', async ({ page }) => {
  await openBook(page);
  await chapter(page, 'Plates').click();
  await expect.poll(() => pictureAtTop(page)).toBe('plate1');
  await page.locator('.reader-host').hover();
  await expect
    .poll(
      async () => {
        if ((await pictureAtTop(page)) !== 'plate2') await page.mouse.wheel(0, 100);
        return pictureAtTop(page);
      },
      { intervals: [100] },
    )
    .toBe('plate2');
  await page.waitForTimeout(800); // persistence is debounced
  await expect(page.locator('.toc [aria-current]')).toHaveText(['Plates']);

  await page.reload();
  await page.getByRole('list', { name: 'Books' }).getByRole('button', { name: TITLE }).click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect.poll(() => pictureAtTop(page)).toBe('plate2');
  await page.waitForTimeout(800);
  expect(await pictureAtTop(page)).toBe('plate2');
});

test('search leaves out text the book hides', async ({ page }) => {
  await openBook(page);
  const box = page.getByRole('searchbox', { name: 'Search book and notes' });
  await box.fill('zeppelin');
  await box.press('Enter');
  await expect(page.getByRole('region', { name: 'Search results' })).toContainText('No matches');
});

test('the strip has a border at each chapter of the list, not at each file', async ({ page }) => {
  await openBook(page);
  const strip = page.locator('.overview');
  const borders = strip.locator('.overview__chapter');
  // Six files; the first of the four chapters starts at the very top.
  await expect(borders).toHaveCount(3);

  /** How far the visible part begins from a border, as a fraction of the book. */
  const distance = (index: number) =>
    strip.evaluate((element, i) => {
      const top = (selector: string, at = 0) =>
        element.querySelectorAll(selector)[at]!.getBoundingClientRect().top;
      return (
        Math.abs(top('.overview__viewport') - top('.overview__chapter', i)) / element.clientHeight
      );
    }, index);
  // "Coda" starts inside a file, so its place there is estimated from the text before it.
  for (const [index, name, tolerance] of [
    [1, 'Part Two', 0.005],
    [2, 'Coda', 0.03],
    [0, 'Plates', 0.005],
  ] as const) {
    await chapter(page, name).click();
    await expect.poll(() => distance(index), { message: name }).toBeLessThan(tolerance);
  }
});
