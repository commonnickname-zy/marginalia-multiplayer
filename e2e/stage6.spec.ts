import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { test } from './fixtures';
import { openHostileBook } from './helpers';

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
