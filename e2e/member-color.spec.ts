import type { Page } from '@playwright/test';
import { expect, joinAsMember, test } from './fixtures';
import {
  CH1_FIRST,
  epubLeaks,
  importFixture,
  renderedText,
  selectParagraph,
  setTheme,
  watchRequests,
} from './helpers';

async function openBook(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
}

const NAME = 'The lantern again';
const BLUE = 'rgb(27, 95, 180)';
const GREEN = 'rgb(46, 107, 62)';

/** The colour of the owner's name and of the bar and mark that stand for their note. */
const noteColors = (page: Page) =>
  page.evaluate((text) => {
    const note = [...document.querySelectorAll('.margin-preview')].find((preview) =>
      preview.textContent?.includes(text),
    );
    const mark = document.querySelector('.overview__mark');
    if (!note || !mark) return null;
    return {
      name: getComputedStyle(note.querySelector('.margin-preview__author')!).color,
      bar: getComputedStyle(note).borderLeftColor,
      mark: getComputedStyle(mark).backgroundColor,
    };
  }, NAME);
const all = (color: string) => ({ name: color, bar: color, mark: color });

const account = (page: Page) => page.getByTestId('account-pseudonym').locator('.author-name');

test('a member picks a colour; their name, notes and marks have it for everyone', async ({
  page,
  browser,
}) => {
  const requests = watchRequests(page);
  await openBook(page);
  await selectParagraph(page, CH1_FIRST);
  await page.getByRole('button', { name: 'Add note' }).click();
  await page.getByRole('textbox', { name: 'Your note' }).fill(NAME);
  await page.getByRole('button', { name: 'Post note' }).click();
  await expect(page.locator('.margin-preview', { hasText: NAME })).toBeVisible();

  await page.getByRole('button', { name: 'Owner', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Your color' });
  // It opens below the header's buttons, not over them.
  const button = (await page.getByRole('button', { name: 'Theme', exact: true }).boundingBox())!;
  expect((await panel.boundingBox())!.y).toBeGreaterThan(button.y + button.height);
  await panel.locator('label[title="Blue"]').click();
  await expect(account(page)).toHaveCSS('color', BLUE);
  await expect.poll(() => noteColors(page)).toEqual(all(BLUE));

  const { context, page: friend } = await joinAsMember(browser, page.context(), 'Marta');
  await openBook(friend);
  await expect.poll(() => noteColors(friend)).toEqual(all(BLUE));

  const nameColor = () => account(friend).evaluate((name) => getComputedStyle(name).color);
  const martas = await nameColor(); // follows from a random id, so it can be any of the eight

  // Any colour at all, and the friend has it as soon as the notes are read again.
  await panel.getByLabel('Any other color').fill('#2e6b3e');
  await expect(account(page)).toHaveCSS('color', GREEN);
  await page.keyboard.press('Escape');
  await expect.poll(() => noteColors(page)).toEqual(all(GREEN));
  await friend.getByRole('button', { name: 'Refresh notes' }).click();
  await expect.poll(() => noteColors(friend)).toEqual(all(GREEN));
  // Marta's own name is not affected.
  expect(await nameColor()).toBe(martas);

  // In the thread window too, and lighter on a dark theme, where this green could not be read.
  await friend.locator('.margin-preview', { hasText: NAME }).click();
  const names = friend.getByRole('dialog').locator('.author-name', { hasText: 'Owner' });
  await expect(names).toHaveCount(2);
  for (const name of await names.all()) await expect(name).toHaveCSS('color', GREEN);
  await friend.keyboard.press('Escape');
  await setTheme(friend, 'Nord');
  const lighter = await noteColors(friend);
  expect(lighter!.name).not.toBe(GREEN);
  expect(lighter).toEqual(all(lighter!.name));

  // Kept on the server.
  await page.reload();
  await expect(account(page)).toHaveCSS('color', GREEN);
  expect(epubLeaks(requests)).toEqual([]);
  await context.close();
});
