# Marginalia Multiplayer

A private, desktop-first EPUB reading room for a small group of friends. Each reader supplies their own copy of an EPUB, which never leaves their browser; the group shares only margin notes. See [DESIGN.md](DESIGN.md) for the product and architecture specification and the staged roadmap.

**Current status: Stage 7 (deployed on Cloudflare since 27 December 2026).** The app lives behind invitations. A Cloudflare Worker with a D1 (SQLite) database handles one-use invitation links, pseudonyms, opaque revocable sessions, the shared shelf, and the group's notes and replies. Stage 6 added per-member and per-address rate limits, strict security headers (`public/_headers`), an owner JSON export (Members, then Download export) and a production-like e2e project. Stages 6.1 to 6.5 added previews that slide with the text, an overview strip of the whole book, previous/next note navigation, on-device search and shared cover pictures. See [docs/OPERATIONS.md](docs/OPERATIONS.md).

Choose a local `.epub` with "Add EPUB": it is hashed (SHA-256), stored in this browser's IndexedDB, opened, and its metadata (title, author, hash) is added to the shared shelf. Read it in a continuously scrolling single column, select a passage and add a note. The passage is highlighted, and a truncated preview, as wide as its text needs, sits in the right margin at the passage's vertical position; click it (or press Enter) to open a floating thread. Your reading position is stored per book in this browser, keyed by the file's SHA-256. Double-click a book on the shelf to open it again. **Help** in the header explains the controls that do not explain themselves (`src/components/Help.tsx`). "Reader settings" in the header sets the font, text size, text width (up to the whole reading area) and line spacing, for all books; they are stored in this browser per member, as is the width of the notes column (drag the line between the text and the notes, or focus it and use the arrow keys; double-click resets it). The fonts are built into the app (`src/reader/fontFaces.ts`, open licences), so nothing is fetched from elsewhere.

**EPUB files are never uploaded or served.** The server stores only library metadata (title, author, SHA-256), a small cover picture per book, members, and the notes, replies and pictures people deliberately post to the group (including the quoted passage). The picture is redrawn in the browser from the book's own cover, and is greyed out for members without the book. If a friend added a book you do not have, it shows as "Not on this device"; "Import your copy" accepts only a file with exactly the same hash. The stored copy is re-hashed on every open. If the API is unreachable, also when the app is opened, the member last signed in on this device still gets the shelf as last seen here, and books held here still open. (The app itself must load: there is no service worker, so a reload with no connection at all does not work.)
Highlights use the CSS Custom Highlight API (Chromium, Safari 17.2+, Firefox 140+). Where it is missing, notes and previews still work but passages are not tinted.

### Themes

