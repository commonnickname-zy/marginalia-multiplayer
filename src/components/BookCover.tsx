import { useState, type CSSProperties } from 'react';
import { thumbnailPath } from '../../shared/api';
import type { ShelfBook } from '../domain/types';

const initialsOf = (title: string) =>
  title
    .split(/\s+/)
    .filter((word) => /\p{L}/u.test(word))
    .slice(0, 2)
    .map((word) => Array.from(word.replace(/^[^\p{L}]+/u, ''))[0]?.toUpperCase() ?? '')
    .join('');

/**
 * The shared cover picture, greyed out without a local copy. Otherwise a text-and-colour
 * placeholder; the hash picks the hue, so every book keeps its own look.
 */
export function BookCover({ book, onDevice }: { book: ShelfBook; onDevice: boolean }) {
  const { id, title, fileSha256, hasThumbnail } = book;
  const [failedId, setFailedId] = useState<string | null>(null);
  if (hasThumbnail && failedId !== id) {
    return (
      <div className={onDevice ? 'cover' : 'cover cover--away'} aria-hidden="true">
        <img
          className="cover__image"
          src={thumbnailPath(id)}
          alt=""
          onError={() => setFailedId(id)}
        />
      </div>
    );
  }
  const hue = Number.parseInt(fileSha256.slice(0, 6), 16) % 360 || 0;
  return (
    <div className="cover" aria-hidden="true" style={{ '--cover-hue': hue } as CSSProperties}>
      <span className="cover__initials">{initialsOf(title) || '?'}</span>
    </div>
  );
}
