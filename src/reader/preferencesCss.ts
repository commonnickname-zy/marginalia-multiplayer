import type { ReaderPreferences } from '../domain/types';
import { FONT_FACES } from './fontFaces';

// `:not(#x)` matches everything and outranks the classes a book's own rules use.
const TEXT_BLOCKS = ['p', 'li', 'dd', 'dt', 'blockquote', 'div', 'section', 'td'];
const FIXED_FONT = 'pre, pre *, code, code *, kbd, samp, svg, svg *, math, math *';

/** The style sheet that applies the reader's settings to a chapter. */
export function preferencesCss(
  { font, fontSizePx, textWidthPx, lineHeight }: ReaderPreferences,
  maxImageHeightPx: number,
): string {
  const face = font === 'book' ? null : FONT_FACES[font];
  // !important: EPUB.js sets inline margin/padding on body during layout.
  // Books cap images with `max-height: 98%`. Each chapter frame is sized to its content, so that
  // percentage depends on the frame height, which depends on the image: sizes collapse and jitter.
  // A pixel cap taken from the reading surface breaks the loop. `:not(#x)` outranks `img.insert`.
  const rules = [
    `body {
  font-size: ${fontSizePx}px !important;
  max-width: ${textWidthPx}px !important;
  margin: 0 auto !important;
  padding: 0 1rem !important;
}`,
    `body img:not(#x) {
  max-width: 100% !important;
  max-height: ${maxImageHeightPx}px !important;
}`,
  ];
  if (face) {
    rules.unshift(face.faces);
    rules.push(`body:not(#x), body :not(#x):not(${FIXED_FONT}) {
  font-family: ${face.family} !important;
}`);
  }
  if (lineHeight !== null) {
    rules.push(`body:not(#x), ${TEXT_BLOCKS.map((tag) => `body ${tag}:not(#x)`).join(', ')} {
  line-height: ${lineHeight} !important;
}`);
  }
  return rules.join('\n');
}
