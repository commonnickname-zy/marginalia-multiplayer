import { describe, expect, it } from 'vitest';
import { buildOverview, targetForFraction } from '../src/overview/model';
import type { OutlineSection, ScrollMetrics } from '../src/reader/ReaderAdapter';

// Each chapter: 1000 characters = 400px estimated, no images.
const chapter = (index: number, extra: Partial<OutlineSection> = {}): OutlineSection => ({
  index,
  textLength: 1000,
  imageOffsets: [],
  chapterStarts: [],
  ...extra,
});
const outline = [0, 1, 2, 3].map((i) => chapter(i));

const metrics = (over: Partial<ScrollMetrics> = {}): ScrollMetrics => ({
  scrollTop: 0,
  viewportHeight: 400,
  viewportTop: 0,
  sections: [],
  ...over,
});

describe('buildOverview', () => {
  it('estimates chapters that are not laid out and places the viewport at the start', () => {
    const view = buildOverview(outline, metrics(), [])!;
    expect(view.viewport.start).toBe(0);
    expect(view.viewport.end).toBeCloseTo(0.25); // 400 of 1600
  });

  it('uses real heights for measured chapters and rescales the rest', () => {
    // Chapter 1 measured at twice its estimate; the others scale the same way.
    const view = buildOverview(
      outline,
      metrics({ scrollTop: 0, sections: [{ index: 1, top: 0, height: 800 }] }),
      [],
    )!;
    // Total = 400*2 (ch0) + 800 + 800 + 800 = 3200; the surface is at the top of chapter 1.
    expect(view.viewport.start).toBeCloseTo(800 / 3200);
    expect(view.viewport.end).toBeCloseTo(1200 / 3200);
  });

  it('keeps the viewport inside the book while scrolling through a chapter', () => {
    const base = { sections: [{ index: 2, top: 0, height: 400 }] };
    const a = buildOverview(outline, metrics({ ...base, scrollTop: 0 }), [])!;
    const b = buildOverview(outline, metrics({ ...base, scrollTop: 200 }), [])!;
    expect(b.viewport.start - a.viewport.start).toBeCloseTo(200 / 1600);
  });

  it('places images by their position in the text, counting the room images take', () => {
    const withImages = [chapter(0, { imageOffsets: [0] }), chapter(1)];
    const view = buildOverview(withImages, metrics(), [])!;
    // Chapter 0 is 400 + 500 = 900px; chapter 1 is 400px.
    expect(view.images).toHaveLength(1);
    expect(view.images[0]).toBeCloseTo(0);
    const view2 = buildOverview([chapter(0), chapter(1, { imageOffsets: [500] })], metrics(), [])!;
    // Chapter 1 starts at 400 of 1300 (400 + 400 + 500); half its text (200px) comes before the image.
    expect(view2.images[0]).toBeCloseTo(600 / 1300);
  });

  it('uses real image positions while the chapter is laid out', () => {
    const view = buildOverview(
      [chapter(0, { imageOffsets: [0] })],
      metrics({ sections: [{ index: 0, top: 0, height: 1000, imageTops: [250] }] }),
      [],
    )!;
    expect(view.images).toEqual([0.25]);
  });

  it('places comments by text offset, or exactly when their chapter is laid out', () => {
    const view = buildOverview(outline, metrics(), [
      { id: 'b', index: 3, textOffset: 500 },
      { id: 'a', index: 1, textOffset: 0 },
    ])!;
    expect(view.marks.map((m) => m.id)).toEqual(['a', 'b']);
    expect(view.marks[0]!.at).toBeCloseTo(400 / 1600);
    expect(view.marks[1]!.at).toBeCloseTo(1400 / 1600);

    const exact = buildOverview(
      outline,
      metrics({ sections: [{ index: 3, top: 0, height: 400 }] }),
      [{ id: 'c', index: 3, textOffset: 500, pixelTop: 100 }],
    )!;
    expect(exact.marks[0]!.at).toBeCloseTo(1300 / 1600);
  });

  it('ignores comments in chapters the outline does not know', () => {
    const view = buildOverview(outline, metrics(), [{ id: 'x', index: 9, textOffset: 0 }])!;
    expect(view.marks).toEqual([]);
  });

  it('draws a border where a chapter of the table of contents starts, not at every file', () => {
    const start = { textOffset: 0, imagesBefore: 0 };
    const book = [
      chapter(0, { chapterStarts: [start] }),
      chapter(1), // carries chapter one on
      // An image opens the file; the border goes above it. A second chapter starts half way.
      chapter(2, {
        textLength: 750,
        imageOffsets: [0],
        chapterStarts: [start, start, { textOffset: 375, imagesBefore: 1 }],
      }),
    ];
    // 400 + 400 + (300 + 500) = 1600px
    const view = buildOverview(book, metrics(), [])!;
    expect(view.chapters).toEqual([800 / 1600, 1450 / 1600]);
    // With real heights the borders move along.
    const measured = { sections: [{ index: 0, top: 0, height: 800 }] };
    expect(buildOverview(book, metrics(measured), [])!.chapters[0]).toBeCloseTo(0.5);
  });

  it('returns nothing for an empty book', () => {
    expect(buildOverview([], metrics(), [])).toBeNull();
  });
});

describe('targetForFraction', () => {
  it('centres the surface on the click and names the chapter and offset', () => {
    // 1600px book, 400px surface: clicking the middle starts the surface at 600 = chapter 1, half way.
    expect(targetForFraction(outline, metrics(), 0.5)).toEqual({ index: 1, fraction: 0.5 });
  });

  it('stays inside the book at both ends', () => {
    expect(targetForFraction(outline, metrics(), 0)).toEqual({ index: 0, fraction: 0 });
    // The surface ends with the book: it starts a surface-height (400px) before the end.
    expect(targetForFraction(outline, metrics(), 1)).toEqual({ index: 3, fraction: 0 });
  });
});
