import { ORIGIN, expect, joinAsMember, signOut, test } from './fixtures';
import {
  CH1_FIRST,
  epubLeaks,
  importFixture,
  renderedText,
  selectParagraph,
  watchRequests,
} from './helpers';

const NAME = 'The lantern again';

test('a member who signed out comes back by a link, with their name, notes and book', async ({
  page,
  browser,
}) => {
  const { context, page: friend } = await joinAsMember(browser, page.context(), 'Marta');
  const requests = watchRequests(friend);
  await friend.goto('/');
  await importFixture(friend);
  await expect.poll(() => renderedText(friend)).toContain(CH1_FIRST);
  await selectParagraph(friend, CH1_FIRST);
  await friend.getByRole('button', { name: 'Add note' }).click();
  await friend.getByRole('textbox', { name: 'Your note' }).fill(NAME);
  await friend.getByRole('button', { name: 'Post to group' }).click();
  await expect(friend.locator('.margin-preview', { hasText: NAME })).toBeVisible();
  expect(epubLeaks(requests)).toEqual([]);

  // Asked first, and Escape leaves everything as it was.
  await friend.getByRole('button', { name: 'Sign out' }).click();
  await expect(friend.getByRole('dialog', { name: 'Sign out' })).toBeVisible();
  await friend.keyboard.press('Escape');
  await expect(friend.getByTestId('account-pseudonym')).toHaveText('Marta');
  await signOut(friend);

  await page.goto('/');
  await page.getByRole('button', { name: 'Members' }).click();
  const panel = page.getByRole('dialog', { name: 'Members' });
  await panel.getByRole('button', { name: 'Create sign-in link for Marta' }).click();
  const field = panel.getByLabel(/Sign-in link for Marta/);
  await expect(field).toHaveValue(/^http:\/\/[^/]+\/join#signin=[\w-]{43}$/);
  // In Marta's row, scrolled into view inside the window, and ready to copy.
  await expect(field).toBeFocused();
  const window = (await panel.boundingBox())!;
  const box = (await field.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(window.x + window.width);
  expect(box.y + box.height).toBeLessThanOrEqual(window.y + window.height);
  const link = await field.inputValue();

  await friend.goto(link);
  const button = friend.getByRole('button', { name: 'Sign in' });
  await expect(button).toBeVisible();
  await expect.poll(() => friend.url()).toBe(`${ORIGIN}/join`);
  await button.click();
  await expect(friend.getByTestId('account-pseudonym')).toHaveText('Marta');

  // Their book is still in this browser, and the note is still theirs to edit.
  await friend.getByRole('button', { name: /Lantern/ }).click();
  await friend.getByRole('button', { name: 'Read' }).click();
  await friend.locator('.margin-preview', { hasText: NAME }).click();
  await expect(friend.getByRole('dialog').getByRole('button', { name: /^Edit/ })).toBeVisible();

  // The link is spent.
  const other = await browser.newContext({ baseURL: ORIGIN });
  const late = await other.newPage();
  await late.goto(link);
  await late.getByRole('button', { name: 'Sign in' }).click();
  await expect(late.getByRole('alert')).toContainText('This sign-in link is not valid');
  await other.close();
  await context.close();
});
