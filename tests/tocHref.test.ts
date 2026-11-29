import { describe, expect, it } from 'vitest';
import { resolveTocHref } from '../src/reader/tocHref';

const spine = new Map([
  ['Text/ch 1.xhtml', 'Text/ch 1.xhtml'],
  ['Text/ch2.xhtml', 'Text/ch2.xhtml'],
  ['ch3.xhtml', 'ch3.xhtml'],
]);
const find = (candidate: string) => spine.get(candidate);

describe('resolveTocHref', () => {
  it('resolves hrefs relative to a nav document in another directory', () => {
    expect(resolveTocHref('../Text/ch2.xhtml', 'Nav/nav.xhtml', find)).toBe('Text/ch2.xhtml');
    expect(resolveTocHref('./ch2.xhtml', 'Text/nav.xhtml', find)).toBe('Text/ch2.xhtml');
  });

  it('keeps the fragment', () => {
    expect(resolveTocHref('../Text/ch2.xhtml#s3', 'Nav/nav.xhtml', find)).toBe('Text/ch2.xhtml#s3');
  });

  it('decodes percent-escapes to the spine form', () => {
    expect(resolveTocHref('ch%201.xhtml', 'Text/toc.ncx', find)).toBe('Text/ch 1.xhtml');
  });

  it('leaves package-relative hrefs alone when the nav is at the package root', () => {
    expect(resolveTocHref('ch3.xhtml', 'nav.xhtml', find)).toBe('ch3.xhtml');
    expect(resolveTocHref('ch3.xhtml', undefined, find)).toBe('ch3.xhtml');
  });

  it('falls back to a package-relative href when the nav-relative one matches nothing', () => {
    expect(resolveTocHref('Text/ch2.xhtml', 'Nav/nav.xhtml', find)).toBe('Text/ch2.xhtml');
  });

  it('returns unknown or fragment-only hrefs unchanged', () => {
    expect(resolveTocHref('missing.xhtml', 'nav.xhtml', find)).toBe('missing.xhtml');
    expect(resolveTocHref('#top', 'nav.xhtml', find)).toBe('#top');
    expect(resolveTocHref('%E0%A4%A.xhtml', 'nav.xhtml', find)).toBe('%E0%A4%A.xhtml');
  });
});