**Theme** in the header (on every screen) offers the default look and 53 VS Code themes, light and dark, sorted by name or by the page's color. A choice colours the page, the notes and the book's text at once, and is kept on this device per member. The themes are static files on the server (`public/themes/themes.json`, with every author's licence in `LICENSES.txt`). [docs/THEMES.md](docs/THEMES.md) says where they come from, how to add one, and which others could be added.

With a theme other than the default, a book's own text and background colours give way to the theme's. In dark themes, pictures with a transparent background get a white one.

### Shared notes

- **Post note** shares the quoted passage and your text with everyone in the library.
- Notes are threads: anyone can reply. You can edit your own comments (shown as "(edited)"; a stale edit is refused with a conflict message instead of overwriting). You can delete your own comments, and the library owner can remove anyone's. A deleted comment leaves a "This comment was deleted." placeholder when replies remain, and its text is erased on the server; deleting the last comment removes the thread.
- Each writer has a colour, on their name, their notes and their marks in the overview strip. Click your own name in the header to pick one: it is stored with your member record (`PATCH /api/me`) and everyone in the library sees it. Until you do, it follows from your member id. A theme makes it lighter or darker where it could not be read. Pseudonyms, quotes and comments are rendered as plain text.
- Notes are read fresh from the server when a book opens, when the window regains focus, via **Refresh notes** in the header, and after every write. There is no live push. They are held in memory only, never cached on the device; when the server cannot be reached the notes already on screen stay visible but become read-only (no post, reply, edit or delete) until the next successful refresh. A draft stays in its window meanwhile.
- Passages are anchored by EPUB CFI range with the quote for context. Previews are placed from the currently rendered range, so a note whose passage cannot be found is reported rather than shown in the wrong place.

#### Notes API

All routes need a session in the same library; others get 404 or 401, and writes need a same-origin JSON request.

| Route                                | Purpose                                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `GET /api/books/:id/annotations`     | Threads with their comments (deleted ones as empty tombstones).                                     |
| `POST /api/books/:id/annotations`    | Create a thread with its first comment, atomically. Client-supplied UUIDs make a repeat idempotent. |
| `POST /api/annotations/:id/comments` | Reply.                                                                                              |
| `PATCH /api/comments/:id`            | Edit own comment; needs the current `version` (409 `conflict` otherwise).                           |
| `DELETE /api/comments/:id`           | Delete own comment, or any as owner.                                                                |

The author is always taken from the session. Limits: 4000 characters per comment, 2000 per quote.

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
npm run test:e2e     # Playwright e2e tests (e2e/); starts Vite and a throwaway seeded Worker/D1, and also
                     # builds dist/ and serves it via wrangler dev for the `production` project
npx playwright test --project=production   # only the built-app (headers/CSP) tests
npm run fixtures:build  # regenerate the synthetic EPUBs in e2e/fixtures/
npm run themes:build    # rebuild public/themes/ from the pinned sources (downloads them)
```

## Running locally (no Cloudflare account needed)

Everything below runs on your machine; `wrangler` simulates D1 and the Worker locally.

```sh
npm run db:migrate     # once, and after pulling new migrations
npm run db:bootstrap   # prints  http://localhost:5173/join#invite=<token>  (valid 24 h, one use)
npm run dev:api        # terminal 1: the API on :8787
npm run dev            # terminal 2: the app on :5173
```

Open the printed link, choose a pseudonym, and you are the owner. Use **Members** to create more one-use invitation links (7 days by default), to make sign-in links for members who lost their session, and to revoke members. Local state lives in `.wrangler/` (gitignored); delete it to start over.

After pulling changes, run `npm run db:migrate` even if the servers are running: `dev:api` reloads the Worker at once, and it answers 500 until the database has any new columns. If the page stays blank after files were renamed, restart `npm run dev`.

### Signing back in

There are no passwords, so someone who signed out, cleared their browser data or has a new device needs a sign-in link. It brings back their name, role, color and shared notes.

1. An owner opens **Members** and presses the key beside the person's name. The link works once and for 24 hours; making another cancels it.
2. Send it privately, since whoever opens it is signed in as that person. They open it in the browser they read in and press **Sign in**.

An owner can make a link for themselves, for a second device or before signing out. If no owner can sign in, make one on the machine that has the database (without `--member` this would invite a new owner instead):

```sh
npm run db:bootstrap -- --member "Pseudonym"
```

### How access works

- The invitation token is 256 bits of randomness carried in the URL fragment (never sent to a server until you press Join, and removed from the address bar immediately). Only its SHA-256 is stored.
- Joining creates a member and an opaque session id (it lasts until 90 days after the last visit, and can be revoked). Only the session's hash is stored. The cookie is `HttpOnly`, `SameSite=Strict` and, when deployed over HTTPS, `Secure` with the `__Host-` prefix. Local HTTP development uses a plain `session` cookie instead (`DEV_INSECURE_COOKIES`, passed only by `dev:api`).
- A sign-in link (`/join#signin=<token>`) brings back an existing member, with their name, role, color and notes. An owner makes it in **Members**; it works once, for 24 hours, and a new one cancels the last. The link names the member, so whoever opens it is signed in as them. It is stored and redeemed like an invitation, and is refused once the member is revoked. Sessions they have elsewhere stay valid.
- The browser remembers who was last signed in (pseudonym, role and library name, no credential) so local books open during an outage. Signing out, or the server ending the session, forgets it.
- Every `/api` route except redeeming an invitation requires a valid session; authorship is derived from the session, never from the request. State-changing requests must come from the app's own origin and carry JSON.
- An owner can make another member an owner, and take it back, in **Members**. Owners can do everything to each other, including signing in as one another through a sign-in link. Nobody changes their own role, so an owner always remains.
- Pseudonyms are unique within a library, case-insensitively, and stay reserved after a member is revoked.
- The Worker serves only `/api/*`; the built app is served from the same origin as static assets.

### Pictures in notes

Paste a picture into a note, a reply or an edit: up to four each. The browser redraws it, so nothing hidden in the file (such as where a photo was taken) goes along, and shrinks it until it is at most 100 KB: it stays a PNG if that is small enough and becomes a JPEG if not. Only still pictures; GIFs are refused for now. Pictures are saved in the same request as their note, are erased with it, and are served to signed-in members only.

### When something goes wrong

A failure that is not the reader's doing shows a line of details under the message, with a button that copies both, so that a friend can paste them into a report: for example `HTTP 502 · text/html: “502 Bad Gateway” · POST /api/books · 2026-12-27 10:04:31Z`. It names the request, what came back instead of the expected reply, and the time (UTC). The details never quote JSON, because a reply can hold the secret of a link. A fault in the Worker itself comes with a reference, which is also in the Worker's log beside the real error (`docs/OPERATIONS.md`). In code, `describeError` (`src/errors.ts`) makes the text and `ErrorMessage` shows it.

### When a Cloudflare account is needed

Only to deploy: `docs/CLOUDFLARE_SETUP.md` has the steps, also for updating ("Updating later"). `node scripts/check-live.mjs https://your-domain` checks a deployment from outside. Wrangler is pinned to 4.86.0 because newer releases require Node 22.

## Layout

- `src/app`, `src/components`, `src/styles`: app shell, `OpenBook` (verifies the stored copy before opening) and `ReaderView` (chapter list, reader settings, margin notes), the shelf (`Shelf`, `BookDetail`, `ImportCopy`), design tokens.
- `src/components/Fermat.tsx`: Pierre de Fermat at the bottom of the invitation page and the shelf, with one of a few made-up quotes at random. The portrait (`src/assets/fermat.jpg`) is cropped from an engraving by François de Poilly (1623-1693), in the public domain: <https://commons.wikimedia.org/wiki/File:Pierre_de_Fermat.png>.
- `src/library`: the shelf (`ApiShelfRepository` over the API, with an IndexedDB cache), local-book and preferences repositories, `useLibrary` (add/import/remove-copy), and `usePersistedReading`.
- `src/api`: the typed API client. `src/app/Root`, `JoinPage`: the invitation/auth gate.
- `worker/`: the Cloudflare Worker (`routes/`: session, books, members, annotations; `auth`, `tokens`, `http`). `shared/api.ts`: DTOs and validators used by both sides. `migrations/`: D1 SQL migrations.
- `src/domain`: shared types (Book, Annotation, Comment, local-only types).
- `src/books`: client-side SHA-256 of the EPUB file.
- `src/reader`: the `ReaderAdapter` interface (selection, highlights, anchor measurement, layout events), its EPUB.js implementation (scripted content disabled), the `useReader` hook, and selection/TOC/CFI helpers.
- `src/annotations`: `useSharedNotes` (the group's threads, read-only when offline), `threads` (their view model), `useMarginAnchors` (measures anchors against the reading surface), and the deterministic preview layout.
- `src/overview`: the strip that stands for the whole book: the visible part, chapter borders (where the table of contents has a chapter start), pictures and notes. `src/search`: search of the local copy and the loaded notes.
- `src/theme`: turns a VS Code theme into this app's colours, applies it and remembers the choice.
- `src/storage`: IndexedDB schema and migrations (v2: `shelf`, `books`, `preferences`).
- `tests/`: Vitest tests (`tests/worker` runs the Worker against a real in-memory D1 via Miniflare). `e2e/`: Playwright tests and fixtures; `e2e/backend.mjs` seeds a throwaway D1 so each test gets its own library.
- `scripts/`: `build-fixture-epub.mjs` (synthetic test EPUB), `build-themes.mjs` (the bundled themes), `dev-api.mjs`, `bootstrap-owner.mjs`, `check-live.mjs` (checks a deployment).

## Test fixtures

`e2e/fixtures/synthetic-lantern.epub` is a small synthetic EPUB 3 with entirely original text, created for testing and safe to redistribute. `synthetic-nested-toc.epub` has the same text, a different title and hash, and a navigation document outside the package directory (a second book, and a TOC-href regression case). Both are generated deterministically by `npm run fixtures:build`.

`synthetic-illustrated.epub`, `synthetic-covered.epub` and `synthetic-hostile.epub` cover full-page pictures, covers and scripted or remote content. `synthetic-split.epub` has shapes found in commercial books: a chapter split over several files, a rule straight after a paragraph, invisible characters, and pages that hold only a picture.

Any `.epub` placed in the git-ignored `books/` folder is also used by `e2e/real-book.spec.ts` (chapter links, notes, reading position, text size) and `e2e/real-book-scroll.spec.ts`; without one they are skipped.
