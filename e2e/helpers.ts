import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

export const fixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-lantern.epub', import.meta.url),
);
export const fixtureSha256 = createHash('sha256').update(readFileSync(fixturePath)).digest('hex');
export const nestedTocFixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-nested-toc.epub', import.meta.url),
);

export const CH1_FIRST = 'At the edge of the salt marsh';
export const CH1_FIRST_PARAGRAPH =
  'At the edge of the salt marsh stood a house with a single lantern in its highest window. Nobody remembered who had first lit it, only that it had never once gone dark.';
export const CH3_TITLE = 'What the Marsh Remembers';

export async function importFixture(page: Page) {
  await page.getByLabel('EPUB file', { exact: true }).setInputFiles(fixturePath);
}

export interface SeenRequest {
  method: string;
  url: string;
  bytes: number;
  contentType: string;
}

/** Records every request the page makes (including iframes and workers it spawns). */
export function watchRequests(page: Page): SeenRequest[] {
  const seen: SeenRequest[] = [];
  page.on('request', (request) =>
    seen.push({
      method: request.method(),
      url: request.url(),
      bytes: request.postDataBuffer()?.length ?? 0,
      contentType: request.headers()['content-type'] ?? '',
    }),
  );
  return seen;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** The JSON writes the app may make: book metadata, and notes or comments (text, never files). */
const allowedWrite = (method: string, pathname: string): number => {
  const path = pathname.replace(UUID, ':id');
  if (method === 'POST' && path === '/api/books') return 1024;
  if (method === 'POST' && path === '/api/books/:id/annotations') return 16384;
  if (method === 'POST' && path === '/api/annotations/:id/comments') return 8192;
  if (method === 'PATCH' && path === '/api/comments/:id') return 8192;
  return 0;
};

/**
 * Requests that could carry or fetch EPUB bytes. The only bodies the app may send are small JSON
 * documents: book metadata, and note or comment text. Nothing else is written.
 */
export function epubLeaks(seen: SeenRequest[]): SeenRequest[] {
  return seen.filter((request) => {
    const { pathname } = new URL(request.url);
    if (/\.epub/i.test(pathname)) return true;
    if (request.method === 'GET' || request.method === 'DELETE') return false;
    const limit = allowedWrite(request.method, pathname);
    return !(
      limit > 0 &&
      request.contentType.startsWith('application/json') &&
      request.bytes <= limit
    );
  });
}

/** Distinct `/api` paths requested, with ids replaced by `:id`. */
export const apiPaths = (seen: SeenRequest[]): string[] =>
  [
    ...new Set(
      seen
        .map((r) => new URL(r.url).pathname)
        .filter((p) => p.startsWith('/api/'))
        .map((p) => p.replace(UUID, ':id')),
    ),
  ].sort();

/** Reads rendered EPUB iframes from the outer document (iframes are same-origin, scripts-disabled). */
export const frames = (page: Page) =>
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

export const renderedText = async (page: Page) =>
  (await frames(page)).map((f) => f.text).join('\n');

/** Real mouse triple-click on the first line of the paragraph that starts with `prefix`. */
export async function selectParagraph(page: Page, prefix: string) {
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
