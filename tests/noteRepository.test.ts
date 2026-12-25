// @vitest-environment node
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IndexedDbNoteRepository } from '../src/annotations/noteRepository';
import type { LocalNote } from '../src/domain/types';

let counter = 0;
const freshRepository = () => new IndexedDbNoteRepository(`test-db-${++counter}`);

const note = (id: string, fileSha256: string, createdAt: string): LocalNote => ({
  id,
  fileSha256,
  cfiRange: 'epubcfi(/6/2!/4/2,/1:0,/1:5)',
  quote: 'quote',
  pseudonym: 'You',
  body: `body ${id}`,
  createdAt,
  replies: [],
});

describe('IndexedDbNoteRepository', () => {
  it('lists only the notes for the given file hash, oldest first', async () => {
    const repo = freshRepository();
    await repo.add(note('b', 'hash-1', '2024-01-02T00:00:00.000Z'));
    await repo.add(note('a', 'hash-1', '2024-01-01T00:00:00.000Z'));
    await repo.add(note('c', 'hash-2', '2024-01-01T00:00:00.000Z'));

    expect((await repo.listForBook('hash-1')).map((n) => n.id)).toEqual(['a', 'b']);
    expect((await repo.listForBook('hash-2')).map((n) => n.id)).toEqual(['c']);
    expect(await repo.listForBook('unknown')).toEqual([]);
  });

  it('persists notes across repository instances (a reload)', async () => {
    const name = `reload-${++counter}`;
    await new IndexedDbNoteRepository(name).add(note('a', 'hash-1', '2024-01-01T00:00:00.000Z'));
    const reopened = await new IndexedDbNoteRepository(name).listForBook('hash-1');
    expect(reopened).toMatchObject([{ id: 'a', body: 'body a', cfiRange: expect.any(String) }]);
  });

  it('appends replies in order and returns the updated note', async () => {
    const repo = freshRepository();
    await repo.add(note('a', 'hash-1', '2024-01-01T00:00:00.000Z'));
    const reply = (id: string) => ({
      id,
      pseudonym: 'You',
      body: id,
      createdAt: '2024-01-03T00:00:00.000Z',
    });

    await repo.addReply('a', reply('r1'));
    const updated = await repo.addReply('a', reply('r2'));

    expect(updated.replies.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect((await repo.listForBook('hash-1'))[0]!.replies).toHaveLength(2);
  });

  it('rejects replies to a missing note and duplicate ids', async () => {
    const repo = freshRepository();
    await expect(
      repo.addReply('nope', { id: 'r', pseudonym: 'You', body: 'x', createdAt: 'now' }),
    ).rejects.toThrow(/no longer exists/);

    await repo.add(note('a', 'hash-1', '2024-01-01T00:00:00.000Z'));
    await expect(repo.add(note('a', 'hash-1', '2024-01-01T00:00:00.000Z'))).rejects.toThrow();
  });

  it('removes a note with its replies, and removing a missing note is harmless', async () => {
    const repo = freshRepository();
    await repo.add(note('a', 'hash-1', '2024-01-01T00:00:00.000Z'));
    await repo.add(note('b', 'hash-1', '2024-01-02T00:00:00.000Z'));
    await repo.addReply('a', { id: 'r', pseudonym: 'You', body: 'x', createdAt: 'now' });

    await repo.remove('a');
    await repo.remove('a');
    await repo.remove('never-existed');

    expect((await repo.listForBook('hash-1')).map((n) => n.id)).toEqual(['b']);
    expect(await repo.countsByBook()).toEqual({ 'hash-1': 1 });
  });
});
