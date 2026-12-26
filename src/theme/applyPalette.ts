import type { Palette } from './palette';

let applied: string[] = [];

/** Colours the page. Null brings back the default theme of tokens.css. */
export function applyPalette(palette: Palette | null): void {
  const { style } = document.documentElement;
  applied.forEach((name) => style.removeProperty(name));
  applied = Object.keys(palette?.properties ?? {});
  for (const [name, value] of Object.entries(palette?.properties ?? {})) {
    style.setProperty(name, value);
  }
  // Also decides how the browser draws scroll bars and form fields.
  if (palette) style.setProperty('color-scheme', palette.scheme);
  else style.removeProperty('color-scheme');
}
