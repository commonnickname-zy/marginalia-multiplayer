import { useEffect, useState, type ReactNode } from 'react';
import type { NoteRepository } from '../annotations/noteRepository';
import { useNotes } from '../annotations/useNotes';
import { MarginNotes } from '../components/MarginNotes';
import { SelectionPanel } from '../components/SelectionPanel';
import { TocList } from '../components/TocList';
import { TypographyControls } from '../components/TypographyControls';
import type { ShelfBook } from '../domain/types';
import type { PreferencesRepository } from '../library/repositories';
import { usePersistedReading } from '../library/usePersistedReading';
import type { ReaderAdapter, ReaderPreferences } from '../reader/ReaderAdapter';
import { useReader } from '../reader/useReader';

export interface ReaderViewProps {
  book: ShelfBook;
  /** The verified local copy of `book`. */
  blob: Blob;
  initialPreferences: ReaderPreferences;
  initialCfi: string | undefined;
  createReader: () => ReaderAdapter;
  noteRepository: NoteRepository;
  /** The signed-in member's pseudonym, stamped on new notes. */
  pseudonym: string;
  preferencesRepository: PreferencesRepository;
  header: ReactNode;
  notice: string | null;
}

/** The three-column reading room for one book. Mount with `key={book.id}`. */
export function ReaderView({
  book,
  blob,
  initialPreferences,
  initialCfi,
  createReader,
  noteRepository,
  pseudonym,
  preferencesRepository,
  header,
  notice,
}: ReaderViewProps) {
  const [preferences, setPreferences] = useState(initialPreferences);
  const reader = useReader(blob, preferences, createReader, initialCfi);
  const notes = useNotes(book.fileSha256, noteRepository, pseudonym);
  usePersistedReading(
    preferencesRepository,
    book.fileSha256,
    preferences,
    reader.location,
    initialCfi,
  );

  const { adapter } = reader;
  const savedNotes = notes.notes;
  useEffect(() => {
    adapter?.setHighlights(savedNotes.map(({ id, cfiRange }) => ({ id, cfiRange })));
  }, [adapter, savedNotes, reader.status]);

  const errorMessage = notice ?? reader.error ?? notes.loadError;

  return (
    <div className="app-shell">
      {header}

      <nav className="app-sidebar" aria-label="Chapters">
        <h2 className="section-label">Chapters</h2>
        {reader.status === 'ready' ? (
          <TocList
            entries={reader.toc}
            currentHref={reader.location?.chapterHref}
            onSelect={reader.goToHref}
          />
        ) : (
          <p className="muted">Open an EPUB to see its chapters.</p>
        )}
        {reader.navigationError && (
          <p role="alert" className="alert">
            {reader.navigationError}
          </p>
        )}
        <details className="debug" open>
          <summary className="section-label">Selection</summary>
          <SelectionPanel selection={reader.selection} />
        </details>
      </nav>

      <main className="app-reader" aria-label="Reading surface">
        <TypographyControls preferences={preferences} onChange={setPreferences} />
        {errorMessage && (
          <p role="alert" className="alert">
            {errorMessage}
          </p>
        )}
        {reader.status === 'loading' && <p className="muted">Opening book…</p>}
        <div ref={reader.containerRef} className="reader-host" aria-label="Book text" />
      </main>

      <aside className="app-margin" aria-label="Margin notes">
        <MarginNotes
          adapter={reader.adapter}
          hostRef={reader.containerRef}
          notes={notes.notes}
          selection={reader.selection}
          onAddNote={notes.addNote}
          onAddReply={notes.addReply}
        />
      </aside>
    </div>
  );
}
