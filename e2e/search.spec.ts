import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  CH1_FIRST,
  CH3_TITLE,
  epubLeaks,
  importFixture,
  renderedText,
  selectParagraph,
  watchRequests,
} from './helpers';

/** The text marked by the search highlight, and where it sits on the reading surface (0..1). */
const marked = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector('.reader-host')!.getBoundingClientRect();
    for (const frame of document.querySelectorAll('iframe')) {
      const win = frame.contentWindow as (Window & typeof globalThis) | null;
      const highlight = win?.CSS.highlights.get('marginalia-search');
      const range = highlight && ([...highlight][0] as Range | undefined);
      if (!range) continue;
      const top = frame.getBoundingClientRect().top + range.getBoundingClientRect().top;
      return { text: range.toString(), at: (top - host.top) / host.height };
    }
    return null;
  });

test('finds text in unopened chapters and in notes without sending it anywhere', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const seen = watchRequests(page);
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

  await selectParagraph(page, CH1_FIRST);
  await page.getByRole('button', { name: 'Add note' }).click();
  const composer = page.getByRole('dialog', { name: 'New note' });
  await composer.getByRole('textbox', { name: 'Your note' }).fill('Ask about the zeppelin');
  await composer.getByRole('button', { name: 'Save privately' }).click();
  // Saving ends by focusing the new preview.
  await expect(page.locator('[data-note-id]')).toBeFocused();

  const box = page.getByRole('searchbox', { name: 'Search book and notes' });
  const results = page.getByRole('region', { name: 'Search results' });
  const status = results.getByRole('status');

  // The shortcut works from inside the book text.
  await selectParagraph(page, CH1_FIRST);
  await page.keyboard.press('Alt+Shift+F');
  await expect(box).toBeFocused();

  // A phrase from the last chapter.
  await page.keyboard.type('TRIMMED the wick');
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('1 match');
  await expect(results.getByRole('button', { name: new RegExp(CH3_TITLE) })).toBeVisible();
  await results.getByRole('button', { name: /trimmed the wick/ }).click();
  await expect.poll(async () => (await marked(page))?.text).toBe('trimmed the wick');
  await expect
    .poll(async () => {
      const at = (await marked(page))?.at ?? -1;
      return at > 0 && at < 0.9;
    })
    .toBe(true);
  // The mark is brief.
  await expect.poll(() => marked(page), { timeout: 8000 }).toBeNull();

  // A word that is only in a note opens its thread.
  await box.fill('zeppelin');
  await box.press('Enter');
  await expect(status).toHaveText('1 match');
  await results.getByRole('button', { name: /zeppelin/ }).click();
  const thread = page.getByRole('dialog', { name: 'Note thread' });
  await expect(thread.locator('.thread__body')).toHaveText('Ask about the zeppelin');
  await page.keyboard.press('Escape');

  await box.fill('xylophone');
  await box.press('Enter');
  await expect(status).toHaveText('No matches in the book or the notes.');
  await results.getByRole('button', { name: 'Close search' }).click();
  await expect(page.getByRole('navigation', { name: 'Chapters' })).toBeVisible();

  expect(seen.filter((r) => /zeppelin|xylophone|wick/i.test(r.url))).toEqual([]);
  expect(epubLeaks(seen)).toEqual([]);
  expect(errors).toEqual([]);
});
