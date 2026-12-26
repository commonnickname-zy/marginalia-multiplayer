// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  NOTE_IMAGE,
  imagePath,
  type AnnotationsResponse,
  type BookDto,
  type CommentResponse,
  type CreateAnnotationResponse,
  type LibraryExport,
} from '../../shared/api';
import { handleRequest } from '../../worker';
import { call, createWorld, invite, join, seedLibrary, sha, type World } from './helpers';
import { jpeg, png } from './pictures';

vi.setConfig({ testTimeout: 30_000 });

let world: World;
let owner: string;
let ada: string;
let bookId: string;

const uuid = () => crypto.randomUUID();

beforeAll(async () => {
  world = await createWorld();
  owner = await join(world, (await seedLibrary(world)).ownerToken, 'Hostess');
  ada = await join(world, await invite(world, owner), 'Ada');
  const added = await call(world, 'POST', '/api/books', {
    cookie: owner,
    body: { title: 'A Book', fileSha256: sha('d1') },
  });
  bookId = ((await added.json()) as { book: BookDto }).book.id;
}, 30_000);

afterAll(() => world.dispose());

const upload = (bytes: Uint8Array, type = 'image/png', id: string = uuid()) => ({
  id,
  type,
  data: Buffer.from(bytes).toString('base64'),
});

const noteWith = (images: unknown, body = 'Look at this', ids = {}) => ({
  id: uuid(),
  commentId: uuid(),
  cfiRange: 'epubcfi(/6/8!/4/2/4,/1:0,/1:12)',
  quote: 'a passage',
  body,
  images,
  ...ids,
});

const post = (cookie: string, body: unknown) =>
  call(world, 'POST', `/api/books/${bookId}/annotations`, { cookie, body });

async function posted(cookie: string, images: unknown, body?: string) {
  const response = await post(cookie, noteWith(images, body));
  expect(response.status).toBe(201);
  const { annotation } = (await response.json()) as CreateAnnotationResponse;
  return { annotation, comment: annotation.comments[0]! };
}

const edit = (cookie: string, id: string, body: unknown) =>
  call(world, 'PATCH', `/api/comments/${id}`, { cookie, body });

const listed = async (commentId: string) => {
  const response = await call(world, 'GET', `/api/books/${bookId}/annotations`, { cookie: ada });
  const { annotations } = (await response.json()) as AnnotationsResponse;
  return annotations.flatMap((a) => a.comments).find((c) => c.id === commentId);
};

const picture = (id: string, cookie = ada) => call(world, 'GET', imagePath(id), { cookie });
const stored = () =>
  world.env.DB.prepare('SELECT count(*) AS n FROM comment_image').first<number>('n');

describe('pictures in notes', () => {
  it('are saved with a note, listed without their bytes, and served to members', async () => {
    const bytes = png(30, 20);
    const [first, second] = [upload(bytes), upload(jpeg(300, 200), 'image/jpeg')];
    const { comment } = await posted(owner, [first, second]);
    const images = [
      { id: first.id, width: 30, height: 20 },
      { id: second.id, width: 300, height: 200 },
    ];
    expect(comment.images).toEqual(images);
    expect((await listed(comment.id))?.images).toEqual(images);

    const response = await picture(first.id);
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
    expect((await picture(second.id)).headers.get('Content-Type')).toBe('image/jpeg');

    const again = await handleRequest(
      new Request(`https://marginalia.test${imagePath(first.id)}`, {
        headers: { Cookie: ada, 'If-None-Match': response.headers.get('ETag')! },
      }),
      world.env,
      () => world.now.value,
    );
    expect(again.status).toBe(304);
  });

  it('are shown to nobody outside the library', async () => {
    const image = upload(png(8, 8));
    await posted(owner, [image]);
    const stranger = await join(world, (await seedLibrary(world, 'Elsewhere')).ownerToken, 'Zed');
    expect((await picture(image.id, stranger)).status).toBe(404);
    expect((await call(world, 'GET', imagePath(image.id))).status).toBe(401);
  });

  it('may stand without text, in a note and in a reply, but nothing at all may not', async () => {
    const { annotation, comment } = await posted(owner, [upload(png(8, 8))], '');
    expect(comment.body).toBe('');
    const path = `/api/annotations/${annotation.id}/comments`;
    const reply = { id: uuid(), body: ' ', images: [upload(png(9, 9))] };
    const response = await call(world, 'POST', path, { cookie: ada, body: reply });
    expect(response.status).toBe(201);
    const first = (await response.json()) as CommentResponse;
    expect(first.comment.images).toEqual([{ id: reply.images[0]!.id, width: 9, height: 9 }]);
    // A retry finds what was saved.
    const retry = await call(world, 'POST', path, { cookie: ada, body: reply });
    expect(await retry.json()).toEqual({ ...first, created: false });

    expect((await post(owner, noteWith([], ''))).status).toBe(400);
    expect((await post(owner, noteWith(undefined, ''))).status).toBe(400);
  });

  it('are refused, and the note with them, unless they are small still PNGs or JPEGs', async () => {
    const before = await stored();
    const good = upload(png(8, 8));
    const cases: Array<[string, unknown, number]> = [
      ['a type not allowed', [upload(png(8, 8), 'image/gif')], 400],
      ['SVG', [upload(Buffer.from('<svg/>'), 'image/svg+xml')], 400],
      ['not what it says', [upload(Buffer.from('PK\x03\x04 a book'))], 400],
      ['a JPEG called a PNG', [upload(jpeg(8, 8))], 400],
      ['animated', [upload(png(8, 8, { animated: true }))], 400],
      ['cut short', [upload(png(8, 8).subarray(0, -4))], 400],
      ['more after the end', [upload(Buffer.concat([png(8, 8), Buffer.from('PK')]))], 400],
      ['too many pixels', [upload(png(NOTE_IMAGE.maxSide + 1, 8))], 400],
      ['too many bytes', [upload(png(8, 8, { padding: NOTE_IMAGE.maxBytes }))], 400],
      ['bad base64', [{ ...good, data: 'abc!' }], 400],
      ['no data', [{ id: good.id }], 400],
      ['twice the same', [good, good], 400],
      ['too many', Array.from({ length: 5 }, () => upload(png(8, 8))), 400],
      ['no list', good, 400],
    ];
    for (const [name, images, status] of cases) {
      const body = noteWith(images);
      expect((await post(owner, body)).status, name).toBe(status);
      expect(await listed(body.commentId), name).toBeUndefined();
    }
    expect(await stored()).toBe(before);
  });

  it('may be as large as allowed, as many as allowed', async () => {
    const overhead = png(8, 8, { padding: 1 }).length - 1;
    const images = Array.from({ length: NOTE_IMAGE.maxPerComment }, () =>
      upload(png(8, 8, { padding: NOTE_IMAGE.maxBytes - overhead })),
    );
    expect(Buffer.from(images[0]!.data, 'base64')).toHaveLength(NOTE_IMAGE.maxBytes);
    const { comment } = await posted(owner, images, 'x'.repeat(4000));
    expect(comment.images).toHaveLength(NOTE_IMAGE.maxPerComment);
  });

  it('cannot take over an id that is in use', async () => {
    const image = upload(png(8, 8));
    await posted(owner, [image]);
    const body = noteWith([upload(png(9, 9), 'image/png', image.id)]);
    expect((await post(ada, body)).status).toBe(409);
    expect(await listed(body.commentId)).toBeUndefined();

    const { comment } = await posted(ada, undefined);
    const change = { body: 'x', version: 1, images: body.images };
    expect((await edit(ada, comment.id, change)).status).toBe(409);
    expect((await picture(image.id)).status).toBe(200);
  });
});

