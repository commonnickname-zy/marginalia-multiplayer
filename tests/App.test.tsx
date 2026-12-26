import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { App } from '../src/app/App';
import type { LocalNote } from '../src/domain/types';
import { ReaderError } from '../src/reader/ReaderAdapter';
import {
  FakeReader,
  MemoryNoteRepository,
  fakeApi,
  memoryLibrary,
  ownerMe,
  readerMe,
  type MemoryLibrary,
} from './fakeReader';

// The fake hash depends only on the file name, so "same file" and "different edition" are easy to say.
const fakeHash = (blob: Blob) =>
  Array.from((blob as File).name)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')
    .slice(0, 64);
vi.mock('../src/books/hash', () => ({ sha256Hex: vi.fn(async (blob: Blob) => fakeHash(blob)) }));

const epubFile = (name = 'book.epub') =>
  new File(['bytes'], name, { type: 'application/epub+zip' });

function renderApp(
  reader: FakeReader,
  library: MemoryLibrary = memoryLibrary(),
  notes = new MemoryNoteRepository(),
  me = readerMe,
) {
  const user = userEvent.setup();
  const api = fakeApi(me);
  const onSignedOut = vi.fn();
  const view = render(
    <App
      api={api}
      me={me}
      onSignedOut={onSignedOut}
      createReader={() => reader}
      noteRepository={notes}
      library={library}
    />,
  );
  return { user, library, notes, api, onSignedOut, unmount: view.unmount };
}

async function importBook(reader: FakeReader, name = 'book.epub') {
  const app = renderApp(reader);
  await app.user.upload(screen.getByLabelText('EPUB file'), epubFile(name));
  return app;
}

const note = (fileSha256: string, id: string): LocalNote => ({
  id,
  fileSha256,
  cfiRange: 'epubcfi(/6/2!/4/2,/1:0,/1:5)',
  quote: 'Hello',
  pseudonym: 'You',
  body: 'Nice',
  createdAt: '2020-01-01T00:00:00.000Z',
  replies: [],
});

