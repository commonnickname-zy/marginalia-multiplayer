import { describe, expect, it } from 'vitest';
import type { AnnotationDto, CommentDto } from '../shared/api';
import { leadComment, replyCount, toThreads } from '../src/annotations/threads';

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

describe('thread view model', () => {
  it('maps annotations, marking my comments and edits', () => {
    const [thread] = toThreads(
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
      pseudonym: 'P-ada',
      authorKey: 'ada',
    });
    expect(thread!.comments.map((c) => [c.mine, c.edited, c.deleted, c.version])).toEqual([
      [false, false, false, 1],
      [true, true, false, 3],
      [false, false, true, 2],
    ]);
  });

  it('previews the root, or the first live comment once the root is deleted', () => {
    const [intact] = toThreads([annotation('a', [comment('r', 'x'), comment('s', 'y')])], 'me');
    expect(leadComment(intact!)?.id).toBe('r');
    expect(replyCount(intact!)).toBe(1);

    const [rootGone] = toThreads(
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

    const [allGone] = toThreads(
      [annotation('a', [comment('r', 'x', { deleted: true, body: '' })])],
      'me',
    );
    expect(leadComment(allGone!)?.id).toBe('r');
    expect(replyCount(allGone!)).toBe(0);
  });
});
