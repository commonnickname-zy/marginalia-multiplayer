import { useCallback, useRef, useState } from 'react';
import { sha256Hex } from '../books/hash';
import { Button } from '../components/Button';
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
}

export function App({ createReader = createEpubJsReader }: AppProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importCounter = useRef(0);
  const [book, setBook] = useState<ImportedBook | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);

  const reader = useReader(book?.blob ?? null, preferences, createReader);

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

  const errorMessage = importError ?? reader.error;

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
        <h2 className="section-label">Selection</h2>
        <SelectionPanel selection={reader.selection} />
      </aside>
    </div>
  );
}
