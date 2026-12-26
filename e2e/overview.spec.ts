import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  CH1_FIRST,
  epubLeaks,
  illustratedFixturePath,
  importFixture,
  renderedText,
  selectParagraph,
  watchRequests,
} from './helpers';

const scrollTop = (page: Page) =>
  page.evaluate(() => (document.querySelector('.epub-container') as HTMLElement).scrollTop);

/** The strip's marker for the visible part, as fractions of the strip. */
const marker = (page: Page) =>
  page.evaluate(() => {
    const strip = document.querySelector('.overview')!.getBoundingClientRect();
    const box = document.querySelector('.overview__viewport')!.getBoundingClientRect();
    return {
      start: (box.top - strip.top) / strip.height,
      end: (box.bottom - strip.top) / strip.height,
    };
  });

/** Whether the paragraph starting with `prefix` has its first line inside the reading surface. */
const onScreen = (page: Page, prefix: string) =>
  page.evaluate((startsWith) => {
    const host = document.querySelector('.reader-host')!.getBoundingClientRect();
    for (const frame of document.querySelectorAll('iframe')) {
      const paragraph = [...(frame.contentDocument?.querySelectorAll('p') ?? [])].find((p) =>
        p.textContent?.startsWith(startsWith),
      );
      if (!paragraph) continue;
      const top = frame.getBoundingClientRect().top + paragraph.getBoundingClientRect().top;
      return top >= host.top - 2 && top < host.bottom;
    }
    return false;
  }, prefix);

async function clickStrip(page: Page, fraction: number) {
  const box = (await page.locator('.overview').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * fraction);
}

test.describe('overview strip', () => {
  test('follows the reading position, marks comments, and jumps', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const seen = watchRequests(page);
    await page.setViewportSize({ width: 1440, height: 500 });
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await expect(page.locator('.overview__viewport')).toBeVisible();
    expect((await marker(page)).start).toBeLessThan(0.02);

    // The strip sits between the chapter list and the reading surface, touching both.
    const [sidebar, strip, reader] = await Promise.all(
      ['.app-sidebar', '.overview', '.app-reader'].map((s) => page.locator(s).boundingBox()),
    );
    expect(Math.abs(strip!.x - (sidebar!.x + sidebar!.width))).toBeLessThan(1);
    expect(Math.abs(reader!.x - (strip!.x + strip!.width))).toBeLessThan(1);

    await selectParagraph(page, CH1_FIRST);
    await page.getByRole('button', { name: 'Add note' }).click();
    const dialog = page.getByRole('dialog', { name: 'New note' });
    await dialog.getByRole('textbox', { name: 'Your note' }).fill('Marked in the strip');
    await dialog.getByRole('button', { name: 'Save privately' }).click();
    const mark = page.locator('.overview__mark');
    await expect(mark).toHaveCount(1);
    const markAt = () =>
      mark.evaluate(
        (el) =>
          (el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top) /
          el.parentElement!.getBoundingClientRect().height,
      );
    expect(await markAt()).toBeLessThan(0.15);

    // The end of the strip is the end of the book, though it was never scrolled there.
    await clickStrip(page, 0.99);
    await expect.poll(async () => (await marker(page)).end).toBeGreaterThan(0.97);
    await expect.poll(() => onScreen(page, CH1_FIRST)).toBe(false);
    const atEnd = await scrollTop(page);

    const before = (await marker(page)).start;
    await page.mouse.move(600, 300);
    await page.mouse.wheel(0, -200);
    await expect.poll(async () => (await marker(page)).start).toBeLessThan(before - 0.01);
    expect(await scrollTop(page)).toBeLessThan(atEnd);

    // Clicking the comment's mark goes to its passage.
    await clickStrip(page, (await markAt()) + 0.002);
    await expect.poll(() => onScreen(page, CH1_FIRST)).toBe(true);
    await expect(page.locator('.margin-preview', { hasText: 'Marked in the strip' })).toBeVisible();

    // Dragging scrubs through the book.
    const box = (await page.locator('.overview').boundingBox())!;
    await page.mouse.move(box.x + 8, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + 8, box.y + box.height * 0.8, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await marker(page)).start).toBeGreaterThan(0.45);

    expect(epubLeaks(seen)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('shows where the pictures are', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('EPUB file', { exact: true }).setInputFiles(illustratedFixturePath);
    await expect(page.locator('.overview__viewport')).toBeVisible();
    await expect(page.locator('.overview__image')).toHaveCount(3);

    // Each mark is where its picture is: going there puts that picture on screen.
    const markAt = (index: number) =>
      page
        .locator('.overview__image')
        .nth(index)
        .evaluate((mark) => {
          const strip = mark.parentElement!.getBoundingClientRect();
          return (mark.getBoundingClientRect().top - strip.top) / strip.height;
        });
    /** Marks move while chapters around the reading position are laid out. */
    const settledMark = async (index: number) => {
      let last = -1;
      await expect
        .poll(
          async () => {
            const now = await markAt(index);
            const still = Math.abs(now - last) < 0.001;
            last = now;
            return still;
          },
          { intervals: [400] },
        )
        .toBe(true);
      return last;
    };
    const picturesOnScreen = () =>
      page.evaluate(() => {
        const host = document.querySelector('.reader-host')!.getBoundingClientRect();
        return [...document.querySelectorAll('iframe')].flatMap((frame) =>
          [...(frame.contentDocument?.images ?? [])]
            .filter((img) => {
              const top = frame.getBoundingClientRect().top + img.getBoundingClientRect().top;
              return top < host.bottom && top + img.height > host.top;
            })
            .map((img) => img.alt),
        );
      });
    for (const i of [2, 0, 1]) {
      await clickStrip(page, (await settledMark(i)) + 0.005);
      await expect.poll(picturesOnScreen).toContain(`Picture ${i + 1}`);
    }
  });
});
