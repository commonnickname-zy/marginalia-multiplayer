import { compareCfi } from '../reader/cfiOrder';

export type Direction = 1 | -1;

export function inDocumentOrder<T extends { id: string; cfiRange: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => compareCfi(a.cfiRange, b.cfiRange) || a.id.localeCompare(b.id));
}

/** The neighbouring index, wrapping at both ends. */
export const stepIndex = (index: number, direction: Direction, count: number): number =>
  (index + direction + count) % count;

/**
 * Where to go when there is no current note. `behind[i]` says note `i` (in document order) is above
 * the reading surface. Next is the first note that is not; previous the last one that is. Wraps.
 */
export function indexFromPosition(behind: readonly boolean[], direction: Direction): number {
  if (direction === 1) {
    const ahead = behind.indexOf(false);
    return ahead === -1 ? 0 : ahead;
  }
  const last = behind.lastIndexOf(true);
  return last === -1 ? behind.length - 1 : last;
}
