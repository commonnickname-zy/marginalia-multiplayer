import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText } from './helpers';

test('an unexpected reply is described, in the sidebar and in a window, and can be copied', async ({
  page,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route(/\/api\/(members|books\/[^/]+\/annotations)$/, (route) =>
    route.fulfill({
      status: 502,
      contentType: 'text/html',
      body: '<html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>',
    }),
  );
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

  const notes = page.getByRole('region', { name: 'Notes', exact: true }).getByRole('alert');
  await expect(notes).toContainText('The server sent an unexpected reply.');
  await expect(notes).toContainText('HTTP 502 Bad Gateway · text/html: “502 Bad Gateway” · GET');

  await page.getByRole('button', { name: 'Members', exact: true }).click();
  const inWindow = page.getByRole('dialog', { name: 'Members' }).getByRole('alert');
  await inWindow.getByRole('button', { name: 'Copy error details' }).click();
  await expect(inWindow.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^The server sent an unexpected reply\.\r?\nHTTP 502 .* · GET \/api\/members · \d{4}-/,
  );

  // Long unbroken paths wrap in the narrow sidebar.
  for (const alert of [notes, inWindow]) {
    expect(await alert.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  }
});
