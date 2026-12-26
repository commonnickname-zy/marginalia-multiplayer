import { createContext, useContext, useMemo, type CSSProperties } from 'react';
import { isHexColor, parseHex, readable, toHex, type Rgb } from '../theme/color';
import { DEFAULT_AREAS } from '../theme/palette';

/** What a member can choose from by name. Until they choose, they have one of these. */
export const AUTHOR_COLORS = [
  { name: 'Brown', color: '#7a3e2b' },
  { name: 'Blue', color: '#1b5fb4' },
  { name: 'Green', color: '#2e6b3e' },
  { name: 'Purple', color: '#8a3f9a' },
  { name: 'Orange', color: '#8f5200' },
  { name: 'Teal', color: '#0e6b73' },
  { name: 'Pink', color: '#b0305a' },
  { name: 'Indigo', color: '#4b4f9e' },
] as const;

/** A stable choice for a writer (FNV-1a), so one person has one colour on every device. */
export function defaultColor(authorKey: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < authorKey.length; i++) {
    hash = Math.imul(hash ^ authorKey.charCodeAt(i), 0x01000193) >>> 0;
  }
  return AUTHOR_COLORS[hash % AUTHOR_COLORS.length]!.color;
}

/** A writer as the notes name them. */
export interface Author {
  authorKey: string;
  pseudonym: string;
  /** What they chose; null if they have not. */
  color: string | null;
}

interface AuthorColors {
  /** The signed-in member. Their colour changes here before the notes are read again. */
  own: { id: string; color: string } | null;
  areas: readonly Rgb[];
}

export const AuthorColorsContext = createContext<AuthorColors>({ own: null, areas: DEFAULT_AREAS });

/** Makes a chosen colour one that can be read on the theme in use: lighter or darker, same hue. */
export function useReadableColor(): (color: string) => string {
  const { areas } = useContext(AuthorColorsContext);
  return useMemo(() => {
    const known = new Map<string, string>();
    return (color) => {
      const seen = known.get(color);
      if (seen) return seen;
      const result = toHex(readable(parseHex(color), areas, 4.5));
      known.set(color, result);
      return result;
    };
  }, [areas]);
}

/** Sets `--author` for a writer's name, note or mark. */
export function useAuthorStyle(): (author: Pick<Author, 'authorKey' | 'color'>) => CSSProperties {
  const { own } = useContext(AuthorColorsContext);
  const toReadable = useReadableColor();
  return ({ authorKey, color }) => {
    const chosen = own && own.id === authorKey ? own.color : color;
    const valid = isHexColor(chosen) ? chosen : defaultColor(authorKey);
    return { '--author': toReadable(valid) } as CSSProperties;
  };
}
