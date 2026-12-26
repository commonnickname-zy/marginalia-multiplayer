import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { CH1_FIRST, importFixture, renderedText, selectParagraph } from './helpers';

const splitter = (page: Page) => page.getByRole('separator', { name: 'Width of the notes column' });

/** Everything that has to agree, read from one frame of layout. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const frames = [...document.querySelectorAll('iframe')];
    const marks = frames.flatMap((frame) => {
      const mark = frame.contentDocument?.getElementById('mark');
      return mark ? [frame.getBoundingClientRect().top + mark.getClientRects()[0]!.top] : [];
    });
    const container = document.querySelector('.epub-container')!;
    return {
      notes: { left: box('.app-margin').left, width: box('.app-margin').width },
      host: { left: box('.reader-host').left, width: box('.reader-host').width },
      frames: frames.map((frame) => frame.getBoundingClientRect().width),
      // A chapter frame that is shorter than its text would cut it off. (No body: still loading.)
      cutOff: frames.some(
        (frame) =>
          (frame.contentDocument?.body?.getBoundingClientRect().height ?? 0) >
          frame.getBoundingClientRect().height + 1,
      ),
      markTop: marks[0] ?? null,
      sideways: container.scrollWidth - container.clientWidth,
    };
  });

async function openBook(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await expect(page.getByText('Opening book…')).toHaveCount(0);
}

async function addNote(page: Page, prefix: string, body: string) {
  await selectParagraph(page, prefix);
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  await dialog.getByRole('button', { name: 'Save privately' }).click();
  await expect(page.locator('.margin-preview', { hasText: body })).toBeVisible();
}

test('dragging the border resizes text and notes together and keeps the reading position', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openBook(page);
  // Text as wide as the surface, so that every step of the drag wraps it anew.
  await page.getByRole('button', { name: 'Reader settings' }).click();
  await page.getByLabel('Text width').first().press('End');
  await page.keyboard.press('Escape');

  // Read on into the book, to a line in the middle of a paragraph, and mark that line.
  await page.evaluate(() => {
    document.querySelector('.epub-container')!.scrollTop = 700;
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const top = document.querySelector('.reader-host')!.getBoundingClientRect().top;
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument!;
      for (const p of doc.querySelectorAll('p')) {
        const text = p.firstChild;
        if (text?.nodeType !== Node.TEXT_NODE || p.childNodes.length !== 1) continue;
        for (let i = 0; i + 1 < text.textContent!.length; i += 1) {
          const range = doc.createRange();
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const line = range.getClientRects()[0];
          if (!line || frame.getBoundingClientRect().top + line.bottom <= top + 2) continue;
          // Only a mark in the middle of the paragraph shows that lines, not paragraphs, are held.
          const mark = doc.createElement('span');
          mark.id = 'mark';
          range.surroundContents(mark);
          (doc as Document & { sameDocument?: boolean }).sameDocument = true;
          return;
        }
      }
    }
  });
  const start = await layout(page);
  expect(start.markTop).not.toBeNull();
  expect(start.notes.width).toBeCloseTo(320, 0);

  const check = async (width: number) => {
    await expect.poll(async () => (await layout(page)).notes.width).toBeCloseTo(width, 0);
    await expect
      .poll(async () => {
        const now = await layout(page);
        return Math.max(...now.frames.map((frame) => Math.abs(frame - now.host.width)));
      })
      .toBeLessThan(1.5);
    const now = await layout(page);
    expect(Math.abs(now.host.left + now.host.width - now.notes.left)).toBeLessThan(1.5);
    expect(now.sideways).toBeLessThanOrEqual(0);
    expect(now.cutOff).toBe(false);
    expect(Math.abs(now.markTop! - start.markTop!), `line held at ${width}`).toBeLessThan(3);
  };

  const line = (await splitter(page).boundingBox())!;
  const x = line.x + line.width / 2;
  const y = line.y + 300;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // The pointer goes right over the book's frames.
  for (const dx of [-30, -75, -140, -230, -310, -180, -60, 40, 90]) {
    await page.mouse.move(x + dx, y, { steps: 3 });
    await check(320 - dx);
  }
  // Neither column can be dragged away.
  await page.mouse.move(1400, y, { steps: 4 });
  await check(200);
  await page.mouse.move(100, y, { steps: 6 });
  await expect.poll(async () => (await layout(page)).host.width).toBeCloseTo(384, 0);
  await page.mouse.move(x - 200, y, { steps: 6 });
  await page.mouse.up();
  await check(520);
  await page.mouse.move(x, y); // released: the border stays
  await check(520);

  // The chapters were laid out anew, not loaded anew.
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('iframe')].some(
        (frame) =>
          (frame.contentDocument as Document & { sameDocument?: boolean }).sameDocument === true,
      ),
    ),
  ).toBe(true);

  await splitter(page).focus();
  await page.keyboard.press('ArrowRight');
  await check(500);

  // Kept after a reload; a double-click brings the usual width back.
  await page.reload();
  await importFixture(page);
  await expect(page.locator('iframe').first()).toBeVisible();
  await expect(page.getByText('Opening book…')).toHaveCount(0);
  await expect.poll(async () => (await layout(page)).notes.width).toBeCloseTo(500, 0);
  await splitter(page).dblclick();
  await expect.poll(async () => (await layout(page)).notes.width).toBeCloseTo(320, 0);

  // A window too small for the chosen width takes it from the notes, not the text.
  await splitter(page).focus();
  for (let i = 0; i < 12; i += 1) await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await layout(page)).notes.width).toBeCloseTo(560, 0);
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect.poll(async () => (await layout(page)).host.width).toBeCloseTo(384, 0);
  expect(errors).toEqual([]);
});

test('notes are as wide as their text, up to the column, and pass under the arrows', async ({
  page,
}) => {
  await openBook(page);
  const long =
    'A longer thought about the lantern that needs more than one line in the notes column to be read';
  await addNote(page, CH1_FIRST, 'Short');
  await addNote(page, 'She climbed the path', long);
  const short = page.locator('.margin-preview', { hasText: 'Short' });
  const wide = page.locator('.margin-preview', { hasText: 'A longer thought' });

  const column = (await page.locator('.app-margin').boundingBox())!;
  const a = (await short.boundingBox())!;
  const b = (await wide.boundingBox())!;
  expect(a.width).toBeLessThan(150);
  expect(b.width).toBeGreaterThan(280);
  expect(b.x + b.width).toBeLessThan(column.x + column.width);
  expect(a.x).toBeCloseTo(b.x, 0); // both start next to the text
  // The number does not lie on the text of a short note.
  const number = (await short.locator('.margin-preview__number').boundingBox())!;
  const body = (await short.locator('.margin-preview__body').boundingBox())!;
  expect(number.y + 5).toBeGreaterThanOrEqual(body.y + body.height - 1);

  // A wider column gives a long note more room and leaves a short one alone.
  await splitter(page).focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await wide.boundingBox())!.width).toBeGreaterThan(b.width + 80);
  expect((await short.boundingBox())!.width).toBeCloseTo(a.width, 0);

  // Scroll the long note under the upper arrow.
  const { y } = (await wide.boundingBox())!;
  await page.evaluate((by) => {
    document.querySelector('.epub-container')!.scrollTop += by;
  }, y - column.y);
  await expect.poll(async () => Math.abs((await wide.boundingBox())!.y - column.y)).toBeLessThan(2);
  const under = await page.evaluate(() => {
    const arrow = document.querySelector('.comment-nav__arrow--previous')!;
    const box = arrow.querySelector('svg')!.getBoundingClientRect();
    const at = (x: number, y: number) => document.elementFromPoint(x, y);
    const middle = box.top + box.height / 2;
    return {
      beside: [box.left - 6, box.right + 6].map(
        (x) => at(x, middle)?.closest('.margin-preview') !== null,
      ),
      visibleTop: getComputedStyle(document.querySelector('.margin-clip')!).clipPath,
      background: getComputedStyle(arrow).backgroundColor,
    };
  });
  expect(under.beside).toEqual([true, true]);
  expect(under.visibleTop).toMatch(/^inset\(0px/);
  expect(under.background).toBe('rgba(0, 0, 0, 0)');
  await page.mouse.click(column.x + 40, column.y + 12);
  await expect(page.getByRole('dialog', { name: 'Note thread' })).toContainText(long);
  await page.keyboard.press('Escape');

  // How many notes there are is told on the shelf, not in the reader.
  await expect(page.getByText(/shared notes? in this book/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to shelf' }).click();
  await page.locator('.shelf button', { hasText: 'The Lantern Index' }).first().click();
  await expect(page.locator('.detail')).toContainText('2 notes');
});
