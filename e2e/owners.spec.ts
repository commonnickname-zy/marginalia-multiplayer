import { expect, joinAsMember, test } from './fixtures';

test('an owner makes a friend an owner, who can then manage members, and takes it back', async ({
  page,
  browser,
  context,
}) => {
  const { context: friendContext, page: friend } = await joinAsMember(browser, context, 'Heron');
  await friend.goto('/');
  const members = friend.getByRole('button', { name: 'Members', exact: true });
  await expect(friend.getByTestId('account-pseudonym')).toHaveText('Heron');
  await expect(members).toHaveCount(0);

  await page.goto('/');
  await page.getByRole('button', { name: 'Members', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Members' });
  const row = panel.getByRole('listitem').filter({ hasText: 'Heron' });
  await row.getByRole('button', { name: 'Make Heron an owner' }).click();
  await expect(row).toContainText('sign in as anyone');
  // The list is long: the question must be in sight without scrolling.
  const window = (await panel.boundingBox())!;
  const answer = (await row.getByRole('button', { name: 'Yes, make owner' }).boundingBox())!;
  expect(answer.y + answer.height).toBeLessThanOrEqual(window.y + window.height);
  // Nothing sticks out of the window, not even a tooltip.
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await row.getByRole('button', { name: 'Yes, make owner' }).click();
  await expect(row.getByRole('button', { name: 'Make Heron an ordinary member' })).toBeVisible();

  await friend.reload();
  await members.click();
  const theirs = friend.getByRole('dialog', { name: 'Members' });
  await theirs.getByRole('button', { name: 'Create sign-in link for Owner' }).click();
  await expect(theirs.getByLabel(/Sign-in link for Owner/)).toHaveValue(/#signin=/);
  await friend.keyboard.press('Escape');

  await row.getByRole('button', { name: 'Make Heron an ordinary member' }).click();
  await row.getByRole('button', { name: 'Yes, make member' }).click();
  await expect(row.getByRole('button', { name: 'Make Heron an owner' })).toBeVisible();
  await friend.reload();
  await expect(friend.getByTestId('account-pseudonym')).toHaveText('Heron');
  await expect(members).toHaveCount(0);
  await friendContext.close();
});
