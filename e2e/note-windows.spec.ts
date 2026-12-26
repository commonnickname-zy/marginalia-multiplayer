import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText, selectParagraph } from './helpers';

/** Every icon button is small, and its tooltip names it, stays in the window and adds no scrolling. */
async function checkIcons(page: Page, dialog: Locator, tooltips: string[]) {
  const buttons = dialog.locator('.btn--icon');
  const scrolls = () => dialog.evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight]);
  await page.mouse.move(5, 5);
  const [, height] = await scrolls();
  const seen: string[] = [];
  for (const button of await buttons.all()) {
    const size = (await button.boundingBox())!;
    expect(size.width).toBeLessThanOrEqual(32);
    expect(size.height).toBeLessThanOrEqual(32);
    await button.hover({ force: true }); // some are disabled until there is text
    const tip = await button.evaluate((element) => {
      const style = getComputedStyle(element, '::after');
      const box = element.getBoundingClientRect();
      const frame = element.closest('[role="dialog"]')!.getBoundingClientRect();
      const width = parseFloat(style.width) + parseFloat(style.paddingLeft) * 2;
      return {
        text: element.getAttribute('data-tooltip')!,
        visible: style.visibility === 'visible',
        fits: box.right - width >= frame.left && box.right <= frame.right,
      };
    });
    expect(tip, tip.text).toEqual({ text: tip.text, visible: true, fits: true });
    seen.push(tip.text);
    expect(await scrolls()).toEqual([0, height]);
  }
  expect(seen).toEqual(tooltips);
}

test('the note windows have small icon buttons with tooltips', async ({ page }) => {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  // The narrowest column, where the windows have the least room.
  await page.getByRole('separator').focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight');

  await selectParagraph(page, CH1_FIRST);
  await expect(page.getByRole('complementary').getByText('Selection')).toHaveCount(0);
  await expect(page.locator('.app-sidebar')).not.toContainText('Selection');
  await page.getByRole('button', { name: 'Add note' }).click();
  const composer = page.getByRole('dialog', { name: 'New note' });
  await checkIcons(page, composer, ['Close', 'Save privately', 'Post to group']);
  await composer.getByRole('textbox').fill('First words');
  await composer.getByRole('button', { name: 'Post to group' }).click();
  await expect(composer).toHaveCount(0);

  await page.locator('.margin-preview', { hasText: 'First words' }).click();
  const thread = page.getByRole('dialog', { name: 'Note thread' });
  await checkIcons(page, thread, ['Close', 'Edit', 'Delete', 'Post reply']);

  await thread.getByRole('button', { name: /^Edit comment/ }).click();
  await checkIcons(page, thread, ['Close', 'Cancel', 'Save changes', 'Post reply']);
  await thread.getByRole('textbox', { name: 'Edit comment' }).fill('Better words');
  await thread.getByRole('button', { name: 'Save changes' }).click();
  await expect(thread.locator('.thread__body')).toHaveText('Better words');

  // Deleting cannot be undone, so it is still asked in words.
  await thread.getByRole('button', { name: /^Delete comment/ }).click();
  await expect(thread.getByRole('button', { name: 'Delete comment' })).toHaveText('Delete comment');
  await thread.getByRole('button', { name: 'Keep' }).click();
  await expect(thread.getByRole('button', { name: /^Edit comment/ })).toBeVisible();
});
