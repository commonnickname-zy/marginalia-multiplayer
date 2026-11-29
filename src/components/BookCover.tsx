import type { CSSProperties } from 'react';

const initialsOf = (title: string) =>
  title
    .split(/\s+/)
    .filter((word) => /\p{L}/u.test(word))
    .slice(0, 2)
    .map((word) => Array.from(word.replace(/^[^\p{L}]+/u, ''))[0]?.toUpperCase() ?? '')
    .join('');

/** Text-and-colour placeholder; the hash picks the hue, so every book keeps its own look. */
export function BookCover({ title, fileSha256 }: { title: string; fileSha256: string }) {
  const hue = Number.parseInt(fileSha256.slice(0, 6), 16) % 360 || 0;
  return (
    <div className="cover" aria-hidden="true" style={{ '--cover-hue': hue } as CSSProperties}>
      <span className="cover__initials">{initialsOf(title) || '?'}</span>
    </div>
  );
}
