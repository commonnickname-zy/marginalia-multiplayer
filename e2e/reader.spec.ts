import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const fixturePath = fileURLToPath(new URL('./fixtures/synthetic-lantern.epub', import.meta.url));
const fixtureSha256 = createHash('sha256').update(readFileSync(fixturePath)).digest('hex');

const CH1_FIRST = 'At the edge of the salt marsh';
const CH1_FIRST_PARAGRAPH =
  'At the edge of the salt marsh stood a house with a single lantern in its highest window. Nobody remembered who had first lit it, only that it had never once gone dark.';
const CH3_TITLE = 'What the Marsh Remembers';

async function importFixture(page: Page) {
  await page.locator('input[type="file"]').setInputFiles(fixturePath);
}

/** Reads rendered EPUB iframes from the outer document (iframes are same-origin, scripts-disabled). */
const frames = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('iframe')].map((frame) => {
      const body = frame.contentDocument?.body;
      return {
        text: body?.innerText ?? '',
        fontSize: body ? getComputedStyle(body).fontSize : '',
        bodyWidth: body?.getBoundingClientRect().width ?? 0,
        height: frame.getBoundingClientRect().height,
        sandbox: frame.getAttribute('sandbox') ?? '',
      };
    }),
  );

const renderedText = async (page: Page) => (await frames(page)).map((f) => f.text).join('\n');

/** Real mouse triple-click on the first line of the paragraph that starts with `prefix`. */
async function selectParagraph(page: Page, prefix: string) {
  const locate = () =>
    page.evaluate((startsWith) => {
      for (const frame of document.querySelectorAll('iframe')) {
        const paragraph = [...(frame.contentDocument?.querySelectorAll('p') ?? [])].find((p) =>
          p.textContent?.startsWith(startsWith),
        );
        if (!paragraph) continue;
        const inner = paragraph.getBoundingClientRect();
        const outer = frame.getBoundingClientRect();
        return { x: outer.left + inner.left + 24, y: outer.top + inner.top + 8 };
      }
      return null;
    }, prefix);

  // Wait until the paragraph is visible and the scroll position has stopped moving.
  const viewport = page.viewportSize()!;
  let point = await locate();
  await expect
    .poll(
      async () => {
        const next = await locate();
        const stable = next !== null && point !== null && Math.abs(next.y - point.y) < 1;
        point = next;
        return stable && next.y > 0 && next.y < viewport.height;
      },
      { message: `paragraph starting "${prefix}" is rendered, visible and settled` },
    )
    .toBe(true);
  await page.mouse.click(point!.x, point!.y, { clickCount: 3 });
}

test.describe('local EPUB reader', () => {
  test('opens a local file with no upload, no API call, and no console errors', async ({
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
    const requests: { method: string; url: string; hasBody: boolean }[] = [];
    page.on('request', (r) =>
      requests.push({ method: r.method(), url: r.url(), hasBody: r.postData() !== null }),
    );

    await page.goto('/');
    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

    expect(requests.filter((r) => r.method !== 'GET' || r.hasBody)).toEqual([]);
    expect(requests.filter((r) => /\/api\/|\.epub/i.test(r.url))).toEqual([]);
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

  test('shows the SHA-256 and gives the same hash when the file is re-imported', async ({
    page,
  }) => {
    await page.goto('/');
    await importFixture(page);
    await expect(page.getByTestId('file-sha256')).toHaveText(fixtureSha256);

    await importFixture(page);
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await expect(page.getByTestId('file-sha256')).toHaveText(fixtureSha256);

    await page.reload();
    await importFixture(page);
    await expect(page.getByTestId('file-sha256')).toHaveText(fixtureSha256);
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

    await page.getByLabel('Text size').fill('26');
    await expect.poll(async () => (await first()).fontSize).toBe('26px');
    await expect.poll(async () => (await first()).height).toBeGreaterThan(before.height);

    const larger = (await first()).height;
    await page.getByLabel('Text width').fill('480');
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
    await page.locator('input[type="file"]').setInputFiles({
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
