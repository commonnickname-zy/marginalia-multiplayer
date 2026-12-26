import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import type { AnnotationDto } from '../shared/api';

export const fixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-lantern.epub', import.meta.url),
);
export const fixtureSha256 = createHash('sha256').update(readFileSync(fixturePath)).digest('hex');
export const nestedTocFixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-nested-toc.epub', import.meta.url),
);
export const illustratedFixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-illustrated.epub', import.meta.url),
);
export const coveredFixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-covered.epub', import.meta.url),
);
export const splitFixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-split.epub', import.meta.url),
);
export const hostileFixturePath = fileURLToPath(
  new URL('./fixtures/synthetic-hostile.epub', import.meta.url),
);
/** Where the hostile book tries to call home. Nothing listens there; tests watch for attempts. */
export const HOSTILE_HOST = 'http://127.0.0.1:9';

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
  /** Not counting pictures in a note that really are small pictures. */
  bytes: number;
  contentType: string;
}

const isSmallPicture = (data: unknown): boolean => {
  const bytes = Buffer.from(typeof data === 'string' ? data : '', 'base64');
  const starts = (...magic: number[]) => magic.every((byte, at) => bytes[at] === byte);
  return bytes.length <= 100 * 1024 && (starts(0x89, 0x50, 0x4e, 0x47) || starts(0xff, 0xd8, 0xff));
};

/** The size of a request without the pictures pasted into a note, so the rest can be held small. */
function sizeWithoutPictures(body: Buffer | null): number {
  if (!body) return 0;
  try {
    const parsed = JSON.parse(body.toString('utf8')) as { images?: Array<{ data?: unknown }> };
    if (!Array.isArray(parsed.images) || parsed.images.length > 4) return body.length;
    const images = parsed.images.map((i) => (isSmallPicture(i.data) ? { ...i, data: '' } : i));
    return Buffer.byteLength(JSON.stringify({ ...parsed, images }));
  } catch {
    return body.length;
  }
}

