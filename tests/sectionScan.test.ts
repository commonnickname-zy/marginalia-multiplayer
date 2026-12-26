import { describe, expect, it } from 'vitest';
import {
  parseSection,
  scanSection,
  startOfFragment,
  textOffsetOfRangeStart,
} from '../src/reader/sectionScan';

const XHTML = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>Ignored title</title><style>p { color: red }</style></head>
  <body>
    <p>Hello   world</p>
    <img src="a.png" alt=""/>
    <p>Second <b>bold</b> text</p>
    <svg xmlns="http://www.w3.org/2000/svg"><image href="b.png"/></svg>
  </body>
</html>`;

describe('scanSection', () => {
  it('counts visible text and records where images occur', () => {
    const scan = scanSection(parseSection(XHTML));
    // "Hello world" = 11, "Second " = 7, "bold" = 4, " text" = 5.
    expect(scan.textLength).toBe(27);
    expect(scan.imageOffsets).toEqual([11, 27]);
  });

  it('reads chapters that are not well-formed XML as HTML', () => {
    const scan = scanSection(
      parseSection('<html><body><p>One<br>Two</p><img src="x"></body></html>'),
    );
    expect(scan.textLength).toBe(6);
    expect(scan.imageOffsets).toEqual([6]);
  });

  it('finds where a chapter named by a fragment starts', () => {
    const doc = parseSection(XHTML.replace('<p>Second', '<p id="two">Second'));
    expect(startOfFragment(doc, 'two')).toEqual({ textOffset: 11, imagesBefore: 1 });
    const accented = parseSection(XHTML.replace('<p>Second', '<p id="zw\u00f6lf">Second'));
    expect(startOfFragment(accented, 'zw%C3%B6lf').textOffset).toBe(11);
    // Links without a fragment, and broken ones, open the file at its start.
    expect(startOfFragment(doc, '')).toEqual({ textOffset: 0, imagesBefore: 0 });
    expect(startOfFragment(doc, 'gone')).toEqual({ textOffset: 0, imagesBefore: 0 });
  });

  it('measures the offset of a range start in the same units', () => {
    const doc = parseSection(XHTML);
    const bold = doc.getElementsByTagName('b')[0]!.firstChild!;
    const range = doc.createRange();
    range.setStart(bold, 2);
    expect(textOffsetOfRangeStart(doc, range)).toBe(11 + 7 + 2);

    const second = doc.getElementsByTagName('p')[1]!;
    range.setStart(second, 0);
    expect(textOffsetOfRangeStart(doc, range)).toBe(11);
  });
});
