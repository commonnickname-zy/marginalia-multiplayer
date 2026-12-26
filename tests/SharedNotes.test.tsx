import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultColor } from '../src/annotations/authorColors';
import { App } from '../src/app/App';
import type { LocalNote } from '../src/domain/types';
import type { MeResponse } from '../shared/api';
import { fakeSharedServer } from './fakeServer';
import { FakeReader, MemoryNoteRepository, memoryLibrary, ownerMe, readerMe } from './fakeReader';

vi.mock('../src/books/hash', () => ({ sha256Hex: vi.fn(async () => 'a'.repeat(64)) }));

const SHA = 'a'.repeat(64);
const ADA = { id: 'ada-id', pseudonym: 'Ada' };

const rect = (top: number, bottom: number, left: number, right: number): DOMRect => ({
  top,
  bottom,
  left,
  right,
  x: left,
  y: top,
  width: right - left,
  height: bottom - top,
  toJSON: () => ({}),
});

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

const privateNote = (id: string, cfiRange: string, overrides: Partial<LocalNote> = {}) => ({
  id,
  fileSha256: SHA,
  cfiRange,
  quote: `quote of ${id}`,
  pseudonym: 'You',
  body: `Private ${id}`,
  createdAt: '2024-01-01T00:00:00.000Z',
  replies: [],
  ...overrides,
});

