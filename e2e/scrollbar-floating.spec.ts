import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText } from './helpers';

// Scroll bars that float over the page and take no width, as Windows 11 and macOS can have them.
// (A browser option, so in a file of its own: see scrollbar.spec.ts for the other kind.)
test.use({
  launchOptions: {
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--enable-features=OverlayScrollbar,FluentOverlayScrollbar,FluentScrollbar'],
  },
});

test('a floating scroll bar is not covered by the notes column and can be dragged', async ({
  page,
}) => {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);

  const container = page.locator('.epub-container');
  const scrollTop = () => container.evaluate((element) => element.scrollTop);
  expect(
    await container.evaluate((element: HTMLElement) => element.offsetWidth - element.clientWidth),
    'the bar takes no width',
  ).toBe(0);

  const { width, height } = page.viewportSize()!;
  const covering = await page.evaluate(
    ([right, middle]) =>
      [1, 5, 10, 15].map((x) => document.elementFromPoint(right! - x, middle!)!.className),
    [width, height / 2],
  );
  expect(new Set(covering)).toEqual(new Set(['epub-container']));

  // The text still ends where the notes begin.
  const text = (await page.locator('iframe').first().boundingBox())!;
  const notes = (await page.locator('.app-margin').boundingBox())!;
  expect(Math.abs(text.x + text.width - notes.x)).toBeLessThan(1.5);

  // The browser only lets the bar be dragged once it has shown it, which scrolling makes certain.
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, 60);
  await expect.poll(scrollTop).toBe(60);
  const { y } = (await container.boundingBox())!;
  await page.mouse.move(width - 6, y + 50);
  await page.mouse.down();
  await page.mouse.move(width - 6, y + 250, { steps: 5 });
  await page.mouse.up();
  await expect.poll(scrollTop).toBeGreaterThan(560);
});
