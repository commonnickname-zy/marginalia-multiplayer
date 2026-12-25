import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { test } from './fixtures';
import { illustratedFixturePath, openHostileBook } from './helpers';

test.describe('illustrated book', () => {
  test('full-page images keep their size and the scroll area never shrinks or jumps back', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByLabel('EPUB file', { exact: true }).setInputFiles(illustratedFixturePath);
    await expect(page.getByRole('button', { name: 'Before the Pictures' })).toBeVisible();

    const reading = () =>
      page.evaluate(() => {
        const frames = [...document.querySelectorAll('iframe')];
        const scroller = frames[0]?.closest('.epub-container') as HTMLElement | null;
        const images = frames.flatMap((f) => [...(f.contentDocument?.images ?? [])]);
        return {
          top: scroller?.scrollTop ?? 0,
          height: scroller?.scrollHeight ?? 0,
          minImageHeight: Math.min(
            ...images.map((i) => i.getBoundingClientRect().height),
            Infinity,
          ),
          images: images.length,
          // Text appended after the last picture must be reachable.
          text: frames.map((f) => f.contentDocument?.body.textContent ?? '').join(' '),
        };
      });

    await page.mouse.move(700, 400);
    let previous = await reading();
    const seenImages: number[] = [];
    for (let step = 0; step < 60; step += 1) {
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(250);
      const now = await reading();
      expect(now.height, `scroll height at step ${step}`).toBeGreaterThanOrEqual(previous.height);
      expect(now.top, `scroll position at step ${step}`).toBeGreaterThanOrEqual(previous.top);
      if (now.images > 0) seenImages.push(now.minImageHeight);
      previous = now;
      if (now.text.includes('Closing line 14')) break;
    }

    expect(previous.text).toContain('Closing line 14');
    // 800x1200 pictures fill most of the reading surface rather than collapsing to a thumbnail.
    expect(Math.min(...seenImages)).toBeGreaterThan(500);
  });
});

test.describe('owner export', () => {
  test('downloads a JSON file with no secrets and no EPUB content', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Members' }).click();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download export' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^marginalia-export-.*\.json$/);

    const path = await download.path();
    const text = await readFile(path, 'utf8');
    const data = JSON.parse(text) as Record<string, unknown>;
    expect(data).toHaveProperty('books');
    expect(data).toHaveProperty('members');
    expect(text).not.toMatch(/token|session|password|secret/i);
    expect(text.startsWith('PK')).toBe(false);
    await expect(page.getByText(/Export downloaded/)).toBeVisible();
  });
});

test.describe('hostile EPUB on the dev server', () => {
  // Remote loads are blocked by the production CSP and asserted in e2e/production, not here.
  test('runs no script from the book', async ({ page }) => {
    const { markers } = await openHostileBook(page);
    expect(markers.top).toBeNull();
    for (const frame of markers.frames) expect(frame.self).toBeNull();
  });
});

test.describe('narrow window', () => {
  test('the shelf stays usable without horizontal scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Members' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
