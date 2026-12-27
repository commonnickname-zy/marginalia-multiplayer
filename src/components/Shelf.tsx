import { useState } from 'react';
import type { ShelfBook } from '../domain/types';
import type { ImportResult, ShelfEntry } from '../library/useLibrary';
import { BookCover } from './BookCover';
import { BookDetail } from './BookDetail';
import { noteCountLabel } from './noteCountLabel';

export interface ShelfProps {
  entries: readonly ShelfEntry[];
  loading: boolean;
  onRead: (book: ShelfBook) => void;
  onImportCopy: (book: ShelfBook, file: File) => Promise<ImportResult>;
  onRemoveCopy: (book: ShelfBook) => Promise<void>;
}

export function Shelf({ entries, loading, onRead, onImportCopy, onRemoveCopy }: ShelfProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = entries.find((entry) => entry.book.id === selectedId) ?? null;

  if (loading) return <p className="muted shelf-empty">Loading the shelf…</p>;
  if (entries.length === 0) {
    return (
      <p className="reader-empty">
        The shelf is empty. Choose an EPUB with “Add EPUB”. The file stays in this browser and is
        never uploaded; only its title, author, fingerprint and a small picture of its cover are
        shared with the group.
      </p>
    );
  }

  return (
    <div className="shelf">
      <ul className="shelf__books" aria-label="Books">
        {entries.map(({ book, onDevice, noteCount }) => (
          <li key={book.id}>
            <button
              type="button"
              className="book-card"
              aria-pressed={book.id === selectedId}
              onClick={() => setSelectedId(book.id)}
              // Without a copy here there is nothing to open: the details offer to import one.
              onDoubleClick={onDevice ? () => onRead(book) : undefined}
            >
              <BookCover book={book} onDevice={onDevice} />
              <span className="book-card__title">{book.title}</span>
              {book.author && <span className="book-card__author">{book.author}</span>}
              <span className="book-card__meta">
                <span className={onDevice ? 'badge' : 'badge badge--missing'}>
                  {onDevice ? 'On this device' : 'Not on this device'}
                </span>
                <span>{noteCountLabel(noteCount)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {selected ? (
        <BookDetail
          key={selected.book.id}
          entry={selected}
          onRead={() => onRead(selected.book)}
          onImportCopy={(file) => onImportCopy(selected.book, file)}
          onRemoveCopy={() => onRemoveCopy(selected.book)}
        />
      ) : (
        <p className="muted shelf__hint">
          Select a book to see its details, or double-click it to read.
        </p>
      )}
    </div>
  );
}
