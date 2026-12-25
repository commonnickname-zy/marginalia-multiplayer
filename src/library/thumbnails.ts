import { THUMBNAIL } from '../../shared/api';
import type { ApiClient } from '../api/client';
import type { ShelfBook } from '../domain/types';

/** Resolves to true when a new picture reached the server. Never rejects. */
export type ShareThumbnail = (book: ShelfBook, epub: Blob) => Promise<boolean>;

/** Draws the cover onto a small canvas, so only new pixels leave: no metadata, no original file. */
export async function shrinkToThumbnail(cover: Blob): Promise<Blob | null> {
  const bitmap = await createImageBitmap(cover);
  try {
    const scale = Math.min(
      1,
      THUMBNAIL.maxWidth / bitmap.width,
      THUMBNAIL.maxHeight / bitmap.height,
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    // JPEG has no transparency.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.65, 0.45]) {
      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, THUMBNAIL.type, quality),
      );
      if (jpeg && jpeg.size <= THUMBNAIL.maxBytes) return jpeg;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

export function createThumbnailSharer(
  api: Pick<ApiClient, 'uploadThumbnail'>,
  readCover: (epub: Blob) => Promise<Blob | null>,
  shrink: (cover: Blob) => Promise<Blob | null> = shrinkToThumbnail,
): ShareThumbnail {
  const handled = new Set<string>();
  return async (book, epub) => {
    if (book.hasThumbnail || handled.has(book.id)) return false;
    handled.add(book.id);
    let picture: Blob | null = null;
    try {
      const cover = await readCover(epub);
      picture = cover && (await shrink(cover));
    } catch {
      // An unreadable cover stays unreadable: the placeholder is fine.
    }
    if (!picture) return false;
    try {
      await api.uploadThumbnail(book.id, picture);
      return true;
    } catch {
      handled.delete(book.id);
      return false;
    }
  };
}
