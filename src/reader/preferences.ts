import type { ReaderFont, ReaderPreferences } from '../domain/types';

export const FONT_SIZE = { min: 12, max: 48, step: 1 } as const;
/** No upper limit here: the reading surface sets it, which differs a lot between monitors. */
export const TEXT_WIDTH = { min: 320, step: 20 } as const;
export const LINE_HEIGHT = { min: 1, max: 2.5, step: 0.1, initial: 1.5 } as const;

export const FONT_LABELS: Record<ReaderFont, string> = {
  book: 'Book’s own',
  literata: 'Literata (serif)',
  'source-serif': 'Source Serif (serif)',
  'source-sans': 'Source Sans (sans-serif)',
  atkinson: 'Atkinson Hyperlegible (sans-serif)',
  opendyslexic: 'OpenDyslexic (for dyslexia)',
};

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  font: 'book',
  fontSizePx: 18,
  textWidthPx: 680,
  lineHeight: null,
};

const within = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;

/** Usable settings from whatever was stored, which may be older, damaged or missing. */
export function toPreferences(stored: unknown): ReaderPreferences {
  const from = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  const { font, fontSizePx, textWidthPx, lineHeight } = from;
  return {
    font:
      typeof font === 'string' && Object.hasOwn(FONT_LABELS, font)
        ? (font as ReaderFont)
        : DEFAULT_PREFERENCES.font,
    fontSizePx: within(fontSizePx, FONT_SIZE.min, FONT_SIZE.max, DEFAULT_PREFERENCES.fontSizePx),
    textWidthPx: within(textWidthPx, TEXT_WIDTH.min, Infinity, DEFAULT_PREFERENCES.textWidthPx),
    lineHeight:
      typeof lineHeight === 'number'
        ? within(lineHeight, LINE_HEIGHT.min, LINE_HEIGHT.max, LINE_HEIGHT.initial)
        : null,
  };
}
