// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AnnotationDto,
  AnnotationsResponse,
  BookDto,
  CommentDto,
  CommentResponse,
  CreateAnnotationResponse,
  DeleteCommentResponse,
} from '../../shared/api';
import { NOTE_BODY_BYTES } from '../../worker/http';
import { call, createWorld, invite, join, seedLibrary, sha, type World } from './helpers';

let world: World;
let owner: string;
let ada: string;
let ben: string;
let outsider: string;
let bookId: string;
let outsiderBookId: string;

const CFI = 'epubcfi(/6/8!/4/2/4,/1:0,/1:12)';
const uuid = () => crypto.randomUUID();
const tick = () => {
  world.now.value = new Date(world.now.value.getTime() + 1000);
};

beforeAll(async () => {
  world = await createWorld();
  const { ownerToken } = await seedLibrary(world);
  owner = await join(world, ownerToken, 'Hostess');
  ada = await join(world, await invite(world, owner), 'Ada');
  ben = await join(world, await invite(world, owner), 'Ben');
  const other = await seedLibrary(world, 'Elsewhere');
  outsider = await join(world, other.ownerToken, 'Stranger');
  bookId = await addBook(owner, 'a1');
  outsiderBookId = await addBook(outsider, 'a1');
}, 30_000);

afterAll(async () => {
  await world.dispose();
});

async function addBook(cookie: string, seed: string): Promise<string> {
  const response = await call(world, 'POST', '/api/books', {
    cookie,
    body: { title: `Book ${seed}`, fileSha256: sha(seed) },
  });
  return ((await response.json()) as { book: BookDto }).book.id;
}

interface NewNote {
  id?: string;
  commentId?: string;
  body?: string;
  quote?: string;
  cfiRange?: string;
  prefix?: string;
  suffix?: string;
}

const noteRequest = (note: NewNote = {}) => ({
  id: note.id ?? uuid(),
  commentId: note.commentId ?? uuid(),
  cfiRange: note.cfiRange ?? CFI,
  quote: note.quote ?? 'Call me Ishmael.',
  body: note.body ?? 'A famous opening.',
  ...(note.prefix ? { prefix: note.prefix } : {}),
  ...(note.suffix ? { suffix: note.suffix } : {}),
});

async function post(cookie: string, book: string, note: NewNote = {}) {
  tick();
  const body = noteRequest(note);
  const response = await call(world, 'POST', `/api/books/${book}/annotations`, { cookie, body });
  return { response, body };
}

async function create(cookie: string, note: NewNote = {}): Promise<AnnotationDto> {
  const { response } = await post(cookie, bookId, note);
  expect(response.status).toBe(201);
  return ((await response.json()) as CreateAnnotationResponse).annotation;
}

async function reply(cookie: string, annotationId: string, text = 'Indeed.', id = uuid()) {
  tick();
  const response = await call(world, 'POST', `/api/annotations/${annotationId}/comments`, {
    cookie,
    body: { id, body: text },
  });
  return { response, id };
}

async function list(cookie: string, book = bookId): Promise<AnnotationDto[]> {
  const response = await call(world, 'GET', `/api/books/${book}/annotations`, { cookie });
  expect(response.status).toBe(200);
  return ((await response.json()) as AnnotationsResponse).annotations;
}

const noteCountOf = async (cookie: string, book = bookId): Promise<number> => {
  const response = await call(world, 'GET', '/api/books', { cookie });
  const { books } = (await response.json()) as { books: BookDto[] };
  return books.find((b) => b.id === book)!.noteCount;
};

describe('annotations: access', () => {
  it('denies every annotation route without a session, revealing nothing', async () => {
    const id = uuid();
    const attempts: Array<['GET' | 'POST' | 'PATCH' | 'DELETE', string, unknown?]> = [
      ['GET', `/api/books/${bookId}/annotations`],
      ['POST', `/api/books/${bookId}/annotations`, noteRequest()],
      ['POST', `/api/annotations/${id}/comments`, { id: uuid(), body: 'x' }],
      ['PATCH', `/api/comments/${id}`, { body: 'x', version: 1 }],
      ['DELETE', `/api/comments/${id}`],
    ];
    for (const [method, path, body] of attempts) {
      const response = await call(world, method, path, body === undefined ? {} : { body });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('answers 405 for an unsupported method on a known path', async () => {
    const response = await call(world, 'POST', `/api/comments/${uuid()}`, {
      cookie: ada,
      body: {},
    });
    expect(response.status).toBe(405);
  });

  it('refuses mutations without a matching Origin', async () => {
    const response = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      body: noteRequest(),
      origin: 'https://evil.example',
    });
    expect(response.status).toBe(403);
    const del = await call(world, 'DELETE', `/api/comments/${uuid()}`, {
      cookie: ada,
      origin: 'https://evil.example',
    });
    expect(del.status).toBe(403);
  });

  it('refuses a body that is not JSON or is far too large', async () => {
    const text = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      rawBody: JSON.stringify(noteRequest()),
      contentType: 'text/plain',
    });
    expect(text.status).toBe(415);
    const big = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      rawBody: JSON.stringify({ ...noteRequest(), body: 'x'.repeat(NOTE_BODY_BYTES) }),
    });
    expect(big.status).toBe(413);
  });
});

