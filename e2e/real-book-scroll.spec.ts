import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures';

/**
 * Scrolls a real, image-heavy book (any .epub in the git-ignored books/ folder) in both
 * directions and checks that the reading surface never jumps, shows blank space or shows images
 * that are still loading. Skipped when there is no such book.
 */
const dir = fileURLToPath(new URL('../books/', import.meta.url));
const book = existsSync(dir) ? readdirSync(dir).find((f) => f.endsWith('.epub')) : undefined;

interface Frame {
  /** How far the passage in the middle of the surface moved on screen, beyond the scrolling. */
  deviation: number;
  blank: number;
  loadingImages: number;
}

test.describe('real book scrolling', () => {
  test.skip(!book, 'No EPUB in books/');

  for (const start of ['Afterword', 'Color Illustrations']) {
    test(`scrolls seamlessly from "${start}" (${book ?? 'none'})`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.goto('/');
      await page.getByLabel('EPUB file', { exact: true }).setInputFiles(dir + book!);
      await page.getByRole('button', { name: start, exact: true }).first().click();
      await page.waitForTimeout(4000);

      const scroll = (speed: number, frames: number) =>
        page.evaluate(
          ({ speed, frames }) =>
            new Promise<Frame[]>((resolve) => {
              const scroller = document.querySelector('.epub-container') as HTMLElement;
              const out: Frame[] = [];
              let anchor: Element | null = null;
              let prev: { y: number; moved: number } | null = null;

              const yOf = (el: Element): number => {
                const frame = el.ownerDocument.defaultView?.frameElement;
                return frame
                  ? frame.getBoundingClientRect().top + el.getBoundingClientRect().top
                  : NaN;
              };
              const pick = (): Element | null => {
                const box = scroller.getBoundingClientRect();
                const mid = box.top + box.height / 2;
                for (const frame of scroller.querySelectorAll('iframe')) {
                  const fb = frame.getBoundingClientRect();
                  const doc = frame.contentDocument;
                  if (!doc?.body || fb.top > mid || fb.bottom < mid) continue;
                  for (const el of doc.body.querySelectorAll('img, p, h1, h2, h3, svg')) {
                    const r = el.getBoundingClientRect();
                    if (r.height > 0 && fb.top + r.top <= mid && fb.top + r.bottom >= mid)
                      return el;
                  }
                }
                return null;
              };
              const countBlankAndLoading = (): { blank: number; loadingImages: number } => {
                const box = scroller.getBoundingClientRect();
                let blank = 0;
                let loadingImages = 0;
                for (const view of scroller.querySelectorAll<HTMLElement>('.epub-view')) {
                  const vb = view.getBoundingClientRect();
                  if (vb.bottom < box.top || vb.top > box.bottom) continue;
                  const frame = view.querySelector('iframe');
                  if (!frame || frame.style.visibility !== 'visible') {
                    blank += 1;
                    continue;
                  }
                  for (const img of frame.contentDocument?.images ?? []) {
                    const top = frame.getBoundingClientRect().top + img.getBoundingClientRect().top;
                    if (top + img.getBoundingClientRect().height < box.top || top > box.bottom) {
                      continue;
                    }
                    if (!img.complete || img.naturalWidth === 0) loadingImages += 1;
                  }
                }
                return { blank, loadingImages };
              };

              const tick = (): void => {
                const box = scroller.getBoundingClientRect();
                let reset = false;
                if (!anchor || !anchor.isConnected || Number.isNaN(yOf(anchor))) {
                  reset = true;
                } else if (yOf(anchor) < box.top || yOf(anchor) > box.bottom) {
                  reset = true;
                }
                if (reset) anchor = pick();
                const y = anchor ? yOf(anchor) : NaN;
                const deviation =
                  prev && !reset && !Number.isNaN(y) && !Number.isNaN(prev.y)
                    ? y - prev.y + prev.moved
                    : 0;
                out.push({ deviation, ...countBlankAndLoading() });
                if (out.length >= frames) return resolve(out);
                const before = scroller.scrollTop;
                scroller.scrollTop = before + speed;
                prev = { y, moved: scroller.scrollTop - before };
                requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            }),
          { speed, frames },
        );

      const check = (frames: Frame[]): void => {
        const jumps = frames.filter((f) => Math.abs(f.deviation) > 2);
        expect(jumps, `jumps: ${JSON.stringify(jumps.slice(0, 5))}`).toHaveLength(0);
        expect(frames.filter((f) => f.blank > 0).length).toBeLessThanOrEqual(3);
        expect(frames.filter((f) => f.loadingImages > 0).length).toBeLessThanOrEqual(3);
      };

      check(await scroll(24, 700));
      await page.waitForTimeout(1500);
      check(await scroll(-24, 1000));
    });
  }
});
