import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { MeResponse } from '../../shared/api';
import type { NoteRepository } from '../annotations/noteRepository';
import { publishNotes } from '../annotations/publishNotes';
import { mergeThreads, privateToThreads, sharedToThreads } from '../annotations/threads';
import { useCommentNavigation } from '../annotations/useCommentNavigation';
import { CommentNav } from '../components/CommentNav';
import { useNotes } from '../annotations/useNotes';
import { useSharedNotes, type SharedNotesApi } from '../annotations/useSharedNotes';
import { MarginNotes } from '../components/MarginNotes';
import { NotesSplitter } from '../components/NotesSplitter';
import { RefreshNotes } from '../components/RefreshNotes';
import type { HeaderRenderer } from '../components/AppHeader';
import type { NoteDestination } from '../components/NotePanels';
import { SharedNotesPanel } from '../components/SharedNotesPanel';
import { TocList } from '../components/TocList';
import { ReaderSettings } from '../components/ReaderSettings';
import { OverviewStrip } from '../overview/OverviewStrip';
import { SearchPanel } from '../components/SearchPanel';
import { useSearch } from '../search/useSearch';
import type { NoteImage, ShelfBook } from '../domain/types';
import type { PreferencesRepository } from '../library/repositories';
import { usePersistedReading } from '../library/usePersistedReading';
import type { ChapterColors, ReaderAdapter } from '../reader/ReaderAdapter';
import { useReader } from '../reader/useReader';
import { useScrollbarWidth } from '../reader/useScrollbarWidth';
import { useWheelScroll } from '../reader/useWheelScroll';
import { loadNotesWidth, saveNotesWidth } from './notesWidth';
import { loadReaderSettings, saveReaderSettings } from './readerSettings';

export interface ReaderViewProps {
  book: ShelfBook;
  /** The verified local copy of `book`. */
  blob: Blob;
  initialCfi: string | undefined;
  createReader: () => ReaderAdapter;
  colors: ChapterColors | null;
  noteRepository: NoteRepository;
  api: SharedNotesApi;
  /** The signed-in member: stamps new notes and marks which shared comments are theirs. */
  me: MeResponse;
  preferencesRepository: PreferencesRepository;
  header: HeaderRenderer;
  notice: string | null;
}

/** The three-column reading room for one book. Mount with `key={book.id}`. */
export function ReaderView({
  book,
  blob,
  initialCfi,
  createReader,
  colors,
  noteRepository,
  api,
  me,
  preferencesRepository,
  header,
  notice,
}: ReaderViewProps) {
  const memberId = me.member.id;
  const [preferences, setPreferences] = useState(() => loadReaderSettings(memberId));
  const [notesWidth, setNotesWidth] = useState(() => loadNotesWidth(memberId));
  const reader = useReader(blob, preferences, colors, createReader, initialCfi);
  const notes = useNotes(book.fileSha256, noteRepository, me.member.pseudonym);
  const shared = useSharedNotes(api, book.id);
  usePersistedReading(preferencesRepository, book.fileSha256, reader.location, initialCfi);

  const { adapter } = reader;
  const marginRef = useRef<HTMLElement>(null);
  useWheelScroll(marginRef, adapter);
  useScrollbarWidth();
  const threads = useMemo(
    () =>
      mergeThreads(
        sharedToThreads(shared.annotations, memberId),
        privateToThreads(notes.notes, memberId),
      ),
    [shared.annotations, notes.notes, memberId],
  );
  useEffect(() => {
    adapter?.setHighlights(threads.map(({ id, cfiRange }) => ({ id, cfiRange })));
  }, [adapter, threads, reader.status]);
  const navigation = useCommentNavigation(adapter, reader.status === 'ready', threads);
  const search = useSearch(adapter, threads);

  async function addNote(
    selection: Parameters<typeof notes.addNote>[0],
    body: string,
    images: NoteImage[],
    destination: NoteDestination,
  ): Promise<string> {
    if (destination === 'group') return shared.addNote(selection, body, images);
    return (await notes.addNote(selection, body, images)).id;
  }

  async function publishPrivateNotes() {
    const outcome = await publishNotes(api, book.id, notes.notes, notes.removeNote);
    await shared.refresh();
    return outcome;
  }

  const errorMessage = notice ?? reader.error ?? notes.loadError;

  return (
    <div className="app-shell" style={{ '--notes-width': `${notesWidth}px` } as CSSProperties}>
      {header(
        <>
          <SearchPanel
            adapter={adapter}
            ready={reader.status === 'ready'}
            search={search}
            onOpenNote={navigation.show}
          />
          <RefreshNotes onRefresh={shared.refresh} />
          <ReaderSettings
            preferences={preferences}
            onChange={(next) => {
              setPreferences(next);
              saveReaderSettings(memberId, next);
            }}
            surfaceRef={reader.containerRef}
          />
        </>,
      )}

      <div className="app-sidebar">
        <nav aria-label="Chapters">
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
        </nav>
        <SharedNotesPanel
          status={shared.status}
          error={shared.error}
          sharedCount={shared.annotations.length}
          privateCount={notes.notes.length}
          onPublish={publishPrivateNotes}
        />
      </div>

      <main className="app-reader" aria-label="Reading surface">
        {errorMessage && (
          <p role="alert" className="alert">
            {errorMessage}
          </p>
        )}
        {reader.status === 'loading' && <p className="muted">Opening book…</p>}
        <div ref={reader.containerRef} className="reader-host" aria-label="Book text" />
      </main>

      <NotesSplitter
        width={notesWidth}
        textRef={reader.containerRef}
        notesRef={marginRef}
        adapter={adapter}
        onChange={(width) => {
          setNotesWidth(width);
          saveNotesWidth(memberId, width);
        }}
      />

      <aside ref={marginRef} className="app-margin" aria-label="Margin notes">
        <CommentNav
          count={navigation.count}
          position={navigation.position}
          hasPrevious={navigation.hasPrevious}
          hasNext={navigation.hasNext}
          onPrevious={navigation.previous}
          onNext={navigation.next}
        />
        <MarginNotes
          adapter={reader.adapter}
          hostRef={reader.containerRef}
          threads={threads}
          selection={reader.selection}
          emphasisId={navigation.emphasisId}
          openRequest={navigation.openRequest}
          writable={shared.writable}
          isOwner={me.member.role === 'owner'}
          onAddNote={addNote}
          onReply={(thread, body, images) =>
            thread.source === 'shared'
              ? shared.addReply(thread.id, body, images)
              : notes.addReply(thread.id, body, images)
          }
          onEdit={async (_thread, comment, body, images) => {
            if (comment.version === null) throw new Error('Private notes cannot be edited.');
            await shared.editComment(comment.id, comment.version, body, images);
          }}
          onDelete={(_thread, comment) => shared.removeComment(comment.id)}
        />
      </aside>

      <OverviewStrip adapter={reader.adapter} ready={reader.status === 'ready'} threads={threads} />
    </div>
  );
}
