import { useMemo, type ReactNode } from 'react';
import { AuthorColorsContext, useAuthorStyle, type Author } from '../annotations/authorColors';
import type { Rgb } from '../theme/color';
import { DEFAULT_AREAS } from '../theme/palette';

export interface AuthorColorsProviderProps {
  ownId: string;
  ownColor: string;
  /** The theme's backgrounds that names are written on; null for the default theme. */
  areas: readonly Rgb[] | null;
  children: ReactNode;
}

export function AuthorColorsProvider({
  ownId,
  ownColor,
  areas,
  children,
}: AuthorColorsProviderProps) {
  const value = useMemo(
    () => ({ own: { id: ownId, color: ownColor }, areas: areas ?? DEFAULT_AREAS }),
    [ownId, ownColor, areas],
  );
  return <AuthorColorsContext.Provider value={value}>{children}</AuthorColorsContext.Provider>;
}

/** A writer's name in their colour. */
export function AuthorName({ author }: { author: Author }) {
  const authorStyle = useAuthorStyle();
  return (
    <span className="author-name" style={authorStyle(author)}>
      {author.pseudonym}
    </span>
  );
}
