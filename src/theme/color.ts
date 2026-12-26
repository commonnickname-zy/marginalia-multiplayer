/** Red, green and blue, 0..255. */
export type Rgb = readonly [number, number, number];

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && HEX.test(value);

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`, laid over an opaque colour where it is see-through. */
export function parseHex(hex: string, under: Rgb = [0, 0, 0]): Rgb {
  const digits = hex.slice(1);
  const full = digits.length < 6 ? digits.replace(/./g, '$&$&') : digits;
  const [r, g, b, a = 255] = full.match(/../g)!.map((pair) => parseInt(pair, 16));
  return mix(under, [r!, g!, b!], a / 255);
}

export const toHex = (color: Rgb): string =>
  `#${color.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

/** `share` of `over` laid on `under`. Rounded, because contrast is judged by what is on screen. */
export const mix = (under: Rgb, over: Rgb, share: number): Rgb => [
  Math.round(under[0] + (over[0] - under[0]) * share),
  Math.round(under[1] + (over[1] - under[1]) * share),
  Math.round(under[2] + (over[2] - under[2]) * share),
];

/** WCAG relative luminance, 0..1. */
export function luminance(color: Rgb): number {
  const [r, g, b] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio, 1..21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

/** Dark enough that light text reads better on it than dark text. */
export const isDark = (color: Rgb): boolean => luminance(color) < 0.18;

/** Degrees round the colour circle: red 0, green 120, blue 240. Null for greys. */
export function hue([r, g, b]: Rgb): number | null {
  const high = Math.max(r, g, b);
  const range = high - Math.min(r, g, b);
  // A trace of colour that the eye takes for grey.
  if (range < 5) return null;
  const sixth =
    high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return (sixth * 60 + 360) % 360;
}

/** 0 for a grey, 1 for a pure colour. */
export const colorfulness = (color: Rgb): number => (Math.max(...color) - Math.min(...color)) / 255;

/**
 * The colour itself if it has the contrast on every background; otherwise the same hue, moved
 * towards white or black only as far as it takes.
 */
export function readable(color: Rgb, backgrounds: readonly Rgb[], ratio: number): Rgb {
  const target: Rgb = isDark(backgrounds[0]!) ? [255, 255, 255] : [0, 0, 0];
  for (let share = 0; share < 1; share += 0.02) {
    const candidate = mix(color, target, share);
    if (backgrounds.every((background) => contrast(candidate, background) >= ratio)) {
      return candidate;
    }
  }
  return target;
}
