export interface LayoutItem {
  id: string;
  /** Ideal top edge, in the same coordinate system as the bounds. */
  targetY: number;
  height: number;
  /** Pinned items are never collapsed into an overflow stack. */
  pinned?: boolean;
}

export interface LayoutOptions {
  minY: number;
  maxY: number;
  gap: number;
  /** Height reserved for the overflow stack tile. */
  stackHeight: number;
}

export interface PlacedItem {
  id: string;
  y: number;
  targetY: number;
  height: number;
  displaced: boolean;
}

export interface LayoutResult {
  placed: PlacedItem[];
  /** Ids that did not fit; the caller renders one compact stack for them. */
  overflow: string[];
  /** Position of the stack tile when `overflow` is non-empty. */
  stackY: number | null;
}

const byTargetThenId = (a: LayoutItem, b: LayoutItem) =>
  a.targetY - b.targetY || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Deterministic top-to-bottom layout: items stay as close to their targets as possible, never
 * overlap, and stay within [minY, maxY]. If they cannot all fit, the lowest unpinned items are
 * collapsed into an overflow stack that is placed last.
 */
export function layoutPreviews(items: readonly LayoutItem[], options: LayoutOptions): LayoutResult {
  const { minY, maxY, gap, stackHeight } = options;
  const sorted = [...items].sort(byTargetThenId);
  const available = maxY - minY;
  const used = (list: readonly { height: number }[]) =>
    list.reduce((sum, item) => sum + item.height, 0) + gap * Math.max(0, list.length - 1);

  const kept = [...sorted];
  const overflow: LayoutItem[] = [];
  while (kept.length > 0) {
    const stack = overflow.length > 0 ? [...kept, { height: stackHeight }] : kept;
    if (used(stack) <= available) break;
    let index = kept.length - 1;
    while (index >= 0 && kept[index]?.pinned) index -= 1;
    if (index < 0) break; // only pinned items remain; let them overlap the bounds
    overflow.unshift(...kept.splice(index, 1));
  }

  const tiles = [
    ...kept.map((item) => ({ item, height: item.height })),
    ...(overflow.length > 0 ? [{ item: null, height: stackHeight }] : []),
  ];
  const ys: number[] = [];
  let cursor = minY;
  for (const [i, tile] of tiles.entries()) {
    const target = tile.item ? tile.item.targetY : Number.POSITIVE_INFINITY;
    ys[i] = Math.max(Math.min(target, maxY), cursor);
    cursor = (ys[i] ?? cursor) + tile.height + gap;
  }
  // Pull tiles back up from the bottom edge so the last one ends at or before maxY.
  let limit = maxY;
  for (let i = tiles.length - 1; i >= 0; i -= 1) {
    const tile = tiles[i]!;
    ys[i] = Math.min(ys[i]!, limit - tile.height);
    limit = ys[i]! - gap;
  }

  const placed: PlacedItem[] = [];
  let stackY: number | null = null;
  for (const [i, tile] of tiles.entries()) {
    const y = ys[i]!;
    if (tile.item) {
      placed.push({
        id: tile.item.id,
        y,
        targetY: tile.item.targetY,
        height: tile.item.height,
        displaced: Math.abs(y - tile.item.targetY) > 0.5,
      });
    } else {
      stackY = y;
    }
  }
  return { placed, overflow: overflow.map((item) => item.id), stackY };
}
