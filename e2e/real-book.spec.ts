import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { ORIGIN, expect, test } from './fixtures';
import { epubLeaks, setReader, watchRequests } from './helpers';

/**
 * The reading and note flow in a real, long, illustrated book (any .epub in the git-ignored books/
 * folder; skipped without one). Works from what the book itself contains, so it holds for any book.
 */
const dir = fileURLToPath(new URL('../books/', import.meta.url));
const book = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith('.epub')) : undefined;

const toc = (page: Page) => page.locator('.toc button');

async function openBook(page: Page) {
  await page.goto('/');
  await page.getByLabel('EPUB file', { exact: true }).setInputFiles(dir + book!);
  await expect(toc(page).first()).toBeVisible({ timeout: 30_000 });
}

async function reopen(page: Page) {
  await page.reload();
  await page.getByRole('list', { name: 'Books' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(toc(page).first()).toBeVisible({ timeout: 30_000 });
}

/** The chapter file at the top of the reading surface, and how far into it the surface starts. */
const topOfSurface = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector('.reader-host')!.getBoundingClientRect().top + 2;
    for (const frame of document.querySelectorAll('iframe')) {
      const box = frame.getBoundingClientRect();
      if (box.top > top || box.bottom <= top) continue;
      const file = frame.contentDocument?.querySelector('base')?.href.split('/').pop() ?? '';
      return { file, into: Math.round(top - 2 - box.top) };
    }
    return null;
  });

/** Waits until the surface has stopped moving, then reports where it is. */
async function settled(page: Page) {
  let last = '';
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await topOfSurface(page));
        same = now === last && now !== 'null' ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [150], timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(4);
  return (await topOfSurface(page))!;
}

/** Offset (px) of each visible preview from the first line of the passage it belongs to. */
const previewOffsets = (page: Page) =>
  page.evaluate(() => {
    const lines = [...document.querySelectorAll('iframe')].flatMap((frame) => {
      const win = frame.contentWindow as (Window & typeof globalThis) | null;
      const ranges = [...(win?.CSS.highlights.get('marginalia-note') ?? [])] as Range[];
      return ranges.map((r) => frame.getBoundingClientRect().top + r.getClientRects()[0]!.top);
    });
    return [...document.querySelectorAll('.margin-preview')].map((preview) => {
      const top = preview.getBoundingClientRect().top;
      return Math.min(...lines.map((line) => Math.abs(line - top)));
    });
  });

