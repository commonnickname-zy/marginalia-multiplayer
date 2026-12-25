import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/api/client';
import { BookCover } from '../src/components/BookCover';
import type { ShelfBook } from '../src/domain/types';
import { createThumbnailSharer } from '../src/library/thumbnails';

afterEach(cleanup);

const book: ShelfBook = {
  id: 'book-1',
  title: 'A Covered Book',
  fileSha256: 'ab'.repeat(32),
  addedAt: '2030-01-01T00:00:00.000Z',
};
const epub = new Blob(['epub']);
const picture = new Blob(['jpeg']);

function setup(cover: Blob | null = new Blob(['png'])) {
  const api = { uploadThumbnail: vi.fn(async () => undefined) };
  const readCover = vi.fn(async () => cover);
  const share = createThumbnailSharer(api, readCover, async () => picture);
  return { api, readCover, share };
}

describe('sharing a cover', () => {
  it('uploads only the shrunken picture, once', async () => {
    const { api, share } = setup();
    expect(await Promise.all([share(book, epub), share(book, epub)])).toEqual([true, false]);
    expect(api.uploadThumbnail).toHaveBeenCalledExactlyOnceWith('book-1', picture);
  });

  it('does not open the file when the server already has a picture', async () => {
    const { readCover, share } = setup();
    expect(await share({ ...book, hasThumbnail: true }, epub)).toBe(false);
    expect(readCover).not.toHaveBeenCalled();
  });

  it('uploads nothing for a book without a cover', async () => {
    const { api, share } = setup(null);
    expect(await share(book, epub)).toBe(false);
    expect(api.uploadThumbnail).not.toHaveBeenCalled();
  });

  it('tries again after a failed upload', async () => {
    const { api, share } = setup();
    api.uploadThumbnail.mockRejectedValueOnce(new Error('offline'));
    expect(await share(book, epub)).toBe(false);
    expect(await share(book, epub)).toBe(true);
  });

  it('sends the picture bytes as a JPEG', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const blob = { arrayBuffer: async () => bytes.buffer } as Blob;
    await createApiClient({ fetch }).uploadThumbnail('book-1', blob);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/books/book-1/thumbnail', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'image/jpeg' },
      body: bytes,
    });
  });
});

describe('book cover', () => {
  const view = (value: ShelfBook, onDevice: boolean) =>
    render(<BookCover book={value} onDevice={onDevice} />).container;

  it('shows the placeholder without a picture, and if the picture cannot load', () => {
    expect(view(book, true).textContent).toBe('AC');
    cleanup();
    const container = view({ ...book, hasThumbnail: true }, true);
    fireEvent.error(container.querySelector('img')!);
    expect(container.textContent).toBe('AC');
  });

  it('greys the picture only without a local copy', () => {
    const shared = { ...book, hasThumbnail: true };
    const away = view(shared, false);
    expect(away.querySelector('.cover--away img')?.getAttribute('src')).toBe(
      '/api/books/book-1/thumbnail',
    );
    cleanup();
    expect(view(shared, true).querySelector('.cover--away')).toBeNull();
  });
});
