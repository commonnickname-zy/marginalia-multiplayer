# Repository instructions for GitHub Copilot

This is **Marginalia Multiplayer**, a private, desktop-first EPUB reading room for fewer than ten friends. **Read `DESIGN.md` before planning or changing code.** It is the product/architecture specification and includes staged acceptance criteria.

## Collaboration protocol

- Implement only the stage explicitly requested by the developer. Do not jump to later stages or pre-build entire subsystems.
- Begin by inspecting the existing code. State a short plan, then implement the smallest complete vertical slice.
- Add tests relevant to the stage. Run lint, build, and tests; report exact failures without claiming success if checks did not pass.
- Finish each stage with a short summary of files changed, behavior verified, tradeoffs, and open risks. **Stop and ask for review before the next stage.**

## Non-negotiable invariants

- **NEVER upload or serve EPUB file bytes.** EPUBs are selected by readers and stored locally in their browsers. The shared server stores only library metadata and annotation data (including deliberately shared quotations and small pictures pasted into notes), plus one small cover picture per book. (`DESIGN.md` Stage 8 plans an explicit, per-book choice to share a file; until that stage is requested, this rule has no exception.)
- Verify exact EPUB identity using a client-computed SHA-256 of the whole file. No fuzzy edition matching in MVP.
- Passage anchors are EPUB CFI ranges. Pixel coordinates are computed from the *currently rendered* range; never persisted as source-of-truth.
- Margin previews must be visually aligned with selected passages and expand to a floating discussion overlay. Handle iframe-to-viewport coordinates and reflow explicitly.
- Reading position, EPUB blobs, and typography preferences stay local. Users can read independently and without a live group session.
- All shared metadata and annotations are invitation-only. No anonymous API access, public book routes, or trust in client-submitted author IDs.
- Auth uses one-use invitation tokens, pseudonyms, and opaque revocable sessions in Secure/HttpOnly/SameSite cookies, with same-origin deployment and server-side authorization on all protected routes.
- Keep EPUB scripted content disabled. Treat EPUB HTML, pseudonyms, and comments as untrusted content. Render user comments as plain text.
- No WebSockets, CRDTs, book uploads, third-party login, or mobile/e-ink optimization in the MVP unless specifically requested.

## Implementation preferences

React, strict TypeScript, Vite, EPUB.js, IndexedDB, Vitest, Playwright; add Cloudflare Worker and D1 only in Stage 4. Use an EPUB.js adapter to isolate selection/CFI/iframe geometry. Prefer small modules and clear error states to premature abstraction. Use SQL migrations and typed API inputs/outputs when the backend arrives.

## Commands and docs

Keep `README.md` current with the repo's actual install/dev/build/lint/test/e2e commands. When APIs, docs, or installed versions differ from `DESIGN.md`, verify against source, note the discrepancy, and update the plan only with developer approval for material architectural changes.