test.describe('real book', () => {
  test.skip(!book, 'No EPUB in books/');
  test.setTimeout(150_000);

  test('every chapter link lands at the start of a different chapter', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openBook(page);
    const count = await toc(page).count();
    // Back to front, so that chapters are reached before the ones above them were ever laid out.
    const landed: string[] = [];
    for (let i = count - 1; i >= 0; i -= 1) {
      await toc(page).nth(i).click();
      const { file, into } = await settled(page);
      const atEnd = await page.evaluate(() => {
        const s = document.querySelector('.epub-container')!;
        return s.scrollTop + s.clientHeight >= s.scrollHeight - 2;
      });
      if (atEnd) continue; // too close to the end of the book to reach the top
      expect(into, await toc(page).nth(i).innerText()).toBeLessThanOrEqual(2);
      await expect(toc(page).nth(i)).toHaveAttribute('aria-current', 'location');
      landed.push(file);
    }
    expect(landed.length).toBeGreaterThan(count / 2);
    expect(new Set(landed).size).toBe(landed.length);
    expect(errors).toEqual([]);
  });

  test('the reading position survives a reload anywhere in the book', async ({ page }) => {
    await openBook(page);
    const strip = (await page.locator('.overview').boundingBox())!;
    for (const fraction of [0.35, 0.8, 0.97]) {
      await page.mouse.click(strip.x + 5, strip.y + strip.height * fraction);
      const before = await settled(page);
      await expect(page.locator('.toc [aria-current]')).toHaveCount(1);
      await page.waitForTimeout(800); // persistence is debounced
      await reopen(page);
      const after = await settled(page);
      expect(after.file).toBe(before.file);
      // It reopens at the paragraph or picture that was at the top, so up to one screen away.
      expect(Math.abs(after.into - before.into)).toBeLessThan(760);
    }
  });

  test('notes on the opening of each text chapter can be shared and found again', async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await openBook(page);
    const count = await toc(page).count();
    let notes = 0;
    for (let i = 0; i < count && notes < 6; i += 1) {
      await toc(page).nth(i).click();
      await settled(page);
      // The first paragraph is often followed by a rule, a picture or another kind of block.
      const point = await page.evaluate(() => {
        const host = document.querySelector('.reader-host')!.getBoundingClientRect();
        for (const frame of document.querySelectorAll('iframe')) {
          const box = frame.getBoundingClientRect();
          for (const p of frame.contentDocument?.querySelectorAll('p') ?? []) {
            const r = p.getBoundingClientRect();
            const y = box.top + r.top;
            if (y > host.top && y < host.bottom - 100 && (p.textContent?.length ?? 0) > 60) {
              return { x: box.left + r.left + 30, y: y + 8 };
            }
          }
        }
        return null;
      });
      if (!point) continue; // a chapter that opens with pictures
      await page.mouse.click(point.x, point.y, { clickCount: 3 });
      await page.getByRole('button', { name: 'Add note' }).click();
      const dialog = page.getByRole('dialog', { name: 'New note' });
      await dialog.getByRole('textbox', { name: 'Your note' }).fill(`Note on chapter ${i}`);
      await dialog.getByRole('button', { name: 'Post to group' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('.margin-preview', { hasText: `chapter ${i}` })).toBeVisible();
      notes += 1;
    }
    expect(notes).toBeGreaterThanOrEqual(3);

    await reopen(page);
    await expect(page.getByText(`${notes} shared notes in this book.`)).toBeVisible();
    const next = page.getByRole('button', { name: 'Next note' });
    const status = page.getByRole('group', { name: 'Note navigation' }).getByRole('status');
    const previous = page.getByRole('button', { name: 'Previous note' });
    const visited = new Set<string>();
    // The book reopened at the last note. Walk back to the first, then through all of them.
    for (let k = 0; k <= notes && (await previous.isEnabled()); k += 1) {
      await previous.click();
      await settled(page);
    }
    await expect(status).toHaveText(`1 of ${notes}`);
    for (let k = 0; k < notes; k += 1) {
      if (k > 0) await next.click();
      await settled(page);
      await expect(status).toHaveText(new RegExp(`^\\d+ of ${notes}$`));
      visited.add(await status.innerText());
      const offsets = await previewOffsets(page);
      expect(offsets.length).toBeGreaterThan(0);
      expect(Math.max(...offsets)).toBeLessThanOrEqual(2);
    }
    expect(visited.size).toBe(notes);
    await expect(next).toBeDisabled();
    await expect(page.getByText(/could not be placed/)).toHaveCount(0);
    expect(epubLeaks(seen)).toEqual([]);
  });

  test('changing the text size keeps the place, and only a small cover is uploaded', async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await openBook(page);
    const strip = (await page.locator('.overview').boundingBox())!;
    await page.mouse.click(strip.x + 5, strip.y + strip.height * 0.45);
    await settled(page);
    const firstParagraph = () =>
      page.evaluate(() => {
        const top = document.querySelector('.reader-host')!.getBoundingClientRect().top;
        for (const frame of document.querySelectorAll('iframe')) {
          for (const p of frame.contentDocument?.querySelectorAll('p') ?? []) {
            const bottom = frame.getBoundingClientRect().top + p.getBoundingClientRect().bottom;
            if (bottom > top + 2) return p.textContent;
          }
        }
        return null;
      });
    const before = await firstParagraph();
    for (const size of ['26', '15', '18']) {
      await setReader(page, { 'Text size': size });
      await settled(page);
      expect(await firstParagraph(), `at ${size}px`).toBe(before);
    }
    expect(epubLeaks(seen)).toEqual([]);
    expect(seen.filter((r) => !/^(blob:|data:)/.test(r.url) && !r.url.startsWith(ORIGIN))).toEqual(
      [],
    );
  });
});
