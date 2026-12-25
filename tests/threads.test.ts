import { describe, expect, it } from 'vitest';
import type { AnnotationDto, CommentDto } from '../shared/api';
import {
  AUTHOR_COLOR_COUNT,
  authorColor,
  leadComment,
  mergeThreads,
  privateToThreads,
  replyCount,
  sharedToThreads,
} from '../src/annotations/threads';
import type { LocalNote } from '../src/domain/types';

const AT = '2030-01-01T00:00:00.000Z';

const comment = (
  id: string,
  authorId: string,
  overrides: Partial<CommentDto> = {},
): CommentDto => ({
  id,
  authorId,
  pseudonym: `P-${authorId}`,
  body: `body ${id}`,
  createdAt: AT,
  updatedAt: AT,
  version: 1,
  deleted: false,
  ...overrides,
});

const annotation = (id: string, comments: CommentDto[], createdAt = AT): AnnotationDto => ({
  id,
  bookId: 'book',
  authorId: comments[0]!.authorId,
  cfiRange: `cfi-${id}`,
  quote: `quote ${id}`,
  createdAt,
  comments,
});

const local = (id: string, createdAt = AT): LocalNote => ({
  id,
  fileSha256: 'h',
  cfiRange: `cfi-${id}`,
  quote: `quote ${id}`,
  pseudonym: 'Me',
  body: `private ${id}`,
  createdAt,
  replies: [{ id: `${id}-r`, pseudonym: 'Me', body: 'a reply', createdAt }],
});

describe('thread view model', () => {
  it('maps shared annotations, marking my comments and edits', () => {
    const [thread] = sharedToThreads(
      [
        annotation('a', [
          comment('c1', 'ada'),
          comment('c2', 'me', { version: 3 }),
          comment('c3', 'ben', { deleted: true, version: 2, body: '' }),
        ]),
      ],
      'me',
    );
    expect(thread).toMatchObject({
      id: 'a',
      source: 'shared',
      pseudonym: 'P-ada',
      authorKey: 'ada',
    });
    expect(thread!.comments.map((c) => [c.mine, c.edited, c.deleted, c.version])).toEqual([
      [false, false, false, 1],
      [true, true, false, 3],
      [false, false, true, 2],
    ]);
  });

  it('maps private notes as my own, unversioned and uneditable', () => {
    const [thread] = privateToThreads([local('n')], 'me');
    expect(thread).toMatchObject({ id: 'n', source: 'private', authorKey: 'me' });
    expect(thread!.comments.map((c) => [c.id, c.mine, c.version])).toEqual([
      ['n', true, null],
      ['n-r', true, null],
    ]);
  });

  it('shows a published note once even if its local copy lingers, oldest first', () => {
    const shared = sharedToThreads(
      [annotation('b', [comment('c', 'me')], '2030-01-03T00:00:00.000Z')],
      'me',
    );
    const priv = privateToThreads(
      [local('b'), local('a', '2030-01-02T00:00:00.000Z'), local('z', '2030-01-01T00:00:00.000Z')],
      'me',
    );
    expect(mergeThreads(shared, priv).map((t) => [t.id, t.source])).toEqual([
      ['z', 'private'],
      ['a', 'private'],
      ['b', 'shared'],
    ]);
  });

  it('previews the root, or the first live comment once the root is deleted', () => {
    const [intact] = sharedToThreads(
      [annotation('a', [comment('r', 'x'), comment('s', 'y')])],
      'me',
    );
    expect(leadComment(intact!)?.id).toBe('r');
    expect(replyCount(intact!)).toBe(1);

    const [rootGone] = sharedToThreads(
      [
        annotation('a', [
          comment('r', 'x', { deleted: true, body: '' }),
          comment('s', 'y'),
          comment('t', 'z'),
        ]),
      ],
      'me',
    );
    expect(leadComment(rootGone!)?.id).toBe('s');
    expect(replyCount(rootGone!)).toBe(1);

    const [allGone] = sharedToThreads(
      [annotation('a', [comment('r', 'x', { deleted: true, body: '' })])],
      'me',
    );
    expect(leadComment(allGone!)?.id).toBe('r');
    expect(replyCount(allGone!)).toBe(0);
  });

  it('gives a writer the same colour every time, within the palette', () => {
    const ids = ['ada', 'ben', 'cy', 'dee', '5f1c1d3a-aaaa-4bbb-8ccc-123456789abc'];
    for (const id of ids) {
      const color = authorColor(id);
      expect(color).toBe(authorColor(id));
      expect(color).toBeGreaterThanOrEqual(0);
      expect(color).toBeLessThan(AUTHOR_COLOR_COUNT);
    }
    const used = new Set(Array.from({ length: 200 }, (_, i) => authorColor(`member-${i}`)));
    expect(used.size).toBe(AUTHOR_COLOR_COUNT);
  });
});
