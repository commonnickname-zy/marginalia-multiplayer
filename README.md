# Shared Marginalia

A private, desktop-first EPUB reading room for a small group of friends. Each reader supplies their own copy of an EPUB, which never leaves their browser; the group shares only margin notes. See [DESIGN.md](DESIGN.md) for the product and architecture specification and the staged roadmap.

**Current status: Stage 3 (virtual shelf and durable local books).** Choose a local `.epub` with "Add EPUB": it is hashed (SHA-256), added to a shelf of books, stored in this browser's IndexedDB and opened. Read it in a continuously scrolling single column, select a passage and add a note. The passage is highlighted, and a truncated preview sits in the right margin at the passage's vertical position; click it (or press Enter) to open a floating thread where you can add local replies. Notes, text size/width and your reading position are stored per book in this browser, keyed by the file's SHA-256, and come back when you reopen the book from the shelf.

The shelf separates what is known about a book (title, author, note count) from whether this device holds the file. If the local copy is removed or the browser's storage is cleared, the book stays on the shelf as "Not on this device" with its notes intact; "Import your copy" accepts only a file with exactly the same hash and rejects any other edition. The stored copy is re-hashed on every open. EPUB files are never uploaded. Shelf entries are still local to this browser (shared library metadata arrives with the backend in Stage 4), and notes are authored as a placeholder "You".

Highlights use the CSS Custom Highlight API (Chromium, Safari 17.2+, Firefox 140+). Where it is missing, notes and previews still work but passages are not tinted.

## Requirements

- Node.js 20.9 or newer, and npm.

## Commands

```sh
npm install                      # install dependencies
npx playwright install chromium  # one-time: browser for e2e tests

npm run dev          # Vite dev server at http://localhost:5173
npm run build        # type-check (tsc -b) and production build into dist/
npm run preview      # serve the production build at http://localhost:4173
npm run typecheck    # type-check only
npm run lint         # ESLint
npm run format       # Prettier (write); `npm run format:check` to verify only
npm test             # Vitest unit/component tests (tests/)
npm run test:e2e     # Playwright e2e tests (e2e/); starts the dev server if needed
npm run fixtures:build  # regenerate the synthetic EPUBs in e2e/fixtures/
```

## Layout

- `src/app`, `src/components`, `src/styles`: app shell, `OpenBook` (verifies the stored copy before opening) and `ReaderView` (chapter list, typography, margin notes), the shelf (`Shelf`, `BookDetail`, `ImportCopy`), design tokens.
- `src/library`: shelf, local-book and preferences repositories (IndexedDB), `useLibrary` (add/import/remove-copy), and `usePersistedReading`.
- `src/domain`: shared types (Book, Annotation, Comment, local-only types).
- `src/books`: client-side SHA-256 of the EPUB file.
- `src/reader`: the `ReaderAdapter` interface (selection, highlights, anchor measurement, layout events), its EPUB.js implementation (scripted content disabled), the `useReader` hook, and selection/TOC/CFI helpers.
- `src/annotations`: local note repository (IndexedDB), `useNotes`, `useMarginAnchors` (measures anchors against the reading surface), and the deterministic preview layout.
- `src/storage`: IndexedDB schema and migrations (v2: `notes`, `shelf`, `books`, `preferences`).
- `tests/`: Vitest tests. `e2e/`: Playwright tests and fixtures.
- `scripts/build-fixture-epub.mjs`: builds the synthetic test EPUB.

## Test fixture

`e2e/fixtures/synthetic-lantern.epub` is a small synthetic EPUB 3 with entirely original text, created for testing and safe to redistribute. `synthetic-nested-toc.epub` has the same text, a different title and hash, and a navigation document outside the package directory (a second book, and a TOC-href regression case). Both are generated deterministically by `npm run fixtures:build`.
