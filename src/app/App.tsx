import { useCallback, useEffect, useRef, useState } from 'react';
import { IndexedDbNoteRepository, type NoteRepository } from '../annotations/noteRepository';
import { useNotes } from '../annotations/useNotes';
import { sha256Hex } from '../books/hash';
import { Button } from '../components/Button';
import { MarginNotes } from '../components/MarginNotes';
import { SelectionPanel } from '../components/SelectionPanel';
import { TocList } from '../components/TocList';
import { TypographyControls } from '../components/TypographyControls';
import { EpubJsReaderAdapter } from '../reader/EpubJsReaderAdapter';
import type { ReaderAdapter, ReaderPreferences } from '../reader/ReaderAdapter';
import { useReader } from '../reader/useReader';

const createEpubJsReader = (): ReaderAdapter => new EpubJsReaderAdapter();

const DEFAULT_PREFERENCES: ReaderPreferences = { fontSizePx: 18, textWidthPx: 680 };

interface ImportedBook {
  blob: Blob;
  name: string;
  sha256: string;
}

export interface AppProps {
  createReader?: () => ReaderAdapter;
  /** Defaults to IndexedDB; tests inject an in-memory repository. */
  noteRepository?: NoteRepository;
}

export function App({ createReader = createEpubJsReader, noteRepository }: AppProps) {
  const [repository] = useState<NoteRepository>(
    () => noteRepository ?? new IndexedDbNoteRepository(),
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importCounter = useRef(0);
  const [book, setBook] = useState<ImportedBook | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);

  const reader = useReader(book?.blob ?? null, preferences, createReader);
  const notes = useNotes(book?.sha256 ?? null, repository);

  const { adapter } = reader;
  const savedNotes = notes.notes;
  useEffect(() => {
    adapter?.setHighlights(savedNotes.map(({ id, cfiRange }) => ({ id, cfiRange })));
  }, [adapter, savedNotes, reader.status]);

  const importFile = useCallback(async (file: File) => {
    const importId = ++importCounter.current;
    setImporting(true);
    setImportError(null);
    try {
      const sha256 = await sha256Hex(file);
      if (importId === importCounter.current) setBook({ blob: file, name: file.name, sha256 });
    } catch {
      if (importId === importCounter.current) setImportError('Could not read that file.');
    } finally {
      if (importId === importCounter.current) setImporting(false);
    }
  }, []);

  const errorMessage = importError ?? reader.error ?? notes.loadError;

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1 className="app-title">Shared Marginalia</h1>
        <div className="app-file">
          {book && (
            <span className="app-file__info">
              {book.name} · SHA-256 <code data-testid="file-sha256">{book.sha256}</code>
            </span>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".epub,application/epub+zip"
            aria-label="EPUB file"
            hidden
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = ''; // allow re-importing the same file
              if (file) void importFile(file);
            }}
          />
          <Button disabled={importing} onClick={() => fileInputRef.current?.click()}>
            {importing ? 'Reading file…' : 'Open EPUB'}
          </Button>
        </div>
      </header>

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
        {!book && !errorMessage && (
          <p className="reader-empty">
            Choose an EPUB from your device. The file stays in this browser and is never uploaded.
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