/** Records every request the page makes (including iframes and workers it spawns). */
export function watchRequests(page: Page): SeenRequest[] {
  const seen: SeenRequest[] = [];
  page.on('request', (request) =>
    seen.push({
      method: request.method(),
      url: request.url(),
      bytes: sizeWithoutPictures(request.postDataBuffer()),
      contentType: request.headers()['content-type'] ?? '',
    }),
  );
  return seen;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** The JSON writes the app may make: book metadata, notes or comments (text, never files), a colour. */
const allowedWrite = (method: string, pathname: string): number => {
  const path = pathname.replace(UUID, ':id');
  if (method === 'POST' && path === '/api/books') return 1024;
  if (method === 'PATCH' && path === '/api/me') return 32;
  if (method === 'POST' && path === '/api/books/:id/annotations') return 16384;
  if (method === 'POST' && path === '/api/annotations/:id/comments') return 8192;
  if (method === 'PATCH' && path === '/api/comments/:id') return 8192;
  return 0;
};

/**
 * Requests that could carry or fetch EPUB bytes. The only bodies the app may send are small JSON
 * documents (book metadata, note or comment text) and one small cover picture per book.
 */
export function epubLeaks(seen: SeenRequest[]): SeenRequest[] {
  return seen.filter((request) => {
    const { pathname } = new URL(request.url);
    if (/\.epub/i.test(pathname)) return true;
    if (request.method === 'GET' || request.method === 'DELETE') return false;
    if (request.method === 'POST' && pathname.replace(UUID, ':id') === '/api/books/:id/thumbnail') {
      return !(request.contentType === 'image/jpeg' && request.bytes <= 64 * 1024);
    }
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

/**
 * Opens the hostile fixture and pokes at everything in it. Returns the requests that reached the
 * hostile host (aborted, so nothing leaves the machine) and any marker script managed to set.
 */
export async function openHostileBook(page: Page) {
  const contacted: string[] = [];
  await page.context().route(`${HOSTILE_HOST}/**`, (route) => {
    contacted.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  await page.getByLabel('EPUB file', { exact: true }).setInputFiles(hostileFixturePath);
  await expect.poll(() => renderedText(page)).toContain('The hostile book begins here');

  await page.evaluate(() => {
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument;
      doc?.querySelector<HTMLElement>('#evil-link')?.click();
      doc?.querySelector<HTMLElement>('p[onclick]')?.click();
    }
  });
  // Give any handler or remote request that was going to fire a moment to do so.
  await page.waitForTimeout(500);

  const markers = await page.evaluate(() => {
    const mark = (target: unknown, key: string) => (target as Record<string, unknown>)[key] ?? null;
    return {
      top: mark(window, '__pwned'),
      frames: [...document.querySelectorAll('iframe')].map((frame) => ({
        parent: mark(window, '__pwned'),
        self: frame.contentWindow ? mark(frame.contentWindow, '__pwnedSelf') : null,
      })),
    };
  });
  return { contacted, markers };
}

/** Changes settings in the "Reader settings" window, by their label, and closes it again. */
export async function setReader(page: Page, settings: Record<string, string>) {
  await page.getByRole('button', { name: 'Reader settings' }).click();
  const panel = page.getByRole('dialog', { name: 'Reader settings' });
  for (const [label, value] of Object.entries(settings)) {
    const field = panel.getByLabel(label, { exact: true });
    if (label === 'Font') await field.selectOption(value);
    else {
      if (label === 'Line spacing') await panel.getByLabel(/own spacing/).uncheck();
      await field.fill(value);
    }
  }
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/** Chooses a theme in the "Theme" window and closes it again. */
export async function setTheme(page: Page, name: string) {
  await page.getByRole('button', { name: 'Theme', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Theme' });
  // Its label is what the pointer meets: the radio button itself is hidden from sight.
  await panel.getByText(name, { exact: true }).click();
  await expect(panel.getByRole('radio', { name, exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/** Posts a note on the selected passage and returns what was stored for it. */
export async function saveSelection(page: Page, body: string) {
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  await dialog.getByRole('button', { name: 'Post note' }).click();
  await expect(dialog).toHaveCount(0);
  const read = async <T>(path: string) =>
    (await (await page.context().request.get(new URL(path, page.url()).href)).json()) as T;
  const { books } = await read<{ books: { id: string }[] }>('/api/books');
  for (const { id } of books) {
    const { annotations } = await read<{ annotations: AnnotationDto[] }>(
      `/api/books/${id}/annotations`,
    );
    const stored = annotations.find((note) => note.comments[0]!.body === body);
    if (stored) return stored;
  }
  throw new Error(`The note "${body}" was not stored.`);
}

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

  // This line is above the text, which moves up when it goes.
  await expect(page.getByText('Opening book…')).toHaveCount(0);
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

/**
 * Pastes a picture drawn in the page into the focused field, as the browser would. `noise` makes one
 * that hardly compresses, like a photo.
 */
export async function pastePicture(
  page: Page,
  { width, height, noise = false, type = 'image/png', text = '' }: PastedPicture,
) {
  await page.evaluate(
    async ({ width, height, noise, type, text }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#1b5fb4';
      context.fillRect(0, 0, width, height);
      if (noise) {
        const pixels = context.getImageData(0, 0, width, height);
        // Blocks of a few pixels, so that shrinking does not simply average it away.
        for (let i = 0; i < pixels.data.length; i += 4) {
          const x = ((i / 4) % width) >> 2;
          const y = Math.floor(i / 4 / width) >> 2;
          pixels.data[i] = ((x * 73) ^ (y * 151)) & 255;
          pixels.data[i + 1] = ((x * 199) ^ (y * 37)) & 255;
        }
        context.putImageData(pixels, 0, 0);
      }
      const drawn = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/png'));
      const clipboardData = new DataTransfer();
      if (text) clipboardData.setData('text/plain', text);
      clipboardData.items.add(new File([drawn], 'image.png', { type }));
      document.activeElement!.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      );
    },
    { width, height, noise, type, text },
  );
}

export interface PastedPicture {
  width: number;
  height: number;
  noise?: boolean;
  type?: string;
  text?: string;
}
