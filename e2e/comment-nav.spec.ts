import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { CH1_FIRST, CH3_TITLE, importFixture, renderedText, selectParagraph } from './helpers';

const CH2_FIRST = 'The ledger had no accounts';
const CH3_FIRST = 'By the third week';

/** Where a paragraph starts, as a fraction of the reading surface's height; null if not rendered. */
const place = (page: Page, prefix: string) =>
  page.evaluate((startsWith) => {
    const host = document.querySelector('.reader-host')!.getBoundingClientRect();
    for (const frame of document.querySelectorAll('iframe')) {
      const paragraph = [...(frame.contentDocument?.querySelectorAll('p') ?? [])].find((p) =>
        p.textContent?.startsWith(startsWith),
      );
      if (!paragraph) continue;
      const top = frame.getBoundingClientRect().top + paragraph.getBoundingClientRect().top;
      return (top - host.top) / host.height;
    }
    return null;
  }, prefix);

const onScreen = async (page: Page, prefix: string) => {
  const at = await place(page, prefix);
  return at !== null && at > -0.02 && at < 0.9;
};

async function addNote(page: Page, prefix: string, body: string, button: string) {
  await selectParagraph(page, prefix);
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  await dialog.getByRole('button', { name: button }).click();
  await expect(page.locator('.margin-preview', { hasText: body })).toBeVisible();
}

test('previous and next walk every note in book order', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

  const nav = page.getByRole('group', { name: 'Note navigation' });
  const status = nav.getByRole('status');
  const next = nav.getByRole('button', { name: 'Next note' });
  const previous = nav.getByRole('button', { name: 'Previous note' });
  const chapters = page.getByRole('navigation', { name: 'Chapters' });
  await expect(status).toHaveText('No notes');
  await expect(next).toBeDisabled();

  // Written out of book order.
  await chapters.getByRole('button', { name: CH3_TITLE }).click();
  await addNote(page, CH3_FIRST, 'Third in the book', 'Post to group');
  await chapters.getByRole('button', { name: 'The Lamplighter' }).click();
  await addNote(page, CH1_FIRST, 'First in the book', 'Save privately');
  await chapters.getByRole('button', { name: 'The Ledger of Small Things' }).click();
  await addNote(page, CH2_FIRST, 'Second in the book', 'Save privately');
  await chapters.getByRole('button', { name: 'The Lamplighter' }).click();
  await expect.poll(() => onScreen(page, CH1_FIRST)).toBe(true);

  const arrive = async (index: number, prefix: string, body: string) => {
    await expect(status).toHaveText(`${index} of 3`);
    const preview = page.locator('.margin-preview', { hasText: body });
    await expect(preview).toHaveAttribute('data-emphasised', 'true');
    await expect.poll(() => onScreen(page, prefix)).toBe(true);
  };

  await next.click();
  await arrive(1, CH1_FIRST, 'First in the book');
  await next.click();
  await arrive(2, CH2_FIRST, 'Second in the book');
  await next.click();
  await arrive(3, CH3_FIRST, 'Third in the book');

  // The passage sits about a quarter down and stays there while chapters around it load.
  const landed = (await place(page, CH3_FIRST))!;
  expect(landed).toBeGreaterThan(0.15);
  expect(landed).toBeLessThan(0.35);
  await page.waitForTimeout(800);
  expect(Math.abs((await place(page, CH3_FIRST))! - landed)).toBeLessThan(0.01);

  await next.click();
  await arrive(1, CH1_FIRST, 'First in the book');
  await previous.click();
  await arrive(3, CH3_FIRST, 'Third in the book');

  await nav.getByRole('button', { name: 'Open note' }).click();
  const thread = page.getByRole('dialog', { name: 'Note thread' });
  await expect(thread.locator('.thread__body')).toHaveText('Third in the book');
  await page.keyboard.press('Escape');
  await expect(thread).toBeHidden();

  // The shortcut also works with the focus inside the book text.
  await selectParagraph(page, CH3_FIRST);
  await page.keyboard.press('Alt+Shift+P');
  await arrive(2, CH2_FIRST, 'Second in the book');

  // After scrolling away by hand, "next" continues from where the reader is.
  await chapters.getByRole('button', { name: CH3_TITLE }).click();
  await expect(status).toHaveText('3 notes');
  await next.click();
  await arrive(3, CH3_FIRST, 'Third in the book');

  expect(errors).toEqual([]);
});
