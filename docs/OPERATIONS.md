# Operations

Status: local only. Deployment is Stage 7.

## Data held on the server

Pseudonyms, invitation and session token hashes, book metadata (title, author, SHA-256), shared notes (including deliberately shared quotations), comments, and rate-limit counters. Never EPUB files, covers, reading positions or typography.

## Migrations

SQL files in `migrations/`, applied in order. Locally: `npm run db:migrate`. Avoid `;` inside migration comments (the test helper splits on `;`).

## Rate limits (best effort, D1 fixed windows)

| Limit             | Scope            | Value         |
| ----------------- | ---------------- | ------------- |
| Writes            | member           | 120 per 60 s  |
| Failed redemption | hashed client IP | 20 per 15 min |
| Export            | member           | 10 per hour   |

A limited request gets 429, `Retry-After` and code `rate_limited`. Counters are not atomic across edge locations, so treat them as abuse damping, not a guarantee.

## Export

Members, then Download export (owner only). Produces `marginalia-export-YYYY-MM-DD.json` with format `shared-marginalia-export`: members (pseudonym, role, status), books (metadata), threads and comments. No tokens, session data or EPUB content. The file holds everyone's shared notes, so keep it private. Restore is not automated.

## Headers

`public/_headers` sets CSP (no scripts from EPUBs, `connect-src 'self'`, `base-uri 'self'` for EPUB.js, `style-src 'unsafe-inline'` for rendered book styles), `nosniff`, referrer and frame policies. API responses add `Cache-Control: no-store`. Verified by `npx playwright test --project=production`.

## Owner recovery checklist

1. Run `node scripts/bootstrap-owner.mjs` against the target database to issue a new owner invitation (check the script for the exact conditions).
2. Redeem it once and confirm the Members panel shows you as owner.
3. Revoke any member whose invitation or session may have leaked.

## Known dependency risk

`npm audit` reports `@xmldom/xmldom` (via `epubjs@0.3.93`). It parses only the EPUB a reader chose on their own device, with scripts disabled, so the exposure is limited to that reader's tab (DoS-style). The fix needs `epubjs@0.4.x`, a breaking change not attempted in this stage.

## Stage 7 deploy runbook (not yet executed)

See README, "When a Cloudflare account is needed". Add a real-edge check of headers, cookies (`__Host-session`), rate limits and export before inviting anyone.
