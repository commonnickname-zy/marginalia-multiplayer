export interface LayoutItem {
  id: string;
  /** Ideal top edge, in the same coordinate system as the bounds. */
  targetY: number;
  height: number;
  /** Pinned items are never collapsed into an overflow stack. */
  pinned?: boolean;
}

export interface LayoutOptions {
  /** The visible extent. Items are not clamped to it: the caller clips what sticks out. */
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
 * Deterministic top-to-bottom layout. Items sit at their targets and are only pushed down to
 * avoid overlap, so positions move continuously as the text scrolls and an item that is partly
 * outside [minY, maxY] is simply cut off. Two things keep a crowd usable: an item that was pushed
 * never ends up below the bottom edge (nor above its own target), and if the items in view cannot
 * all fit, the lowest unpinned ones collapse into an overflow stack that is placed last.
 */
export function layoutPreviews(items: readonly LayoutItem[], options: LayoutOptions): LayoutResult {
  const { minY, maxY, gap, stackHeight } = options;
  const sorted = [...items].sort(byTargetThenId);
  const available = maxY - minY;
  const inView = (item: LayoutItem) => item.targetY + item.height > minY && item.targetY < maxY;
  const used = (list: readonly { height: number }[]) =>
    list.reduce((sum, item) => sum + item.height, 0) + gap * Math.max(0, list.length - 1);

  const kept = [...sorted];
  const overflow: LayoutItem[] = [];
  for (;;) {
    const visible = kept.filter(inView);
    const stack = overflow.length > 0 ? [...visible, { height: stackHeight }] : visible;
    if (used(stack) <= available) break;
    let index = kept.length - 1;
    while (index >= 0 && (!inView(kept[index]!) || kept[index]?.pinned)) index -= 1;
    if (index < 0) break; // only pinned items remain; let them overlap the bounds
    overflow.unshift(...kept.splice(index, 1));
  }

  // The stack tile follows the last item in view, so items further down cannot push it off screen.
  let lastInView = -1;
  kept.forEach((item, i) => {
    if (inView(item)) lastInView = i;
  });
  const tiles: { item: LayoutItem | null; height: number }[] = kept.map((item) => ({
    item,
    height: item.height,
  }));
  if (overflow.length > 0) tiles.splice(lastInView + 1, 0, { item: null, height: stackHeight });

  const ys: number[] = [];
  let cursor = Number.NEGATIVE_INFINITY;
  for (const [i, tile] of tiles.entries()) {
    ys[i] = Math.max(tile.item ? tile.item.targetY : cursor, cursor);
    cursor = (ys[i] ?? cursor) + tile.height + gap;
  }
  let limit = Number.POSITIVE_INFINITY;
  for (let i = tiles.length - 1; i >= 0; i -= 1) {
    const tile = tiles[i]!;
    const lowest = tile.item ? Math.max(tile.item.targetY, maxY - tile.height) : maxY - tile.height;
    ys[i] = Math.min(ys[i]!, lowest, limit - tile.height);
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
