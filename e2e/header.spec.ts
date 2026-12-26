import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText } from './helpers';

const LONG_TITLE = 'A Very Long Book Title, as Light Novels Have: Volume 11, Canto I, '.repeat(3);

for (const width of [1280, 1440, 1920]) {
  test(`the header stays on one row for a long book title at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    const title = page.locator('.app-file__info');
    await title.evaluate((element, text) => (element.textContent = text), LONG_TITLE);
    const boxes = await page
      .locator('.app-header button, .app-header h1, .app-file__info, .app-header .account')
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
