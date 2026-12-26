import { expect, test } from './fixtures';
import {
  CH1_FIRST,
  CH1_FIRST_PARAGRAPH,
  CH3_TITLE,
  apiPaths,
  epubLeaks,
  frames,
  importFixture,
  nestedTocFixturePath,
  renderedText,
  selectParagraph,
  setReader,
  watchRequests,
} from './helpers';

test.describe('local EPUB reader', () => {
  test('opens a local file with no EPUB upload, only shelf metadata calls, and no console errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      // EPUB.js registers an `unload` listener in each chapter iframe; Chrome logs a policy error.
      if (message.type() === 'error' && !/unload is not allowed/.test(message.text())) {
        errors.push(message.text());
      }
    });
    const requests = watchRequests(page);

    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    expect(epubLeaks(requests)).toEqual([]);
    expect(apiPaths(requests)).toEqual(['/api/books', '/api/books/:id/annotations', '/api/me']);
    const foreign = requests.filter((r) => !/^(http:\/\/localhost:5173\/|blob:|data:)/.test(r.url));
    expect(foreign).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('keeps EPUB scripted content disabled', async ({ page }) => {
    await page.goto('/');
    await importFixture(page);
    await expect.poll(async () => (await frames(page)).length).toBeGreaterThan(0);

    for (const { sandbox } of await frames(page)) {
      expect(sandbox).not.toContain('allow-scripts');
    }
  });

  test('the same file is one book on the shelf however often it is imported', async ({ page }) => {
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    // The reader offers no import and shows no hash: one header, with the reading controls in it.
    await expect(page.getByRole('button', { name: 'Add EPUB' })).toHaveCount(0);
    await expect(page.getByTestId('file-sha256')).toHaveCount(0);
    await expect(
      page.getByRole('banner').getByRole('button', { name: 'Reader settings' }),
    ).toBeVisible();

    const books = page.getByRole('list', { name: 'Books' }).getByRole('listitem');
    await page.getByRole('button', { name: 'Back to shelf' }).click();
    await expect(books).toHaveCount(1);
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    await page.reload();
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await page.getByRole('button', { name: 'Back to shelf' }).click();
    await expect(books).toHaveCount(1);
  });

  test('lists chapters and navigates between them', async ({ page }) => {
    await page.goto('/');
    await importFixture(page);

    const nav = page.getByRole('navigation', { name: 'Chapters' });
    await expect(nav.getByRole('button')).toHaveText([
      'The Lamplighter',
      'The Ledger of Small Things',
      CH3_TITLE,
    ]);
    await expect(nav.getByRole('button', { name: 'The Lamplighter' })).toHaveAttribute(
      'aria-current',
      'location',
    );

    await nav.getByRole('button', { name: CH3_TITLE }).click();
    await expect.poll(() => renderedText(page)).toContain('By the third week Marta knew');
    await expect(nav.getByRole('button', { name: CH3_TITLE })).toHaveAttribute(
      'aria-current',
      'location',
    );
  });

  test('navigates when the nav document is not in the package directory', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('EPUB file', { exact: true }).setInputFiles(nestedTocFixturePath);

    const nav = page.getByRole('navigation', { name: 'Chapters' });
    await expect(nav.getByRole('button', { name: CH3_TITLE })).toBeVisible();
    await nav.getByRole('button', { name: CH3_TITLE }).click();
    await expect.poll(() => renderedText(page)).toContain('By the third week Marta knew');
    await expect(nav.getByRole('button', { name: CH3_TITLE })).toHaveAttribute(
      'aria-current',
      'location',
    );
  });

  test('reflows text when font size and text width change', async ({ page }) => {
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    const first = async () => {
      const current = (await frames(page)).find((f) => f.text.includes(CH1_FIRST));
      expect(current).toBeDefined();
      return current!;
    };
    const before = await first();
    expect(before.fontSize).toBe('18px');
    expect(Math.round(before.bodyWidth)).toBeLessThanOrEqual(680);

    await setReader(page, { 'Text size': '26' });
    await expect.poll(async () => (await first()).fontSize).toBe('26px');
    await expect.poll(async () => (await first()).height).toBeGreaterThan(before.height);

    const larger = (await first()).height;
    await setReader(page, { 'Text width': '480' });
    await expect.poll(async () => Math.round((await first()).bodyWidth)).toBeLessThanOrEqual(480);
    await expect.poll(async () => (await first()).height).toBeGreaterThan(larger);
  });

  test('selecting text yields a CFI range and the selected quote, stable across reloads', async ({
    page,
  }) => {
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    await expect(page.getByText(/Select text in the book/)).toBeVisible();
    await selectParagraph(page, CH1_FIRST);

    await expect(page.getByTestId('selection-quote')).toHaveText(CH1_FIRST_PARAGRAPH);
    const cfi = await page.getByTestId('selection-cfi').innerText();
    expect(cfi).toMatch(/^epubcfi\(\/6\/\d+!.+,.+,.+\)$/);

    await page.reload();
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await selectParagraph(page, CH1_FIRST);
    await expect(page.getByTestId('selection-quote')).toHaveText(CH1_FIRST_PARAGRAPH);
    await expect(page.getByTestId('selection-cfi')).toHaveText(cfi);
  });

  test('selections in a different chapter produce a different CFI spine position', async ({
    page,
  }) => {
    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await selectParagraph(page, CH1_FIRST);
    const ch1Cfi = await page.getByTestId('selection-cfi').innerText();

    const ch3Link = page
      .getByRole('navigation', { name: 'Chapters' })
      .getByRole('button', { name: CH3_TITLE });
    await ch3Link.click();
    // The continuous manager renders every chapter, so wait for the scroll to settle on chapter 3.
    await expect(ch3Link).toHaveAttribute('aria-current', 'location');
    await expect.poll(() => renderedText(page)).toContain('By the third week Marta knew');
    await selectParagraph(page, 'By the third week Marta knew');

    await expect(page.getByTestId('selection-quote')).toContainText('By the third week Marta knew');
    const ch3Cfi = await page.getByTestId('selection-cfi').innerText();
    expect(ch3Cfi).not.toBe(ch1Cfi);
    expect(ch3Cfi.split('!')[0]).not.toBe(ch1Cfi.split('!')[0]);
  });

  test('shows a clear error for a file that is not a valid EPUB', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('EPUB file', { exact: true }).setInputFiles({
      name: 'broken.epub',
      mimeType: 'application/epub+zip',
      buffer: Buffer.from('this is not a zip archive'),
    });

    await expect(page.getByRole('alert')).toContainText('could not be opened as an EPUB');

    // The app recovers: a valid file can be opened afterwards.
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
