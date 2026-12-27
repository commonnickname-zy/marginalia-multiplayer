import type { Page } from '@playwright/test';
import { createInvitation, expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText, setTheme } from './helpers';

const place = async (page: Page) => {
  await expect(page.locator('.fermat__quote')).toHaveText(/^“.+”$/);
  return page.locator('.fermat__portrait').boundingBox();
};

/** The average brightness (0-255) of a small patch of the portrait; `x` and `y` are fractions. */
async function brightness(page: Page, x: number, y: number) {
  const box = (await page.locator('.fermat__portrait').boundingBox())!;
  const shot = await page.screenshot({
    clip: { x: box.x + box.width * x, y: box.y + box.height * y, width: 8, height: 8 },
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return (r! + g! + b!) / 3;
  }, shot.toString('base64'));
}

test('Fermat is in the same place on the invitation and on the shelf, but not over a book', async ({
  page,
  browser,
}) => {
  const token = await createInvitation(page.context());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const friend = await context.newPage();
  await friend.goto(`http://localhost:5173/join#invite=${token}`);

  const sizes = [
    { width: 1000, height: 640 },
    { width: 1440, height: 900 },
  ];
  const invited = [];
  for (const size of sizes) {
    await friend.setViewportSize(size);
    invited.push(await place(friend));
  }
  expect(invited[1]!.y + invited[1]!.height).toBeLessThanOrEqual(900);

  await friend.getByLabel('Pseudonym').fill('Marta');
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend.getByText(/shelf is empty/)).toBeVisible();
  const shelf = [];
  for (const size of sizes) {
    await friend.setViewportSize(size);
    shelf.push(await place(friend));
  }
  expect(shelf).toEqual(invited);

  await importFixture(friend);
  await expect.poll(() => renderedText(friend)).toContain(CH1_FIRST);
  await expect(friend.locator('.fermat')).toHaveCount(0);
  await friend.getByRole('button', { name: 'Back to shelf' }).click();
  // With a book selected, too.
  await friend.locator('.book-card').click();
  expect(await place(friend)).toEqual(invited[1]);
  await context.close();
});

test('the portrait is no negative on a dark theme', async ({ page }) => {
  await page.goto('/');
  for (const theme of ['Default', 'Nord']) {
    await setTheme(page, theme);
    // The forehead against the hair.
    await expect
      .poll(async () => (await brightness(page, 0.42, 0.22)) - (await brightness(page, 0.8, 0.5)), {
        message: theme,
      })
      .toBeGreaterThan(40);
  }
});
