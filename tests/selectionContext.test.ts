import { beforeEach, describe, expect, it } from 'vitest';
import { describeRange, snapToText } from '../src/reader/selectionContext';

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

describe('snapToText', () => {
  const between = (start: [Node, number], end: [Node, number]) => {
    const range = document.createRange();
    range.setStart(...start);
    range.setEnd(...end);
    return snapToText(range);
  };
  const ends = (range: Range | null) =>
    range && [range.startContainer, range.startOffset, range.endContainer, range.endOffset];

  it('moves an end that lies on an element into the last selected text', () => {
    // What a triple click on a paragraph followed by a rule selects.
    document.body.innerHTML = '<div>\n<p>One passage.</p>\n\n<hr>\n<p>Next.</p></div>';
    const div = document.querySelector('div')!;
    const text = document.querySelector('p')!.firstChild!;
    expect(ends(between([text, 0], [div, 3]))).toEqual([text, 0, text, 12]);
  });

  it('leaves out white space and the untouched start of the next paragraph', () => {
    document.body.innerHTML = '<p>  First one. </p>\n<p>Second.</p>';
    const [first, second] = [...document.querySelectorAll('p')].map((p) => p.firstChild!);
    expect(ends(between([first!, 0], [second!, 0]))).toEqual([first, 2, first, 12]);
  });

  it('keeps a selection inside one text node, and one across paragraphs', () => {
    document.body.innerHTML = '<p>One passage.</p><p>Another <em>one</em>.</p>';
    const text = document.querySelector('p')!.firstChild!;
    const em = document.querySelector('em')!.firstChild!;
    expect(ends(between([text, 4], [text, 11]))).toEqual([text, 4, text, 11]);
    expect(ends(between([text, 4], [em, 2]))).toEqual([text, 4, em, 2]);
  });

  it('is null when no text is selected', () => {
    document.body.innerHTML = '<p>One.</p>\n<img>\n<p>Two.</p>';
    expect(between([document.body, 1], [document.body, 4])).toBeNull();
  });
});
