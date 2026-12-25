// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { layoutPreviews, type LayoutItem } from '../src/annotations/layout';

const options = { minY: 0, maxY: 500, gap: 8, stackHeight: 30 };
const item = (id: string, targetY: number, extra: Partial<LayoutItem> = {}): LayoutItem => ({
  id,
  targetY,
  height: 60,
  ...extra,
});

describe('layoutPreviews', () => {
  it('places a lone item at its target', () => {
    const { placed } = layoutPreviews([item('a', 120)], options);
    expect(placed).toEqual([{ id: 'a', y: 120, targetY: 120, height: 60, displaced: false }]);
  });

  it('pushes adjacent items down so they never overlap, marking them displaced', () => {
    const { placed } = layoutPreviews([item('a', 100), item('b', 110), item('c', 112)], options);
    expect(placed.map((p) => p.y)).toEqual([100, 168, 236]);
    expect(placed.map((p) => p.displaced)).toEqual([false, true, true]);
  });

  it('is deterministic: ties on targetY are broken by id, whatever the input order', () => {
    const a = layoutPreviews([item('b', 100), item('a', 100)], options);
    const b = layoutPreviews([item('a', 100), item('b', 100)], options);
    expect(a).toEqual(b);
    expect(a.placed.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('pulls a crowd at the bottom edge up, but never above the targets it was pushed from', () => {
    const { placed } = layoutPreviews([item('a', 480), item('b', 490)], options);
    expect(placed.map((p) => p.y)).toEqual([422, 490]);
    expect(placed[1]!.y).toBeGreaterThanOrEqual(490);
  });

  it('does not clamp a lone item to the edges, so it can be cut off like the text', () => {
    expect(layoutPreviews([item('a', 480)], options).placed[0]!.y).toBe(480);
    expect(layoutPreviews([item('a', -40)], options).placed[0]!.y).toBe(-40);
  });

  it('moves every preview by exactly the scroll distance when nothing is crowded', () => {
    const targets = [-150, 30, 90, 260, 470];
    for (let scroll = 0; scroll <= 60; scroll += 7) {
      const base = layoutPreviews(
        targets.map((y, i) => item(`n${i}`, y)),
        options,
      ).placed;
      const moved = layoutPreviews(
        targets.map((y, i) => item(`n${i}`, y - scroll)),
        options,
      ).placed;
      // n1 and n2 push each other (30 and 90 are closer than a preview is tall), so compare gaps.
      expect(moved[3]!.y - moved[3]!.targetY).toBe(base[3]!.y - base[3]!.targetY);
      expect(moved[4]!.y).toBe(base[4]!.y - scroll);
      expect(moved[2]!.y - moved[1]!.y).toBe(base[2]!.y - base[1]!.y);
    }
  });

  it('has no jump when a pushed-down neighbour enters from the top edge', () => {
    // a preview whose first line is one preview-height-plus-gap above the top edge just touches it
    const above = (y: number) =>
      layoutPreviews([item('a', y), item('b', 0)], options).placed.map((p) => p.y);
    expect(above(-68)).toEqual([-68, 0]);
    const edge = above(-67);
    expect(edge[1]! - 0).toBeLessThanOrEqual(1);
  });

  it('collapses the lowest unpinned items into a stack when they cannot all fit', () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`n${i}`, 100));
    const result = layoutPreviews(items, options);
    expect(result.overflow.length).toBeGreaterThan(0);
    expect(result.stackY).not.toBeNull();
    const bottoms = [
      ...result.placed.map((p) => ({ y: p.y, h: p.height })),
      { y: result.stackY!, h: 30 },
    ].sort((x, y) => x.y - y.y);
    bottoms.forEach((tile, i) => {
      expect(tile.y).toBeGreaterThanOrEqual(0);
      expect(tile.y + tile.h).toBeLessThanOrEqual(500);
      const next = bottoms[i + 1];
      if (next) expect(next.y).toBeGreaterThanOrEqual(tile.y + tile.h + 8);
    });
    expect(result.overflow).toContain('n9');
    expect(result.placed.map((p) => p.id)).toContain('n0');
  });

  it('never collapses pinned items', () => {
    const items = [
      ...Array.from({ length: 10 }, (_, i) => item(`n${i}`, 100)),
      item('pinned', 900, { pinned: true, height: 30 }),
    ];
    const result = layoutPreviews(items, options);
    expect(result.placed.map((p) => p.id)).toContain('pinned');
    expect(result.overflow).not.toContain('pinned');
  });

  it('returns nothing for no items', () => {
    expect(layoutPreviews([], options)).toEqual({ placed: [], overflow: [], stackY: null });
  });
});
