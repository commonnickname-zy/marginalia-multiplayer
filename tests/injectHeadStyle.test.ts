import { describe, expect, it } from 'vitest';
import { injectHeadStyle } from '../src/reader/injectHeadStyle';

describe('injectHeadStyle', () => {
  it('puts the style at the end of the head', () => {
    const html = '<html><head><title>t</title></head><body><p>x</p></body></html>';
    expect(injectHeadStyle(html, 'prefs', 'body{margin:0}')).toBe(
      '<html><head><title>t</title><style id="prefs">body{margin:0}</style></head><body><p>x</p></body></html>',
    );
  });

  it('matches the closing tag case-insensitively', () => {
    expect(injectHeadStyle('<HEAD></HEAD><BODY/>', 'a', 'b{}')).toBe(
      '<HEAD><style id="a">b{}</style></HEAD><BODY/>',
    );
  });

  it('leaves a document without a closing head alone', () => {
    const html = '<html><head/><body/></html>';
    expect(injectHeadStyle(html, 'a', 'b{}')).toBe(html);
  });
});
