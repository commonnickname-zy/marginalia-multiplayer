# Marginalia Multiplayer — Design & Implementation Plan

**Status:** Proposed · **Target:** desktop-browser MVP · **Audience:** developer and GitHub Copilot in VS Code

> **One-sentence goal:** Build a private, asynchronous reading room for fewer than ten friends: a virtual bookshelf of EPUB titles, with each participant supplying their own identical EPUB file (or, from Stage 8, reading one that a member chose to share with the group) and seeing short, passage-aligned marginal notes that expand into discussion threads.

## 1. Product contract

### Core experience

1. A participant opens a private library and sees a shelf of books, even for books they have not imported locally.
2. On opening a book for the first time, they select their own `.epub` file. The browser calculates its SHA-256 fingerprint and verifies it against the library entry. **The EPUB file is not uploaded**, unless the member adding the book explicitly chooses to share it with the group (Stage 8; until then there is no way to).
3. The app renders the book as a comfortable, continuously scrolling, single-column reading surface, with a separate wide right margin.
4. A participant selects a text passage and writes a note. The text is highlighted, and a **short preview is physically aligned beside the selected passage**. The preview shows a pseudonym, an excerpt, and a reply count.
5. Clicking or keyboard-activating a preview opens a floating discussion overlay, where participants can read the full note, reply, and return to reading without losing their place.
6. Reading is asynchronous: a friend can return days later and see annotations left earlier. Each participant's progress is independent.
7. Joining requires an invitation but no email address, password, third-party login, or real name.

### Must-have constraints

- Intended scale: one library, fewer than ten trusted participants, multiple books. Keep the data model extensible to more libraries, but do not implement multi-library UI now.
- The app can be hosted continuously by an inexpensive/static or serverless platform; no friend's computer must stay online.
- The EPUB and its internal assets stay in the browser, except for a book whose file a member deliberately shared (Stage 8). Other server data may include book metadata, an EPUB hash, selected quotations/context for shared notes, pseudonyms, comments, and small pictures that members paste into them.
- No publicly readable shelf, notes, or API. An unguessable invitation is needed for membership; a verified session is needed for normal requests.
- Pseudonymity means no required real identity. It does **not** promise anonymity from the hosting provider, network, or another person who recognizes someone's writing.
- The first version requires an internet connection to sync comments, but should allow a previously imported EPUB to be read without the backend.
- Reading progress and font settings remain local and are not published to the group. EPUB blobs are **local by default**: a file leaves the browser only through an explicit choice, made per book (Stage 8).
- Reflowable, non-DRM EPUB files are in scope. DRM-protected and fixed-layout EPUBs are not MVP requirements.

### Explicitly out of scope for the MVP

Simultaneous co-reading, chat presence, WebSockets, CRDTs, collaborative editing of the EPUB itself, federated/P2P sync, offline queuing of *shared* comments, uploading EPUBs (planned as Stage 8) or covers (thumbnails are added in Stage 6.5), native apps, mobile/e-ink polish, full-text search, end-to-end encryption, automated account recovery, and public discovery.

## 2. Experience / desktop layout

```text
┌────────────────────────────────────────────────────────────────────────┐
│ Library / Book title           Chapter / progress      Font / settings │
├────────────┬───────────────────────────────────────┬───────────────────┤
│ Shelf /    │                                       │   RIGHT MARGIN    │
│ chapters   │  Narrow, readable EPUB text column    │                   │
│            │                                       │  moth             │
│            │  An annotated sentence is highlighted ├─ 'I love how...'  │
│            │  at its actual location in the text.  │  3 replies        │
│            │                                       │                   │
│            │  Another annotated paragraph...       ├─ fern             │
│            │                                       │  'This hints...'  │
├────────────┴───────────────────────────────────────┴───────────────────┤
│ A click on a margin preview opens an anchored, floating thread panel.  │
└────────────────────────────────────────────────────────────────────────┘
```

- Primary interaction: **highlight + short aligned margin preview + expandable floating thread**.
- The reader text and previews scroll in visual synchrony. A preview's position follows its text anchor, not a stored pixel offset.
- If adjacent anchors conflict, use a deterministic non-overlapping layout with small vertical displacements and subtle connector lines. Do not cover text. Multiple nearby notes may collapse into a compact stack/cluster.
- Show only notes anchored in currently rendered/visible sections; the whole book need not be measured at once.
- Selecting a passage opens a lightweight “Add note” action. Preview should truncate, not display the entire discussion.
- The full thread should be a non-modal or lightly modal floating panel that can be dismissed by Escape or clicking outside. Preserve text selection and reading position as appropriate; support keyboard and screen-reader navigation.
- At first, support only a wide desktop viewport. Provide a reasonable narrow-screen fallback (for example, a normal list/panel) without attempting a full mobile design.

## 3. Proposed technology

