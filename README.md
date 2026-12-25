# Shared Marginalia

A private, desktop-first EPUB reading room for a small group of friends. Each reader supplies their own copy of an EPUB, which never leaves their browser; the group shares only margin notes. See [DESIGN.md](DESIGN.md) for the product and architecture specification and the staged roadmap.

**Current status: Stage 4 (invitation-only access and a shared shelf).** The app now lives behind invitations. A Cloudflare Worker with a D1 (SQLite) database handles one-use invitation links, pseudonyms, and opaque revocable sessions; the shelf is shared by everyone in the library. Annotations are still stored only in this browser (they become shared in Stage 5).

Choose a local `.epub` with "Add EPUB": it is hashed (SHA-256), stored in this browser's IndexedDB, opened, and its metadata (title, author, hash) is added to the shared shelf. Read it in a continuously scrolling single column, select a passage and add a note. The passage is highlighted, and a truncated preview sits in the right margin at the passage's vertical position; click it (or press Enter) to open a floating thread where you can add local replies. Notes, text size/width and your reading position are stored per book in this browser, keyed by the file's SHA-256.

**EPUB files are never uploaded or served.** The server stores only library metadata (title, author, SHA-256) and members. If a friend added a book you do not have, it shows as "Not on this device"; "Import your copy" accepts only a file with exactly the same hash. The stored copy is re-hashed on every open. If the server is unreachable the shelf is shown as last seen on this device and books you hold still open. Notes written before accounts existed keep the placeholder author "You".
Highlights use the CSS Custom Highlight API (Chromium, Safari 17.2+, Firefox 140+). Where it is missing, notes and previews still work but passages are not tinted.

## Requirements

- Node.js 20.9 or newer, and npm.

## Commands

```sh
npm install                      # install dependencies
npx playwright install chromium  # one-time: browser for e2e tests

npm run dev          # Vite dev server at http://localhost:5173 (proxies /api to :8787)
npm run dev:api      # Worker + local D1 via wrangler dev at http://127.0.0.1:8787
npm run db:migrate    # apply SQL migrations to the local D1
npm run db:bootstrap  # create the library and print a one-use owner invitation link (local)
npm run build        # type-check (tsc -b) and production build into dist/
npm run preview      # serve the production build at http://localhost:4173
npm run typecheck    # type-check only
npm run lint         # ESLint
npm run format       # Prettier (write); `npm run format:check` to verify only
npm test             # Vitest unit/component tests (tests/)
npm run test:e2e     # Playwright e2e tests (e2e/); starts Vite and a throwaway seeded Worker/D1
npm run fixtures:build  # regenerate the synthetic EPUBs in e2e/fixtures/
```

## Running locally (no Cloudflare account needed)

Everything below runs on your machine; `wrangler` simulates D1 and the Worker locally.

`sh
npm run db:migrate     # once, and after pulling new migrations
npm run db:bootstrap   # prints  http://localhost:5173/join#invite=<token>  (valid 24 h, one use)
npm run dev:api        # terminal 1: the API on :8787
npm run dev            # terminal 2: the app on :5173
`

Open the printed link, choose a pseudonym, and you are the owner. Use **Members** to create more one-use invitation links (7 days by default) and to revoke members. Local state lives in `.wrangler/` (gitignored); delete it to start over. Re-running `db:bootstrap` issues a fresh owner link, which is the recovery path if the owner loses their session.

### How access works

- The invitation token is 256 bits of randomness carried in the URL fragment (never sent to a server until you press Join, and removed from the address bar immediately). Only its SHA-256 is stored.
- Joining creates a member and an opaque session id (30 days, revocable). Only the session's hash is stored. The cookie is `HttpOnly`, `SameSite=Strict` and, when deployed over HTTPS, `Secure` with the `__Host-` prefix. Local HTTP development uses a plain `session` cookie instead (`DEV_INSECURE_COOKIES`, passed only by `dev:api`).
- Every `/api` route except redeeming an invitation requires a valid session; authorship is derived from the session, never from the request. State-changing requests must come from the app's own origin and carry JSON.
- Pseudonyms are unique within a library, case-insensitively, and stay reserved after a member is revoked.
- The Worker serves only `/api/*`; the built app is served from the same origin as static assets.

### When a Cloudflare account is needed

Only to deploy (Stage 6): `wrangler d1 create`, setting `database_id` in `wrangler.toml`, `wrangler d1 migrations apply DB --remote`, `node scripts/bootstrap-owner.mjs --remote --origin https://your-domain` and `wrangler deploy`. Wrangler is pinned to 4.86.0 because newer releases require Node 22.

## Layout

- `src/app`, `src/components`, `src/styles`: app shell, `OpenBook` (verifies the stored copy before opening) and `ReaderView` (chapter list, typography, margin notes), the shelf (`Shelf`, `BookDetail`, `ImportCopy`), design tokens.
- `src/library`: the shelf (`ApiShelfRepository` over the API, with an IndexedDB cache), local-book and preferences repositories, `useLibrary` (add/import/remove-copy), and `usePersistedReading`.
- `src/api`: the typed API client. `src/app/Root`, `JoinPage`: the invitation/auth gate.
- `worker/`: the Cloudflare Worker (`routes/`: session, books, members; `auth`, `tokens`, `http`). `shared/api.ts`: DTOs and validators used by both sides. `migrations/`: D1 SQL migrations.
- `src/domain`: shared types (Book, Annotation, Comment, local-only types).
- `src/books`: client-side SHA-256 of the EPUB file.
- `src/reader`: the `ReaderAdapter` interface (selection, highlights, anchor measurement, layout events), its EPUB.js implementation (scripted content disabled), the `useReader` hook, and selection/TOC/CFI helpers.
- `src/annotations`: local note repository (IndexedDB), `useNotes`, `useMarginAnchors` (measures anchors against the reading surface), and the deterministic preview layout.
- `src/storage`: IndexedDB schema and migrations (v2: `notes`, `shelf`, `books`, `preferences`).
- `tests/`: Vitest tests (`tests/worker` runs the Worker against a real in-memory D1 via Miniflare). `e2e/`: Playwright tests and fixtures; `e2e/backend.mjs` seeds a throwaway D1 so each test gets its own library.
- `scripts/`: `build-fixture-epub.mjs` (synthetic test EPUB), `dev-api.mjs`, `bootstrap-owner.mjs`.

## Test fixture

`e2e/fixtures/synthetic-lantern.epub` is a small synthetic EPUB 3 with entirely original text, created for testing and safe to redistribute. `synthetic-nested-toc.epub` has the same text, a different title and hash, and a navigation document outside the package directory (a second book, and a TOC-href regression case). Both are generated deterministically by `npm run fixtures:build`.
