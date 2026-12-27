import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { CH1_FIRST, importFixture, renderedText, selectParagraph } from './helpers';

const LONG_TITLE = 'A Very Long Book Title, as Light Novels Have: Volume 11, Canto I, '.repeat(3);

for (const width of [1000, 1280, 1440, 1920]) {
  test(`the header stays on one row for a long book title at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    const title = page.locator('.app-title');
    await title.evaluate((element, text) => (element.textContent = text), LONG_TITLE);
    const boxes = await page
      .locator('.app-header button, .app-header h1, .app-header .account')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const { top, bottom, left, right } = element.getBoundingClientRect();
          return { middle: (top + bottom) / 2, left, right };
        }),
      );
    expect(boxes.length).toBeGreaterThanOrEqual(5);
    for (const box of boxes) {
      expect(Math.abs(box.middle - boxes[0]!.middle)).toBeLessThan(4);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
    }
    // The title gives way, and is still there to read.
    expect((await title.boundingBox())!.width).toBeGreaterThan(40);
  });
}

async function openFixture(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);
}

test('header buttons are icons that explain themselves on hover', async ({ page }) => {
  const check = async (names: string[]) => {
    // The member's name is a button too, and says what it is.
    const buttons = page.getByRole('banner').locator('.btn--icon');
    await expect(buttons).toHaveCount(names.length);
    for (const name of names) {
      const button = page.getByRole('banner').getByRole('button', { name });
      expect(await button.innerText()).toBe('');
      await expect(button.locator('svg')).toBeVisible();
      const tooltip = () =>
        button.evaluate((element) => {
          const style = getComputedStyle(element, '::after');
          return `${style.visibility} ${style.content}`;
        });
      expect(await tooltip()).toContain('hidden');
      await button.hover();
      expect(await tooltip()).toContain(`visible "${name}"`);
    }
    // No tooltip makes the page wider than the window.
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
  };
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Marginalia Multiplayer');
  await check(['Add EPUB', 'Theme', 'Members', 'Help', 'Sign out']);
  await openFixture(page);
  await expect(page.getByRole('banner')).not.toContainText('Marginalia Multiplayer');
  await check([
    'Back to shelf',
    'Find',
    'Refresh notes',
    'Reader settings',
    'Theme',
    'Members',
    'Help',
    'Sign out',
  ]);
});

test('who is signed in stands right before the sign-out button', async ({ page }) => {
  await page.goto('/');
  const place = async (name: string) =>
    (await page.getByRole('banner').getByRole('button', { name, exact: true }).boundingBox())!;
  const [help, member, signOut] = [
    await place('Help'),
    await place('Owner'),
    await place('Sign out'),
  ];
  expect(member.x).toBeGreaterThan(help.x + help.width);
  const gap = signOut.x - (member.x + member.width);
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(16);
});

test('help explains what cannot be seen, on the shelf and over a book', async ({ page }) => {
  const readHelp = async () => {
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Help' });
    await expect(panel).toContainText('Select text in the book');
    await expect(panel).toContainText('Click your name');
    const place = (await panel.boundingBox())!;
    expect(place.x + place.width).toBeLessThanOrEqual(1440);
    expect(place.y + place.height).toBeLessThanOrEqual(900);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  };
  await page.goto('/');
  await readHelp();
  await openFixture(page);
  await readHelp();
});

test('the members window opens over the book and leaves the place in it alone', async ({
  page,
}) => {
  await openFixture(page);
  const scrollTop = () => page.locator('.epub-container').evaluate((c) => c.scrollTop);
  const box = (await page.locator('.reader-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 900);
  await expect.poll(scrollTop).toBeGreaterThan(800);

  await page.getByRole('button', { name: 'Members', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Members' });
  await panel.getByRole('button', { name: 'Create invitation link' }).click();
  await expect(panel.getByLabel(/Invitation link/)).toHaveValue(/#invite=/);
  const place = (await panel.boundingBox())!;
  expect(place.x + place.width).toBeLessThanOrEqual(1440);
  expect(place.y + place.height).toBeLessThanOrEqual(900);

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  expect(await scrollTop()).toBeGreaterThan(800);
});

test('the wheel scrolls the book while the pointer is over the notes', async ({ page }) => {
  await openFixture(page);
  await selectParagraph(page, CH1_FIRST);
  await page.getByRole('button', { name: 'Add note' }).click();
  await page.getByRole('textbox', { name: 'Your note' }).fill('Beside the text');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Post note' }).click();
  const preview = page.locator('.margin-preview', { hasText: 'Beside the text' });
  await expect(preview).toBeVisible();

  const scrollTop = () => page.locator('.epub-container').evaluate((c) => c.scrollTop);
  const start = await scrollTop();
  // Over a note, then over the empty column.
  await preview.hover();
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => Math.abs((await scrollTop()) - start - 100)).toBeLessThan(2);
  const margin = (await page.locator('.app-margin').boundingBox())!;
  await page.mouse.move(margin.x + margin.width / 2, margin.y + margin.height - 40);
  for (let i = 0; i < 5; i += 1) await page.mouse.wheel(0, 100);
  await expect.poll(async () => Math.abs((await scrollTop()) - start - 600)).toBeLessThan(4);
  await page.mouse.wheel(0, -5000);
  await expect.poll(scrollTop).toBe(0);

  // A note's own window does not scroll the book behind it.
  await preview.click();
  const thread = page.getByRole('dialog');
  await thread.hover();
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(400);
  expect(await scrollTop()).toBe(0);
});