| Layer | Default | Why |
|---|---|---|
| Web UI | React + TypeScript + Vite | Fast, understandable, component-based |
| EPUB engine | EPUB.js (`epubjs`) | Reflowable EPUB, CFI selection/ranges, highlight API, scrolling |
| Reader wrapper | Evaluate `react-reader` / `EpubView` in Stage 1 | Quick start; use EPUB.js directly if wrapper blocks geometry/lifecycle control |
| Styling | Plain CSS / CSS modules | Avoid unnecessary UI framework dependency |
| Local data | IndexedDB (optionally via `idb`) | EPUB Blobs, hash mappings, progress, settings |
| API | Cloudflare Worker, same origin as frontend | Tiny persistent backend; minimal CORS/cookie complexity |
| Server database | Cloudflare D1 (SQLite) + SQL migrations | Book metadata, membership, invitations, threads |
| Book files (Stage 8) | Cloudflare R2, private bucket, reached only through the Worker | D1 rows are limited to 2 MB, too small for books |
| Tests | Vitest + React Testing Library + Playwright | Unit, integration, real-browser reading interactions |

**Architecture rule:** keep EPUB rendering and annotations behind small, documented interfaces. Do not tightly couple the margin UI to internal EPUB.js DOM structures beyond one adapter.

### Logical boundaries

```text
Browser (React SPA)                            Hosted service (Worker + D1)
┌──────────────────────────────────┐           ┌────────────────────────────┐
│ Library view + reader UI         │  HTTPS    │ Auth / invite endpoints    │
│ EPUB.js iframe + margin overlay  │◄─────────►│ Library metadata           │
│ EPUB hash verification          │ JSON only │ Annotation/comment API     │
│ IndexedDB: EPUB, progress, prefs │           │ Membership + note storage  │
└──────────────────────────────────┘           └────────────────────────────┘
                    EPUB bytes NEVER cross this boundary ─X─►
```

From Stage 8, the bytes of a book may cross it in one case: a member chose to share that book's file. They go to a private R2 bucket behind the same Worker, and only to signed-in members of that library.

## 4. Domain model

Use stable IDs (UUIDs or equivalent) and ISO-8601 timestamps on the wire. Database storage may use suitable SQLite representations. Define TypeScript types and validation schemas in one shared package/module.

- **Library** (what members see as the shelf): `id`, `name`, `createdAt`, and from Stage 8 `fileSharing` (`everyone` | `owners`). One library in the initial UI.
- **Member:** `id`, `libraryId`, `pseudonym`, `role` (`owner` | `member`), `revokedAt?`. Server decides the author from the session, never from a client-supplied member ID.
- **Invitation:** `id`, `libraryId`, `tokenHash`, `role`, `expiresAt`, `redeemedAt?`, `createdBy`. A one-use invitation grants membership; store only a hash of its random token.
- **Session:** `id`, `memberId`, `tokenHash`, `expiresAt`, `revokedAt?`, `createdAt`. Credentials are opaque, random, revocable per device/browser.
- **Book:** `id`, `libraryId`, `title`, `author?`, `description?`, `fileSha256`, `addedBy`, `createdAt`. Unique `(libraryId, fileSha256)`; no EPUB bytes in this table or in D1 at all (a small client-extracted thumbnail per book is allowed from Stage 6.5; a shared file is a BookFile, from Stage 8).
- **BookFile** (Stage 8): `bookId`, `objectKey`, `bytes`, `sharedBy`, `createdAt`. At most one per book, and present only if the book's file is shared; a book without one needs each reader's own copy. The file itself is an object in R2 under a random key.
- **Annotation:** `id`, `bookId`, `createdBy`, `cfiRange`, `quote`, `prefix?`, `suffix?`, `createdAt`, `deletedAt?`. One annotation anchors a **thread** to a passage.
- **Comment:** `id`, `annotationId`, `authorId`, `parentId?`, `body`, `createdAt`, `updatedAt`, `deletedAt?`. Root note and replies are comments; for MVP a flat reply list or one reply level is sufficient.
- **CommentImage:** `id`, `commentId`, `position`, `type` (PNG or JPEG), `width`, `height`, `data`. A still picture pasted into a comment: at most four per comment and 100 KB each, redrawn and shrunk by the browser, checked by the server, saved in the same transaction as the comment and erased with it.
- **LocalBook:** `fileSha256`, `epubBlob`, `importedAt`, plus local title/author metadata. Keyed independently from the server-side Book ID; local mapping uses its fingerprint.
- **LocalPreferences:** keyed by book fingerprint: `lastLocationCfi`. Never synchronized in MVP.
- **ReaderPreferences:** keyed by member, and the same for every book: font, font size, text width, line height. Kept on the device; never synchronized in MVP.

### Exact-match book identity

Compute SHA-256 over the **entire EPUB file bytes**, in the browser using Web Crypto. Two equivalent EPUB editions repackaged with different ZIP metadata may have different hashes: this is intentional. If a hash fails to match, refuse to attach that file to the shared annotations and show a helpful “different file/edition” message. Do not attempt fuzzy matching in MVP.

