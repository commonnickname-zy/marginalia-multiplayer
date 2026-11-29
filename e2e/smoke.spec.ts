import { expect, test } from '@playwright/test';

test('app opens and renders the reading-room layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');

  await expect(page).toHaveTitle('Shared Marginalia');
  await expect(page.getByRole('heading', { level: 1, name: 'Shared Marginalia' })).toBeVisible();
  await expect(page.getByText(/never uploaded/)).toBeVisible();

  const sidebar = page.getByRole('navigation', { name: 'Chapters' });
  const reader = page.getByRole('main', { name: 'Reading surface' });
  const margin = page.getByRole('complementary', { name: 'Margin notes' });
  await expect(sidebar).toBeVisible();
  await expect(reader).toBeVisible();
  await expect(margin).toBeVisible();

  // Desktop layout: chapters | reading surface | margin, left to right.
  const [s, r, m] = await Promise.all([
    sidebar.boundingBox(),
    reader.boundingBox(),
    margin.boundingBox(),
  ]);
  expect(s!.x + s!.width).toBeLessThanOrEqual(r!.x + 1);
  expect(r!.x + r!.width).toBeLessThanOrEqual(m!.x + 1);

  expect(errors).toEqual([]);
});
