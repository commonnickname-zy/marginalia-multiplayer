import { describe, expect, it } from 'vitest';
import { ReaderError } from '../src/reader/ReaderAdapter';

describe('ReaderError', () => {
  it('carries a machine-readable code and preserves the cause', () => {
    const cause = new Error('zip failure');
    const error = new ReaderError('corrupt', 'This file is not a valid EPUB.', { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ReaderError');
    expect(error.code).toBe('corrupt');
    expect(error.cause).toBe(cause);
  });
});
