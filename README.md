# Shared Marginalia

A private, desktop-first EPUB reading room for a small group of friends. Each reader supplies their own copy of an EPUB, which never leaves their browser; the group shares only margin notes. See [DESIGN.md](DESIGN.md) for the product and architecture specification and the staged roadmap.

**Current status: Stage 2 (passage-aligned local marginalia).** Choose a local `.epub`, read it in a continuously scrolling single column, select a passage and add a note. The passage is highlighted, and a truncated preview sits in the right margin at the passage's vertical position; click it (or press Enter) to open a floating thread where you can add local replies. Notes are stored in this browser's IndexedDB, keyed by the EPUB's SHA-256, and come back when you re-open the same file. The EPUB is read in the browser only and is never uploaded. There is no backend, auth, sharing or virtual shelf yet; notes are authored as a placeholder "You".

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
npm run fixtures:build  # regenerate e2e/fixtures/synthetic-lantern.epub
```

## Layout

- `src/app`, `src/components`, `src/styles`: UI shell, chapter list, typography controls, margin previews, floating thread/composer panels, debug selection panel, design tokens.
- `src/domain`: shared types (Book, Annotation, Comment, local-only types).
- `src/books`: client-side SHA-256 of the EPUB file.
- `src/reader`: the `ReaderAdapter` interface (selection, highlights, anchor measurement, layout events), its EPUB.js implementation (scripted content disabled), the `useReader` hook, and selection/TOC/CFI helpers.
- `src/annotations`: local note repository (IndexedDB), `useNotes`, `useMarginAnchors` (measures anchors against the reading surface), and the deterministic preview layout.
- `src/storage`: IndexedDB schema and migrations.
- `tests/`: Vitest tests. `e2e/`: Playwright tests and fixtures.
- `scripts/build-fixture-epub.mjs`: builds the synthetic test EPUB.

## Test fixture

`e2e/fixtures/synthetic-lantern.epub` is a small synthetic EPUB 3 with entirely original text, created for testing and safe to redistribute. It is generated deterministically by `npm run fixtures:build`.
