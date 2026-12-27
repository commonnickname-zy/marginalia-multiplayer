// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/api/client';

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function clientWith(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init ?? {}),
  );
  const onUnauthenticated = vi.fn();
  return {
    fetchStub,
    onUnauthenticated,
    api: createApiClient({ fetch: fetchStub as unknown as typeof fetch, onUnauthenticated }),
  };
}

describe('API client', () => {
  it('sends same-origin credentials and a JSON body only when there is one', async () => {
    const { api, fetchStub } = clientWith(() => reply(200, { books: [] }));
    await api.listBooks();
    const [path, init] = fetchStub.mock.calls[0]!;
    expect(path).toBe('/api/books');
    expect(init).toMatchObject({ method: 'GET', credentials: 'same-origin' });
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({});

    const post = clientWith(() => reply(201, { book: { id: 'b' }, created: true }));
    await post.api.addBook({ title: 'T', fileSha256: 'h' });
    const [, postInit] = post.fetchStub.mock.calls[0]!;
    expect(postInit).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'T', fileSha256: 'h' }),
    });
  });

  it('turns server error bodies into ApiError with the code and message', async () => {
    const { api } = clientWith(() =>
      reply(409, {
        error: { code: 'pseudonym_taken', message: 'That pseudonym is already taken.' },
      }),
    );
    await expect(api.redeemInvitation('t', 'p')).rejects.toMatchObject({
      status: 409,
      code: 'pseudonym_taken',
      message: 'That pseudonym is already taken.',
    });
  });

  it('reports network failures as status 0 / network', async () => {
    const { api } = clientWith(() => {
      throw new TypeError('Failed to fetch');
    });
    const error = await api.me().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'network' });
    expect((error as ApiError).details).toMatch(/^TypeError: Failed to fetch · GET \/api\/me · /);
  });

  const failureOf = async (response: () => Response | Promise<Response>) => {
    const { api } = clientWith(response);
    return (await api.listBooks().catch((cause: unknown) => cause)) as ApiError;
  };
  const page = (body: string, status: number, headers: HeadersInit = {}) =>
    new Response(body, { status, headers: { 'Content-Type': 'text/html', ...headers } });

  it('says what an unexpected reply was, apart from the message', async () => {
    const html = '<html><title>502 Bad\n Gateway</title><style>p{}</style><p>nginx</p></html>';
    const error = await failureOf(() => page(html, 502, { 'CF-Ray': '8f1-AMS' }));
    expect(error).toMatchObject({ code: 'unexpected_response', status: 502 });
    expect(error.message).toBe('The server sent an unexpected reply.');
    expect(error.details).toMatch(
      /^HTTP 502 · text\/html: “502 Bad Gateway” · Cloudflare ray 8f1-AMS · GET \/api\/books · \d{4}-\d\d-\d\d \d\d:\d\d:\d\dZ$/,
    );

    expect((await failureOf(() => new Response(null, { status: 500 }))).details).toMatch(
      /^HTTP 500 · empty reply · GET/,
    );
    const untitled = await failureOf(() => page(`<style>p{}</style><p>${'x'.repeat(500)}`, 200));
    expect(untitled.details).toContain(`HTTP 200 · text/html: “${'x'.repeat(120)}…” · GET`);
  });

  it('never quotes JSON, which may hold the secret of a link', async () => {
    for (const type of ['application/json', 'text/plain']) {
      const error = await failureOf(
        () =>
          new Response('{"invitation":{"token":"s3cret"', { headers: { 'Content-Type': type } }),
      );
      expect(error.details).toContain(`${type}, unexpected JSON, 31 characters`);
      expect(error.details).not.toContain('s3cret');
    }
  });

  it('gives details for a fault, with the reference, but not for a plain refusal', async () => {
    const refused = (status: number, code: string, reference?: string) =>
      failureOf(() => reply(status, { error: { code, message: 'No.', reference } }));
    expect((await refused(500, 'internal', 'ab12cd34')).details).toMatch(
      /^HTTP 500 · internal · reference ab12cd34 · GET \/api\/books · /,
    );
    expect((await refused(400, 'invalid_request')).details).toMatch(
      /^HTTP 400 · invalid_request · GET/,
    );
    expect((await refused(409, 'conflict')).details).toBeUndefined();
  });

  it('shortens ids in the details', async () => {
    const { api } = clientWith(() => new Response(null, { status: 500 }));
    const id = '41b852c8-18f2-4625-b51f-dac51638e8c0';
    const error = (await api.listAnnotations(id).catch((cause: unknown) => cause)) as ApiError;
    expect(error.details).toContain(' · GET /api/books/41b852c8…/annotations · ');
  });

  it('announces a 401 so the app can sign the user out', async () => {
    const { api, onUnauthenticated } = clientWith(() =>
      reply(401, { error: { code: 'unauthenticated', message: 'Sign in required.' } }),
    );
    await expect(api.listBooks()).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(onUnauthenticated).toHaveBeenCalledOnce();
  });

  it('handles 204 and builds the revoke path safely', async () => {
    const { api, fetchStub } = clientWith(() => new Response(null, { status: 204 }));
    await expect(api.revokeMember('a/b?c')).resolves.toBeUndefined();
    expect(fetchStub.mock.calls[0]![0]).toBe('/api/members/a%2Fb%3Fc/revoke');
  });

  it('reads the owner export with a plain GET and surfaces a rate limit', async () => {
    const { api, fetchStub } = clientWith(() =>
      reply(200, { format: 'marginalia-multiplayer-export' }),
    );
    await expect(api.exportLibrary()).resolves.toEqual({ format: 'marginalia-multiplayer-export' });
    expect(fetchStub.mock.calls[0]![0]).toBe('/api/library/export');
    expect(fetchStub.mock.calls[0]![1]?.method).toBe('GET');

    const limited = clientWith(() =>
      reply(429, { error: { code: 'rate_limited', message: 'Too many requests.' } }),
    );
    await expect(limited.api.exportLibrary()).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
    });
    expect(limited.onUnauthenticated).not.toHaveBeenCalled();
  });

  it('creates invitations with an optional lifetime', async () => {
    const { api, fetchStub } = clientWith(() =>
      reply(201, { invitation: { id: 'i', token: 't', expiresAt: 'x' } }),
    );
    await api.createInvitation();
    await api.createInvitation(3);
    expect(fetchStub.mock.calls[0]![1]?.body).toBe('{}');
    expect(fetchStub.mock.calls[1]![1]?.body).toBe('{"expiresInDays":3}');
  });

  it('makes and redeems sign-in links without naming a pseudonym', async () => {
    const { api, fetchStub } = clientWith(() =>
      reply(201, { invitation: { id: 'i', token: 't', expiresAt: 'x' } }),
    );
    await expect(api.createSignInLink('a/b')).resolves.toMatchObject({ token: 't' });
    await api.redeemSignInLink('t');
    expect(fetchStub.mock.calls.map(([path, init]) => [path, init?.method, init?.body])).toEqual([
      ['/api/members/a%2Fb/sign-in-link', 'POST', undefined],
      ['/api/invitations/redeem', 'POST', '{"token":"t"}'],
    ]);
  });

  it('reads annotations from the book path and unwraps the list', async () => {
    const { api, fetchStub } = clientWith(() => reply(200, { annotations: [{ id: 'a' }] }));
    await expect(api.listAnnotations('b/1')).resolves.toEqual([{ id: 'a' }]);
    expect(fetchStub.mock.calls[0]![0]).toBe('/api/books/b%2F1/annotations');
    expect(fetchStub.mock.calls[0]![1]).toMatchObject({ method: 'GET' });
  });

  it('writes notes and comments with the right method, path and body', async () => {
    const { api, fetchStub } = clientWith(() => reply(200, { comment: {}, created: true }));
    const note = { id: 'n', commentId: 'c', cfiRange: 'cfi', quote: 'q', body: 'b' };
    await api.createAnnotation('book', note);
    await api.addComment('a/1', { id: 'c2', body: 'reply' });
    await api.editComment('c?1', { body: 'edited', version: 2 });
    await api.deleteComment('c?1');

    const calls = fetchStub.mock.calls.map(([url, init]) => [url, init?.method, init?.body]);
    expect(calls).toEqual([
      ['/api/books/book/annotations', 'POST', JSON.stringify(note)],
      ['/api/annotations/a%2F1/comments', 'POST', '{"id":"c2","body":"reply"}'],
      ['/api/comments/c%3F1', 'PATCH', '{"body":"edited","version":2}'],
      ['/api/comments/c%3F1', 'DELETE', undefined],
    ]);
  });

  it('surfaces an edit conflict as a conflict error', async () => {
    const { api } = clientWith(() =>
      reply(409, { error: { code: 'conflict', message: 'This comment changed.' } }),
    );
    await expect(api.editComment('c', { body: 'x', version: 1 })).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
    });
  });
});
