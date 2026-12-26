// What can be clicked shows it under the pointer: a pointing hand and a change of its looks.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  CH1_FIRST,
  importFixture,
  renderedText,
  saveSelection,
  selectParagraph,
  setTheme,
} from './helpers';

/** The looks of an element and whatever is in it. */
const looks = (target: Locator) =>
  target.evaluate((element) =>
    [element, ...element.querySelectorAll('*')].map((part) => {
      const s = getComputedStyle(part);
      return [s.color, s.backgroundColor, s.backgroundImage, s.borderColor, s.boxShadow]
        .concat(s.outlineStyle, s.outlineColor, s.textDecoration, s.opacity, s.strokeWidth)
        .join('|');
    }),
  );

/** Points at each match in turn; returns the names of those that do not answer. */
async function silent(page: Page, targets: Locator): Promise<string[]> {
  const names: string[] = [];
  for (const target of await targets.all()) {
    await page.mouse.move(700, 890);
    const before = await looks(target);
    await target.hover();
    const name = await target.evaluate(
      (e) => e.getAttribute('aria-label') ?? e.getAttribute('title') ?? e.textContent ?? e.tagName,
    );
    const cursor = await target.evaluate((e) => getComputedStyle(e).cursor);
    const same = JSON.stringify(await looks(target)) === JSON.stringify(before);
    if (same || cursor !== 'pointer') names.push(`${name} (${same ? 'same looks' : cursor})`);
  }
  return names;
}

// Abyss is a theme whose accent is hardly lighter or darker than its text.
for (const theme of ['Default', 'Abyss']) {
  test(`everything clickable answers the pointer (${theme})`, async ({ page }) => {
    await page.goto('/');
    await setTheme(page, theme);
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await selectParagraph(page, CH1_FIRST);
    await saveSelection(page, 'A note to point at');
    await selectParagraph(page, 'Marta arrived on the evening ferry');
    await expect(page.getByRole('button', { name: 'Add note' })).toBeVisible();

    const enabled = 'button:enabled:visible';
    // The arrows themselves let the pointer through around their drawing: see the next lines.
    expect(await silent(page, page.locator(`${enabled}:not(.comment-nav__arrow)`))).toEqual([]);
    expect(await page.locator(`${enabled}:not(.comment-nav__arrow)`).count()).toBeGreaterThan(8);

    // The part of the book strip that shows the page stands out.
    const viewport = page.locator('.overview__viewport');
    await page.mouse.move(700, 890);
    const quiet = await looks(viewport);
    await page.locator('.overview').hover();
    expect(await looks(viewport)).not.toEqual(quiet);

    // Windows: a thread and its buttons, the settings, the colors, the themes.
    await page.locator('.margin-preview').click();
    const dialog = page.getByRole('dialog');
    expect(await silent(page, dialog.locator(enabled))).toEqual([]);
    const post = dialog.getByRole('button', { name: 'Post reply' });
    await expect(post).toBeDisabled();
    const disabled = await looks(post);
    await post.hover({ force: true });
    expect(await looks(post)).toEqual(disabled); // nothing to click yet
    await page.keyboard.press('Escape');

    await page.locator('.account .text-button').click();
    expect(await silent(page, dialog.locator('.color:not(:has(:checked))'))).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Theme', exact: true }).click();
    expect(await silent(page, dialog.locator('.themes__order button'))).toEqual([]);
    expect(await silent(page, dialog.locator('.theme').nth(3))).toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Back to shelf' }).click();
    await page.locator('.book-card').click();
    await expect(page.getByRole('button', { name: 'Read', exact: true })).toBeVisible();
    expect(await silent(page, page.locator(enabled))).toEqual([]);
  });
}
