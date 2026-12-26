import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText } from './helpers';

// Playwright hides scroll bars unless told otherwise. (A browser option, so in a file of its own.)
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('the scroll bar is at the edge of the window, right of the notes', async ({ page }) => {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);

  const geometry = () =>
    page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const container = document.querySelector<HTMLElement>('.epub-container')!;
      return {
        window: document.documentElement.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        bar: container.offsetWidth - container.clientWidth,
        right: box('.epub-container').right,
        sideways: container.scrollWidth - container.clientWidth,
        host: { left: box('.reader-host').left, right: box('.reader-host').right },
        text: { left: box('iframe').left, right: box('iframe').right },
        notes: { left: box('.app-margin').left, right: box('.app-margin').right },
        scrollTop: container.scrollTop,
        height: container.clientHeight,
        scrollHeight: container.scrollHeight,
        top: box('.epub-container').top,
      };
    });

  for (const width of [1440, 2560, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => (await geometry()).text.right).toBeLessThanOrEqual(width - 300);
    await page.waitForTimeout(300);
    const g = await geometry();
    expect(g.bar, 'a scroll bar shows').toBeGreaterThan(5);
    expect(g.right).toBeCloseTo(g.window, 0);
    expect(g.pageOverflow).toBeLessThanOrEqual(0);
    expect(g.sideways).toBeLessThanOrEqual(0);
    // Text, line, notes, scroll bar: nothing between or on top of each other.
    expect(g.text.left).toBeCloseTo(g.host.left, 0);
    expect(Math.abs(g.text.right - g.notes.left)).toBeLessThan(1.5);
    expect(g.window - g.notes.right - g.bar).toBeGreaterThanOrEqual(0);
    expect(g.window - g.notes.right - g.bar).toBeLessThanOrEqual(2);
  }

  // It can be dragged: nothing lies over it.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  // Take hold of the thumb where it is now: a resize puts the book back at its first line, which is
  // not quite the top, and a press above the thumb would page up instead.
  const { bar, top, height, scrollHeight, scrollTop } = await geometry();
  const track = height - 2 * bar;
  const thumb = top + bar + ((scrollTop + height / 2) / scrollHeight) * track;
  await page.mouse.move(1440 - bar / 2, thumb);
  await page.mouse.down();
  await page.mouse.move(1440 - bar / 2, thumb + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await geometry()).scrollTop).toBeGreaterThan(500);

  // The search results open over the notes and leave it free.
  await page.getByRole('searchbox').fill('lantern');
  await page.getByRole('searchbox').press('Enter');
  const results = page.locator('.search__results');
  await expect(results).toBeVisible();
  const panel = (await results.boundingBox())!;
  expect(panel.x + panel.width).toBeLessThanOrEqual(1440 - bar);
  await page.keyboard.press('Escape');

  // So do the windows of the header.
  for (const name of ['Reader settings', 'Members']) {
    await page.getByRole('button', { name, exact: true }).click();
    const dialog = (await page.getByRole('dialog', { name }).boundingBox())!;
    expect(dialog.x + dialog.width, name).toBeLessThanOrEqual(1440 - bar);
    await page.keyboard.press('Escape');
  }
});