This does not change with shared files: they are found by the same hash, the server accepts only a file that has it, and the browser checks a downloaded file exactly as it checks a chosen one.

### Annotation anchoring

Use `cfiRange` as the authoritative location, plus a small text quote and nearby text context as a diagnostic / future fallback. Don't store pages, line numbers, or pixels. Rendering must resolve CFIs against the currently visible content. Clearly report unresolved anchors rather than silently placing notes incorrectly. Limit and validate text fields on the server.

## 5. Anchored margin rendering: the high-risk component

EPUB.js renders content inside iframe-based chapter views. The margin and thread UI are in the **outer React document**. Implement one `ReaderAdapter` responsible for:

- Opening/closing EPUB bytes, setting scrolling flow, loading sections, exposing selected CFI ranges and selected text.
- Highlighting/removing a saved CFI.
- Resolving a **currently visible** CFI to a DOM `Range` (EPUB.js `rendition.getRange(cfi)` when available).
- Measuring the range with `Range.getClientRects()` and/or `getBoundingClientRect()`; translating iframe-relative coordinates to the outer viewport/margin coordinate system; selecting the top/start visual rect for multi-line selections.
- Notifying the UI when scroll, chapter mount/unmount, font size, reader width, and window size change. Re-measure after layout settles, throttle via `requestAnimationFrame`, and clean up observers/listeners.
- Exposing a stable `scrollToCfi` operation and current location without leaking EPUB.js internals across many components.

**Critical implementation caution:** test actual DOM/iframe geometry in Playwright. Do not assume iframe content coordinates are already outer-document coordinates. Also test dynamically unloaded sections and multiple iframe views. EPUB.js `getRange` is for visible CFIs; failure to resolve an offscreen CFI is normal, not an application crash. Do not implement continuous polling of every annotation.

### Margin layout algorithm (v1)

1. For each rendered/visible annotation, obtain an ideal `targetY` in the outer scroll/viewport coordinate system.
2. Sort previews by `targetY`, then stable annotation ID.
3. Position previews top-to-bottom with a small gap and no overlap, within the available margin; place them as close as feasible to targets.
4. Draw a subtle connector if displaced; if density is excessive, collapse a group into a compact stack with a count.
5. Clicking the preview opens a floating, keyboard-accessible thread. Keep preview measurements stable while expanded; do not unexpectedly shift the book text.

Test a single note, two adjacent notes, many notes in one paragraph, a multi-line selection, resizing, font changes, and switching chapters. Prioritize correct anchors and usable behavior over sophisticated animation.

## 6. Privacy and access control

### Membership flow

1. Initial owner/library are created through a documented **server-side bootstrap command/configuration**; no public “create owner” endpoint.
2. The owner generates a one-use, high-entropy, time-limited invitation for a friend.
3. The invitation URL uses a fragment such as `https://example.com/join#invite=SECRET` so the secret is not sent in the initial HTTP request or normal URL path/query logs. Client redeems it via `POST /api/invitations/redeem`, then removes the fragment from browser history immediately.
4. On redemption, the friend chooses a pseudonym. Server creates the member and sets a random session in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie. Frontend and API should run on the **same origin**. Use an appropriate development-only cookie configuration for localhost.
5. Later visits use the cookie silently. A session lasts until 90 days after the last visit. An owner can revoke a member and all their sessions. Lost browser sessions require a fresh invitation or owner-assisted re-entry; automated recovery is deferred.

Use cryptographically secure random tokens (e.g., at least 256 bits). Store their hashes, not raw tokens. Expire invitations and sessions, and rate-limit redemption/write endpoints. Avoid tokens in analytics, query parameters, logs, and error messages. Do not store the session token in localStorage. Prevent CSRF on mutations with SameSite cookies, strict Origin checks, and JSON-only endpoints. Use parameterized SQL queries and validate access on **every** protected API route.

### Security invariants

- Requests without a valid session must not disclose library metadata, books, people, or annotations.
- A revoked member must be denied on the next request; UI hiding is never a security boundary.
- An authenticated member may access only books/annotations belonging to their library. Always scope book and annotation queries by library membership, not only a guessed object ID.
- Only the author (or owner for moderation) can edit/delete a comment; the server sets authorship from the session.
- Render all pseudonyms, quotes, and comments as **plain text**, never untrusted HTML. Keep EPUB scripted content disabled. Assess iframe sandbox and external-resource behavior; EPUB files are untrusted ZIPs containing HTML.
- Set a restrictive application CSP where feasible, avoid third-party telemetry, and never claim that invite-only access implies end-to-end encryption.
- A shared book file (Stage 8) is served to members of its library only, never from a public or guessable address, and never under a type a browser would display. Its content is untrusted, and now comes from someone else than the reader.
- EPUB files are private to devices unless a member shares one, **and quoted selected text, annotations and pictures pasted into them are intentionally sent to the hosted server**. Make that clear to participants.

## 7. Initial API contract (Stages 4–6)

