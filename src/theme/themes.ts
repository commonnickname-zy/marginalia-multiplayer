import { isHexColor } from './color';

/** A colour theme in the terms of VS Code, cut down to the colours this app uses. */
export interface Theme {
  id: string;
  name: string;
  type: 'light' | 'dark';
  colors: Record<string, string>;
}

/** Checks what comes from the server or from this device's storage. */
export function toTheme(value: unknown): Theme | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, name, type, colors } = value as Record<string, unknown>;
  if (typeof id !== 'string' || typeof name !== 'string') return null;
  if (type !== 'light' && type !== 'dark') return null;
  if (typeof colors !== 'object' || colors === null) return null;
  const valid = Object.entries(colors).filter(([, color]) => isHexColor(color));
  const background = valid.find(([key]) => key === 'editor.background')?.[1] as string | undefined;
  // The rest is computed over the page's colour, so that one must be whole.
  if (!background || ![4, 7].includes(background.length)) return null;
  return { id, name, type, colors: Object.fromEntries(valid) };
}

/** The themes on the server. They are the same for everyone and hold nothing of the library. */
export async function fetchThemes(): Promise<Theme[]> {
  const response = await fetch('/themes/themes.json');
  if (!response.ok) throw new Error(`themes.json: HTTP ${response.status}`);
  const list: unknown = await response.json();
  if (!Array.isArray(list)) throw new Error('themes.json is not a list');
  return list.map(toTheme).filter((theme) => theme !== null);
}

// Per member and on this device, like the reader settings. The whole theme is kept, not just its
// name, so that the page has its colours from the start and without the server.
const keyFor = (memberId: string) => `marginalia-theme:${memberId}`;

/** Null is the default theme, whose colours are in tokens.css. */
export function loadTheme(memberId: string): Theme | null {
  try {
    return toTheme(JSON.parse(localStorage.getItem(keyFor(memberId)) ?? 'null'));
  } catch {
    return null;
  }
}

/** A failure to store is ignored: the theme still applies until the page is closed. */
export function saveTheme(memberId: string, theme: Theme | null): void {
  try {
    if (theme) localStorage.setItem(keyFor(memberId), JSON.stringify(theme));
    else localStorage.removeItem(keyFor(memberId));
  } catch {
    // Storage is full or blocked.
  }
}
