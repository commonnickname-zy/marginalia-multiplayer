// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/books/hash';

describe('sha256Hex', () => {
  it('matches the known SHA-256 test vectors', async () => {
    expect(await sha256Hex(new Blob(['abc']))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await sha256Hex(new Blob([]))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('is identical for the same bytes imported twice and differs for different bytes', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const first = await sha256Hex(new Blob([bytes]));
    const second = await sha256Hex(new Blob([bytes.slice()]));
    expect(first).toBe(second);
    expect(await sha256Hex(new Blob([new Uint8Array([1, 2, 3, 5])]))).not.toBe(first);
  });

  it('hashes the entire EPUB fixture like Node does', async () => {
    const bytes = readFileSync(resolve(__dirname, '../e2e/fixtures/synthetic-lantern.epub'));
    expect(await sha256Hex(new Blob([bytes]))).toBe(
      createHash('sha256').update(bytes).digest('hex'),
    );
  });
});
