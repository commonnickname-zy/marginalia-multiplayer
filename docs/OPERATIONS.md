# Operations

Status: deployed on 27 December 2026 (Worker `read`, D1 database `marginalia-multiplayer` in Western Europe, free plan).

## Data held on the server

Pseudonyms, invitation and session token hashes, book metadata (title, author, SHA-256), one small cover picture per book, shared notes (including deliberately shared quotations), comments, pictures pasted into them, and rate-limit counters. Never EPUB files, reading positions or typography.

## Cover pictures

The first member to add or open a book that declares a cover uploads a redrawn JPEG (at most 240 by 480 pixels and 64 KiB), stored in `book_thumbnail` and served to library members only. The server checks the type, size and dimensions, but cannot check that the picture really is the book's cover, and the first upload wins. To remove a wrong one, delete its row (the next member to open the book uploads a new one):

```
npx wrangler d1 execute DB --local --command "DELETE FROM book_thumbnail WHERE book_id = '<book id>'"
```

Use `--remote` for a deployed database. Book ids are in the export.

## Pictures in notes

Stored in `comment_image`: PNG or JPEG, at most 100 KB each and four to a comment. The browser redraws every picture before sending it, and the server checks the bytes, size and dimensions, but nobody checks what a picture shows. An owner can remove one by removing its comment, which erases it from the database. A thousand full-size pictures take about 100 MB of D1 storage.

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

Members, then Download export (owner only). Produces `marginalia-export-YYYY-MM-DD.json` with format `marginalia-multiplayer-export`: members (pseudonym, role, status, chosen color), books (metadata, and which have a cover picture, without the picture itself), threads and comments (with a list of their pictures, but not the pictures themselves, so keep a copy of the database if they matter). No tokens, session data or EPUB content. The file holds everyone's shared notes, so keep it private. Restore is not automated.

## Headers

`public/_headers` sets CSP (no scripts from EPUBs, `connect-src 'self'`, `base-uri 'self'` for EPUB.js, `style-src 'unsafe-inline'` for rendered book styles), `nosniff`, referrer and frame policies. API responses add `Cache-Control: no-store` (cover pictures: `private, no-cache`). Verified by `npx playwright test --project=production`.

## Looking into an error report

Ask for the line under the error message (the button beside it copies it). How to read it:

- **`reference ab12cd34`**: a fault in the Worker. Search its log for the reference (on Cloudflare: Workers & Pages, read, Logs, kept for up to 7 days); the line is `Server error ab12cd34 GET /api/books …` followed by the real error. Locally the log is the terminal of `npm run dev:api`.
- **Another `HTTP 5xx`, with a page, an `error code` or an empty reply**: the Worker did not answer. On Cloudflare the page's title or code says why, and the ray id finds the request in the dashboard. Locally it means that `npm run dev:api` is not running: Vite answers `HTTP 500 Internal Server Error · empty reply`.
- **`HTTP 200 · text/html`**: something else answered in place of the API, such as a sign-in page of the network.
- **`TypeError: Failed to fetch`**: the request never reached a server.

The log holds the method, path and error message, never a body, header or token.

## Owner recovery checklist

There are no passwords. Used links are worthless, so nothing is lost with them. The ways back in, in this order:

1. If another owner can still sign in, they make you a sign-in link in Members.
2. Otherwise run `node scripts/bootstrap-owner.mjs --local --member "Your pseudonym"` (or `--remote --origin https://your-domain`) and open the link it prints. Without `--member` it makes an invitation for a new owner with a new pseudonym.
3. Confirm the header shows your name and Members opens.
4. Revoke any member whose invitation or session may have leaked.

The command works on any computer: clone the repository, `npm install`, `npx wrangler login`, then run it. So **the Cloudflare account is the master key**. Protect it with two-factor authentication and keep its recovery codes somewhere safe. A second owner, on another device, is the other safeguard.

## A member who lost their session

Members, then the key beside their name (owner only). Send the link privately: it signs whoever opens it in as that member. It works once and for 24 hours. If it went to the wrong place, make another, which cancels it. An owner can make one for themselves to sign in on a second device.

A browser stays signed in until 90 days after its last visit, unless its site data is cleared.

## Known dependency risk

Of the packages that reach the browser, `npm audit --omit=dev` reports only `@xmldom/xmldom` (via `epubjs@0.3.93`). It parses only the EPUB a reader chose on their own device, with scripts disabled, so the exposure is limited to that reader's tab (DoS-style). The fix needs `epubjs@0.4.x`, a breaking change not attempted in this stage.

The other reports are about tools that only run on a developer's machine (Wrangler, Vitest, jsdom). Do not open untrusted pages while `npm run dev` or `npm run dev:api` is running.

## The first deployment

`docs/CLOUDFLARE_SETUP.md`. The steps worked as written. What was worth knowing:

- Wrangler says "preview database" when it applies migrations, and shows an id of zeros after a deploy, because `wrangler.toml` has a `preview_database_id` for local data. Both use the real database all the same.
- Checked on the live site with two browsers: joining by invitation, the Secure `__Host-session` cookie, a note with four full-size pictures, a reply, the export (refused to a member who is not an owner), a used invitation (refused), the block after 20 failed sign-ins, a sign-in link for the owner, and that no request carried EPUB bytes.
- Afterwards the database was put back to its empty state with `npx wrangler d1 time-travel restore DB --bookmark=<bookmark>`, so restoring is known to work. `npx wrangler d1 time-travel info DB` gives the bookmark of the moment. **A restore replaces everything**: notes written since are gone. It prints a bookmark to undo it.
