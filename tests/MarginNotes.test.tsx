import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import type { LocalNote } from '../src/domain/types';
import { FakeReader, MemoryNoteRepository, fakeApi, memoryLibrary, readerMe } from './fakeReader';

vi.mock('../src/books/hash', () => ({ sha256Hex: vi.fn(async () => 'a'.repeat(64)) }));

const SHA = 'a'.repeat(64);

function rect(top: number, bottom: number, left: number, right: number): DOMRect {
  return {
    top,
    bottom,
    left,
    right,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    toJSON: () => ({}),
  };
}

/** jsdom has no layout: give the reading surface and the margin layer fixed geometry. */
function stubGeometry() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains('reader-host')) return rect(50, 850, 200, 1000);
    if (this.classList.contains('margin-layer')) return rect(0, 900, 1000, 1320);
    return rect(0, 0, 0, 0);
  });
}

const note = (id: string, cfiRange: string, overrides: Partial<LocalNote> = {}): LocalNote => ({
  id,
  fileSha256: SHA,
  cfiRange,
  quote: `quote of ${id}`,
  pseudonym: 'You',
  body: `Body of ${id}`,
  createdAt: '2024-01-01T00:00:00.000Z',
  replies: [],
  ...overrides,
});

describe('margin notes', () => {
  let reader: FakeReader;
  let repository: MemoryNoteRepository;

  beforeEach(() => {
    stubGeometry();
    reader = new FakeReader();
    repository = new MemoryNoteRepository();
  });
  afterEach(() => vi.restoreAllMocks());

  async function openBook() {
    const user = userEvent.setup();
    render(
      <App
        api={fakeApi()}
        me={readerMe}
        onMeChange={() => undefined}
        onSignedOut={() => undefined}
        createReader={() => reader}
        noteRepository={repository}
        library={memoryLibrary()}
      />,
    );
    await user.upload(
      screen.getByLabelText('EPUB file'),
      new File(['bytes'], 'book.epub', { type: 'application/epub+zip' }),
    );
    await screen.findByRole('button', { name: 'One' });
    return user;
  }

  const previews = () => [...document.querySelectorAll<HTMLElement>('.margin-preview')];
  const tops = () => previews().map((el) => el.style.top);

  it('creates a note from a selection, aligned with the passage, and highlights it', async () => {
    reader.anchorTops.set('cfi-a', 300);
    reader.clearSelection.mockImplementation(() => reader.selectionListener?.(null));
    const user = await openBook();

    act(() => reader.selectionListener?.({ cfiRange: 'cfi-a', quote: 'A quote', prefix: 'p' }));
    const add = await screen.findByRole('button', { name: 'Add note' });
    expect(add).toHaveStyle({ top: '300px' });

    await user.click(add);
    const dialog = screen.getByRole('dialog', { name: 'New note' });
    expect(within(dialog).getByText('A quote')).toBeInTheDocument();
    const textbox = within(dialog).getByRole('textbox', { name: 'Your note' });
    expect(textbox).toHaveFocus();
    await user.type(textbox, 'Lovely line');
    await user.click(within(dialog).getByRole('button', { name: 'Save privately' }));

    const preview = await screen.findByRole('button', { name: /Lovely line/ });
    expect(preview).toHaveStyle({ top: '300px' });
    await waitFor(() => expect(preview).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(reader.clearSelection).toHaveBeenCalled();
    expect(repository.notes).toHaveLength(1);
    expect(repository.notes[0]).toMatchObject({
      fileSha256: SHA,
      cfiRange: 'cfi-a',
      quote: 'A quote',
      prefix: 'p',
      body: 'Lovely line',
      pseudonym: 'Reader One',
    });
    expect(reader.setHighlights).toHaveBeenLastCalledWith([
      { id: repository.notes[0]!.id, cfiRange: 'cfi-a' },
    ]);
  });

  it('offers "Add note" only while text is selected, and shows the quote as plain text', async () => {
    reader.anchorTops.set('cfi-a', 300);
    const user = await openBook();
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();

    const quote = '<img src=x onerror=alert(1)>';
    act(() => reader.selectionListener?.({ cfiRange: 'cfi-a', quote }));
    await user.click(await screen.findByRole('button', { name: 'Add note' }));
    const shown = within(screen.getByRole('dialog', { name: 'New note' })).getByText(quote);
    expect(shown.querySelector('img')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    act(() => reader.selectionListener?.(null));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull());
  });

  it('keeps the draft and reports an error when saving fails', async () => {
    reader.anchorTops.set('cfi-a', 300);
    repository.failNextAdd = true;
    const user = await openBook();

    act(() => reader.selectionListener?.({ cfiRange: 'cfi-a', quote: 'A quote' }));
    await user.click(await screen.findByRole('button', { name: 'Add note' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Keep me');
    await user.click(within(dialog).getByRole('button', { name: 'Save privately' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('disk full');
    expect(within(dialog).getByRole('textbox')).toHaveValue('Keep me');
    expect(previews()).toHaveLength(0);
  });

  it('shows saved notes for this book at their passages and follows layout changes', async () => {
    repository.notes = [
      note('n1', 'cfi-1'),
      { ...note('other', 'cfi-1'), fileSha256: 'b'.repeat(64) },
      note('far', 'cfi-far'),
    ];
    reader.anchorTops.set('cfi-1', 300);
    reader.anchorTops.set('cfi-far', 2000); // scrolled far out of view
    await openBook();

    await screen.findByRole('button', { name: /Body of n1/ });
    expect(tops()).toEqual(['300px']);

    reader.anchorTops.set('cfi-1', 410);
    act(() => reader.layoutListener?.());
    await waitFor(() => expect(tops()).toEqual(['410px']));

    reader.anchorTops.set('cfi-far', 500);
    act(() => reader.layoutListener?.());
    await waitFor(() => expect(tops()).toEqual(['410px', '500px']));
  });

  it('slides previews in and out at the edges: mounted while any part is visible, never moved', async () => {
    repository.notes = [
      note('top', 'cfi-top'),
      note('gone', 'cfi-gone'),
      note('bottom', 'cfi-bottom'),
      note('below', 'cfi-below'),
    ];
    // The surface spans 50..850, all of it for notes (they pass under the arrows); a preview is 68 tall.
    reader.anchorTops.set('cfi-gone', -90); // its preview ends at -22: no visible part
    reader.anchorTops.set('cfi-top', -8); // it ends at 60: 10 px visible
    reader.anchorTops.set('cfi-bottom', 840); // top 10 px visible
    reader.anchorTops.set('cfi-below', 850); // starts at the edge: not visible
    await openBook();

    await waitFor(() => expect(tops()).toEqual(['-8px', '840px']));
    expect(document.querySelector('.margin-clip')).toHaveStyle({
      clipPath: 'inset(50px 0 calc(100% - 850px) 0)',
    });

    reader.anchorTops.set('cfi-top', -7);
    reader.anchorTops.set('cfi-bottom', 838);
    act(() => reader.layoutListener?.());
    await waitFor(() => expect(tops()).toEqual(['-7px', '838px']));

    reader.anchorTops.set('cfi-bottom', 850);
    act(() => reader.layoutListener?.());
    await waitFor(() => expect(tops()).toEqual(['-7px']));
  });

  it('keeps adjacent previews from overlapping', async () => {
    repository.notes = [note('n1', 'cfi-1'), note('n2', 'cfi-2')];
    reader.anchorTops.set('cfi-1', 300);
    reader.anchorTops.set('cfi-2', 310);
    await openBook();

    await waitFor(() => expect(previews()).toHaveLength(2));
    expect(tops()).toEqual(['300px', '376px']);
    expect(previews()[1]).toHaveAttribute('data-displaced', 'true');
  });

  it('collapses a dense paragraph into a stack that opens every note', async () => {
    repository.notes = Array.from({ length: 20 }, (_, i) => {
      const id = `n${String(i).padStart(2, '0')}`;
      reader.anchorTops.set(`cfi-${id}`, 300);
      return note(id, `cfi-${id}`);
    });
    const user = await openBook();

    const stack = await screen.findByRole('button', { name: '11 more notes here' });
    expect(previews()).toHaveLength(9);

    await user.click(stack);
    const dialog = screen.getByRole('dialog', { name: 'Notes in this area' });
    await user.click(within(dialog).getByRole('button', { name: /Body of n19/ }));
    expect(screen.getByRole('dialog', { name: 'Note thread' })).toHaveTextContent('Body of n19');
  });

  it('opens a thread with the keyboard, accepts a reply, and Escape returns focus', async () => {
    repository.notes = [note('n1', 'cfi-1')];
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook();

    const preview = await screen.findByRole('button', { name: /Body of n1/ });
    preview.focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Note thread' });
    expect(preview).toHaveAttribute('aria-expanded', 'true');
    expect(dialog).toHaveTextContent('quote of n1');

    await user.type(within(dialog).getByRole('textbox', { name: 'Reply' }), 'I agree');
    await user.click(within(dialog).getByRole('button', { name: 'Post reply' }));
    expect(await within(dialog).findByText('I agree')).toBeInTheDocument();
    expect(repository.notes[0]!.replies).toHaveLength(1);
    expect(preview).toHaveTextContent('1 reply');
    // The preview keeps its position and size while the thread is open.
    expect(preview).toHaveStyle({ top: '300px', height: '68px' });

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(preview).toHaveFocus();
  });

  it('closes the thread on a click outside and via the close button', async () => {
    repository.notes = [note('n1', 'cfi-1')];
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook();

    await user.click(await screen.findByRole('button', { name: /Body of n1/ }));
    fireEvent.pointerDown(document.querySelector('.floating-backdrop')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Body of n1/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders note text as plain text', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    repository.notes = [
      note('n1', 'cfi-1', { body: hostile, quote: hostile, pseudonym: '<b>mallory</b>' }),
    ];
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook();

    await user.click(await screen.findByRole('button', { name: /onerror/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent(hostile);
    expect(document.querySelector('img, b')).toBeNull();
  });

  it('reports notes whose passage cannot be found, without throwing', async () => {
    repository.notes = [note('n1', 'cfi-bogus'), note('n2', 'cfi-2')];
    reader.unresolvedCfis.add('cfi-bogus');
    reader.anchorTops.set('cfi-2', 300);
    await openBook();

    expect(await screen.findByText(/1 note could not be placed/)).toHaveAttribute('role', 'status');
    expect(previews()).toHaveLength(1);
  });

  it('does not report notes in chapters that are simply not rendered', async () => {
    repository.notes = [note('n1', 'cfi-elsewhere')];
    await openBook();

    await waitFor(() => expect(reader.measureAnchors).toHaveBeenCalled());
    expect(screen.queryByText(/could not be placed/)).not.toBeInTheDocument();
    expect(previews()).toHaveLength(0);
  });
});
