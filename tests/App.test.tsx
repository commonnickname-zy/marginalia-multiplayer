import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import {
  ReaderError,
  type ReaderAdapter,
  type ReaderLocation,
  type ReaderSelection,
  type TocEntry,
} from '../src/reader/ReaderAdapter';

vi.mock('../src/books/hash', () => ({ sha256Hex: vi.fn(async () => 'a'.repeat(64)) }));

class FakeReader implements ReaderAdapter {
  openError: Error | null = null;
  toc: TocEntry[] = [
    { label: 'One', href: 'one.xhtml', depth: 0 },
    { label: 'Two', href: 'two.xhtml', depth: 0 },
  ];
  open = vi.fn<ReaderAdapter['open']>(async () => {
    if (this.openError) throw this.openError;
  });
  close = vi.fn();
  getToc = vi.fn(async () => this.toc);
  getLocation = vi.fn((): ReaderLocation | null => null);
  goToHref = vi.fn<ReaderAdapter['goToHref']>(async () => undefined);
  scrollToCfi = vi.fn<ReaderAdapter['scrollToCfi']>(async () => undefined);
  setPreferences = vi.fn();
  selectionListener: ((s: ReaderSelection | null) => void) | undefined;
  locationListener: ((l: ReaderLocation) => void) | undefined;
  onSelection = (listener: (s: ReaderSelection | null) => void) => {
    this.selectionListener = listener;
    return () => undefined;
  };
  onLocationChange = (listener: (l: ReaderLocation) => void) => {
    this.locationListener = listener;
    return () => undefined;
  };
}

const epubFile = () => new File(['bytes'], 'book.epub', { type: 'application/epub+zip' });

async function importBook(reader: FakeReader) {
  const user = userEvent.setup();
  const view = render(<App createReader={() => reader} />);
  await user.upload(screen.getByLabelText('EPUB file'), epubFile());
  return { user, unmount: view.unmount };
}

describe('App', () => {
  let reader: FakeReader;
  beforeEach(() => {
    reader = new FakeReader();
  });

  it('renders the reading-room regions and an empty state before import', () => {
    render(<App createReader={() => reader} />);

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
