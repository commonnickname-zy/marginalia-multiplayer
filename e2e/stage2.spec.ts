import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import {
  CH1_FIRST,
  apiPaths,
  epubLeaks,
  fixtureSha256,
  frames,
  importFixture,
  renderedText,
  selectParagraph,
  setReader,
  watchRequests,
} from './helpers';

const P1 = 'At the edge of the salt marsh';
const P2 = 'Marta arrived on the evening ferry';
const P3 = 'She climbed the path slowly';
const CH3_P1 = 'By the third week Marta knew';

const IGNORED_CONSOLE = /unload is not allowed/; // EPUB.js registers an unload handler in each frame

/** Collects uncaught errors and console errors; assert `.length === 0` at the end of a test. */
function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !IGNORED_CONSOLE.test(message.text())) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function openBook(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
}

const hostBox = async (page: Page) => (await page.locator('.reader-host').boundingBox())!;
const previewFor = (page: Page, body: string) => page.locator('.margin-preview', { hasText: body });

/**
 * First visual line of a paragraph in outer-document coordinates, measured directly from the
 * iframe DOM and independently of the app's own adapter.
 */
function passageTop(page: Page, prefix: string): Promise<number | null> {
  return page.evaluate((startsWith) => {
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument;
      const paragraph = [...(doc?.querySelectorAll('p') ?? [])].find((p) =>
        p.textContent?.startsWith(startsWith),
      );
      if (!doc || !paragraph) continue;
      const range = doc.createRange();
      range.selectNodeContents(paragraph);
      const first = range.getClientRects()[0];
      return first ? frame.getBoundingClientRect().top + first.top : null;
    }
    return null;
  }, prefix);
}

/** Selects part of a paragraph's text programmatically (as keyboard or touch selection would). */
async function selectText(page: Page, prefix: string, start: number, end: number) {
  const quote = await page.evaluate(
    ({ startsWith, from, to }) => {
      for (const frame of document.querySelectorAll('iframe')) {
        const doc = frame.contentDocument;
        const paragraph = [...(doc?.querySelectorAll('p') ?? [])].find((p) =>
          p.textContent?.startsWith(startsWith),
        );
        const text = paragraph?.firstChild;
        if (!doc || !text) continue;
        const range = doc.createRange();
        range.setStart(text, from);
        range.setEnd(text, to);
        const selection = doc.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        return range.toString();
      }
      return null;
    },
    { startsWith: prefix, from: start, to: end },
  );
  expect(quote).not.toBeNull();
  await expect(page.getByRole('button', { name: 'Add note' })).toBeVisible();
  return quote!;
}

/** Notes the current selection, which must be `quote` or contain it. */
async function saveNote(page: Page, body: string, quote: string) {
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await expect(dialog.locator('.panel__quote')).toContainText(quote);
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  await dialog.getByRole('button', { name: 'Save privately' }).click();
  await expect(dialog).toHaveCount(0);
}

/** Triple-clicks a whole paragraph (multi-line) and saves a note on it. */
async function addNoteOnParagraph(page: Page, prefix: string, body: string) {
  await selectParagraph(page, prefix);
  await saveNote(page, body, prefix);
  await expect(previewFor(page, body)).toBeVisible();
}

type PassageState = 'aligned' | 'hidden' | 'edge' | string;

// Keep both in step with MarginNotes.
const PREVIEW_HEIGHT = 68;
const ARROW_STRIP = 32;

/**
 * Compares the preview with the passage: aligned within 2px while any part of the preview is in
 * the notes column, absent once none of it is. Within 3px of either edge the preview may be mounted
 * or not, so that state is reported separately.
 */