All responses JSON; consistent `{ error: { code, message } }` shape and meaningful HTTP status codes. All protected endpoints require a valid session. Enforce input-size limits and stable pagination when needed. The API may evolve behind typed client functions.

| Method | Path | Purpose / rule |
|---|---|---|
| `POST` | `/api/invitations/redeem` | Public; redeem one-use invitation (choose pseudonym) or sign-in link, create session |
| `GET` | `/api/me` | Session identity and library membership |
| `PATCH` | `/api/me` | Member changes their own name color |
| `POST` | `/api/logout` | Revoke current session, clear cookie |
| `GET` | `/api/library` | Private shelf name and configuration |
| `GET` | `/api/books` | Books on shelf, optionally note counts |
| `POST` | `/api/books` | Add metadata and expected file hash; member role permitted |
| `GET` | `/api/books/:bookId/annotations` | Shared threads and comments for a book |
| `POST` | `/api/books/:bookId/annotations` | Atomically create anchored annotation + root comment |
| `POST` | `/api/annotations/:id/comments` | Reply to an existing thread; may carry pictures, like the root comment |
| `PATCH` | `/api/comments/:id` | Edit own comment; owner moderation optional |
| `DELETE` | `/api/comments/:id` | Tombstone own comment; preserve thread context |
| `GET` | `/api/images/:id` | A picture in a note; members of its library only |
| `POST` | `/api/invitations` | Owner generates a new one-use invitation |
| `GET` | `/api/members` | Owner: participant overview |
| `PATCH` | `/api/members/:id` | Owner makes another member an owner, or takes that back; never their own role |
| `POST` | `/api/members/:id/revoke` | Owner revokes a member/sessions |
| `POST` | `/api/members/:id/sign-in-link` | Owner makes a one-use link that signs an existing member back in |
| `GET` | `/api/library/export` | Owner exports metadata, notes, replies; **no EPUBs** |
| `PATCH` | `/api/library` | Stage 8: owner changes who may share book files |
| `PUT` | `/api/books/:bookId/file` | Stage 8: share this book's file, if the shelf lets this member; its bytes must have the book's hash |
| `GET` | `/api/books/:bookId/file` | Stage 8: the shared file; members of its library only |
| `DELETE` | `/api/books/:bookId/file` | Stage 8: stop sharing it; whoever shared it, or an owner |

No public `GET /api/books`, no EPUB upload endpoint before Stage 8, no anonymous writing endpoint. Use transactional/atomic writes for thread + first comment. Client-generated idempotency keys for new comments are desirable to avoid accidental duplicates after retries. For edits, consider a revision/version field to detect conflicting modifications, but do not overengineer collaboration.

## 8. Staged implementation roadmap

**Work on exactly ONE stage at a time. Do not automatically start the next stage.** At the end of each stage, run the relevant checks, summarize changed files, list unresolved issues, and request the developer to approve continuation. A minimal but functioning vertical slice is better than placeholder architecture.

### Stage 0 — Scaffold and development contract

**Build:** Set up a single repository with React/Vite/strict TypeScript, linting, formatting, Vitest, Playwright, a minimal design system, and this document. Make a `ReaderAdapter` interface and types for Book/Annotation/Comment. Set up a small valid **public-domain or synthetic test EPUB** that is committed only if redistribution is permitted. Establish local commands (`dev`, `build`, `test`, `test:e2e`, `lint`). No Cloudflare deployment yet.

**Acceptance criteria:** Fresh clone installs and starts; a test page renders; `build`, unit tests, and lint succeed; an e2e smoke test opens the app; README explains how to run locally.

**Do not:** implement auth, shared API, or database scaffolding prematurely.

### Stage 1 — Local EPUB reader

**Build:** Import a local `.epub`; compute and display SHA-256 (for debugging); load it into EPUB.js; use single-column scrolled flow; support chapter navigation, basic typography controls, error messages for corrupt/DRM EPUBs, and a responsive-enough desktop layout. Evaluate React Reader's `EpubView` but prefer direct EPUB.js integration if it offers better lifecycle or iframe access. Explicitly disable scripted EPUB content.

**Acceptance criteria:** A test EPUB opens from a local file without an EPUB upload or network request to a books endpoint; chapters navigate; changing font/width reflows text; selecting text yields both a CFI range and selected quote; re-importing the same file has the same hash.

**Do not:** start synchronization or build a complicated library UI yet.

### Stage 2 — Passage-aligned local marginalia (the critical spike)

**Build:** Create a note from a text selection; highlight it; save its CFI, quote, context, body, and temporary pseudonym in IndexedDB; render a truncated preview in the right margin at the passage's vertical location; click to open a floating thread (local-only replies permitted). Add an annotation positioning adapter and handle scrolling, resize, font changes, and adjacent note collisions. Persist notes across reloads for the same EPUB hash.

**Acceptance criteria:** Notes reopen at the right text after reload, scroll, and font-size change; changing the window width does not detach previews; adjacent notes do not overlap or cover text; multi-line selections work; the floating overlay can open/close via mouse and keyboard; no errors from unmounted/offscreen chapter ranges. Validate with Playwright at two desktop widths and several scroll positions.

