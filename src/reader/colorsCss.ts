import type { ChapterColors } from './ReaderAdapter';

/**
 * The style sheet that puts a theme on a chapter. The page shows through the chapter, so the book's
 * own backgrounds go, and with them its text colours, which were chosen for those backgrounds.
 */
export function colorsCss({ scheme, ink, link }: ChapterColors): string {
  // `:not(#x)` outranks the classes and most ids a book's own rules use.
  // color-scheme: a frame whose scheme differs from the page's gets an opaque white canvas.
  const rules = [
    `:root {
  color-scheme: ${scheme} !important;
}`,
    `html:not(#x), body:not(#x) {
  background: none !important;
}`,
    `body:not(#x), body :not(#x):not(svg, svg *) {
  background-color: transparent !important;
  color: ${ink} !important;
  text-shadow: none !important;
}`,
    `body a[href]:not(#x):not(svg *), body a[href]:not(#x) :not(#x) {
  color: ${link} !important;
}`,
    `hr:not(#x), table:not(#x), th:not(#x), td:not(#x) {
  border-color: currentcolor !important;
}`,
  ];
  if (scheme === 'dark') {
    // Line art is often black on a see-through ground. A cover's <svg> only wraps a photo.
    rules.push(
      `body img:not(#x):not(#x) {
  background-color: #fff !important;
}`,
      `body svg:not(:has(image)) {
  background-color: #fff !important;
  color: #000 !important;
}`,
    );
  }
  return rules.join('\n');
}
