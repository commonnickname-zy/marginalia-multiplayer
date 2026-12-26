import type { ChapterColors } from '../reader/ReaderAdapter';
import { colorfulness, contrast, isDark, mix, parseHex, readable, toHex, type Rgb } from './color';
import type { Theme } from './themes';

/** Everything on the page that a theme colours. tokens.css has the default for each. */
export interface Palette {
  scheme: 'light' | 'dark';
  /** CSS custom properties of the page. */
  properties: Record<string, string>;
  /** The book's own text, which the page's properties do not reach. */
  chapter: ChapterColors;
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** What VS Code uses for a theme that does not say. */
const DEFAULT_INK = { light: '#333333', dark: '#bbbbbb' };
/** The writers' colours of the default look; a theme only makes them lighter or darker. */
const AUTHORS = [
  '#7a3e2b',
  '#1b5fb4',
  '#2e6b3e',
  '#8a3f9a',
  '#8f5200',
  '#0e6b73',
  '#b0305a',
  '#4b4f9e',
];

/** Contrast of text: WCAG AA, and more for the book itself, which is read for hours. */
const TEXT = 4.5;
const BOOK_TEXT = 5.5;
/** Below this, neighbouring areas look the same. */
const DISTINCT = 1.04;

/**
 * Turns a VS Code theme into the colours of this app. Themes are made for code editors, leave
 * colours out and differ in contrast, so what a theme asks for is a wish: every colour that
 * carries text is adjusted until it can be read.
 */
export function paletteOf(theme: Theme): Palette {
  const { colors } = theme;
  const bg = parseHex(colors['editor.background']!);
  const dark = isDark(bg);
  const scheme = dark ? 'dark' : 'light';
  /** The first of these the theme has that will do, laid over the page. */
  const pick = (keys: readonly string[], suits: (color: Rgb) => boolean = () => true) =>
    keys
      .filter((key) => colors[key])
      .map((key) => parseHex(colors[key]!, bg))
      .find(suits);

  const wishedInk = pick(['editor.foreground', 'foreground']) ?? parseHex(DEFAULT_INK[scheme]);
  const ink = readable(wishedInk, [bg], BOOK_TEXT);
  // An area much unlike the page, such as a dark side bar in a light theme, would need its own ink.
  const holdsInk = (color: Rgb) => isDark(color) === dark && contrast(ink, color) >= TEXT;

  const darker = mix(bg, BLACK, dark ? 0.25 : 0.06);
  const side =
    pick(['sideBar.background'], (c) => holdsInk(c) && contrast(c, bg) >= DISTINCT) ??
    (contrast(darker, bg) >= DISTINCT ? darker : mix(bg, WHITE, 0.07));
  const surface = pick(['editorWidget.background'], holdsInk) ?? mix(bg, WHITE, dark ? 0.04 : 0.6);
  const raised = mix(surface, WHITE, dark ? 0.06 : 0.7);
  const areas = [bg, side, surface, raised];
  const text = readable(ink, areas, TEXT);

  const border =
    pick(['panel.border', 'sideBar.border', 'editorGroup.border'], (color) =>
      [bg, side, surface].every((area) => contrast(color, area) >= 1.2),
    ) ?? mix(surface, text, 0.22);

  const accentKeys = [
    'textLink.foreground',
    'button.background',
    'activityBarBadge.background',
    'focusBorder',
  ];
  const accent = readable(
    pick(accentKeys, (color) => colorfulness(color) > 0.2) ?? pick(accentKeys) ?? text,
    areas,
    TEXT,
  );
  const danger =
    pick(['errorForeground', 'terminal.ansiRed'], (color) => colorfulness(color) > 0.2) ??
    parseHex(dark ? '#f48771' : '#b3261e');
  const dangerArea = mix(bg, danger, 0.12);

  // Dark themes bring colours that glow on their page. On paper the default ink colours do better
  // than a light theme's yellow, which is a dark brown so that it can be used for text.
  const marker = (key: string, fallback: string) => (dark && pick([key])) || parseHex(fallback);
  const tint = (color: Rgb, share: number): string => {
    // Weaker where the text on it would suffer.
    while (share > 0.15 && contrast(ink, mix(bg, color, share)) < TEXT) share -= 0.05;
    return `rgb(${color.join(' ')} / ${share.toFixed(2)})`;
  };

  return {
    scheme,
    properties: {
      '--color-bg': toHex(bg),
      '--color-side': toHex(side),
      '--color-surface': toHex(surface),
      '--color-raised': toHex(raised),
      '--color-ink': toHex(text),
      '--color-ink-muted': toHex(readable(mix(text, bg, 0.3), areas, TEXT)),
      '--color-border': toHex(border),
      '--color-accent': toHex(accent),
      '--color-accent-ink': toHex(
        [bg, WHITE, BLACK].find((color) => contrast(color, accent) >= TEXT)!,
      ),
      '--color-focus': toHex(readable(pick(['focusBorder']) ?? accent, areas, 3)),
      '--color-shadow': `rgb(0 0 0 / ${dark ? 0.55 : 0.25})`,
      '--color-halo': 'rgb(0 0 0 / 0.45)',
      '--color-danger': toHex(readable(danger, [dangerArea, ...areas], TEXT)),
      '--color-danger-border': toHex(danger),
      '--color-danger-bg': toHex(dangerArea),
      ...Object.fromEntries(
        AUTHORS.map((color, i) => [`--author-${i}`, toHex(readable(parseHex(color), areas, TEXT))]),
      ),
    },
    chapter: {
      scheme,
      ink: toHex(ink),
      link: toHex(accent),
      note: tint(marker('terminal.ansiYellow', '#deaa3c'), 0.4),
      searchHit: tint(marker('terminal.ansiBlue', '#1b5fb4'), dark ? 0.45 : 0.35),
    },
  };
}
