import type { OutlineSection, ScrollMetrics } from '../reader/ReaderAdapter';

/** Pixels of text per character and per image, used for chapters that are not laid out yet. */
const TEXT_PX_PER_CHAR = 0.4;
const IMAGE_PX = 500;
const MIN_SECTION_PX = 40;
const MIN_SCALE = 0.2;
const MAX_SCALE = 5;

export interface MarkInput {
  id: string;
  index: number;
  textOffset: number;
  /** Section-relative px, when the chapter's text is mounted and the passage is measured. */
  pixelTop?: number | undefined;
}

export interface OverviewMark {
  id: string;
  /** 0..1 along the book. */
  at: number;
}

export interface Overview {
  /** 0..1 along the book. */
  viewport: { start: number; end: number };
  images: number[];
  /** Where one chapter gives way to the next. */
  chapters: number[];
  marks: OverviewMark[];
}

type Measured = ScrollMetrics['sections'][number];

interface Slot {
  index: number;
  top: number;
  height: number;
  section: OutlineSection;
  measured: Measured | undefined;
}

const predictedPx = (section: OutlineSection) =>
  section.textLength * TEXT_PX_PER_CHAR + section.imageOffsets.length * IMAGE_PX;

/** Fraction (0..1) of a chapter's estimated height that lies before the text offset and images. */
function estimatedFraction(section: OutlineSection, textOffset: number, images: number): number {
  const total = predictedPx(section);
  if (total <= 0) return 0;
  const text = Math.min(textOffset, section.textLength) * TEXT_PX_PER_CHAR;
  return Math.min(1, (text + images * IMAGE_PX) / total);
}

/**
 * Lays the whole book out on one axis. Chapters that have been laid out use their real height; the
 * others are estimated from their text and images, scaled by how the measured ones compare to their
 * own estimates. Nothing here touches the reader, so refining the estimate never moves the text.
 */
function layoutBook(
  outline: readonly OutlineSection[],
  metrics: ScrollMetrics,
): { slots: Map<number, Slot>; total: number } {
  const measuredBy = new Map(metrics.sections.map((s) => [s.index, s]));
  let measuredPx = 0;
  let predictedOfMeasured = 0;
  for (const section of outline) {
    const measured = measuredBy.get(section.index);
    if (measured && predictedPx(section) > 0) {
      measuredPx += measured.height;
      predictedOfMeasured += predictedPx(section);
    }
  }
  const scale =
    predictedOfMeasured > 0
      ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, measuredPx / predictedOfMeasured))
      : 1;

  const slots = new Map<number, Slot>();
  let total = 0;
  for (const section of outline) {
    const measured = measuredBy.get(section.index);
    const height = measured?.height ?? Math.max(MIN_SECTION_PX, predictedPx(section) * scale);
    slots.set(section.index, { index: section.index, top: total, height, section, measured });
    total += height;
  }
  return { slots, total };
}

/** Position on the book axis (px) of a point in a chapter. */
function axisPosition(
  slot: Slot,
  textOffset: number,
  pixelTop: number | undefined,
  imagesBefore = slot.section.imageOffsets.filter((offset) => offset <= textOffset).length,
): number {
  if (pixelTop !== undefined && slot.measured) {
    return slot.top + Math.min(slot.height, Math.max(0, pixelTop));
  }
  return slot.top + estimatedFraction(slot.section, textOffset, imagesBefore) * slot.height;
}

/** Axis position (px) of the top of the reading surface. */
function viewportStart(slots: Map<number, Slot>, metrics: ScrollMetrics): number {
  const measured = metrics.sections.filter((s) => slots.has(s.index));
  const anchor =
    measured.filter((s) => s.top <= metrics.scrollTop + 1).sort((a, b) => b.top - a.top)[0] ??
    measured[0];
  if (!anchor) return 0;
  return slots.get(anchor.index)!.top + Math.max(0, metrics.scrollTop - anchor.top);
}

export function buildOverview(
  outline: readonly OutlineSection[],
  metrics: ScrollMetrics,
  marks: readonly MarkInput[],
): Overview | null {
  const { slots, total } = layoutBook(outline, metrics);
  if (outline.length === 0 || total <= 0) return null;

  const start = viewportStart(slots, metrics);
  const images: number[] = [];
  const chapters: number[] = [];
  for (const slot of slots.values()) {
    for (const { textOffset, imagesBefore } of slot.section.chapterStarts) {
      const at = axisPosition(slot, textOffset, undefined, imagesBefore) / total;
      if (at > 0) chapters.push(at); // the edge of the strip is border enough for the first
    }
    if (slot.measured?.imageTops) {
      for (const top of slot.measured.imageTops) images.push(axisPosition(slot, 0, top) / total);
    } else {
      for (const [j, offset] of slot.section.imageOffsets.entries()) {
        images.push(axisPosition(slot, offset, undefined, j) / total);
      }
    }
  }

  const placed: OverviewMark[] = [];
  for (const mark of marks) {
    const slot = slots.get(mark.index);
    if (slot) {
      placed.push({ id: mark.id, at: axisPosition(slot, mark.textOffset, mark.pixelTop) / total });
    }
  }
  placed.sort((a, b) => a.at - b.at);

  return {
    viewport: {
      start: Math.min(1, start / total),
      end: Math.min(1, (start + metrics.viewportHeight) / total),
    },
    images,
    chapters: [...new Set(chapters)].sort((a, b) => a - b),
    marks: placed,
  };
}

/** The chapter, and the fraction of it, to scroll to for a click `fraction` (0..1) along the strip. */
export function targetForFraction(
  outline: readonly OutlineSection[],
  metrics: ScrollMetrics,
  fraction: number,
): { index: number; fraction: number } | null {
  const { slots, total } = layoutBook(outline, metrics);
  if (total <= 0) return null;
  // Centre the surface on the click, like a code editor's overview.
  const surface = Math.min(1, metrics.viewportHeight / total);
  const y = Math.min(Math.max(0, fraction - surface / 2), 1 - surface) * total;
  const ordered = [...slots.values()];
  const slot = [...ordered].reverse().find((s) => s.top <= y) ?? ordered[0];
  if (!slot) return null;
  return { index: slot.index, fraction: Math.min(1, Math.max(0, (y - slot.top) / slot.height)) };
}
