# Marginalia Multiplayer

A private, desktop-first EPUB reading room for fewer than ten friends. Each reader supplies their own copy of a book, which stays in their browser; the group shares only margin notes anchored to passages.

`DESIGN.md` is the product and architecture specification, with staged acceptance criteria. Read it before planning or changing code. `README.md` describes how the app works today and `docs/OPERATIONS.md` how it is run. (`.github/copilot-instructions.md` is the predecessor of this file; keep the two consistent.)

## Status

Stages 0 to 6.5 are built and, since 27 December 2026, **deployed on Cloudflare (Stage 7)**: the Worker `read` and the D1 database `marginalia-multiplayer`, which `--remote` commands reach. Its data belongs to real readers. `docs/CLOUDFLARE_SETUP.md` has the steps, `docs/OPERATIONS.md` what the first deployment showed.

## Working agreement

- Work on the stage or task that was asked for, and only that. Do not start the next stage or pre-build for it: finish, summarize, and stop for review.
- Inspect the existing code first and state a short plan. Prefer the smallest complete change.
- Add tests for each meaningful behaviour, run the checks below, and report exact failures.
- End with files changed, behaviour verified, tradeoffs and open risks.
- Do not change `DESIGN.md` or make a material architectural change without the developer's approval. If the design and reality differ, say so.
- Do not create Cloudflare resources, deploy, or run any `--remote` command unless asked to.

## Invariants

- **EPUB bytes never leave the browser.** The server holds library metadata, notes with their deliberately shared quotations and pasted pictures (redrawn by the browser, at most 100 KB each), and one small redrawn cover picture per book. The e2e `epubLeaks` helper audits this; if a new request type is needed, extend its allow-list narrowly. (`DESIGN.md` Stage 8 plans books whose file a member chooses to share. Until that stage is asked for, there is no upload.)
- A book is identified by the SHA-256 of the whole file, computed in the browser. No fuzzy edition matching.
- Passages are anchored by EPUB CFI ranges. Pixel positions are measured from the currently rendered range and never stored. An anchor that does not resolve is reported, not placed somewhere wrong.
- Reading position, typography and EPUB files stay on the device. Every note is shared with the library. Search terms are never sent.
- Every `/api` route needs a valid session, except redeeming an invitation and logging out. Scope every query by the caller's library, take the author from the session, and never trust an id or author from the client. A test walks the route table.
- Sessions are opaque and revocable, in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie on the same origin. Only hashes of tokens are stored. Never put a token in localStorage, a query string or a log.
- EPUB content, pseudonyms, quotes and comments are untrusted. Keep scripted EPUB content disabled and render user text as plain text.
- Out of scope unless asked for: WebSockets, CRDTs, EPUB uploads, third-party login, mobile or e-ink optimization.

## Commands

```sh
npm run typecheck && npm run lint && npm run format:check
npm test                                  # Vitest: tests/ (jsdom) and tests/worker (real local D1)
npm run test:e2e                          # Playwright; starts Vite, a throwaway D1 and a built app
npx playwright test search -g "phrase"    # one spec or test
npx playwright test --project=production  # the built app under its real headers and CSP
npm run build
```

- e2e needs ports 5173 and 8787. Stop `npm run dev:api` first: the 8787 server is never reused.
- To run the app by hand: `npm run db:migrate`, `npm run db:bootstrap` (prints an owner link), then `npm run dev:api` and `npm run dev`.
- `books/` is git-ignored. If it holds an `.epub`, the `real-book*` specs run against it; otherwise they are skipped. Never commit a book, or text or pictures from one.
- Wrangler is pinned to 4.86.0 because newer releases need Node 22.

## Code map

- `src/reader/EpubJsReaderAdapter.ts` is the only place that may touch EPUB.js internals or chapter iframes. Everything else uses the `ReaderAdapter` interface; unit tests use `tests/fakeReader.ts`.
- `src/annotations` notes, threads, margin layout, note navigation. `src/library` shelf and local copies. `src/overview` the book strip. `src/search` search. `src/theme` VS Code themes to app colours; every colour on the page is a property in `tokens.css`. `src/app/Root.tsx` the sign-in gate.
- `shared/api.ts` wire types, limits and validators, used by both sides. `worker/` the API. `migrations/` D1 SQL (add a new file, never edit an applied one; no `;` in comments).

Strict TypeScript, small modules, plain CSS, parameterized SQL, explicit error states. Comments explain why, not what.

## Things that have gone wrong before

- **Real books differ from tidy fixtures.** Chapters are split over files the table of contents does not name, pages hold only a picture, and text contains soft hyphens. `e2e/fixtures/synthetic-split.epub` has these shapes. When a real book shows a bug, add its shape to `scripts/build-fixture-epub.mjs` (`npm run fixtures:build`) so the test does not depend on the book.
- **EPUB.js CFIs need text boundaries.** A range that ends on an element gives a CFI that points elsewhere; use `snapToText`. `display()` throws on a CFI to an element.
- **Chapters load lazily around the reading position**, so heights and scroll limits change just after a jump. Set the scroll position until it holds, bounded, and give way to a newer jump or the reader's own scrolling (see `alignToCfi`, `scrollToSectionFraction`).
- Iframe coordinates are not page coordinates. Test geometry in Playwright, not jsdom.
- The server refuses control and invisible characters. Text taken from a book goes through `plainText` first.
- **A test that fails now and then is a finding.** Read the call log before blaming the machine or raising a timeout.
