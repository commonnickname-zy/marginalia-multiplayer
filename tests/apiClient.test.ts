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
  });

  it('does not leak non-API error pages', async () => {
    const { api } = clientWith(
      () => new Response('<html>boom secret-stack</html>', { status: 502 }),
    );
    const error = (await api.me().catch((cause: unknown) => cause)) as ApiError;
    expect(error.code).toBe('unexpected_response');
    expect(error.message).not.toContain('secret-stack');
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

  it('creates invitations with an optional lifetime', async () => {
    const { api, fetchStub } = clientWith(() =>
      reply(201, { invitation: { id: 'i', token: 't', expiresAt: 'x' } }),
    );
    await api.createInvitation();
    await api.createInvitation(3);
    expect(fetchStub.mock.calls[0]![1]?.body).toBe('{}');
    expect(fetchStub.mock.calls[1]![1]?.body).toBe('{"expiresInDays":3}');
  });
});