describe('shared notes in the reader', () => {
  let reader: FakeReader;
  let repository: MemoryNoteRepository;

  beforeEach(() => {
    stubGeometry();
    reader = new FakeReader();
    repository = new MemoryNoteRepository();
    reader.clearSelection.mockImplementation(() => reader.selectionListener?.(null));
  });
  afterEach(() => vi.restoreAllMocks());

  async function openBook(shared: ReturnType<typeof fakeSharedServer>, me: MeResponse = readerMe) {
    const user = userEvent.setup();
    render(
      <App
        api={shared.api}
        me={me}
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
  const focusWindow = () => act(() => void window.dispatchEvent(new Event('focus')));

  it("shows other members' threads at their passages with their own colour", async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Ada thinks so' });
    reader.anchorTops.set('cfi-1', 300);
    await openBook(shared);

    const preview = await screen.findByRole('button', { name: /Ada thinks so/ });
    expect(preview).toHaveStyle({ top: '300px' });
    expect(preview).toHaveAttribute('data-source', 'shared');
    expect(preview.style.getPropertyValue('--author')).toBe(defaultColor('ada-id'));
    expect(shared.api.listAnnotations).toHaveBeenCalledWith(expect.any(String));
    // The count is on the shelf; here there is nothing to report.
    expect(screen.queryByText(/shared notes? in this book/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Shared notes' })).toBeNull();
    expect(reader.setHighlights).toHaveBeenLastCalledWith([{ id: 't1', cfiRange: 'cfi-1' }]);
  });

  it('renders shared pseudonyms, quotes and comments as plain text', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const shared = fakeSharedServer(readerMe);
    shared.seed({
      id: 't1',
      cfiRange: 'cfi-1',
      author: { id: 'm', pseudonym: '<b>mallory</b>' },
      body: hostile,
      quote: hostile,
    });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    await user.click(await screen.findByRole('button', { name: /onerror/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent(hostile);
    expect(screen.getByRole('dialog')).toHaveTextContent('<b>mallory</b>');
    expect(document.querySelector('img, b')).toBeNull();
  });

  it('posts a note to the group, not to this device', async () => {
    const shared = fakeSharedServer(readerMe);
    reader.anchorTops.set('cfi-a', 300);
    const user = await openBook(shared);

    act(() => reader.selectionListener?.({ cfiRange: 'cfi-a', quote: 'A quote', prefix: 'p' }));
    await user.click(await screen.findByRole('button', { name: 'Add note' }));
    const dialog = screen.getByRole('dialog', { name: 'New note' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Your note' }), '  For everyone  ');
    await user.click(within(dialog).getByRole('button', { name: 'Post to group' }));

    const preview = await screen.findByRole('button', { name: /For everyone/ });
    expect(preview).toHaveAttribute('data-source', 'shared');
    expect(preview).toHaveStyle({ top: '300px' });
    expect(repository.notes).toHaveLength(0);
    expect(shared.api.createAnnotation).toHaveBeenCalledOnce();
    expect(shared.server.annotations[0]).toMatchObject({
      cfiRange: 'cfi-a',
      quote: 'A quote',
      prefix: 'p',
      authorId: readerMe.member.id,
    });
    expect(shared.server.annotations[0]!.comments[0]!.body).toBe('For everyone');
    expect(reader.setHighlights).toHaveBeenLastCalledWith([
      { id: shared.server.annotations[0]!.id, cfiRange: 'cfi-a' },
    ]);
  });

  it('keeps the draft when posting fails and the group is unreachable', async () => {
    const shared = fakeSharedServer(readerMe);
    reader.anchorTops.set('cfi-a', 300);
    const user = await openBook(shared);

    act(() => reader.selectionListener?.({ cfiRange: 'cfi-a', quote: 'A quote' }));
    await user.click(await screen.findByRole('button', { name: 'Add note' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Do not lose me');
    shared.server.offline = true;
    await user.click(within(dialog).getByRole('button', { name: 'Post to group' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Could not reach the server',
    );
    expect(within(dialog).getByRole('textbox')).toHaveValue('Do not lose me');
    // The same draft can still be kept privately.
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Post to group' })).toBeDisabled(),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save privately' }));
    await screen.findByRole('button', { name: /Do not lose me/ });
    expect(repository.notes).toHaveLength(1);
  });

  it('replies to a thread started by someone else', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Ada thinks so' });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    const preview = await screen.findByRole('button', { name: /Ada thinks so/ });
    await user.click(preview);
    const dialog = screen.getByRole('dialog', { name: 'Note thread' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Reply' }), 'Agreed');
    await user.click(within(dialog).getByRole('button', { name: 'Post reply' }));

    expect(await within(dialog).findByText('Agreed')).toBeInTheDocument();
    expect(within(dialog).getByText('Ada thinks so')).toBeInTheDocument();
    expect(preview).toHaveTextContent('1 reply');
    expect(shared.server.annotations[0]!.comments.map((c) => c.body)).toEqual([
      'Ada thinks so',
      'Agreed',
    ]);
  });

  it('lets a member edit their own comment, and marks it edited', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: shared.self, body: 'First draft' });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    await user.click(await screen.findByRole('button', { name: /First draft/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Edit comment by Reader One' }));
    const box = within(dialog).getByRole('textbox', { name: 'Edit comment' });
    await user.clear(box);
    await user.type(box, 'Second thoughts');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(await within(dialog).findByText('Second thoughts')).toBeInTheDocument();
    expect(within(dialog).getByText('(edited)')).toBeInTheDocument();
    expect(shared.api.editComment).toHaveBeenCalledWith('t1-root', {
      body: 'Second thoughts',
      version: 1,
      images: [],
    });
    expect(shared.server.annotations[0]!.comments[0]).toMatchObject({
      body: 'Second thoughts',
      version: 2,
    });
  });

  it('offers edit and delete only where the server would allow them', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Ada thinks so' });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    await user.click(await screen.findByRole('button', { name: /Ada thinks so/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: /^(Edit|Delete|Remove)/ })).toBeNull();
  });

  it("lets the owner remove another member's comment, but not edit it", async () => {
    const shared = fakeSharedServer(ownerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Ada thinks so' });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared, ownerMe);

    await user.click(await screen.findByRole('button', { name: /Ada thinks so/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: /^Edit/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Remove comment by Ada' }));
    expect(within(dialog).getByRole('group', { name: 'Confirm deletion' })).toHaveTextContent(
      'the whole note goes too',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Remove comment' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(shared.server.annotations).toHaveLength(0);
    await waitFor(() => expect(previews()).toHaveLength(0));
  });

  it('leaves a tombstone when a comment with replies is deleted', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({
      id: 't1',
      cfiRange: 'cfi-1',
      author: shared.self,
      body: 'My opening',
      replies: [{ id: 'r1', author: ADA, body: 'Ada replies' }],
    });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    const preview = await screen.findByRole('button', { name: /My opening/ });
    await user.click(preview);
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete comment by Reader One' }));
    await user.click(within(dialog).getByRole('button', { name: 'Delete comment' }));

    expect(await within(dialog).findByText('This comment was deleted.')).toBeInTheDocument();
    expect(within(dialog).queryByText('My opening')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Ada replies')).toBeInTheDocument();
    // The preview now speaks for the first live comment.
    await waitFor(() => expect(preview).toHaveTextContent('Ada replies'));
  });

  it('goes read-only when the server cannot be reached, and recovers on refresh', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Ada thinks so' });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    await user.click(await screen.findByRole('button', { name: /Ada thinks so/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Reply' })).toBeInTheDocument();

    shared.server.offline = true;
    focusWindow();
    expect(await screen.findByText(/^Offline\. The shared notes already loaded/)).toBeVisible();
    expect(
      within(dialog).getByText('You are offline. Replies, edits and deletions need a connection.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: 'Reply' })).toBeNull();
    expect(previews()).toHaveLength(1);

    shared.server.offline = false;
    await user.click(screen.getByRole('button', { name: 'Refresh notes' }));
    await waitFor(() => expect(screen.queryByText(/^Offline\./)).toBeNull());
    expect(await within(dialog).findByRole('textbox', { name: 'Reply' })).toBeInTheDocument();
  });

  it('refuses to post to the group while offline but still saves privately', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.server.offline = true;
    reader.anchorTops.set('cfi-a', 300);
    const user = await openBook(shared);
    await screen.findByText(/^Offline\./);

    act(() => reader.selectionListener?.({ cfiRange: 'cfi-a', quote: 'A quote' }));
    await user.click(await screen.findByRole('button', { name: 'Add note' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(/You are offline, so you can only save privately/),
    ).toBeVisible();
    await user.type(within(dialog).getByRole('textbox'), 'Offline thought');
    expect(within(dialog).getByRole('button', { name: 'Post to group' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Save privately' }));

    expect(await screen.findByRole('button', { name: /Offline thought/ })).toHaveAttribute(
      'data-source',
      'private',
    );
    expect(repository.notes).toHaveLength(1);
    expect(shared.api.createAnnotation).not.toHaveBeenCalled();
  });

  it("picks up other members' new notes when the window regains focus", async () => {
    const shared = fakeSharedServer(readerMe);
    reader.anchorTops.set('cfi-1', 300);
    await openBook(shared);
    await waitFor(() => expect(screen.queryByText('Loading shared notes…')).toBeNull());

    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Fresh from Ada' });
    focusWindow();
    expect(await screen.findByRole('button', { name: /Fresh from Ada/ })).toBeInTheDocument();
  });

  it('closes a thread that disappears while it is open', async () => {
    const shared = fakeSharedServer(readerMe);
    shared.seed({ id: 't1', cfiRange: 'cfi-1', author: ADA, body: 'Ada thinks so' });
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    await user.click(await screen.findByRole('button', { name: /Ada thinks so/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    shared.server.annotations = [];
    await user.click(screen.getByRole('button', { name: 'Refresh notes' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(previews()).toHaveLength(0);
  });

  it('publishes private notes, with their replies, after confirmation', async () => {
    const shared = fakeSharedServer(readerMe);
    repository.notes = [
      privateNote('n1', 'cfi-1', {
        replies: [
          {
            id: 'r1',
            pseudonym: 'You',
            body: 'My own reply',
            createdAt: '2024-01-01T00:00:01.000Z',
          },
        ],
      }),
    ];
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);

    const preview = await screen.findByRole('button', { name: /Private n1/ });
    expect(preview).toHaveAttribute('data-source', 'private');
    await user.click(screen.getByRole('button', { name: 'Publish 1 private note…' }));
    expect(shared.api.createAnnotation).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Confirm publishing' })).toHaveTextContent(
      'become visible to everyone in this library',
    );
    await user.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByText('Published 1 of 1 private note.')).toBeInTheDocument();
    expect(repository.notes).toHaveLength(0);
    expect(shared.server.annotations).toHaveLength(1);
    expect(shared.server.annotations[0]!.id).toBe('n1');
    expect(shared.server.annotations[0]!.comments.map((c) => c.body)).toEqual([
      'Private n1',
      'My own reply',
    ]);
    await waitFor(() =>
      expect(previews().map((p) => p.getAttribute('data-source'))).toEqual(['shared']),
    );
    expect(previews()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Publish/ })).not.toBeInTheDocument();
  });

  it('keeps private notes if publishing is cancelled or the server is unreachable', async () => {
    const shared = fakeSharedServer(readerMe);
    repository.notes = [privateNote('n1', 'cfi-1')];
    reader.anchorTops.set('cfi-1', 300);
    const user = await openBook(shared);
    await screen.findByRole('button', { name: /Private n1/ });

    await user.click(screen.getByRole('button', { name: 'Publish 1 private note…' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(shared.api.createAnnotation).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Publish 1 private note…' }));
    shared.server.offline = true;
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(
      await screen.findByText(/Published 0 of 1 private note\. The connection was lost/),
    ).toBeVisible();
    expect(repository.notes).toHaveLength(1);
  });
});
