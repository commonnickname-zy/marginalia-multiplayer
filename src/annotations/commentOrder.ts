import { compareCfi } from '../reader/cfiOrder';

export type Direction = 1 | -1;

export function inDocumentOrder<T extends { id: string; cfiRange: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => compareCfi(a.cfiRange, b.cfiRange) || a.id.localeCompare(b.id));
}

/** The neighbouring index, or null at the first or last note. */
export function stepIndex(index: number, direction: Direction, count: number): number | null {
  const next = index + direction;
  return next >= 0 && next < count ? next : null;
}

/**
 * Where to go when there is no current note. `behind[i]` says note `i` (in document order) is above
 * the reading surface. Next is the first note that is not; previous the last one that is.
 * Null if there is none.
 */
export function indexFromPosition(behind: readonly boolean[], direction: Direction): number | null {
  const index = direction === 1 ? behind.indexOf(false) : behind.lastIndexOf(true);
  return index === -1 ? null : index;
}
