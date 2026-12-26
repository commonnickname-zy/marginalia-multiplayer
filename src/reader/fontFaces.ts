// The fonts are built into the app and served from its own origin; a browser downloads only the
// parts (script, style) that the text on screen needs.
import atkinson from '@fontsource-variable/atkinson-hyperlegible-next/wght.css?inline';
import atkinsonItalic from '@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css?inline';
import literata from '@fontsource-variable/literata/wght.css?inline';
import literataItalic from '@fontsource-variable/literata/wght-italic.css?inline';
import sourceSans from '@fontsource-variable/source-sans-3/wght.css?inline';
import sourceSansItalic from '@fontsource-variable/source-sans-3/wght-italic.css?inline';
import sourceSerif from '@fontsource-variable/source-serif-4/wght.css?inline';
import sourceSerifItalic from '@fontsource-variable/source-serif-4/wght-italic.css?inline';
import dyslexic from '@fontsource/opendyslexic/400.css?inline';
import dyslexicItalic from '@fontsource/opendyslexic/400-italic.css?inline';
import dyslexicBold from '@fontsource/opendyslexic/700.css?inline';
import dyslexicBoldItalic from '@fontsource/opendyslexic/700-italic.css?inline';
import type { ReaderFont } from '../domain/types';

export interface FontFace {
  /** A CSS `font-family` value. */
  family: string;
  /** `@font-face` rules with URLs that also work inside a chapter frame. */
  faces: string;
}

/** Chapter frames are blob: documents, against which a path like `/assets/x` does not resolve. */
export function withAbsoluteUrls(css: string, origin: string): string {
  return css.replace(/url\((["']?)\/(?!\/)/g, `url($1${origin}/`);
}

const font = (family: string, ...css: string[]): FontFace => ({
  family,
  faces: withAbsoluteUrls(css.join('\n'), window.location.origin),
});

export const FONT_FACES: Record<Exclude<ReaderFont, 'book'>, FontFace> = {
  literata: font("'Literata Variable', serif", literata, literataItalic),
  'source-serif': font("'Source Serif 4 Variable', serif", sourceSerif, sourceSerifItalic),
  'source-sans': font("'Source Sans 3 Variable', sans-serif", sourceSans, sourceSansItalic),
  atkinson: font("'Atkinson Hyperlegible Next Variable', sans-serif", atkinson, atkinsonItalic),
  opendyslexic: font(
    "'OpenDyslexic', sans-serif",
    dyslexic,
    dyslexicItalic,
    dyslexicBold,
    dyslexicBoldItalic,
  ),
};