describe('annotations: threads', () => {
  it('saves a note with its root comment and shows it to every member, root first', async () => {
    const note = await create(ada, {
      quote: 'Call me Ishmael.',
      body: 'Line one\nLine two',
      prefix: 'Chapter 1. ',
      suffix: ' Some years ago',
    });
    expect(note).toMatchObject({
      bookId,
      cfiRange: CFI,
      quote: 'Call me Ishmael.',
      prefix: 'Chapter 1.',
      suffix: 'Some years ago',
    });
    expect(note.comments).toHaveLength(1);
    expect(note.comments[0]).toMatchObject({
      pseudonym: 'Ada',
      body: 'Line one\nLine two',
      version: 1,
      deleted: false,
    });

    await reply(ben, note.id, 'First reply');
    await reply(owner, note.id, 'Second reply');
    const seen = (await list(owner)).find((a) => a.id === note.id)!;
    expect(seen.comments.map((c) => c.body)).toEqual([
      'Line one\nLine two',
      'First reply',
      'Second reply',
    ]);
    expect(seen.comments.map((c) => c.pseudonym)).toEqual(['Ada', 'Ben', 'Hostess']);
    expect(seen.authorId).toBe(seen.comments[0]!.authorId);
  });

  it('takes the author from the session, never from the request', async () => {
    const { response } = await post(ada, bookId, {});
    expect(response.status).toBe(201);
    const forged = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ben,
      body: { ...noteRequest(), authorId: 'someone-else', createdBy: 'someone-else' },
    });
    const { annotation } = (await forged.json()) as CreateAnnotationResponse;
    expect(annotation.comments[0]!.pseudonym).toBe('Ben');
  });

  it('keeps an identical retry from creating a duplicate', async () => {
    const note = noteRequest({ body: 'Only once' });
    tick();
    const first = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      body: note,
    });
    const again = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      body: note,
    });
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(((await again.json()) as CreateAnnotationResponse).created).toBe(false);
    expect((await list(ada)).filter((a) => a.id === note.id)).toHaveLength(1);
  });

  it('refuses to reuse an id that belongs to someone else or another book', async () => {
    const mine = await create(ada);
    const stolen = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ben,
      body: noteRequest({ id: mine.id }),
    });
    expect(stolen.status).toBe(409);
    expect(await stolen.json()).toMatchObject({ error: { code: 'conflict' } });

    const otherBook = await addBook(ada, 'a2');
    const moved = await call(world, 'POST', `/api/books/${otherBook}/annotations`, {
      cookie: ada,
      body: noteRequest({ id: mine.id }),
    });
    expect(moved.status).toBe(409);

    const clash = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      body: noteRequest({ commentId: mine.comments[0]!.id }),
    });
    expect(clash.status).toBe(409);
    expect((await list(ada)).some((a) => a.comments.length === 0)).toBe(false);
  });

  it('keeps a reply retry from duplicating and refuses id reuse by others', async () => {
    const note = await create(ada);
    const first = await reply(ben, note.id, 'Hello');
    expect(first.response.status).toBe(201);
    const again = await reply(ben, note.id, 'Hello', first.id);
    expect(again.response.status).toBe(200);
    expect(((await again.response.json()) as CommentResponse).created).toBe(false);
    const clash = await reply(owner, note.id, 'Hijack', first.id);
    expect(clash.response.status).toBe(409);
    const thread = (await list(ada)).find((a) => a.id === note.id)!;
    expect(thread.comments).toHaveLength(2);
  });

  it('rejects invalid input', async () => {
    const bad: NewNote[] = [
      { cfiRange: 'not-a-cfi' },
      { cfiRange: 'epubcfi(/6/8 )' },
      { cfiRange: `epubcfi(${'/4'.repeat(600)})` },
      { quote: '' },
      { quote: 'q'.repeat(2001) },
      { body: '   ' },
      { body: 'b'.repeat(4001) },
      { body: 'bell\u0007' },
      { body: 'spoof \u202Eevil' },
      { prefix: 'p'.repeat(201) },
    ];
    for (const note of bad) {
      const { response } = await post(ada, bookId, note);
      expect(response.status, JSON.stringify(note).slice(0, 80)).toBe(400);
    }
    const notUuid = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      body: { ...noteRequest(), id: 'not-a-uuid' },
    });
    expect(notUuid.status).toBe(400);
    const exact = await post(ada, bookId, { body: 'b'.repeat(4000), quote: 'q'.repeat(2000) });
    expect(exact.response.status).toBe(201);
  });

  it('stores comments as plain text and never as markup', async () => {
    const markup = '<img src=x onerror=alert(1)> & <b>bold</b>';
    const note = await create(ada, { body: markup, quote: '<script>x</script>' });
    expect(note.comments[0]!.body).toBe(markup);
    expect(note.quote).toBe('<script>x</script>');
  });
});

