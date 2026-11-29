import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ReaderError } from '../src/reader/ReaderAdapter';
import { FakeReader, MemoryNoteRepository } from './fakeReader';

vi.mock('../src/books/hash', () => ({ sha256Hex: vi.fn(async () => 'a'.repeat(64)) }));

const epubFile = () => new File(['bytes'], 'book.epub', { type: 'application/epub+zip' });

async function importBook(reader: FakeReader) {
  const user = userEvent.setup();
  const view = render(
    <App createReader={() => reader} noteRepository={new MemoryNoteRepository()} />,
  );
  await user.upload(screen.getByLabelText('EPUB file'), epubFile());
  return { user, unmount: view.unmount };
}

describe('App', () => {
  let reader: FakeReader;
  beforeEach(() => {
    reader = new FakeReader();
  });

  it('renders the reading-room regions and an empty state before import', () => {
    render(<App createReader={() => reader} noteRepository={new MemoryNoteRepository()} />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Shared Marginalia' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Chapters' })).toBeInTheDocument();
    expect(screen.getByRole('main', { name: 'Reading surface' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Margin notes' })).toBeInTheDocument();
    expect(screen.getByText(/never uploaded/)).toBeInTheDocument();
    expect(reader.open).not.toHaveBeenCalled();
  });

  it('shows the file hash, opens the book into the container, and lists chapters', async () => {
    await importBook(reader);

    expect(await screen.findByTestId('file-sha256')).toHaveTextContent('a'.repeat(64));
    expect(await screen.findByRole('button', { name: 'Two' })).toBeInTheDocument();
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
});
