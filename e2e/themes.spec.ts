import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  CH1_FIRST,
  epubLeaks,
  importFixture,
  renderedText,
  saveSelection,
  selectParagraph,
  setTheme,
  watchRequests,
} from './helpers';

const NORD = { page: 'rgb(46, 52, 64)', ink: 'rgb(216, 222, 233)' };

async function openFixture(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);
}

const pageColor = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

/** The colours each chapter on the page ends up with. */
const chapterColors = (page: Page) =>
  page.evaluate(() => {
    // A frame that is still loading has no text to look at.
    const loaded = [...document.querySelectorAll('iframe')].filter((frame) =>
      frame.contentDocument?.querySelector('p'),
    );
    const seen = loaded.map((frame) => {
      const doc = frame.contentDocument!;
      const style = (element: Element) => frame.contentWindow!.getComputedStyle(element);
      return {
        ink: style(doc.querySelector('p')!).color,
        background: style(doc.body).backgroundColor,
        scheme: style(doc.documentElement).colorScheme,
      };
    });
    return [...new Set(seen.map((colors) => JSON.stringify(colors)))].map(
      (colors) => JSON.parse(colors) as (typeof seen)[number],
    );
  });

const scrollTop = (page: Page) => page.locator('.epub-container').evaluate((c) => c.scrollTop);

/** What is really on the screen at a point of the book: the average colour of a small patch. */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const shot = await page.screenshot({ clip: { x, y, width: 4, height: 4 } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(1, 1, 1, 1).data].slice(0, 3);
  }, shot.toString('base64'));
}

test('a theme colours the page and the book, leaves the place alone and is there after a reload', async ({
  page,
}) => {
  const requests = watchRequests(page);
  await openFixture(page);
  const defaults = { page: await pageColor(page), chapters: await chapterColors(page) };
  expect(defaults.page).toBe('rgb(246, 241, 231)');

  const box = (await page.locator('.reader-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(800);
  const place = await scrollTop(page);

  await setTheme(page, 'Nord');
  expect(await pageColor(page)).toBe(NORD.page);
  const nord = [{ ink: NORD.ink, background: 'rgba(0, 0, 0, 0)', scheme: 'dark' }];
  expect(await chapterColors(page)).toEqual(nord);
  expect(await scrollTop(page)).toBe(place);
  // The chapter's frame is see-through: beside the text is the page's colour, not white.
  expect(await pixel(page, box.x + 6, box.y + box.height / 2)).toEqual([46, 52, 64]);

  // The shelf has it too, and so has the first thing painted after a reload.
  await page.getByRole('button', { name: 'Back to shelf' }).click();
  await expect(page.getByRole('button', { name: 'Add EPUB' })).toBeVisible();
  expect(await pageColor(page)).toBe(NORD.page);
  await page.route('**/api/me', async (route) => {
    await expect(page.getByText('Checking your invitation…')).toBeVisible();
    expect(await pageColor(page)).toBe(NORD.page);
    await route.continue();
  });
  await page.reload();
  await page.getByRole('list', { name: 'Books' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect.poll(() => chapterColors(page)).toEqual(nord);

  await setTheme(page, 'Default');
  expect(await pageColor(page)).toBe(defaults.page);
  expect(await chapterColors(page)).toEqual(defaults.chapters);
  expect(epubLeaks(requests)).toEqual([]);
});

test('a book’s own colours do not hide its text on a dark page', async ({ page }) => {
  await openFixture(page);
  await setTheme(page, 'Nord');
  const styles = await page.evaluate(() => {
    const frame = document.querySelector('iframe')!;
    const doc = frame.contentDocument!;
    doc.body.insertAdjacentHTML(
      'beforeend',
      `<style>#boxed.boxed { color: #000; background: #fff } a { color: #006 }</style>
       <div id="boxed" class="boxed"><span style="color: #111">text</span></div>
       <a href="#boxed"><em style="color: #000">link</em></a>
       <img id="art" alt="" /><svg id="drawing"><circle r="5" /></svg>
       <svg id="cover"><image /></svg>`,
    );
    const style = (selector: string) =>
      frame.contentWindow!.getComputedStyle(doc.querySelector(selector)!);
    return {
      text: style('#boxed span').color,
      box: style('#boxed').backgroundColor,
      sameLink: style('a em').color === style('a').color,
      link: style('a').color,
      art: style('#art').backgroundColor,
      drawing: style('#drawing').backgroundColor,
      cover: style('#cover').backgroundColor,
    };
  });
  expect(styles).toMatchObject({
    text: NORD.ink,
    box: 'rgba(0, 0, 0, 0)',
    sameLink: true,
    // Black drawings on a see-through ground.
    art: 'rgb(255, 255, 255)',
    drawing: 'rgb(255, 255, 255)',
    cover: 'rgba(0, 0, 0, 0)',
  });
  expect(['rgb(0, 0, 0)', 'rgb(0, 0, 102)', NORD.ink]).not.toContain(styles.link);
});

test('notes take the colours of the theme', async ({ page }) => {
  await openFixture(page);
  await selectParagraph(page, CH1_FIRST);
  await saveSelection(page, 'By lamplight');
  const note = page.locator('.margin-preview', { hasText: 'By lamplight' });
  const before = await note.evaluate((element) => getComputedStyle(element).backgroundColor);
  await setTheme(page, 'Nord');
  await expect(note).not.toHaveCSS('background-color', before);
  await expect(note).toHaveCSS('color', NORD.ink);
  await note.click();
  await expect(page.getByRole('dialog')).toHaveCSS('color', NORD.ink);
});

test('the theme window works from the keyboard and stays inside the page', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Theme', exact: true });
  await button.click();
  const panel = page.getByRole('dialog', { name: 'Theme' });
  await expect(panel.getByRole('radio', { name: 'Nord', exact: true })).toBeAttached();
  const box = (await panel.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1440);
  expect(box.y + box.height).toBeLessThanOrEqual(900);

  // Past the Close button and the two ways to sort.
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Tab');
  await expect(panel.getByRole('radio', { name: 'Default' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(panel.getByRole('radio', { name: 'Ayu Light' })).toBeChecked();
  expect(await pageColor(page)).toBe('rgb(252, 252, 252)');
  // Round the window: the licences, then the Close button again.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();

  // It opens at the theme in use, however far down that is.
  await setTheme(page, 'Vitesse Dark');
  await button.click();
  await expect(panel.getByText('Vitesse Dark', { exact: true })).toBeInViewport({ ratio: 1 });

  // Sorted by colour it is somewhere else, and still in view, as is the button that did it.
  const color = panel.getByRole('button', { name: 'Color' });
  await color.click();
  await expect(panel.getByText('Vitesse Dark', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(color).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
});
