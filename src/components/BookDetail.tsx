import type { ImportResult, ShelfEntry } from '../library/useLibrary';
import { BookCover } from './BookCover';
import { Button } from './Button';
import { ImportCopy } from './ImportCopy';
import { noteCountLabel } from './noteCountLabel';

export interface BookDetailProps {
  entry: ShelfEntry;
  onRead: () => void;
  onImportCopy: (file: File) => Promise<ImportResult>;
  onRemoveCopy: () => Promise<void>;
}

export function BookDetail({ entry, onRead, onImportCopy, onRemoveCopy }: BookDetailProps) {
  const { book, onDevice, noteCount } = entry;
  return (
    <section className="detail" aria-label={`Details for ${book.title}`}>
      <BookCover title={book.title} fileSha256={book.fileSha256} />
      <h2 className="detail__title">{book.title}</h2>
      {book.author && <p className="detail__author">{book.author}</p>}

      <h3 className="section-label">On the shelf</h3>
      <dl className="facts">
        <dt>Notes</dt>
        <dd>{noteCountLabel(noteCount)}</dd>
        <dt>Added</dt>
        <dd>{new Date(book.addedAt).toLocaleDateString()}</dd>
        <dt>File fingerprint</dt>
        <dd>
          <code title={book.fileSha256}>{book.fileSha256.slice(0, 12)}…</code>
        </dd>
      </dl>

      <h3 className="section-label">On this device</h3>
      {onDevice ? (
        <>
          <p className="muted">Your copy is stored in this browser. It is never uploaded.</p>
          <div className="detail__actions">
            <Button onClick={onRead}>Read</Button>
            <Button variant="quiet" onClick={() => void onRemoveCopy()}>
              Remove from this device
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            This device does not have the book file. Your notes are kept. Choose the exact EPUB file
            to read it here.
          </p>
          <ImportCopy bookTitle={book.title} onImport={onImportCopy} />
        </>
      )}
    </section>
  );
}
