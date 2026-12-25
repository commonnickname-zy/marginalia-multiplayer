// Test-only seeding. Each e2e test claims its own pre-seeded library (and owner invitation) so
// tests stay isolated even though they share one local database and one Worker.
import { createHash } from 'node:crypto';

/** Libraries seeded per run; each test claims one (see e2e/fixtures.ts). */
export const SLOT_COUNT = 3000;

export const tokenFor = (label) => createHash('sha256').update(`e2e:${label}`).digest('base64url');
const hashOf = (token) => createHash('sha256').update(token).digest('hex');

export const slotToken = (slot) => tokenFor(`slot-${slot}`);
/** A well-formed member invitation that expired long ago. */
export const EXPIRED_TOKEN = tokenFor('expired');

export function seedSql(now = new Date()) {
  const created = now.toISOString();
  const ownerExpires = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const libraries = [];
  const invitations = [];
  for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
    libraries.push(`('e2e-lib-${slot}', 'E2E ${slot}', '${created}')`);
    invitations.push(
      `('e2e-inv-${slot}', 'e2e-lib-${slot}', '${hashOf(slotToken(slot))}', 'owner', '${ownerExpires}', '${created}')`,
    );
  }
  libraries.push(`('e2e-lib-expired', 'E2E expired', '${created}')`);
  invitations.push(
    `('e2e-inv-expired', 'e2e-lib-expired', '${hashOf(EXPIRED_TOKEN)}', 'member', '2000-01-01T00:00:00.000Z', '${created}')`,
  );

  const chunk = (rows, size) =>
    Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
      rows.slice(i * size, (i + 1) * size),
    );
  return [
    ...chunk(libraries, 200).map(
      (rows) => `INSERT INTO library (id, name, created_at) VALUES ${rows.join(',')};`,
    ),
    ...chunk(invitations, 100).map(
      (rows) =>
        `INSERT INTO invitation (id, library_id, token_hash, role, expires_at, created_at) VALUES ${rows.join(',')};`,
    ),
  ].join('\n');
}
