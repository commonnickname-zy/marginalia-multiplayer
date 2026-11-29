// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { spineStepOf } from '../src/reader/cfiSection';

describe('spineStepOf', () => {
  it('reads the spine step from a range CFI', () => {
    expect(spineStepOf('epubcfi(/6/4!/4/2/1,:0,:5)')).toBe(4);
  });

  it('reads the spine step from a section base CFI', () => {
    expect(spineStepOf('/6/4[chap2]')).toBe(4);
  });

  it('returns null for text that is not a CFI', () => {
    expect(spineStepOf('nonsense')).toBeNull();
    expect(spineStepOf('')).toBeNull();
  });
});
