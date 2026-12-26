import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  CH1_FIRST,
  epubLeaks,
  fixturePath,
  frames,
  importFixture,
  nestedTocFixturePath,
  renderedText,
  selectParagraph,
  watchRequests,
} from './helpers';

const LANTERN = 'The Lantern Index (Synthetic Test Book)';
const P1 = 'At the edge of the salt marsh';
const IGNORED_CONSOLE = /unload is not allowed/; // EPUB.js registers an unload handler in each frame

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

const addFile = (page: Page, path: string) =>
  page.getByLabel('EPUB file', { exact: true }).setInputFiles(path);
const card = (page: Page, title: string) =>
  page.getByRole('list', { name: 'Books' }).getByRole('button', { name: new RegExp(title, 'i') });
const backToShelf = (page: Page) => page.getByRole('button', { name: 'Back to shelf' }).click();

async function readFromShelf(page: Page, title: string) {
  await card(page, title.replace(/[()]/g, '.')).click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);
}

async function saveNoteOn(page: Page, prefix: string, body: string) {
  await selectParagraph(page, prefix);
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  await dialog.getByRole('button', { name: 'Save privately' }).click();
  await expect(page.locator('.margin-preview', { hasText: body })).toBeVisible();
}

async function scrollReader(page: Page, deltaY: number) {
  const box = (await page.locator('.reader-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, deltaY);
}

/** Top of the first paragraph that is at least partly visible, relative to the reading surface. */
function firstVisibleParagraph(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector('.reader-host')!.getBoundingClientRect();
    for (const frame of document.querySelectorAll('iframe')) {
      const outer = frame.getBoundingClientRect();
      for (const p of frame.contentDocument?.querySelectorAll('p') ?? []) {
        const r = p.getBoundingClientRect();
        if (outer.top + r.bottom > host.top + 4 && outer.top + r.top < host.bottom) {
          return { text: (p.textContent ?? '').slice(0, 30), offset: outer.top + r.top - host.top };
        }
      }
    }
    return null;
  });
}

const deleteLocalCopies = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('shared-marginalia');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('books', 'readwrite');
          tx.objectStore('books').clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );

test.describe('virtual shelf and durable local books', () => {
  test('keeps notes and reading position per book, and text size for all, across a reload', async ({
    page,
  }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await addFile(page, fixturePath);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await saveNoteOn(page, P1, 'Lantern note');
    await page.getByRole('button', { name: 'Reader settings' }).click();
    await page.getByLabel('Text size').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    const size = (await frames(page))[0]!.fontSize;
    expect(size).toBe('20px');

    await scrollReader(page, 1500);
    await expect.poll(async () => (await firstVisibleParagraph(page))?.text).not.toContain(P1);
    const before = (await firstVisibleParagraph(page))!;
    await page.waitForTimeout(800); // persistence is debounced

    await backToShelf(page);
    await addFile(page, nestedTocFixturePath);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    // A different book: its own (empty) notes, the same reader settings.
    await expect(page.locator('.margin-preview')).toHaveCount(0);
    expect((await frames(page))[0]!.fontSize).toBe(size);
    await backToShelf(page);

    await page.reload();
    await expect(card(page, 'Synthetic Test Book')).toContainText('1 note');
    await expect(card(page, 'Nested Navigation')).toContainText('0 notes');
    await expect(card(page, 'Synthetic Test Book')).toContainText('On this device');

    await readFromShelf(page, LANTERN);
    expect((await frames(page))[0]!.fontSize).toBe(size);
    await expect.poll(async () => (await firstVisibleParagraph(page))?.text).toBe(before.text);
    const after = (await firstVisibleParagraph(page))!;
    expect(Math.abs(after.offset - before.offset)).toBeLessThan(120);

    // The note belongs to a passage above the restored position; scrolling back reveals it.
    await scrollReader(page, -3000);
    await expect(page.locator('.margin-preview', { hasText: 'Lantern note' })).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test('scrolling while a book reopens is not undone by its saved position', async ({ page }) => {
    await page.goto('/');
    await addFile(page, fixturePath);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await expect(page.getByText('Opening book…')).toHaveCount(0);
    await scrollReader(page, 1500);
    await expect.poll(async () => (await firstVisibleParagraph(page))?.text).not.toContain(P1);
    const saved = (await firstVisibleParagraph(page))!.text;
    await page.waitForTimeout(800); // persistence is debounced
    await page.reload();

    await card(page, 'Synthetic Test Book').click();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    // Scroll in the first moment the saved position shows, while it is still being held.
    const scrollTop = () => document.querySelector('.reader-host .epub-container')?.scrollTop ?? 0;
    await page.waitForFunction(`(${scrollTop.toString()})() > 300`);
    await page.mouse.wheel(0, -3000);
    await expect(page.getByText('Opening book…')).toHaveCount(0);
    await page.waitForTimeout(500); // longer than the position would be put back
    // Not scrollTop 0: a chapter may have been added above since, which keeps the text in place.
    expect((await firstVisibleParagraph(page))!.text).not.toBe(saved);
  });

  test('keeps notes when the local copy is gone and accepts only the exact file back', async ({
    page,
  }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await saveNoteOn(page, P1, 'Survives storage loss');
    await backToShelf(page);

    await deleteLocalCopies(page);
    await page.reload();

    await expect(card(page, 'Synthetic Test Book')).toContainText('Not on this device');
    await expect(card(page, 'Synthetic Test Book')).toContainText('1 note');
    await card(page, 'Synthetic Test Book').click();
    await expect(page.getByRole('button', { name: 'Read', exact: true })).toHaveCount(0);

    // A different edition is refused and shows none of this book's notes.
    await page.getByLabel(`Your copy of ${LANTERN}`).setInputFiles(nestedTocFixturePath);
    await expect(page.getByRole('alert')).toContainText('different edition');
    await expect(page.locator('.margin-preview')).toHaveCount(0);
    await expect(card(page, 'Synthetic Test Book')).toContainText('Not on this device');

    // The exact file restores it, with the note intact.
    await page.getByLabel(`Your copy of ${LANTERN}`).setInputFiles(fixturePath);
    await expect(card(page, 'Synthetic Test Book')).toContainText('On this device');
    await readFromShelf(page, LANTERN);
    await expect(page.locator('.margin-preview', { hasText: 'Survives storage loss' })).toHaveCount(
      1,
    );

    expect(errors).toEqual([]);
  });

  test('adding the same file twice reuses its shelf entry; no EPUB bytes leave the browser', async ({
    page,
  }) => {
    const requests = watchRequests(page);
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await backToShelf(page);
    await addFile(page, fixturePath);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await backToShelf(page);

    await expect(page.getByRole('list', { name: 'Books' }).getByRole('listitem')).toHaveCount(1);
    expect(epubLeaks(requests)).toEqual([]);
  });
});
