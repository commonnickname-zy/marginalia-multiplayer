import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText, setReader } from './helpers';

const FONTS = {
  literata: 'Literata Variable',
  'source-serif': 'Source Serif 4 Variable',
  'source-sans': 'Source Sans 3 Variable',
  atkinson: 'Atkinson Hyperlegible Next Variable',
  opendyslexic: 'OpenDyslexic',
};

async function open(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);
}

/** The first paragraph that shows: its text, distance from the top, and computed style. */
const firstVisible = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector('.reader-host');
    if (!host) return null; // the book is still opening
    const { top } = host.getBoundingClientRect();
    for (const frame of document.querySelectorAll('iframe')) {
      for (const p of frame.contentDocument?.querySelectorAll('p') ?? []) {
        const box = p.getBoundingClientRect();
        const offset = frame.getBoundingClientRect().top + box.top - top;
        if (offset + box.height <= 4) continue;
        const style = getComputedStyle(p);
        const loaded = [...frame.contentDocument!.fonts].filter((f) => f.status === 'loaded');
        return {
          text: p.textContent,
          offset,
          width: p.ownerDocument.body.getBoundingClientRect().width,
          fonts: [...new Set(loaded.map((f) => f.family.replace(/["']/g, '')))],
          family: style.fontFamily,
          spacing: parseFloat(style.lineHeight) / parseFloat(style.fontSize),
        };
      }
    }
    return null;
  });

test('every font loads from the app itself', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    if (!/^(http:\/\/localhost:5173\/|blob:|data:)/.test(r.url())) foreign.push(r.url());
  });
  await open(page);
  for (const [value, family] of Object.entries(FONTS)) {
    await setReader(page, { Font: value });
    await expect.poll(async () => (await firstVisible(page))?.fonts).toContain(family);
    expect((await firstVisible(page))!.family).toContain(family);
  }
  await setReader(page, { Font: 'book' });
  await expect.poll(async () => (await firstVisible(page))?.family).not.toContain('OpenDyslexic');
  expect(foreign).toEqual([]);
});

test('a font that arrives late does not move the reader, and settings survive a reload', async ({
  page,
}) => {
  await page.route(/\.woff2/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await open(page);
  const box = (await page.locator('.reader-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 1500);
  await expect.poll(async () => (await firstVisible(page))?.text).not.toContain(CH1_FIRST);
  await page.waitForTimeout(800); // the position is saved a little later
  const before = (await firstVisible(page))!;

  await setReader(page, { Font: 'opendyslexic', 'Line spacing': '2' });
  await expect
    .poll(async () => (await firstVisible(page))?.fonts, { timeout: 10_000 })
    .toContain('OpenDyslexic');
  await page.waitForTimeout(500);
  const after = (await firstVisible(page))!;
  expect(after.text).toBe(before.text);
  expect(after.spacing).toBeCloseTo(2, 1);

  await page.reload();
  await page.getByRole('list', { name: 'Books' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  // The chapter list shows once the book is ready. Every chapter waits for its font before it is
  // laid out, so that takes longer here.
  await expect(
    page.getByRole('navigation', { name: 'Chapters' }).getByRole('button').first(),
  ).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () => (await firstVisible(page))?.fonts, { timeout: 10_000 })
    .toContain('OpenDyslexic');
  await page.waitForTimeout(500);
  const reopened = (await firstVisible(page))!;
  expect(reopened.text).toBe(before.text);
  expect(reopened.spacing).toBeCloseTo(2, 1);
});

test('dragging through many sizes keeps the passage the reader was at', async ({ page }) => {
  await open(page);
  const box = (await page.locator('.reader-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 1500);
  await expect.poll(async () => (await firstVisible(page))?.text).not.toContain(CH1_FIRST);
  await page.waitForTimeout(800);
  const before = (await firstVisible(page))!;
  await page.getByRole('button', { name: 'Reader settings' }).click();
  await page.getByLabel('Text size').focus();
  for (let i = 0; i < 15; i += 1) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 18; i += 1) await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(1500);
  expect((await firstVisible(page))!.text).toBe(before.text);
});

test('on an ultrawide monitor the text can fill the reading surface', async ({ page }) => {
  await page.setViewportSize({ width: 3440, height: 1440 });
  await open(page);
  const surface = (await page.locator('.reader-host').boundingBox())!.width;
  await page.getByRole('button', { name: 'Reader settings' }).click();
  const slider = page.getByLabel('Text width');
  await slider.focus();
  await page.keyboard.press('End');
  await expect.poll(async () => (await firstVisible(page))?.width).toBeGreaterThan(surface - 60);

  // Back on a small window the same setting still fits, and the window stays on screen.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await firstVisible(page))?.width).toBeLessThan(800);
  const panel = (await page.getByRole('dialog').boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(1280);
  await expect.poll(async () => Number(await slider.getAttribute('max'))).toBeLessThan(800);
});
