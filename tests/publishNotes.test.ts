import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import type { LocalNote } from '../src/domain/types';
import { publishNotes } from '../src/annotations/publishNotes';
import { fakeApi } from './fakeReader';

const note = (id: string, overrides: Partial<LocalNote> = {}): LocalNote => ({
  id,
  fileSha256: 'h',
  cfiRange: `epubcfi(/6/${id})`,
  quote: `quote ${id}`,
  prefix: 'before',
  suffix: 'after',
  pseudonym: 'Me',
  body: `body ${id}`,
  createdAt: '2030-01-01T00:00:00.000Z',
  replies: [],
  ...overrides,
});

const created = { annotation: {} as never, created: true };

function setup() {
  const api = fakeApi();
  api.createAnnotation.mockResolvedValue(created);
  api.addComment.mockResolvedValue({ comment: {} as never, created: true });
  const removed: string[] = [];
  const remove = vi.fn(async (id: string) => {
    removed.push(id);
  });
  return { api, remove, removed };
}

describe('publishNotes', () => {
  it('sends the pictures of a note and of its replies along with them', async () => {
    const { api, remove } = setup();
    const image = (id: string, text: string) => ({
      id,
      width: 4,
      height: 3,
      blob: new Blob([text], { type: 'image/png' }),
    });
    const reply = { id: 'r1', pseudonym: 'Me', body: '', createdAt: '2030-01-01T00:00:00.000Z' };
    const withPictures = note('n1', {
      images: [image('i1', 'one'), image('i2', 'two')],
      replies: [{ ...reply, images: [image('i3', 'three')] }],
    });
    await publishNotes(api, 'book-1', [withPictures], remove);
    const upload = (id: string, text: string) => ({ id, type: 'image/png', data: btoa(text) });
    expect(api.createAnnotation.mock.calls[0]![1].images).toEqual([
      upload('i1', 'one'),
      upload('i2', 'two'),
    ]);
    expect(api.addComment).toHaveBeenCalledWith('n1', {
      id: 'r1',
      body: '',
      images: [upload('i3', 'three')],
    });
  });

  it('sends each note and its replies under their local ids, then removes the local copy', async () => {
    const { api, remove, removed } = setup();
    const withReplies = note('n1', {
      replies: [
        { id: 'r1', pseudonym: 'Me', body: 'first', createdAt: '2030-01-01T00:00:00.000Z' },
        { id: 'r2', pseudonym: 'Me', body: 'second', createdAt: '2030-01-01T00:00:01.000Z' },
      ],
    });
    const outcome = await publishNotes(api, 'book-1', [withReplies, note('n2')], remove);

    expect(outcome).toEqual({ published: 2, total: 2, stoppedOffline: false, failure: null });
    expect(api.createAnnotation).toHaveBeenNthCalledWith(1, 'book-1', {
      id: 'n1',
      commentId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      cfiRange: 'epubcfi(/6/n1)',
      quote: 'quote n1',
      prefix: 'before',
      suffix: 'after',
      body: 'body n1',
    });
    expect(api.addComment.mock.calls).toEqual([
      ['n1', { id: 'r1', body: 'first' }],
      ['n1', { id: 'r2', body: 'second' }],
    ]);
    expect(removed).toEqual(['n1', 'n2']);
  });

  it('shortens a quote that is over the limit instead of failing', async () => {
    const { api, remove } = setup();
    await publishNotes(api, 'b', [note('n1', { quote: 'q'.repeat(2500) })], remove);
    expect(api.createAnnotation.mock.calls[0]![1].quote).toHaveLength(2000);
  });

  it('keeps going past a note the server refuses, and reports why', async () => {
    const { api, remove, removed } = setup();
    api.createAnnotation.mockImplementation(async (_book, request) => {
      if (request.id === 'bad')
        throw new ApiError(400, 'invalid_request', 'The note is not valid.');
      return created;
    });
    const outcome = await publishNotes(api, 'b', [note('bad'), note('good')], remove);
    expect(outcome).toEqual({
      published: 1,
      total: 2,
      stoppedOffline: false,
      failure: 'The note is not valid.',
    });
    expect(removed).toEqual(['good']);
  });

  it('stops when the connection is lost and keeps every unsent note', async () => {
    const { api, remove, removed } = setup();
    api.createAnnotation.mockImplementation(async (_book, request) => {
      if (request.id === 'n2') throw new ApiError(0, 'network', 'Could not reach the server.');
      return created;
    });
    const outcome = await publishNotes(api, 'b', [note('n1'), note('n2'), note('n3')], remove);
    expect(outcome).toMatchObject({ published: 1, total: 3, stoppedOffline: true });
    expect(removed).toEqual(['n1']);
    expect(api.createAnnotation).toHaveBeenCalledTimes(2);
  });

  it('stops at a rate limit, explains it, and keeps every unsent note', async () => {
    const { api, remove, removed } = setup();
    api.createAnnotation.mockImplementation(async (_book, request) => {
      if (request.id === 'n2') {
        throw new ApiError(429, 'rate_limited', 'Too many requests. Try again in 20 seconds.');
      }
      return created;
    });
    const outcome = await publishNotes(api, 'b', [note('n1'), note('n2'), note('n3')], remove);
    expect(outcome).toEqual({
      published: 1,
      total: 3,
      stoppedOffline: false,
      failure: 'Too many requests. Try again in 20 seconds.',
    });
    expect(removed).toEqual(['n1']);
    expect(api.createAnnotation).toHaveBeenCalledTimes(2); // n3 was never attempted
  });

  it('keeps the local copy when a reply fails, so a retry resumes without duplicating', async () => {
    const { api, remove, removed } = setup();
    api.addComment.mockRejectedValueOnce(new ApiError(0, 'network', 'Could not reach the server.'));
    const withReply = note('n1', {
      replies: [{ id: 'r1', pseudonym: 'Me', body: 'x', createdAt: '2030-01-01T00:00:00.000Z' }],
    });
    const first = await publishNotes(api, 'b', [withReply], remove);
    expect(first).toMatchObject({ published: 0, stoppedOffline: true });
    expect(removed).toEqual([]);

    const retry = await publishNotes(api, 'b', [withReply], remove);
    expect(retry).toMatchObject({ published: 1, failure: null });
    // The same ids are used both times, which is what makes the server treat it as a retry.
    expect(api.createAnnotation.mock.calls.map(([, r]) => r.id)).toEqual(['n1', 'n1']);
    expect(api.addComment.mock.calls.map(([, r]) => r.id)).toEqual(['r1', 'r1']);
  });
});