describe('annotations: isolation', () => {
  it('never shows or touches another library’s notes', async () => {
    const note = await create(ada);
    const mine = await list(outsider, outsiderBookId);
    expect(mine.some((a) => a.id === note.id)).toBe(false);

    // The outsider cannot even read this library's book list of notes.
    expect(
      (await call(world, 'GET', `/api/books/${bookId}/annotations`, { cookie: outsider })).status,
    ).toBe(404);
    expect((await post(outsider, bookId)).response.status).toBe(404);
    expect((await reply(outsider, note.id)).response.status).toBe(404);
    const rootId = note.comments[0]!.id;
    expect(
      (
        await call(world, 'PATCH', `/api/comments/${rootId}`, {
          cookie: outsider,
          body: { body: 'defaced', version: 1 },
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(world, 'DELETE', `/api/comments/${rootId}`, { cookie: outsider })).status,
    ).toBe(404);
    const intact = (await list(ada)).find((a) => a.id === note.id)!;
    expect(intact.comments[0]).toMatchObject({ body: 'A famous opening.', deleted: false });
  });

  it('cuts off a revoked member at once but keeps their notes, under their pseudonym', async () => {
    const doomed = await join(world, await invite(world, owner), 'Doomed');
    const note = await create(doomed, { body: 'Parting words' });
    const members = (await (
      await call(world, 'GET', '/api/members', { cookie: owner })
    ).json()) as {
      members: Array<{ id: string; pseudonym: string }>;
    };
    const id = members.members.find((m) => m.pseudonym === 'Doomed')!.id;
    expect((await call(world, 'POST', `/api/members/${id}/revoke`, { cookie: owner })).status).toBe(
      204,
    );

    expect(
      (await call(world, 'GET', `/api/books/${bookId}/annotations`, { cookie: doomed })).status,
    ).toBe(401);
    expect((await post(doomed, bookId)).response.status).toBe(401);
    const kept = (await list(ada)).find((a) => a.id === note.id)!;
    expect(kept.comments[0]).toMatchObject({ pseudonym: 'Doomed', body: 'Parting words' });
  });
});

describe('annotations: editing', () => {
  it('lets only the author edit, bumping the version', async () => {
    const note = await create(ada);
    const root = note.comments[0]!;
    const edit = async (cookie: string, version: number, body = 'Edited') => {
      tick();
      return call(world, 'PATCH', `/api/comments/${root.id}`, { cookie, body: { body, version } });
    };

    expect((await edit(ben, 1)).status).toBe(403);
    expect((await edit(owner, 1)).status).toBe(403);

    const ok = await edit(ada, 1);
    expect(ok.status).toBe(200);
    const { comment } = (await ok.json()) as CommentResponse;
    expect(comment).toMatchObject({ body: 'Edited', version: 2 });
    expect(comment.updatedAt > root.updatedAt).toBe(true);
    expect(comment.createdAt).toBe(root.createdAt);
  });

  it('rejects an edit that started from an older version', async () => {
    const note = await create(ada);
    const id = note.comments[0]!.id;
    const patch = (version: number, body: string) =>
      call(world, 'PATCH', `/api/comments/${id}`, { cookie: ada, body: { body, version } });
    expect((await patch(1, 'second')).status).toBe(200);
    const stale = await patch(1, 'from a stale tab');
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: { code: 'conflict' } });
    expect((await list(ada)).find((a) => a.id === note.id)!.comments[0]!.body).toBe('second');
  });

  it('validates edits and refuses to edit a deleted comment', async () => {
    const note = await create(ada);
    const id = note.comments[0]!.id;
    const patch = (body: unknown) =>
      call(world, 'PATCH', `/api/comments/${id}`, { cookie: ada, body });
    expect((await patch({ body: '', version: 1 })).status).toBe(400);
    expect((await patch({ body: 'ok', version: 0 })).status).toBe(400);
    expect((await patch({ body: 'ok', version: 1.5 })).status).toBe(400);
    expect((await patch({ body: 'ok' })).status).toBe(400);

    const withReply = await reply(ben, note.id);
    await call(world, 'DELETE', `/api/comments/${withReply.id}`, { cookie: ben });
    const dead = await call(world, 'PATCH', `/api/comments/${withReply.id}`, {
      cookie: ben,
      body: { body: 'resurrect', version: 2 },
    });
    expect(dead.status).toBe(409);
  });
});

