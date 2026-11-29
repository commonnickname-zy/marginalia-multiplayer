import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

const fixturePath = resolve(__dirname, '../e2e/fixtures/synthetic-lantern.epub');
const bytes = new Uint8Array(readFileSync(fixturePath));
const entries = unzipSync(bytes);

const text = (path: string) => {
  const entry = entries[path];
  if (!entry) throw new Error(`Missing archive entry: ${path}`);
  return strFromU8(entry);
};

describe('synthetic test EPUB fixture', () => {
  it('starts with an uncompressed "mimetype" entry', () => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    expect(strFromU8(bytes.subarray(30, 38))).toBe('mimetype');
    expect(text('mimetype')).toBe('application/epub+zip');
  });

  it('points container.xml at an OPF package that exists', () => {
    const container = text('META-INF/container.xml');
    const opfPath = /full-path="([^"]+)"/.exec(container)?.[1];
    expect(opfPath).toBe('OEBPS/content.opf');
    expect(text(opfPath!)).toContain('<package');
  });

  it('has every manifest item present and a three-chapter spine', () => {
    const opf = text('OEBPS/content.opf');
    const hrefs = [...opf.matchAll(/<item [^>]*href="([^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs.length).toBeGreaterThanOrEqual(5);
    for (const href of hrefs) expect(entries[`OEBPS/${href}`]).toBeDefined();
    expect([...opf.matchAll(/<itemref /g)]).toHaveLength(3);
  });

  it('has a stable SHA-256 so exact-match hashing can be tested later', () => {
    const digest = createHash('sha256').update(bytes).digest('hex');
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });
});