describe('App', () => {
  let reader: FakeReader;
  beforeEach(() => {
    reader = new FakeReader();
  });

  it('shows an empty shelf before any import', async () => {
    renderApp(reader);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Shared Marginalia' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/shelf is empty/)).toBeInTheDocument();
    expect(screen.getByText(/never uploaded/)).toBeInTheDocument();
    expect(reader.open).not.toHaveBeenCalled();
  });

  it('opens a new book into the reading room with chapters, text and margin regions', async () => {
    await importBook(reader);

    expect(await screen.findByRole('navigation', { name: 'Chapters' })).toBeInTheDocument();
    expect(screen.getByRole('main', { name: 'Reading surface' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Margin notes' })).toBeInTheDocument();
  });

  it('shows the members window over an open book, which stays open', async () => {
    const { user } = renderApp(reader, memoryLibrary(), new MemoryNoteRepository(), ownerMe);
    await user.upload(screen.getByLabelText('EPUB file'), epubFile());
    await screen.findByRole('main', { name: 'Reading surface' });
    // The book's title stands in for the app's name.
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveTextContent('Shared Marginalia');

    await user.click(screen.getByRole('button', { name: 'Members' }));
    expect(screen.getByRole('dialog', { name: 'Members' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('main', { name: 'Reading surface' })).toBeInTheDocument();
    expect(reader.open).toHaveBeenCalledOnce();
    expect(reader.close).not.toHaveBeenCalled();
  });

  it('scrolls the book when the wheel turns over the notes column, except to zoom', async () => {
    await importBook(reader);
    await screen.findByRole('button', { name: 'Two' }); // the book is ready
    const margin = screen.getByRole('complementary', { name: 'Margin notes' });
    fireEvent.wheel(margin, { deltaY: 100 });
    fireEvent.wheel(margin, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE });
    fireEvent.wheel(margin, { deltaY: 100, ctrlKey: true });
    expect(reader.scrollBy.mock.calls).toEqual([[100], [60]]);
  });

  it('opens the book into the container with one header and no import or hash', async () => {
    await importBook(reader);

    expect(await screen.findByRole('button', { name: 'Two' })).toBeInTheDocument();
    expect(screen.queryByTestId('file-sha256')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add EPUB' })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Reader settings' }),
    ).toBeInTheDocument();
    expect(reader.open).toHaveBeenCalledOnce();
    const [blob, container] = reader.open.mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    expect(container).toBe(screen.getByLabelText('Book text'));
  });

  it('navigates when a chapter is chosen and marks the current one', async () => {
    const { user } = await importBook(reader);
    await user.click(await screen.findByRole('button', { name: 'Two' }));
    expect(reader.goToHref).toHaveBeenCalledWith('two.xhtml');

    reader.locationListener?.({ cfi: 'epubcfi(/6/4!/4/2)', chapterHref: 'two.xhtml' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Two' })).toHaveAttribute(
        'aria-current',
        'location',
      ),
    );
    expect(screen.getByRole('button', { name: 'One' })).not.toHaveAttribute('aria-current');
  });

  it('tells the reader when a chapter cannot be opened', async () => {
    reader.goToHref.mockRejectedValueOnce(new Error('No Section Found'));
    const { user } = await importBook(reader);
    await user.click(await screen.findByRole('button', { name: 'Two' }));
    expect(await screen.findByText('Could not jump to that chapter.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'One' }));
    await waitFor(() =>
      expect(screen.queryByText('Could not jump to that chapter.')).not.toBeInTheDocument(),
    );
  });

  it('displays the selected quote and CFI range, and clears them', async () => {
    await importBook(reader);
    await screen.findByRole('button', { name: 'One' });

    reader.selectionListener?.({ cfiRange: 'epubcfi(/6/2!/4/2,/1:0,/1:5)', quote: 'Hello' });
    expect(await screen.findByTestId('selection-quote')).toHaveTextContent('Hello');
    expect(screen.getByTestId('selection-cfi')).toHaveTextContent('epubcfi(/6/2!/4/2,/1:0,/1:5)');

    reader.selectionListener?.(null);
    await waitFor(() => expect(screen.queryByTestId('selection-quote')).not.toBeInTheDocument());
  });

  it('renders text from the selection as plain text, not HTML', async () => {
    await importBook(reader);
    await screen.findByRole('button', { name: 'One' });

    reader.selectionListener?.({
      cfiRange: 'epubcfi(/6/2)',
      quote: '<img src=x onerror=alert(1)>',
    });
    const quote = await screen.findByTestId('selection-quote');
    expect(quote).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(quote.querySelector('img')).toBeNull();
  });

  it('shows a clear error when the reader rejects the file', async () => {
    reader.openError = new ReaderError('corrupt', 'This file could not be opened as an EPUB.');
    await importBook(reader);

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be opened as an EPUB');
    expect(screen.queryByRole('button', { name: 'One' })).not.toBeInTheDocument();
  });

  it('closes the reader on unmount', async () => {
    const { unmount } = await importBook(reader);
    await screen.findByRole('button', { name: 'One' });
    unmount();
    expect(reader.close).toHaveBeenCalled();
  });

  describe('shelf', () => {
    const seededBook = (library: MemoryLibrary, onDevice: boolean) => {
      const file = epubFile();
      const fileSha256 = fakeHash(file);
      library.shelf.books.push({
        id: 'b1',
        title: 'Lantern',
        fileSha256,
        addedAt: '2020-01-01T00:00:00.000Z',
      });
      if (onDevice) {
        library.localBooks.books.set(fileSha256, {
          fileSha256,
          epubBlob: file,
          importedAt: '2020-01-01T00:00:00.000Z',
        });
      }
      return fileSha256;
    };

    it('does not add a file that is not an EPUB', async () => {
      const library = memoryLibrary();
      library.readMetadata.mockRejectedValueOnce(
        new ReaderError('corrupt', 'This file could not be opened as an EPUB.'),
      );
      const { user } = renderApp(reader, library);
      await user.upload(screen.getByLabelText('EPUB file'), epubFile('bad.epub'));

      expect(await screen.findByRole('alert')).toHaveTextContent('could not be opened as an EPUB');
      expect(library.shelf.books).toEqual([]);
      expect(library.localBooks.books.size).toBe(0);
      expect(reader.open).not.toHaveBeenCalled();
    });

    it('lists each book with its note count and whether this device holds it', async () => {
      const notes = new MemoryNoteRepository();
      notes.notes = [note(fakeHash(epubFile()), 'n1'), note(fakeHash(epubFile()), 'n2')];
      const library = memoryLibrary();
      const { user } = renderApp(reader, library, notes);
      await user.upload(screen.getByLabelText('EPUB file'), epubFile());
      await screen.findByRole('navigation', { name: 'Chapters' });
      await user.click(screen.getByRole('button', { name: 'Back to shelf' }));
      await user.upload(await screen.findByLabelText('EPUB file'), epubFile('other.epub'));
      await waitFor(() => expect(reader.open).toHaveBeenCalledTimes(2));
      expect((reader.open.mock.calls[1]![0] as File).name).toBe('other.epub');
      library.localBooks.books.delete(fakeHash(epubFile('other.epub')));

      await user.click(screen.getByRole('button', { name: 'Back to shelf' }));
      const cards = await screen.findAllByRole('listitem');
      expect(cards).toHaveLength(2);
      expect(cards[0]).toHaveTextContent('book');
      expect(cards[0]).toHaveTextContent('On this device');
      expect(cards[0]).toHaveTextContent('2 notes');
      expect(cards[1]).toHaveTextContent('other');
      expect(cards[1]).toHaveTextContent('Not on this device');
      expect(cards[1]).toHaveTextContent('0 notes');
    });

    it('offers "Import your copy" for a placeholder and rejects a different edition', async () => {
      const library = memoryLibrary();
      seededBook(library, false);
      const { user } = renderApp(reader, library);
      await user.click(await screen.findByRole('button', { name: /Lantern/ }));
      const detail = screen.getByRole('region', { name: 'Details for Lantern' });
      expect(detail).toHaveTextContent('does not have the book file');
      expect(within(detail).queryByRole('button', { name: 'Read' })).not.toBeInTheDocument();

      await user.upload(within(detail).getByLabelText('Your copy of Lantern'), epubFile('x.epub'));
      expect(await within(detail).findByRole('alert')).toHaveTextContent('different edition');
      expect(library.localBooks.books.size).toBe(0);

      await user.upload(within(detail).getByLabelText('Your copy of Lantern'), epubFile());
      await user.click(await within(detail).findByRole('button', { name: 'Read' }));
      expect(await screen.findByRole('navigation', { name: 'Chapters' })).toBeInTheDocument();
      expect(reader.open).toHaveBeenCalledOnce();
    });

    it('asks for the file when the local copy has disappeared, keeping the notes', async () => {
      const library = memoryLibrary();
      const sha = seededBook(library, true);
      const notes = new MemoryNoteRepository();
      notes.notes = [note(sha, 'n1')];
      const { user } = renderApp(reader, library, notes);
      await user.click(await screen.findByRole('button', { name: /Lantern/ }));
      library.localBooks.books.clear(); // browser storage cleared after the shelf was read
      await user.click(screen.getByRole('button', { name: 'Read' }));

      expect(await screen.findByText(/does not have the file for this book/)).toBeInTheDocument();
      expect(reader.open).not.toHaveBeenCalled();
      expect(notes.notes).toHaveLength(1);
      await user.upload(screen.getByLabelText('Your copy of Lantern'), epubFile());
      expect(await screen.findByRole('navigation', { name: 'Chapters' })).toBeInTheDocument();
    });

    it('never opens a stored copy whose bytes do not match the book', async () => {
      const library = memoryLibrary();
      const sha = seededBook(library, true);
      library.localBooks.books.set(sha, {
        fileSha256: sha,
        epubBlob: epubFile('other.epub'), // wrong edition filed under this book's hash
        importedAt: '2020-01-01T00:00:00.000Z',
      });
      const { user } = renderApp(reader, library);
      await user.click(await screen.findByRole('button', { name: /Lantern/ }));
      await user.click(screen.getByRole('button', { name: 'Read' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('does not match this book');
      expect(reader.open).not.toHaveBeenCalled();
      expect(screen.queryByRole('navigation', { name: 'Chapters' })).not.toBeInTheDocument();

      await user.upload(screen.getByLabelText('Your copy of Lantern'), epubFile());
      expect(await screen.findByRole('navigation', { name: 'Chapters' })).toBeInTheDocument();
      expect(library.localBooks.books.get(sha)?.epubBlob).toHaveProperty('name', 'book.epub');
    });

    it('removing the local copy keeps the shelf entry and its notes', async () => {
      const library = memoryLibrary();
      const sha = seededBook(library, true);
      const notes = new MemoryNoteRepository();
      notes.notes = [note(sha, 'n1')];
      const { user } = renderApp(reader, library, notes);
      await user.click(await screen.findByRole('button', { name: /Lantern/ }));
      await user.click(screen.getByRole('button', { name: 'Remove from this device' }));

      expect(await screen.findByText('Not on this device')).toBeInTheDocument();
      expect(library.localBooks.books.size).toBe(0);
      expect(library.shelf.books).toHaveLength(1);
      expect(notes.notes).toHaveLength(1);
    });

    it('restores the saved position, and saves it when leaving', async () => {
      const library = memoryLibrary();
      const sha = seededBook(library, true);
      library.preferences.saved.set(sha, {
        fileSha256: sha,
        lastLocationCfi: 'epubcfi(/6/4!/4/2:0)',
      });
      const { user } = renderApp(reader, library);
      await user.click(await screen.findByRole('button', { name: /Lantern/ }));
      await user.click(screen.getByRole('button', { name: 'Read' }));
      await screen.findByRole('navigation', { name: 'Chapters' });

      expect(reader.open).toHaveBeenCalledWith(expect.any(Blob), expect.anything(), {
        startCfi: 'epubcfi(/6/4!/4/2:0)',
      });

      reader.locationListener?.({ cfi: 'epubcfi(/6/6!/4/10:0)', chapterHref: 'two.xhtml' });
      await user.click(screen.getByRole('button', { name: 'Back to shelf' }));
      await waitFor(() =>
        expect(library.preferences.saved.get(sha)).toMatchObject({
          lastLocationCfi: 'epubcfi(/6/6!/4/10:0)',
        }),
      );
    });
  });
});

describe('App: signed-in member and the shared shelf', () => {
  const seededBook = (library: MemoryLibrary) => {
    const file = epubFile();
    const fileSha256 = fakeHash(file);
    library.shelf.books.push({
      id: 'b1',
      title: 'Lantern',
      fileSha256,
      addedAt: '2020-01-01T00:00:00.000Z',
    });
    library.localBooks.books.set(fileSha256, {
      fileSha256,
      epubBlob: file,
      importedAt: '2020-01-01T00:00:00.000Z',
    });
  };

  let reader: FakeReader;
  beforeEach(() => {
    reader = new FakeReader();
  });

  it('shows who is signed in', async () => {
    renderApp(reader);
    expect(await screen.findByTestId('account-pseudonym')).toHaveTextContent('Reader One');
  });

  it('offers Members only to the owner', async () => {
    const first = renderApp(reader);
    await screen.findByTestId('account-pseudonym');
    expect(screen.queryByRole('button', { name: 'Members' })).not.toBeInTheDocument();
    first.unmount();

    renderApp(reader, memoryLibrary(), new MemoryNoteRepository(), ownerMe);
    expect(await screen.findByRole('button', { name: 'Members' })).toBeInTheDocument();
  });

  it('opens the members panel for the owner', async () => {
    const { user, api } = renderApp(reader, memoryLibrary(), new MemoryNoteRepository(), ownerMe);
    await user.click(await screen.findByRole('button', { name: 'Members' }));
    expect(await screen.findByRole('dialog', { name: 'Members' })).toBeInTheDocument();
    expect(api.listMembers).toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText(/shelf is empty/)).toBeInTheDocument();
  });

  it('signs out through the server, then hands over to the signed-out screen', async () => {
    const { user, api, onSignedOut } = renderApp(reader);
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce());
    expect(api.logout).toHaveBeenCalledOnce();
  });

  it('stays signed in, and says so, if the server could not end the session', async () => {
    const { user, api, onSignedOut } = renderApp(reader);
    api.logout.mockRejectedValueOnce(new ApiError(0, 'network', 'Could not reach the server.'));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Could not reach the server.')).toBeInTheDocument();
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('shows the cached shelf with an offline notice, and books on this device still open', async () => {
    const library = memoryLibrary();
    seededBook(library);
    library.shelf.offline = true;
    const { user } = renderApp(reader, library);
    expect(await screen.findByText(/You are offline/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Lantern/ }));
    await user.click(screen.getByRole('button', { name: 'Read' }));
    expect(await screen.findByRole('navigation', { name: 'Chapters' })).toBeInTheDocument();
  });

  it('explains a failed add to the shared shelf and keeps no local copy', async () => {
    const library = memoryLibrary();
    library.shelf.failNextAdd = new ApiError(0, 'network', 'Could not reach the server.');
    const { user } = renderApp(reader, library);
    await user.upload(screen.getByLabelText('EPUB file'), epubFile('new.epub'));
    expect(await screen.findByText('Could not reach the server.')).toBeInTheDocument();
    expect(library.localBooks.books.size).toBe(0);
  });
});
