import { useCallback, useRef, useState, type ReactNode } from 'react';
import type { MeResponse } from '../../shared/api';
import { isApiError, type ApiClient } from '../api/client';
import { IndexedDbNoteRepository, type NoteRepository } from '../annotations/noteRepository';
import { AppHeader, SingleColumnShell } from '../components/AppHeader';
import { MembersPanel } from '../components/MembersPanel';
import { Shelf } from '../components/Shelf';
import type { ShelfBook } from '../domain/types';
import { ApiShelfRepository } from '../library/apiShelf';
import {
  IndexedDbLocalBookRepository,
  IndexedDbPreferencesRepository,
  IndexedDbShelfCache,
} from '../library/repositories';
import { useLibrary, type LibraryServices } from '../library/useLibrary';
import { createThumbnailSharer } from '../library/thumbnails';
import { EpubJsReaderAdapter } from '../reader/EpubJsReaderAdapter';
import { readEpubCover, readEpubMetadata } from '../reader/epubMetadata';
import type { ReaderAdapter } from '../reader/ReaderAdapter';
import { OpenBook } from './OpenBook';

const createEpubJsReader = (): ReaderAdapter => new EpubJsReaderAdapter();

export interface AppProps {
  api: ApiClient;
  /** The signed-in member and their library. */
  me: MeResponse;
  /** Called after the session has ended, so the caller can show the signed-out screen. */
  onSignedOut: () => void;
  createReader?: () => ReaderAdapter;
  /** Defaults to IndexedDB; tests inject an in-memory repository. */
  noteRepository?: NoteRepository;
  /** Defaults to IndexedDB and EPUB.js; tests inject in-memory replacements. */
  library?: Partial<LibraryServices>;
}

export function App({
  api,
  me,
  onSignedOut,
  createReader = createEpubJsReader,
  noteRepository,
  library,
}: AppProps) {
  const [notes] = useState<NoteRepository>(() => noteRepository ?? new IndexedDbNoteRepository());
  const [shelfCache] = useState(() => new IndexedDbShelfCache());
  const [services] = useState<LibraryServices>(() => ({
    shelf: new ApiShelfRepository(api, shelfCache),
    localBooks: new IndexedDbLocalBookRepository(),
    preferences: new IndexedDbPreferencesRepository(),
    readMetadata: readEpubMetadata,
    shareThumbnail: createThumbnailSharer(api, readEpubCover),
    ...library,
  }));
  const shelf = useLibrary(services, notes);
  const { refresh, addFromFile } = shelf;

  const addCounter = useRef(0);
  const [openBook, setOpenBook] = useState<ShelfBook | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(false);
  const isOwner = me.member.role === 'owner';

  const handleFile = useCallback(
    async (file: File) => {
      const addId = ++addCounter.current;
      setImporting(true);
      setNotice(null);
      const result = await addFromFile(file);
      if (addId !== addCounter.current) return;
      setImporting(false);
      if (result.status === 'failed') setNotice(result.message);
      else {
        setShowMembers(false); // the header offers Add EPUB on the Members page too
        setOpenBook(result.book);
      }
    },
    [addFromFile],
  );

  const backToShelf = useCallback(() => {
    setOpenBook(null);
    setNotice(null);
    void refresh();
  }, [refresh]);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch (cause) {
      // An already-ended session is fine; anything else means the server still trusts this browser.
      if (!isApiError(cause, 'unauthenticated')) {
        setNotice(isApiError(cause) ? cause.message : 'Could not sign out. Please try again.');
        return;
      }
    }
    // The shared shelf is for members only: do not leave a copy behind on this device.
    await shelfCache.clear().catch(() => undefined);
    onSignedOut();
  }, [api, shelfCache, onSignedOut]);

  const renderHeader = (controls?: ReactNode) => (
    <AppHeader
      {...(openBook ? { reading: openBook, onBackToShelf: backToShelf } : {})}
      importing={importing}
      onFile={(file) => void handleFile(file)}
      controls={controls}
      account={{
        pseudonym: me.member.pseudonym,
        ...(isOwner
          ? {
              onMembers: () => {
                setOpenBook(null);
                setShowMembers(true);
              },
            }
          : {}),
        onSignOut: () => void signOut(),
      }}
    />
  );

  if (showMembers && isOwner) {
    return (
      <SingleColumnShell header={renderHeader()} notice={notice}>
        <MembersPanel api={api} selfId={me.member.id} onBack={() => setShowMembers(false)} />
      </SingleColumnShell>
    );
  }

  if (openBook) {
    return (
      <OpenBook
        key={openBook.id}
        book={openBook}
        localBooks={services.localBooks}
        preferencesRepository={services.preferences}
        noteRepository={notes}
        api={api}
        me={me}
        createReader={createReader}
        onImportCopy={shelf.importCopy}
        onLocalCopy={shelf.offerThumbnail}
        header={renderHeader}
        notice={notice}
      />
    );
  }

  return (
    <SingleColumnShell
      header={renderHeader()}
      notice={
        notice ??
        shelf.error ??
        (shelf.offline
          ? 'You are offline. Showing the shelf as last seen on this device; books you have here still open.'
          : null)
      }
    >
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
