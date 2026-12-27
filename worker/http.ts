import { NOTE_IMAGE, type ApiErrorBody, type ApiErrorCode } from '../shared/api';

export interface Env {
  DB: D1Database;
  /** Dev only: allows the session cookie over plain http://localhost. Never set in production. */
  DEV_INSECURE_COOKIES?: string;
  /** Dev only: extra browser origins (comma-separated) that may call the API, e.g. the Vite server. */
  ALLOWED_ORIGINS?: string;
  /** Dev/e2e only: skip the per-address limit on failed sign-ins, as every test shares one address. */
  DEV_NO_IP_RATE_LIMIT?: string;
}

export type Clock = () => Date;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
} as const;

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const response = new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
  new Headers(headers).forEach((value, key) => response.headers.append(key, value));
  return response;
}

export function noContent(headers: HeadersInit = {}): Response {
  const response = new Response(null, { status: 204, headers: BASE_HEADERS });
  new Headers(headers).forEach((value, key) => response.headers.append(key, value));
  return response;
}

/** A member-only picture: the browser may keep it, but must ask again (with the cookie) to use it. */
export function image(request: Request, bytes: Uint8Array, type: string, etag: string): Response {
  const headers = { ...BASE_HEADERS, 'Cache-Control': 'private, no-cache', ETag: etag };
  if (request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(bytes, { headers: { ...headers, 'Content-Type': type } });
}

export function errorResponse(error: HttpError, reference?: string): Response {
  const body: ApiErrorBody = {
    error: { code: error.code, message: error.message, ...(reference ? { reference } : {}) },
  };
  return json(body, error.status, error.headers);
}

const MAX_BODY_BYTES = 4096;
/**
 * For notes: up to 4000 characters of body plus a quote, at up to four bytes per character, and the
 * pictures, which base64 makes a third longer.
 */
export const NOTE_BODY_BYTES =
  65536 + NOTE_IMAGE.maxPerComment * Math.ceil(NOTE_IMAGE.maxBytes / 3) * 4;

/** Reads a small JSON body. Bodies must be declared as JSON, which a cross-site form cannot send. */
export async function readJson(request: Request, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  const type = (request.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Send application/json.');
  }
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > maxBytes) throw tooLarge();
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw tooLarge();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'invalid_request', 'The request body is not valid JSON.');
  }
}

const tooLarge = () => new HttpError(413, 'payload_too_large', 'The request body is too large.');

/** Mutations must come from this app's own origin (browsers always send Origin on POST). */
export function assertSameOrigin(request: Request, env: Env): void {
  const allowed = new Set([
    new URL(request.url).origin,
    ...(env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  ]);
  const origin = request.headers.get('Origin');
  if (!origin || !allowed.has(origin)) {
    throw new HttpError(403, 'bad_origin', 'This request did not come from the app.');
  }
}