**Gate:** If notes cannot reliably track the text, stop and document the problem before implementing shared storage. Experiment with direct EPUB.js, a different scroll manager, or alternative rendering strategy as needed.

### Stage 3 — Virtual shelf and durable local books

**Build:** A private-looking (but still local) bookshelf with multiple metadata entries; local `.epub` import per book; IndexedDB blob persistence; exact hash matching; local reading position/settings; book detail view and note counts. A user can see a placeholder entry even before importing the matching EPUB. Use text/graphic placeholders for covers (do not upload extracted cover images). Cleanly separate **metadata available on the shelf** from **content held on the device**.

**Acceptance criteria:** Add two test EPUBs; switch books; reload; each preserves its own file, reading location, and notes. Simulate missing/cleared browser storage and show a non-destructive “Import your copy” flow. On hash mismatch, prevent displaying the wrong book's notes.

**Do not:** silently merge different file hashes/editions.

### Stage 4 — Private hosted library and invitation-only sessions

**Build:** Cloudflare Worker + D1 SQL migrations; same-origin frontend deployment; owner bootstrap; member, invitation, session, and book tables; invite redemption; session cookies; logout; owner revocation; private shelf API. Move the metadata repository behind a typed API interface. **Auth and access checks must be included in the same milestone as exposing hosted metadata.** Keep EPUB blobs local.

**Acceptance criteria:** Two separate browser contexts can join with different invitation links and pseudonyms; both see the same shelf; a third anonymous context gets `401`/no private data; an already redeemed invitation cannot be reused; revoked membership loses access; invalid or expired invites fail cleanly; no EPUB byte upload appears in the network panel.

**Do not:** publish an unauthenticated test API to production.

### Stage 5 — Shared annotation threads and synchronization

**Build:** Server-side annotation/comment tables and APIs; fetch notes when a book opens; create/edit/delete own comments; replies in the floating thread; consistent pseudonym colors; refresh after posting and when regaining window focus (or periodic low-frequency polling). Make notes read-only when offline. Protect all calls through membership checks.

**Acceptance criteria:** Reader A posts a note; after Reader B opens or refreshes the same book, B sees its preview beside the correct passage and can reply; A sees the reply on refresh; A and B can read at different positions; sessions, edit permissions, and book boundaries cannot be bypassed. Simulate API outage: imported EPUB remains readable, notes already loaded stay visible, and shared-write errors are visible rather than lost.

**Do not:** introduce WebSockets or real-time presence just to handle occasional messages.

### Stage 6 — Hardening, export, and deployment readiness

**Build (everything that can be built and verified on a developer machine, with no Cloudflare account):** Consistent loading/error/empty states; accessible overlay/focus behavior; robust collision/cluster layout; mobile-width fallback (not full mobile reader); input validation; migration documentation; secure cookie and origin handling; rate limiting; export of library metadata and threads; security headers and a restrictive CSP for the built app; a deploy runbook, owner recovery procedure and participant data notice written for Stage 7. Run dependency/security review, verify the EPUB script sandbox with a hostile fixture, and audit network traffic for accidental book content uploads. Verify against a locally served production build (`wrangler dev` serving `dist/`), not only the Vite dev server.

**Acceptance criteria:** Every server route is private by default (checked by a test over the route table); owner creates invites and downloads an export without touching SQL; exported JSON is documented and contains no EPUB bytes; rate limits return `429` with `Retry-After`; the built app, served with its production headers, runs the full reading and note flow with no CSP violations; a hostile EPUB cannot run script or reach another origin; all local checks (lint, type-check, unit, Worker and e2e tests, build) pass; the deploy runbook and recovery checklist exist and `wrangler deploy --dry-run` bundles the Worker.

**Do not:** create Cloudflare resources, deploy, or point anything at a real domain; that is Stage 7.

### Stages 6.1–6.5 — Reading polish before deployment

Requested by the developer after Stage 6. Each is its own stage: build it, verify it, then stop for review. They run before Stage 7 and need no Cloudflare account. Same rules as before: no EPUB bytes on the server, shared data stays invitation-only, user text is rendered as plain text.

#### Stage 6.1 — Margin previews that slide like the text

**Build:** Previews move with the text at every scroll position, including partly in and out of view, instead of appearing and disappearing whole. A preview whose passage is scrolling off the top or bottom is clipped by the edge of the margin (and keeps its position relative to the passage), exactly as the text is clipped. Previews of passages in chapters that are not currently rendered must not pop in either; they enter from the edge in step with the text.

**Acceptance criteria:** While scrolling slowly in both directions, a preview's vertical offset from its passage stays constant (within a pixel) until the passage is fully off screen, and a preview straddling the margin edge is partly visible; no preview mounts or unmounts while any part of it is on screen; collisions between adjacent previews still resolve without overlap; keyboard focus and the open floating thread are unaffected. Verified by an e2e test that samples the preview/passage offset across a scroll, and by unit tests of the layout.