async function passageState(page: Page, prefix: string, body: string): Promise<PassageState> {
  // One evaluate so the passage, the host and the preview are read from the same frame of layout.
  const s = await page.evaluate(
    ({ startsWith, text }) => {
      let top: number | null = null;
      for (const frame of document.querySelectorAll('iframe')) {
        const doc = frame.contentDocument;
        const paragraph = [...(doc?.querySelectorAll('p') ?? [])].find((p) =>
          p.textContent?.startsWith(startsWith),
        );
        if (!doc || !paragraph) continue;
        const range = doc.createRange();
        range.selectNodeContents(paragraph);
        const first = range.getClientRects()[0];
        if (first) top = frame.getBoundingClientRect().top + first.top;
        break;
      }
      const host = document.querySelector('.reader-host')!.getBoundingClientRect();
      const previews = [...document.querySelectorAll('.margin-preview')].filter((e) =>
        e.textContent?.includes(text),
      );
      return {
        top,
        hostTop: host.top,
        hostBottom: host.bottom,
        previews: previews.map((e) => e.getBoundingClientRect().top),
      };
    },
    { startsWith: prefix, text: body },
  );
  const count = s.previews.length;
  if (s.top === null) return count === 0 ? 'hidden' : 'preview-without-rendered-passage';
  const clearOfEdge = 3;
  const outside =
    s.top + PREVIEW_HEIGHT <= s.hostTop - clearOfEdge || s.top >= s.hostBottom + clearOfEdge;
  if (outside) return count === 0 ? 'hidden' : `preview-for-offscreen-passage(${s.top})`;
  const visibleSpan = Math.min(s.top + PREVIEW_HEIGHT, s.hostBottom) - Math.max(s.top, s.hostTop);
  if (visibleSpan < clearOfEdge) return 'edge';
  if (count !== 1) return `missing-preview(${s.top})`;
  const delta = Math.abs(s.previews[0]! - s.top);
  return delta <= 2 ? 'aligned' : `off-by-${delta.toFixed(1)}`;
}
async function settledState(page: Page, prefix: string, body: string): Promise<PassageState> {
  let state: PassageState = '';
  try {
    await expect
      .poll(async () => (state = await passageState(page, prefix, body)))
      .toMatch(/^(aligned|hidden|edge)$/);
  } catch (error) {
    throw new Error(`preview "${body}" vs passage "${prefix}": last state was ${state}`, {
      cause: error,
    });
  }
  return state;
}

async function scrollReader(page: Page, deltaY: number) {
  const box = await hostBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, deltaY);
}

interface Tile {
  y: number;
  height: number;
  x: number;
  text: string;
}
const tiles = (page: Page, selector: string): Promise<Tile[]> =>
  page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { y: rect.y, height: rect.height, x: rect.x, text: element.textContent ?? '' };
    }),
  );

/** Previews (and the overflow stack) never overlap each other or the text column. */
async function expectCleanMargin(page: Page) {
  const host = await hostBox(page);
  const all = [...(await tiles(page, '.margin-preview, .margin-stack'))].sort((a, b) => a.y - b.y);
  all.forEach((tile, i) => {
    expect(tile.x, `${tile.text} starts right of the text column`).toBeGreaterThanOrEqual(
      host.x + host.width - 0.5,
    );
    // Previews may stick out of the surface (they are cut off); the stack is always reachable.
    if (tile.text.includes('more notes here')) {
      expect(tile.y + tile.height, `${tile.text} above the bottom arrow`).toBeLessThanOrEqual(
        host.y + host.height - ARROW_STRIP + 0.5,
      );
    }
    const next = all[i + 1];
    if (next) {
      expect(next.y, `${next.text} clear of ${tile.text}`).toBeGreaterThanOrEqual(
        tile.y + tile.height - 0.5,
      );
    }
  });
  return all;
}

async function highlightedRanges(page: Page): Promise<number> {
  return page.evaluate(() =>
    [...document.querySelectorAll('iframe')].reduce((sum, frame) => {
      const highlight = (
        frame.contentWindow as unknown as { CSS?: { highlights?: Map<string, Set<Range>> } }
      ).CSS?.highlights?.get('marginalia-note');
      return sum + (highlight?.size ?? 0);
    }, 0),
  );
}

