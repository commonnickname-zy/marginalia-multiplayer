import { HttpError, type Clock, type Env } from './http';
import { hashToken } from './tokens';

export interface Limit {
  /** Names the bucket; part of the stored key. */
  readonly kind: string;
  /** Hits allowed per window. */
  readonly max: number;
  readonly windowSeconds: number;
}

/** Generous for people (a whole private notebook can be published in a burst), tight for scripts. */
export const LIMITS = {
  /** Every write a signed-in member makes. */
  write: { kind: 'write', max: 120, windowSeconds: 60 },
  /** Failed redemption attempts from one client address. Successful sign-ins are not counted. */
  redeemFailure: { kind: 'redeem', max: 20, windowSeconds: 15 * 60 },
  /** Owner exports (each reads the whole library). */
  export: { kind: 'export', max: 10, windowSeconds: 60 * 60 },
} as const satisfies Record<string, Limit>;

/** Old windows are kept this long before being swept (they only matter while current). */
const KEEP_MS = 24 * 60 * 60 * 1000;

const windowStart = (limit: Limit, now: Date): number => {
  const size = limit.windowSeconds * 1000;
  return Math.floor(now.getTime() / size) * size;
};

const tooMany = (limit: Limit, now: Date): HttpError => {
  const end = windowStart(limit, now) + limit.windowSeconds * 1000;
  const wait = Math.max(1, Math.ceil((end - now.getTime()) / 1000));
  return new HttpError(
    429,
    'rate_limited',
    `Too many requests. Try again in ${wait} second${wait === 1 ? '' : 's'}.`,
    { 'Retry-After': String(wait) },
  );
};

const bucketName = (limit: Limit, subject: string) => `${limit.kind}:${subject}`;

/** Counts one hit and throws a 429 when the bucket is over its limit. */
export async function consume(
  env: Env,
  clock: Clock,
  limit: Limit,
  subject: string,
): Promise<void> {
  const now = clock();
  const start = new Date(windowStart(limit, now)).toISOString();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limit (bucket, window_start, hits) VALUES (?1, ?2, 1)
     ON CONFLICT (bucket, window_start) DO UPDATE SET hits = hits + 1
     RETURNING hits`,
  )
    .bind(bucketName(limit, subject), start)
    .first<{ hits: number }>();
  if (row?.hits === 1) await sweep(env, now);
  if ((row?.hits ?? 1) > limit.max) throw tooMany(limit, now);
}

/** Throws a 429 if the bucket is already full, without counting a hit. */
export async function assertBelowLimit(
  env: Env,
  clock: Clock,
  limit: Limit,
  subject: string,
): Promise<void> {
  const now = clock();
  const row = await env.DB.prepare(
    'SELECT hits FROM rate_limit WHERE bucket = ?1 AND window_start = ?2',
  )
    .bind(bucketName(limit, subject), new Date(windowStart(limit, now)).toISOString())
    .first<{ hits: number }>();
  if ((row?.hits ?? 0) >= limit.max) throw tooMany(limit, now);
}

async function sweep(env: Env, now: Date): Promise<void> {
  await env.DB.prepare('DELETE FROM rate_limit WHERE window_start < ?1')
    .bind(new Date(now.getTime() - KEEP_MS).toISOString())
    .run();
}

/** A stable, non-reversible stand-in for the caller's network address. */
export async function clientSubject(request: Request): Promise<string> {
  // Cloudflare sets this header at the edge and overwrites any client-supplied value.
  const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  return (await hashToken(address)).slice(0, 32);
}
