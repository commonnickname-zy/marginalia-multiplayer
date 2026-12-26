import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { applyPalette } from './applyPalette';
import { paletteOf, type Palette } from './palette';
import { loadTheme, saveTheme, type Theme } from './themes';

export interface UseTheme {
  /** Null is the default theme. */
  theme: Theme | null;
  palette: Palette | null;
  chooseTheme: (theme: Theme | null) => void;
}

/** The member's theme, applied to the page for as long as they are signed in. */
export function useTheme(memberId: string): UseTheme {
  const [theme, setTheme] = useState(() => loadTheme(memberId));
  const palette = useMemo(() => theme && paletteOf(theme), [theme]);

  useLayoutEffect(() => {
    applyPalette(palette);
    return () => applyPalette(null);
  }, [palette]);

  const chooseTheme = useCallback(
    (next: Theme | null) => {
      setTheme(next);
      saveTheme(memberId, next);
    },
    [memberId],
  );
  return { theme, palette, chooseTheme };
}
