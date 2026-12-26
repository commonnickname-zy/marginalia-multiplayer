import { hue, luminance, parseHex } from './color';
import type { Theme } from './themes';

export type ThemeOrder = 'name' | 'color';

const KEY = 'marginalia-theme-order';

export function loadThemeOrder(): ThemeOrder {
  try {
    return localStorage.getItem(KEY) === 'color' ? 'color' : 'name';
  } catch {
    return 'name';
  }
}

/** A failure to store is ignored: the order still applies until the window is closed. */
export function saveThemeOrder(order: ThemeOrder): void {
  try {
    localStorage.setItem(KEY, order);
  } catch {
    // Storage is full or blocked.
  }
}

/** By name, or by the page's hue as in a rainbow, followed by the greys; equals from light to dark. */
export function sortThemes(themes: readonly Theme[], order: ThemeOrder): Theme[] {
  const byName = [...themes].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  if (order === 'name') return byName;
  return byName
    .map((theme) => {
      const page = parseHex(theme.colors['editor.background']!);
      return { theme, hue: hue(page) ?? 360, light: luminance(page) };
    })
    .sort((a, b) => a.hue - b.hue || b.light - a.light)
    .map(({ theme }) => theme);
}