describe('annotations: deleting', () => {
  it('tombstones a reply: the text is gone, the thread keeps its shape', async () => {
    const note = await create(ada);
    const { id } = await reply(ben, note.id, 'Regrettable');
    const response = await call(world, 'DELETE', `/api/comments/${id}`, { cookie: ben });
    expect(response.status).toBe(200);
    const result = (await response.json()) as DeleteCommentResponse;
    expect(result).toMatchObject({
      comment: { id, body: '', deleted: true, version: 2 },
      annotationRemoved: false,
    });
    const thread = (await list(ada)).find((a) => a.id === note.id)!;
    expect(thread.comments.map((c: CommentDto) => c.deleted)).toEqual([false, true]);
    const stored = await world.env.DB.prepare('SELECT body FROM comment WHERE id = ?1')
      .bind(id)
      .first<{ body: string }>();
    expect(stored?.body).toBe('');
  });

  it('lets the owner moderate but not other members', async () => {
    const note = await create(ada);
    const { id } = await reply(ada, note.id, 'Mine');
    expect((await call(world, 'DELETE', `/api/comments/${id}`, { cookie: ben })).status).toBe(403);
    expect((await call(world, 'DELETE', `/api/comments/${id}`, { cookie: owner })).status).toBe(
      200,
    );
  });

  it('is idempotent', async () => {
    const note = await create(ada);
    const { id } = await reply(ada, note.id);
    const first = await call(world, 'DELETE', `/api/comments/${id}`, { cookie: ada });
    const second = await call(world, 'DELETE', `/api/comments/${id}`, { cookie: ada });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const again = (await second.json()) as DeleteCommentResponse;
    expect(again.comment.version).toBe(2);
  });

  it('removes the thread only when its last live comment goes', async () => {
    const before = await noteCountOf(ada);
    const note = await create(ada);
    const { id } = await reply(ben, note.id);
    expect(await noteCountOf(ada)).toBe(before + 1);

    // Deleting the root leaves the thread, because Ben's reply is still live.
    const root = await call(world, 'DELETE', `/api/comments/${note.comments[0]!.id}`, {
      cookie: ada,
    });
    expect(((await root.json()) as DeleteCommentResponse).annotationRemoved).toBe(false);
    const remaining = (await list(ada)).find((a) => a.id === note.id)!;
    expect(remaining.comments.map((c) => c.deleted)).toEqual([true, false]);
    expect(await noteCountOf(ada)).toBe(before + 1);

    const last = await call(world, 'DELETE', `/api/comments/${id}`, { cookie: ben });
    expect(((await last.json()) as DeleteCommentResponse).annotationRemoved).toBe(true);
    expect((await list(ada)).some((a) => a.id === note.id)).toBe(false);
    expect(await noteCountOf(ada)).toBe(before);

    // Gone for good: no replies, and the id cannot be revived.
    expect((await reply(ada, note.id)).response.status).toBe(404);
    const revive = await call(world, 'POST', `/api/books/${bookId}/annotations`, {
      cookie: ada,
      body: noteRequest({ id: note.id }),
    });
    expect(revive.status).toBe(409);

    // A retried delete of the last comment still succeeds.
    const retry = await call(world, 'DELETE', `/api/comments/${id}`, { cookie: ben });
    expect(retry.status).toBe(200);
    expect(((await retry.json()) as DeleteCommentResponse).annotationRemoved).toBe(true);
  });

  it('answers 404 for a comment that does not exist', async () => {
    expect((await call(world, 'DELETE', `/api/comments/${uuid()}`, { cookie: ada })).status).toBe(
      404,
    );
    expect((await reply(ada, uuid())).response.status).toBe(404);
    expect(
      (await call(world, 'GET', `/api/books/${uuid()}/annotations`, { cookie: ada })).status,
    ).toBe(404);
  });
});
