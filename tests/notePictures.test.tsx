import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { imagePath } from '../shared/api';
import * as images from '../src/annotations/images';
import type { NoteThread, ThreadComment } from '../src/annotations/threads';
import { summaryOf } from '../src/annotations/threads';
import { NoteComposer, ThreadPanel } from '../src/components/NotePanels';

const file = (type = 'image/png') => new File(['x'], 'image', { type });
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox');
/** False when the form took the paste over from the browser. */
const paste = (files: File[], text = '') =>
  fireEvent.paste(box(), { clipboardData: { files, getData: () => text } });

let made = 0;
beforeEach(() => {
  made = 0;
  // jsdom can neither decode nor draw; e2e/note-pictures.spec.ts covers that part.
  vi.spyOn(images, 'preparePicture').mockImplementation(async (blob) => ({
    id: `p${++made}`,
    width: 4,
    height: 3,
    blob,
  }));
  URL.createObjectURL = vi.fn(() => 'blob:picture');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

const selection = { cfiRange: 'cfi', quote: 'A quote' };

describe('pasting into a new note', () => {
  function compose() {
    const onSave = vi.fn(async () => undefined);
    render(
      <NoteComposer selection={selection} writable onSave={onSave} onClose={() => undefined} />,
    );
    return { onSave, user: userEvent.setup() };
  }

  it('shows the picture, which can be posted without any text', async () => {
    const { onSave, user } = compose();
    const post = screen.getByRole('button', { name: 'Post to group' });
    expect(post).toBeDisabled();
    expect(paste([file()])).toBe(false);
    const picture = await screen.findByRole('img', { name: 'Picture 1' });
    await waitFor(() => expect(picture).toHaveAttribute('src', 'blob:picture'));
    await user.click(post);
    expect(onSave).toHaveBeenCalledExactlyOnceWith(
      '',
      [expect.objectContaining({ id: 'p1' })],
      'group',
    );
  });

  it('lets a picture be taken out again', async () => {
    const { onSave, user } = compose();
    paste([file(), file()]);
    await screen.findByRole('img', { name: 'Picture 2' });
    await user.click(screen.getByRole('button', { name: 'Remove picture 1' }));
    expect(screen.getAllByRole('img')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Save privately' }));
    expect(onSave).toHaveBeenCalledWith('', [expect.objectContaining({ id: 'p2' })], 'private');
  });

  it('leaves text alone, also when a picture of it comes along', () => {
    compose();
    expect(paste([], 'words')).toBe(true);
    expect(paste([file()], 'words')).toBe(true);
    expect(paste([file('text/plain')])).toBe(true);
    expect(images.preparePicture).not.toHaveBeenCalled();
  });

  it('says why a picture was not taken, and keeps the draft', async () => {
    const { user } = compose();
    await user.type(box(), 'My text');
    vi.mocked(images.preparePicture).mockRejectedValueOnce(new Error('GIFs cannot be added yet.'));
    paste([file('image/gif')]);
    expect(await screen.findByRole('alert')).toHaveTextContent('GIFs cannot be added yet.');
    expect(box()).toHaveValue('My text');

    paste([1, 2, 3, 4].map(() => file()));
    await screen.findByRole('img', { name: 'Picture 4' });
    paste([file()]);
    expect(await screen.findByRole('alert')).toHaveTextContent('At most 4 pictures');
    expect(screen.getAllByRole('img')).toHaveLength(4);
  });

  it('keeps text and pictures when saving fails', async () => {
    const { onSave, user } = compose();
    onSave.mockRejectedValueOnce(new Error('Could not reach the server.'));
    paste([file()]);
    await screen.findByRole('img');
    await user.click(screen.getByRole('button', { name: 'Post to group' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.');
    expect(screen.getByRole('img', { name: 'Picture 1' })).toBeInTheDocument();
  });
});

const comment = (extra: Partial<ThreadComment> = {}): ThreadComment => ({
  id: 'c1',
  authorKey: 'me',
  pseudonym: 'Marta',
  color: null,
  body: 'Look',
  images: [
    { id: 'a', width: 40, height: 30 },
    { id: 'b', width: 40, height: 30 },
  ],
  createdAt: '2030-01-01T00:00:00Z',
  edited: false,
  deleted: false,
  version: 1,
  mine: true,
  ...extra,
});

describe('a thread with pictures', () => {
  function open(comments: ThreadComment[], source: NoteThread['source'] = 'shared') {
    const onEdit = vi.fn(async () => undefined);
    const thread: NoteThread = {
      ...{ id: 't', source, cfiRange: 'cfi', quote: 'q', createdAt: '2030-01-01T00:00:00Z' },
      ...{ authorKey: 'me', pseudonym: 'Marta', color: null, comments },
    };
    render(
      <ThreadPanel
        thread={thread}
        writable
        isOwner={false}
        onReply={async () => undefined}
        onEdit={onEdit}
        onDelete={async () => undefined}
        onClose={() => undefined}
      />,
    );
    return { onEdit, user: userEvent.setup() };
  }

  it('shows them, each a link to its full size', () => {
    open([comment()]);
    const [first] = screen.getAllByRole('img', { name: 'Picture from Marta' });
    expect(first).toHaveAttribute('src', imagePath('a'));
    expect(first!.closest('a')).toHaveAttribute('href', imagePath('a'));
  });

  it('shows the pictures of a private note from this device', async () => {
    open([comment({ images: [{ id: 'a', width: 1, height: 1, blob: file() }] })], 'private');
    await waitFor(() => expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:picture'));
  });

  it('lets an edit remove, keep and add pictures', async () => {
    const { onEdit, user } = open([comment()]);
    await user.click(screen.getByRole('button', { name: 'Edit comment by Marta' }));
    await user.click(screen.getByRole('button', { name: 'Remove picture 1' }));
    fireEvent.paste(screen.getByRole('textbox', { name: 'Edit comment' }), {
      clipboardData: { files: [file()], getData: () => '' },
    });
    await screen.findByRole('img', { name: 'Picture 2' });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'Look', [
      expect.objectContaining({ id: 'b' }),
      expect.objectContaining({ id: 'p1' }),
    ]);
  });
});

it('sums up a comment that has only pictures', () => {
  expect(summaryOf(comment())).toBe('Look');
  expect(summaryOf(comment({ body: '' }))).toBe('2 pictures');
  expect(summaryOf(comment({ body: '', images: [{ id: 'a', width: 1, height: 1 }] }))).toBe(
    'Picture',
  );
});
