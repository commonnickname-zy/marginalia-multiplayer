import { beforeEach, describe, expect, it } from 'vitest';
import { describeRange } from '../src/reader/selectionContext';

// Selects from the start of `startText` to the end of `endText` within a single text node.
function rangeOver(html: string, startText: string, endText: string): Range {
  document.body.innerHTML = html;
  const text = document.body.firstElementChild!.firstChild!;
  const content = text.textContent!;
  const range = document.createRange();
  range.setStart(text, content.indexOf(startText));
  range.setEnd(text, content.lastIndexOf(endText) + endText.length);
  return range;
}

describe('describeRange', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('returns the normalized quote with surrounding context', () => {
    const range = rangeOver(
      '<p>The quick   brown fox\n jumps over the lazy dog near the riverbank.</p>',
      'brown',
      'lazy',
    );
    expect(describeRange(range)).toEqual({
      quote: 'brown fox jumps over the lazy',
      prefix: 'The quick',
      suffix: 'dog near the riverbank.',
    });
  });

  it('omits empty prefix and suffix at the edges of the document', () => {
    const range = rangeOver('<p>Whole paragraph.</p>', 'Whole', 'paragraph.');
    expect(describeRange(range)).toEqual({ quote: 'Whole paragraph.' });
  });

  it('limits context to a short window', () => {
    const long = 'x'.repeat(200);
    const range = rangeOver(`<p>${long} TARGET ${long}</p>`, 'TARGET', 'TARGET');
    const { prefix, suffix } = describeRange(range);
    expect(prefix!.length).toBeGreaterThan(30);
    expect(prefix!.length).toBeLessThanOrEqual(40);
    expect(suffix!.length).toBeGreaterThan(30);
    expect(suffix!.length).toBeLessThanOrEqual(40);
  });
});
