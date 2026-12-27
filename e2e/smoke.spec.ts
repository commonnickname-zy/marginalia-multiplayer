import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText } from './helpers';

test('app opens and renders the reading-room layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/unload is not allowed/.test(message.text())) {
      errors.push(message.text());
    }
  });

  await page.goto('/');

  await expect(page).toHaveTitle('Marginalia Multiplayer');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Marginalia Multiplayer' }),
  ).toBeVisible();
  await expect(page.getByText(/never uploaded/)).toBeVisible();

  await expect(page.getByText(/shelf is empty/)).toBeVisible();
  await importFixture(page);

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

  // Let the book finish rendering before judging console output.
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

  expect(errors).toEqual([]);
});
