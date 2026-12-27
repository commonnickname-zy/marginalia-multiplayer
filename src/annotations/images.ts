import { NOTE_IMAGE, type ImageUpload } from '../../shared/api';
import type { NoteImage } from '../domain/types';
import { ReadableError } from '../errors';

const KB = NOTE_IMAGE.maxBytes / 1024;
const [PNG, JPEG] = NOTE_IMAGE.types;

const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

function draw(bitmap: ImageBitmap, scale: number, background: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new ReadableError('This browser could not redraw the picture.');
  if (background) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * A pasted picture as a note keeps it: a still picture of at most 100 KB. It is always redrawn, so
 * that nothing hidden in the file (where a photo was taken, for one) goes along. It stays a lossless
 * PNG if that is small enough, as most screenshots are; if not it becomes a JPEG, and is made
 * smaller until it fits. Throws a message fit to show the writer.
 */
export async function preparePicture(file: Blob): Promise<NoteImage> {
  if (file.type === 'image/gif')
    throw new ReadableError('GIFs cannot be added yet, only still pictures.');
  const bitmap = await createImageBitmap(file).catch((cause: unknown) => {
    throw new ReadableError('This picture could not be read. PNG, JPEG and WebP work.', undefined, {
      cause,
    });
  });
  try {
    const finish = (canvas: HTMLCanvasElement, blob: Blob): NoteImage => ({
      id: crypto.randomUUID(),
      width: canvas.width,
      height: canvas.height,
      blob,
    });
    let scale = Math.min(1, NOTE_IMAGE.maxSide / Math.max(bitmap.width, bitmap.height));
    const original = draw(bitmap, scale, false);
    const png = await encode(original, PNG);
    if (png && png.size <= NOTE_IMAGE.maxBytes) return finish(original, png);

    for (; bitmap.width * scale > 1 || bitmap.height * scale > 1; scale *= 0.8) {
      const canvas = draw(bitmap, scale, true); // JPEG has no transparency
      for (const quality of [0.85, 0.7]) {
        const jpeg = await encode(canvas, JPEG, quality);
        if (jpeg && jpeg.size <= NOTE_IMAGE.maxBytes) return finish(canvas, jpeg);
      }
    }
    throw new ReadableError(`This picture could not be made smaller than ${KB} KB.`);
  } finally {
    bitmap.close();
  }
}

/**
 * The pictures in what was pasted. Office programs put a picture of copied text beside the text;
 * there the text is what was meant.
 */
export function picturesIn(clipboard: DataTransfer): File[] {
  if (clipboard.getData('text/plain').trim()) return [];
  return [...clipboard.files].filter((file) => file.type.startsWith('image/'));
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
    reader.onerror = () =>
      reject(new ReadableError('A picture could not be read.', undefined, { cause: reader.error }));
    reader.readAsDataURL(blob);
  });

const upload = async (id: string, blob: Blob): Promise<ImageUpload> => ({
  id,
  type: blob.type,
  data: await toBase64(blob),
});

/** For an edit: new pictures with their data, those the server has by id. */
export const imagesForServer = (images: readonly NoteImage[]) =>
  Promise.all(images.map(({ id, blob }) => (blob ? upload(id, blob) : { id })));

/** For a new comment; nothing at all when it has no pictures. */
export async function newImagesForServer(
  images: readonly NoteImage[] = [],
): Promise<{ images?: ImageUpload[] }> {
  if (images.length === 0) return {};
  return {
    images: await Promise.all(
      images.map(({ id, blob }) => {
        if (!blob) throw new Error('A picture is missing.');
        return upload(id, blob);
      }),
    ),
  };
}