describe('editing and deleting', () => {
  it('keeps, removes, adds and reorders pictures', async () => {
    const [a, b, c] = [upload(png(1, 1)), upload(png(2, 2)), upload(png(3, 3))];
    const { comment } = await posted(ada, [a, b]);
    const response = await edit(ada, comment.id, {
      body: 'Changed',
      version: 1,
      images: [c, { id: b.id }],
    });
    expect(response.status).toBe(200);
    const { comment: edited } = (await response.json()) as CommentResponse;
    expect(edited.images?.map((image) => image.width)).toEqual([3, 2]);
    expect((await listed(comment.id))?.images).toEqual(edited.images);
    expect((await picture(a.id)).status).toBe(404);

    // Without a list they stay as they are.
    await edit(ada, comment.id, { body: 'Again', version: 2 });
    expect((await listed(comment.id))?.images).toHaveLength(2);
    // The last one may go only if there is text.
    expect((await edit(ada, comment.id, { body: '', version: 3, images: [] })).status).toBe(400);
    expect((await edit(ada, comment.id, { body: 'x', version: 3, images: [] })).status).toBe(200);
    expect(await listed(comment.id)).not.toHaveProperty('images');
  });

  it('changes nothing when the edit is refused', async () => {
    const image = upload(png(8, 8));
    const { comment } = await posted(ada, [image]);
    const replace = { body: 'x', images: [upload(png(9, 9))] };
    expect((await edit(ada, comment.id, { ...replace, version: 7 })).status).toBe(409);
    expect((await edit(owner, comment.id, { ...replace, version: 1 })).status).toBe(403);
    // Nor can it claim a picture of another comment, or one that is gone.
    const other = await posted(ada, [upload(png(5, 5))]);
    const claim = { body: '', version: 1, images: [{ id: other.comment.images![0]!.id }] };
    expect((await edit(ada, comment.id, claim)).status).toBe(409);
    expect(await listed(comment.id)).toEqual(comment);
    expect(await listed(other.comment.id)).toEqual(other.comment);
  });

  it('erases the pictures of a deleted comment', async () => {
    const image = upload(png(8, 8));
    const { annotation, comment } = await posted(ada, [image]);
    await call(world, 'POST', `/api/annotations/${annotation.id}/comments`, {
      cookie: owner,
      body: { id: uuid(), body: 'a reply, so that the thread stays' },
    });
    const response = await call(world, 'DELETE', `/api/comments/${comment.id}`, { cookie: ada });
    const { comment: gone } = (await response.json()) as CommentResponse;
    expect(gone.deleted).toBe(true);
    expect(gone).not.toHaveProperty('images');
    expect(await listed(comment.id)).not.toHaveProperty('images');
    expect((await picture(image.id)).status).toBe(404);
    const left = world.env.DB.prepare('SELECT count(*) AS n FROM comment_image WHERE id = ?1');
    expect(await left.bind(image.id).first<number>('n')).toBe(0);
  });
});

it('the export says which pictures there are, without the pictures', async () => {
  const bytes = png(12, 10);
  const image = upload(bytes);
  const { comment } = await posted(owner, [image]);
  const text = await (await call(world, 'GET', '/api/library/export', { cookie: owner })).text();
  const { books } = JSON.parse(text) as LibraryExport;
  const exported = books.flatMap((b) => b.annotations).flatMap((a) => a.comments);
  expect(exported.find((c) => c.id === comment.id)?.images).toEqual([
    { id: image.id, type: 'image/png', width: 12, height: 10, bytes: bytes.length },
  ]);
  expect(text).not.toContain(image.data);
});