**Do not:** animate positions with timers or CSS transitions that lag behind the scroll.

#### Stage 6.2 — Overview strip (minimap)

**Build:** A narrow strip at the left edge of the reading surface, next to the chapter list (the developer's choice after trying it on the right), that represents the whole book, like the scroll overview in a code editor: a marker for the current viewport, tick marks for images, and marks for the positions of comments (distinguishable by author colour or at least by count). Click or drag in the strip to jump. Chapters that have not been laid out yet use an estimate (for example, relative text length) that is refined as chapters are measured; the strip must not move the reading position while it refines.

**Acceptance criteria:** The viewport marker tracks scrolling in both directions; image and comment marks sit at (or within a few percent of) their actual relative positions in the book; clicking a mark jumps to that place; the strip works for a book that has never been fully scrolled, and updates when notes arrive or a font-size change reflows the book; no extra network traffic.

**Do not:** render the whole book into the strip as a bitmap, or load every chapter just to measure it if text length is enough.

#### Stage 6.3 — Next and previous comment

**Build:** Controls (and keyboard shortcuts that do not clash with browser and screen-reader keys) to jump to the next or previous comment relative to the current reading position, with a position indicator such as “3 of 12”. The target passage is scrolled to a comfortable place, its preview is emphasised briefly, and the floating thread may open on request. Order is document order (spine position, then CFI).

**Acceptance criteria:** From any position, next/previous reach every note exactly once in document order, wrapping or stopping at the ends as documented; works across chapters that are not currently rendered; the jump does not drift as neighbouring chapters load.

#### Stage 6.4 — Search

**Build:** Search the book text and the comments, entirely on the device. Book text is searched in the locally stored EPUB (chapter by chapter, with progress and cancellation); comments are searched in the notes already loaded (quote, comment text, pseudonym). Results show an excerpt with the match highlighted as plain text and jump to the place (CFI range), briefly highlighting it. Search terms are not sent to the server.

**Acceptance criteria:** A phrase that occurs in an unopened chapter is found and the jump lands on it; matches in comments open or focus the right thread; no results and no book copy are clear states; very large books stay responsive (work is chunked and cancellable); the browser's own find is not hijacked without an explicit shortcut.

**Do not:** build a server-side index or send EPUB text anywhere.

#### Stage 6.5 — Shared book thumbnails

**Deviation from the original scope (approved by the developer):** the MVP excluded hosted covers. This stage adds them, narrowly. The server may store a small thumbnail per book, never the EPUB.

**Build:** When a reader adds or opens a book and the server has no thumbnail for it, the client extracts the cover from the local EPUB, shrinks and re-encodes it (small, about 240 px wide, a few tens of kilobytes) and uploads that image only. The server stores it with the book (first upload wins; separate table so shelf listings stay light) and serves it to authenticated library members only. The shelf shows the thumbnail to everyone; for a reader without a local copy it appears greyed out (with the “Import your copy” affordance), and in full colour once their copy is verified. Books without a cover keep the text/graphic placeholder.

**Acceptance criteria:** The upload is a validated image (type and size limits, no SVG, server-side magic-byte check), the member must be signed in, requests are rate limited, and responses carry `nosniff` and private caching; anonymous requests get `401`; the EPUB itself is never in any request (audited by the existing network test); a second member sees the thumbnail without holding the book, greyed out; after importing the matching copy it is shown normally; the export and `docs/OPERATIONS.md` state what is stored.

**Do not:** upload anything but the shrunken image, fetch covers from third parties, or accept an image that is not derived from the book's own cover.

### Stage 7 — Deployment and live acceptance

**Build:** Perform the first real deployment by following the Stage 6 runbook: create the D1 database, apply migrations remotely, bootstrap the owner, deploy the Worker and static assets on one origin, and fix whatever the runbook got wrong. Confirm the `__Host-` `Secure` cookie, security headers and CSP as delivered by Cloudflare, and that rate limits behave behind the real `CF-Connecting-IP`. Rehearse the owner recovery and the export/restore checklist against the live database.

**Acceptance criteria:** A fresh deployment can be bootstrapped from the documented steps alone; two real browsers on different devices join by invitation and exchange notes and replies; the MVP acceptance tests in section 10 pass in the deployed environment; unauthenticated requests get `401` on every private route; no EPUB bytes appear in any request; the export downloads and the recovery checklist works.

**Do not:** add features; record every deviation found in the runbook instead.

### Stage 8 — Shared book files

**Change of the original scope (requested by the developer):** the MVP keeps every EPUB on its reader's device. That is right for books people bought, and needless for the many that are in the public domain. From this stage whoever adds a book decides, per book, how the others get it. It comes after Stage 7, since it needs a storage bucket on a working deployment.

**The two kinds of book**

| | Readers bring their own copy (default) | File shared with the group |
|---|---|---|
| On the server | Metadata, hash, cover thumbnail | The same, and the EPUB file |
| Others open it by | Choosing their own identical file | Pressing Read: it is downloaded once, checked and kept on the device |
| Meant for | Bought books | Public-domain works, open licences, one's own writing |

**Build: the “Add a book” window.** Adding a book becomes a floating window like the others in the header, in place of opening the file dialog at once:

1. Choose an EPUB, or drop one on the window. The browser reads and hashes it and shows the cover, title, author and size. Nothing has been sent yet. A file that is not an EPUB is refused here; one that is already on the shelf is recognised and offered for reading instead.
2. Choose **“Everyone brings their own copy”** (preselected) or **“Share the file with the group”**. The second says in one sentence that the file will be stored on the server for all members, and that this is only for books that may be passed on, such as public-domain works.
3. **Add book.** The book is put on the shelf first, then its file is uploaded, with progress and a way to cancel. If the upload fails or is cancelled, the book stays on the shelf as one that needs one's own copy, the window says so, and the upload can be repeated.

**Build: who may share files.** This is a setting of the shelf: **everyone**, or **only owners**. The owner chooses it when the shelf is created (today that is the bootstrap command, which gets an option for it; `everyone` if not given) and can change it at any time in a small window for the shelf's settings, visible to owners only. Members who may not share do not see the second choice when they add a book; the server checks it as well, from the session and the stored setting. Changing the setting affects new uploads only: files already shared stay until someone stops sharing them.

**Build: afterwards.** The details of a book say which kind it is. Anyone who may share files and holds the exact file can start sharing it later, with the same question. Whoever shared it, or an owner, can stop sharing: the file is deleted from the server, while the shelf entry, the notes and the copies already on devices stay. A shared book not yet on a device is marked as available rather than missing.

**Build: storage and API**

- One private R2 bucket, bound to the Worker. No public bucket address and no pre-signed links: every download passes the same session and library check as the notes. Object keys are random and scoped to the library. The same file in two libraries is stored twice, so that no library can learn what another holds.
- `PUT` takes the raw bytes with the type `application/epub+zip`, a `Content-Length` and the usual Origin check. It is a second exception, after cover thumbnails, to JSON-only bodies. The Worker streams the body to R2 without holding it in memory, and gives R2 the book's SHA-256 to check it by. The `BookFile` row is written only after the object is stored, so an interrupted upload is never offered to anyone; objects without a row are swept up.
- `GET` streams the file as a download (`Content-Disposition: attachment`, `nosniff`, a closed CSP). The browser hashes what it received before storing or opening it, as with any other copy.
- Limits, in one shared place: 75 MB per file (Cloudflare accepts at most 100 MB per request on the Free and Pro plans) and 5 GB per library (half of what R2 includes for free), and a rate limit of its own for uploads. Reaching a limit is explained in the window before anything is sent.
- The export lists which books have a shared file, without the files. `docs/OPERATIONS.md` says that R2 is not part of a D1 backup, and how to list and remove files.

**What this changes about trust.** Until now a broken or hostile EPUB could only harm the reader who chose it. A shared one reaches everybody, so this stage starts with a review: scripts stay disabled and the CSP stays as it is, the hostile fixture is run as a *shared* book opened by a second member, unpacking is bounded (number of entries and unpacked size) before a file is parsed, and the accepted `@xmldom/xmldom` advisory in `docs/OPERATIONS.md` is reconsidered. The participant data notice gains a sentence on shared files, and says that the hosting provider can read them.

**Acceptance criteria:** Without the explicit choice no request contains EPUB bytes (the existing network audit stays, and allows exactly one new request, for books added as shared); member A shares a book and member B, on an empty device, reads and annotates it without choosing a file, then again with the server down; a file whose bytes do not have the book's hash is refused by the server, and a tampered download by the browser; anonymous, revoked and other-library requests get `401` or `404` for the file; an interrupted or cancelled upload leaves a working own-copy book and nothing that can be downloaded; where only owners may share, a member's upload is refused by the server and not offered in the window, and the owner can change that without touching SQL; file and library limits give clear messages; after sharing is stopped the file is gone from the bucket while notes and local copies remain; the largest allowed file is uploaded and downloaded in the deployed environment within the Worker's CPU and memory limits.

**To verify first, since the design relies on it:** how R2 reports a failed SHA-256 check on `put`, in the local emulation as well as in production, and that streaming 75 MB stays within the 10 ms of CPU time that the free Workers plan allows a request. The hash is left to R2 for that reason.

**Before building:** the developer has to enable R2 for the Cloudflare account, which is a subscription with a checkout even where the use is free.

**Do not:** build the management of several shelves (see below), share a file without being asked to, convert or inspect books on the server, build a public catalogue or fetch books from other sites, or let the server say whether some *other* library has a file.

### Later stages (not MVP)

**Several shelves and their members.** Creating, renaming and removing shelves in the app, and one person belonging to more than one of them. The data model already keeps libraries apart, but the design is open on purpose: today a member exists only within one library, as a pseudonym with a session, and there is no account that could span several. Whatever is chosen should not lead to user registration, or to more personal data and rules for handling it. To be designed before anything is built.

Mobile margins as tap targets/drawer, e-ink-friendly simplified UI, paginated mode, offline shared-comment queue, richer nested threads, persistent text-location fallback for slightly different editions, end-to-end encryption of commentary, cross-device accountless recovery, notifications, and interoperable W3C Web Annotation/EPUB annotation export.

## 9. Suggested project structure

```text
.
├── DESIGN.md
├── README.md
├── .github/
│   └── copilot-instructions.md
├── src/
│   ├── app/                    # routing, top-level state
│   ├── components/             # Shelf, ReaderShell, MarginPreview, ThreadPopover
│   ├── reader/                 # EPUB.js adapter + iframe geometry + highlights
│   ├── annotations/            # anchor model, collision layout, repositories
│   ├── books/                  # local import, hash, catalog mapping
│   ├── storage/                # IndexedDB migrations/queries
│   ├── api/                    # typed HTTP client (Stage 4+)
│   ├── domain/                 # shared app types and validation
│   └── styles/
├── worker/                     # Cloudflare API (Stage 4+)
│   ├── routes/
│   ├── auth/
│   └── db/
├── migrations/                 # D1 SQL migrations (Stage 4+)
├── tests/                      # unit/integration
└── e2e/                        # Playwright + permitted test EPUB fixtures
```

This is a **guide**, not a mandate to create empty directories. Keep the repo compact and only create files as each stage requires.

## 10. Test matrix and non-negotiable acceptance checks

| Concern | Test |
|---|---|
| Selection + CFI | Select real text and save/retrieve the correct text range |
| Reflow | Resize/text zoom/font changes preserve correct visual note alignment |
| Scroll + iframe | Margin preview follows correct text, including after chapter swaps |
| Collisions | Adjacent note previews don't overlap or cover reading text |
| Same file | Exact-match SHA-256 accepts the expected local EPUB |
| Wrong file | Different EPUB hash blocks joining its notes, with clear message |
| Local durability | Refresh and browser restart restore imported book where storage persists |
| Privacy | No EPUB file/asset bytes in app API requests, except the file of a book a member chose to share (Stage 8); metadata/quotes can be uploaded intentionally |
| Access control | Unauthenticated and revoked users cannot access private endpoints |
| Cross-book isolation | Note for book A never appears on book B |
| Asynchronous sync | Two independent browser contexts post and later retrieve notes/replies |
| Error handling | Offline/API failure does not prevent local EPUB reading or silently discard notes |
| Accessibility | Previews and thread overlays are focusable, labeled, and Escape-dismissible |

Use small synthetic or clearly redistributable EPUB fixtures. Add a browser-level test for complex DOM/iframe positions; unit tests alone are insufficient for the core interaction.

## 11. Working agreement for GitHub Copilot

When asked to work on a stage, Copilot should:

1. Read **all of `DESIGN.md`**, then inspect the existing code before changing it.
2. Implement **only** the requested stage. Prefer the smallest cohesive set of changes that fully meets that stage's acceptance criteria.
3. Preserve these invariants: **no EPUB upload (from Stage 8: none without the member's explicit choice for that book); no anonymous access to private data; stable CFI-based anchors; local-only reading progress; no scripted EPUB content**.
4. Use strict TypeScript, typed boundaries, small focused components, parameterized SQL, and explicit error states. Do not invent a new state-management framework or backend without explaining why the current choice fails.
5. Add or adjust tests for each meaningful behavior. Run build, tests, and lint; report command results, including any failures.
6. Summarize decisions, changed files, test results, and open risks. **Stop after completing the stage and ask before proceeding.**
7. If EPUB.js does not behave as documented, create a minimal failing reproduction and explain the finding rather than building a speculative workaround across the codebase.

### First Copilot prompt (paste into VS Code Agent mode)

> Read `DESIGN.md` and `.github/copilot-instructions.md`. Implement **Stage 0 only**. Inspect the repository before making changes. Set up the project with the documented commands, create a working minimal UI and smoke tests, and update `README.md`. Run the checks and report what passed or failed. Do not start Stage 1. Ask me before proceeding.

### Prompt to advance a stage

> Read `DESIGN.md` and the existing code. Implement **Stage N only**, including its acceptance criteria and tests. Do not alter unrelated architecture. Run the documented checks, summarize changes and remaining risks, and stop for review.

## 12. Reference documentation (verify versions before coding)

- EPUB.js README: https://github.com/futurepress/epub.js
- EPUB.js API (CFI ranges, rendition and annotations): https://github.com/futurepress/epub.js/blob/master/documentation/md/API.md
- React Reader and `EpubView`: https://github.com/gerhardsletten/react-reader
- Cloudflare D1 migrations: https://developers.cloudflare.com/d1/reference/migrations/
- MDN IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- MDN storage persistence caveats: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria

**Final design principle:** the book is yours and stays on your device unless you choose to share it; the margin is the group's shared conversation.
