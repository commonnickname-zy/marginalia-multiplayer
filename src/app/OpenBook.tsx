import { useEffect, useState } from 'react';
import type { MeResponse } from '../../shared/api';
import type { NoteRepository } from '../annotations/noteRepository';
import type { SharedNotesApi } from '../annotations/useSharedNotes';
import { sha256Hex } from '../books/hash';
import { ImportCopy } from '../components/ImportCopy';
import { SingleColumnShell, type HeaderRenderer } from '../components/AppHeader';
import type { ShelfBook } from '../domain/types';
import type { LocalBookRepository, PreferencesRepository } from '../library/repositories';
import type { ImportResult } from '../library/useLibrary';
import type { ReaderAdapter, ReaderPreferences } from '../reader/ReaderAdapter';
import { ReaderView } from './ReaderView';

const DEFAULT_PREFERENCES: ReaderPreferences = { fontSizePx: 18, textWidthPx: 680 };

type Gate =
  | { status: 'loading' }
  | { status: 'missing' | 'mismatch' | 'error' }
  | {
      status: 'ready';
      /** The hash the blob was verified against. */
      fileSha256: string;
      blob: Blob;
      preferences: ReaderPreferences;
      startCfi: string | undefined;
    };

export interface OpenBookProps {
  book: ShelfBook;
  localBooks: LocalBookRepository;
  preferencesRepository: PreferencesRepository;
  noteRepository: NoteRepository;
  api: SharedNotesApi;
  /** The signed-in member: stamps new notes and marks which shared comments are theirs. */
  me: MeResponse;
  createReader: () => ReaderAdapter;
  onImportCopy: (book: ShelfBook, file: File) => Promise<ImportResult>;
  /** Told about the copy once its hash has been checked. */
  onLocalCopy: (book: ShelfBook, epub: Blob) => Promise<void>;
  header: HeaderRenderer;
  notice: string | null;
}

/**
 * Opens a shelf book only from a local copy whose bytes hash to the book's fingerprint, so the
 * reader (and its notes) can never show a different edition under this book.
 */
export function OpenBook({
  book,
  localBooks,
  preferencesRepository,
  noteRepository,
  api,
  me,
  createReader,
  onImportCopy,
  onLocalCopy,
  header,
  notice,
}: OpenBookProps) {
  const [gate, setGate] = useState<Gate>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { fileSha256 } = book;

  useEffect(() => {
    let cancelled = false;
    setGate({ status: 'loading' });
    (async (): Promise<Gate> => {
      const local = await localBooks.get(fileSha256);
      if (!local) return { status: 'missing' };
      if ((await sha256Hex(local.epubBlob)) !== fileSha256) return { status: 'mismatch' };
      const saved = await preferencesRepository.get(fileSha256);
      return {
        status: 'ready',
        fileSha256,
        blob: local.epubBlob,
        preferences: saved
          ? { fontSizePx: saved.fontSizePx, textWidthPx: saved.textWidthPx }
          : DEFAULT_PREFERENCES,
        startCfi: saved?.lastLocationCfi,
      };
    })()
      .then((next) => {
        if (!cancelled) setGate(next);
      })
      .catch(() => {
        if (!cancelled) setGate({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [fileSha256, attempt, localBooks, preferencesRepository]);

  const verified = gate.status === 'ready' && gate.fileSha256 === fileSha256 ? gate.blob : null;
  useEffect(() => {
    if (verified) void onLocalCopy(book, verified);
  }, [verified, book, onLocalCopy]);

  if (gate.status === 'ready' && gate.fileSha256 === fileSha256) {
    return (
      <ReaderView
        key={book.id}
        book={book}
        blob={gate.blob}
        initialPreferences={gate.preferences}
        initialCfi={gate.startCfi}
        createReader={createReader}
        noteRepository={noteRepository}
        api={api}
        me={me}
        preferencesRepository={preferencesRepository}
        header={header}
        notice={notice}
      />
    );
  }

  return (
    <SingleColumnShell header={header()} notice={notice}>
      <section className="gate" aria-label={book.title}>
        <h2 className="gate__title">{book.title}</h2>
        {gate.status === 'loading' && <p className="muted">Opening book…</p>}
        {gate.status === 'missing' && (
          <p>This device does not have the file for this book. Your notes are kept.</p>
        )}
        {gate.status === 'mismatch' && (
          <p role="alert" className="alert">
            The copy stored in this browser does not match this book, so it was not opened. Your
            notes are kept.
          </p>
        )}
        {gate.status === 'error' && (
          <p role="alert" className="alert">
            Could not read this book from the storage in this browser.
          </p>
        )}
        {(gate.status === 'missing' || gate.status === 'mismatch') && (
          <ImportCopy
            bookTitle={book.title}
            onImport={async (file) => {
              const result = await onImportCopy(book, file);
              if (result.status === 'imported') setAttempt((n) => n + 1);
              return result;
            }}
          />
        )}
      </section>
    </SingleColumnShell>
  );
}
