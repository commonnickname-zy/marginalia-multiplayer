import { describe, expect, it } from 'vitest';
import { flattenToc } from '../src/reader/toc';

describe('flattenToc', () => {
  it('flattens nested items in reading order with depth and trimmed labels', () => {
    const toc = flattenToc([
      {
        label: ' Part One\n',
        href: 'p1.xhtml',
        subitems: [
          { label: 'Chapter 1', href: 'c1.xhtml' },
          { label: 'Chapter 2', href: 'c2.xhtml', subitems: [] },
        ],
      },
      { label: 'Part Two', href: 'p2.xhtml' },
    ]);

    expect(toc).toEqual([
      { label: 'Part One', href: 'p1.xhtml', depth: 0 },
      { label: 'Chapter 1', href: 'c1.xhtml', depth: 1 },
      { label: 'Chapter 2', href: 'c2.xhtml', depth: 1 },
      { label: 'Part Two', href: 'p2.xhtml', depth: 0 },
    ]);
  });

  it('returns an empty list for an empty table of contents', () => {
    expect(flattenToc([])).toEqual([]);
  });
});
