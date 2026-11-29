# Shared Marginalia

A private, desktop-first EPUB reading room for a small group of friends. Each reader supplies their own copy of an EPUB, which never leaves their browser; the group shares only margin notes. See [DESIGN.md](DESIGN.md) for the product and architecture specification and the staged roadmap.

**Current status: Stage 1 (local EPUB reader).** Choose a local `.epub` and read it in a continuously scrolling single column, with chapter navigation, text size/width controls, a debug SHA-256 of the file, and a debug view of the selected quote and its EPUB CFI range. The EPUB is read in the browser only and is never uploaded. There is no backend, auth, annotations or persistence yet.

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

- `src/app`, `src/components`, `src/styles`: UI shell, chapter list, typography controls, selection panel, minimal design tokens.
- `src/domain`: shared types (Book, Annotation, Comment, local-only types).
- `src/books`: client-side SHA-256 of the EPUB file.
- `src/reader`: the `ReaderAdapter` interface, its EPUB.js implementation (scripted content disabled), the `useReader` hook, and selection/TOC helpers.
- `tests/`: Vitest tests. `e2e/`: Playwright tests and fixtures.
- `scripts/build-fixture-epub.mjs`: builds the synthetic test EPUB.

## Test fixture

`e2e/fixtures/synthetic-lantern.epub` is a small synthetic EPUB 3 with entirely original text, created for testing and safe to redistribute. It is generated deterministically by `npm run fixtures:build`.