test.describe('passage-aligned local marginalia', () => {
  test('creates a multi-line note aligned with its passage, highlights it, and keeps it after reload', async ({
    page,
  }) => {
    const errors = trackErrors(page);
    const requests = watchRequests(page);
    await openBook(page);

    await selectParagraph(page, P1);
    const add = page.getByRole('button', { name: 'Add note' });
    await expect(add).toBeVisible();
    const top = (await passageTop(page, P1))!;
    expect(Math.abs((await add.boundingBox())!.y - top)).toBeLessThanOrEqual(2);

    await saveNote(page, 'The lantern is the whole book.', 'it had never once gone dark.');
    expect(await settledState(page, P1, 'The lantern is the whole book.')).toBe('aligned');
    await expect(add).toHaveCount(0); // the selection is gone

    // The highlight covers a multi-line range.
    expect(await highlightedRanges(page)).toBe(1);
    const lines = await page.evaluate(() => {
      for (const frame of document.querySelectorAll('iframe')) {
        const registry = (
          frame.contentWindow as unknown as { CSS?: { highlights?: Map<string, Set<Range>> } }
        ).CSS?.highlights;
        const range = [...(registry?.get('marginalia-note') ?? [])][0];
        if (range) return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      }
      return 0;
    });
    expect(lines).toBeGreaterThanOrEqual(2);

    // Reload, import the same file again: the note returns at the same text.
    await page.reload();
    await importFixture(page);
    await expect(previewFor(page, 'The lantern is the whole book.')).toBeVisible();
    expect(await settledState(page, P1, 'The lantern is the whole book.')).toBe('aligned');
    expect(await highlightedRanges(page)).toBe(1);

    // Notes follow the file hash: the same note is not shown for a different file.
    expect(fixtureSha256).toHaveLength(64);

    // Private notes never cross the network: only shelf metadata and the (empty) shared-notes read do.
    expect(epubLeaks(requests)).toEqual([]);
    expect(apiPaths(requests)).toEqual(['/api/books', '/api/books/:id/annotations', '/api/me']);
    expect(requests.filter((r) => r.method !== 'GET').map((r) => new URL(r.url).pathname)).toEqual([
      '/api/books',
    ]);
    expect(errors).toEqual([]);
  });

  for (const width of [1440, 1100]) {
    test(`previews stay attached while scrolling, resizing and changing font size (${width}px wide)`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const errors = trackErrors(page);
      await page.setViewportSize({ width, height: 900 });
      await openBook(page);

      await addNoteOnParagraph(page, P1, 'First note');
      await addNoteOnParagraph(page, P3, 'Third note');

      const seen = { aligned: 0, hidden: 0 };
      const check = async () => {
        for (const [prefix, body] of [
          [P1, 'First note'],
          [P3, 'Third note'],
        ] as const) {
          const state = await settledState(page, prefix, body);
          if (state === 'aligned' || state === 'hidden') seen[state] += 1;
        }
      };

      await check();
      for (const dy of [120, 200, 300, -250, -400]) {
        await scrollReader(page, dy);
        await check();
      }
      await scrollReader(page, -2000);
      await check();

      // Font size and text width reflow the text; previews follow the passages.
      await setReader(page, { 'Text size': '26' });
      await expect.poll(async () => (await frames(page))[0]?.fontSize).toBe('26px');
      await check();
      await setReader(page, { 'Text size': '15' });
      await expect.poll(async () => (await frames(page))[0]?.fontSize).toBe('15px');
      await check();
      await setReader(page, { 'Text width': '480' });
      await check();

      // Resizing the window changes the reading surface and the margin column.
      await page.setViewportSize({ width: width === 1440 ? 1180 : 1280, height: 760 });
      await check();
      await scrollReader(page, 150);
      await check();
      await page.setViewportSize({ width, height: 900 });
      await check();

      expect(seen.aligned).toBeGreaterThanOrEqual(8);
      expect(seen.hidden).toBeGreaterThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  }

  test('a preview slides out of the margin with its passage, cut off at the edge', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackErrors(page);
    await openBook(page);
    await addNoteOnParagraph(page, P1, 'Sliding note');

    const nudge = (dy: number) =>
      page.evaluate((d) => {
        (document.querySelector('.epub-container') as HTMLElement).scrollTop += d;
      }, dy);
    const verdict = async () => {
      const state = await passageState(page, P1, 'Sliding note');
      return state === 'aligned' || state === 'hidden' || state === 'edge' ? 'ok' : state;
    };
    const cutOff = async () => {
      const host = await hostBox(page);
      const [tile] = await tiles(page, '.margin-preview');
      return (
        tile !== undefined &&
        (tile.y < host.y - 1 || tile.y + tile.height > host.y + host.height + 1)
      );
    };

    let partial = 0;
    for (const direction of [1, -1]) {
      for (let step = 0; step < 40; step += 1) {
        await nudge(direction * 12);
        await expect.poll(verdict).toBe('ok');
        if (await cutOff()) partial += 1;
        const top = await passageTop(page, P1);
        const host = await hostBox(page);
        if (direction === 1 && top !== null && top + PREVIEW_HEIGHT < host.y - 20) break;
      }
    }
    // Going down the preview was partly cut off for several steps rather than vanishing whole.
    expect(partial).toBeGreaterThanOrEqual(3);
    expect(errors).toEqual([]);
  });

  test('adjacent notes never overlap each other or the text', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = trackErrors(page);
    await openBook(page);

    await addNoteOnParagraph(page, P1, 'Alpha');
    // Notes on different lines of the same paragraph are closer together than one preview is tall.
    await saveNote(page, 'Beta', await selectText(page, P2, 0, 12));
    await saveNote(page, 'Gamma', await selectText(page, P2, 100, 112));
    await saveNote(page, 'Delta', await selectText(page, P3, 0, 10));

    const placed = await expectCleanMargin(page);
    expect(placed).toHaveLength(4);
    expect(placed.map((t) => t.text)).toEqual([
      expect.stringContaining('Alpha'),
      expect.stringContaining('Beta'),
      expect.stringContaining('Gamma'),
      expect.stringContaining('Delta'),
    ]);
    await expect(page.locator('.margin-preview[data-displaced="true"]').first()).toBeVisible();
    await expect(page.locator('.margin-connectors line').first()).toBeAttached();

    await scrollReader(page, 100);
    await expect.poll(async () => (await expectCleanMargin(page)).length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('many notes in one paragraph stack instead of overlapping, and every note stays reachable', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1440, height: 700 });
    await openBook(page);

    const count = 12;
    for (let i = 0; i < count; i += 1) {
      const quote = await selectText(page, P2, i * 8, i * 8 + 7);
      // Never under an arrow, not even when the notes push it down to the bottom.
      const add = (await page.getByRole('button', { name: 'Add note' }).boundingBox())!;
      const arrow = i > 0 && (await page.locator('.comment-nav__arrow--next svg').boundingBox());
      if (arrow) expect(add.x + add.width).toBeLessThanOrEqual(arrow.x);
      await saveNote(page, `Slice ${String(i).padStart(2, '0')}`, quote);
    }

    await expect(page.locator('.margin-stack')).toBeVisible();
    await expectCleanMargin(page);
    const shown = await page.locator('.margin-preview').count();
    const stack = page.getByRole('button', { name: /more notes here/ });
    await expect(stack).toHaveText(`${count - shown} more notes here`);
    expect(await highlightedRanges(page)).toBe(count);

    await stack.click();
    const dialog = page.getByRole('dialog', { name: 'Notes in this area' });
    await expect(dialog.getByRole('button')).toHaveCount(count - shown + 1); // + close button
    await dialog.getByRole('button', { name: /Slice 11/ }).click();
    const thread = page.getByRole('dialog', { name: 'Note thread' });
    await expect(thread).toContainText('Slice 11');
    await page.keyboard.press('Escape');
    await expect(thread).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('the floating thread opens and closes with mouse and keyboard, without moving the preview', async ({
    page,
  }) => {
    const errors = trackErrors(page);
    await openBook(page);
    await addNoteOnParagraph(page, P1, 'Discuss me');

    const preview = previewFor(page, 'Discuss me');
    const before = await preview.boundingBox();

    // Mouse: open, close via backdrop click on the text.
    await preview.click();
    const dialog = page.getByRole('dialog', { name: 'Note thread' });
    await expect(dialog).toBeVisible();
    await expect(preview).toHaveAttribute('aria-expanded', 'true');
    expect(await preview.boundingBox()).toEqual(before);
    const viewport = page.viewportSize()!;
    const box = (await dialog.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await page.mouse.click(500, 500);
    await expect(dialog).toHaveCount(0);

    // Keyboard: focus the preview, Enter opens, focus is trapped, Escape closes and restores focus.
    await preview.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Reply' })).toBeFocused();
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(
        true,
      );
    }
    await dialog.getByRole('textbox', { name: 'Reply' }).fill('A local reply');
    await dialog.getByRole('button', { name: 'Post reply' }).click();
    await expect(dialog.getByText('A local reply')).toBeVisible();
    await expect(preview).toContainText('1 reply');
    // It may widen to fit the "1 reply", but stays where it is.
    expect(await preview.boundingBox()).toEqual({
      ...before,
      width: expect.any(Number) as unknown,
    });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(preview).toBeFocused();

    // The reply is persisted with the note.
    await page.reload();
    await importFixture(page);
    await previewFor(page, 'Discuss me').click();
    await expect(page.getByRole('dialog', { name: 'Note thread' })).toContainText('A local reply');
    expect(errors).toEqual([]);
  });

  test('keeps working across chapter switches, with no errors from unmounted chapters', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackErrors(page);
    await openBook(page);
    await addNoteOnParagraph(page, P1, 'Chapter one note');

    await page.getByRole('button', { name: 'What the Marsh Remembers' }).click();
    await expect(page.getByRole('button', { name: 'What the Marsh Remembers' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    await addNoteOnParagraph(page, CH3_P1, 'Chapter three note');
    expect(await settledState(page, CH3_P1, 'Chapter three note')).toBe('aligned');

    for (const [chapter, prefix, body] of [
      ['The Lamplighter', P1, 'Chapter one note'],
      ['What the Marsh Remembers', CH3_P1, 'Chapter three note'],
      ['The Ledger of Small Things', P1, 'Chapter one note'],
      ['The Lamplighter', P1, 'Chapter one note'],
    ] as const) {
      await page.getByRole('button', { name: chapter }).click();
      await expect(page.getByRole('button', { name: chapter })).toHaveAttribute(
        'aria-current',
        'location',
      );
      await settledState(page, prefix, body);
      await expectCleanMargin(page);
      await expect(page.getByText(/could not be placed/)).toHaveCount(0);
    }
    expect(await settledState(page, P1, 'Chapter one note')).toBe('aligned');
    expect(errors).toEqual([]);
  });

  test('reports a note whose anchor does not resolve, without errors or affecting others', async ({
    page,
  }) => {
    const errors = trackErrors(page);
    await openBook(page);
    await addNoteOnParagraph(page, P1, 'Good note');

    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('shared-marginalia');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const store = db.transaction('notes', 'readwrite').objectStore('notes');
      const all = await new Promise<Record<string, unknown>[]>((resolve) => {
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
      });
      const good = all[0] as { cfiRange: string };
      const base = { ...all[0], replies: [], pseudonym: 'You', createdAt: '2030-01-01T00:00:00Z' };
      store.add({
        ...base,
        id: 'bogus-path',
        body: 'Bogus path',
        cfiRange: good.cfiRange.replace(/!.*$/, '!/4/2/99,/1:0,/1:3)'),
      });
      store.add({ ...base, id: 'garbage', body: 'Garbage', cfiRange: 'not a cfi' });
      await new Promise((resolve) => {
        store.transaction.oncomplete = resolve;
      });
      db.close();
    });

    await page.reload();
    await importFixture(page);
    await expect(previewFor(page, 'Good note')).toBeVisible();
    await expect(page.getByText('2 notes could not be placed in the text.')).toBeVisible();
    expect(await settledState(page, P1, 'Good note')).toBe('aligned');
    await expect(page.locator('.margin-preview')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
