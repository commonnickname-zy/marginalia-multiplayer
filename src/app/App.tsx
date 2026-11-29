import { useCallback, useRef, useState } from 'react';
import { IndexedDbNoteRepository, type NoteRepository } from '../annotations/noteRepository';
import { AppHeader, SingleColumnShell } from '../components/AppHeader';
import { Shelf } from '../components/Shelf';
import type { ShelfBook } from '../domain/types';
import {
  IndexedDbLocalBookRepository,
  IndexedDbPreferencesRepository,
  IndexedDbShelfRepository,
} from '../library/repositories';
import { useLibrary, type LibraryServices } from '../library/useLibrary';
import { EpubJsReaderAdapter } from '../reader/EpubJsReaderAdapter';
import { readEpubMetadata } from '../reader/epubMetadata';
import type { ReaderAdapter } from '../reader/ReaderAdapter';
import { OpenBook } from './OpenBook';

const createEpubJsReader = (): ReaderAdapter => new EpubJsReaderAdapter();

export interface AppProps {
  createReader?: () => ReaderAdapter;
  /** Defaults to IndexedDB; tests inject an in-memory repository. */
  noteRepository?: NoteRepository;
  /** Defaults to IndexedDB and EPUB.js; tests inject in-memory replacements. */
  library?: Partial<LibraryServices>;
}

export function App({ createReader = createEpubJsReader, noteRepository, library }: AppProps) {
  const [notes] = useState<NoteRepository>(() => noteRepository ?? new IndexedDbNoteRepository());
  const [services] = useState<LibraryServices>(() => ({
    shelf: new IndexedDbShelfRepository(),
    localBooks: new IndexedDbLocalBookRepository(),
    preferences: new IndexedDbPreferencesRepository(),
    readMetadata: readEpubMetadata,
    ...library,
  }));
  const shelf = useLibrary(services, notes);
  const { refresh, addFromFile } = shelf;

  const addCounter = useRef(0);
  const [openBook, setOpenBook] = useState<ShelfBook | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      const addId = ++addCounter.current;
      setImporting(true);
      setNotice(null);
      const result = await addFromFile(file);
      if (addId !== addCounter.current) return;
      setImporting(false);
      if (result.status === 'failed') setNotice(result.message);
      else setOpenBook(result.book);
    },
    [addFromFile],
  );

  const backToShelf = useCallback(() => {
    setOpenBook(null);
    setNotice(null);
    void refresh();
  }, [refresh]);

  const header = (
    <AppHeader
      {...(openBook ? { reading: openBook, onBackToShelf: backToShelf } : {})}
      importing={importing}
      onFile={(file) => void handleFile(file)}
    />
  );

  if (openBook) {
    return (
      <OpenBook
        key={openBook.id}
        book={openBook}
        localBooks={services.localBooks}
        preferencesRepository={services.preferences}
        noteRepository={notes}
        createReader={createReader}
        onImportCopy={shelf.importCopy}
        header={header}
        notice={notice}
      />
    );
  }

  return (
    <SingleColumnShell header={header} notice={notice ?? shelf.error}>
      <Shelf
        entries={shelf.entries}
        loading={shelf.loading}
        onRead={setOpenBook}
        onImportCopy={shelf.importCopy}
        onRemoveCopy={shelf.removeLocalCopy}
      />
    </SingleColumnShell>
  );
}
