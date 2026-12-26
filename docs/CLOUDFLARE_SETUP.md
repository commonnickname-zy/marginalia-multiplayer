# Cloudflare setup: what you need to do

This is the checklist for the first real deployment (Stage 7). It lists what only you can do (account, login, decisions) and what the commands do, so you do not need the chat history. Everything has been tested locally; nothing has been created on Cloudflare yet.

## What gets deployed

One Cloudflare Worker named `shared-marginalia` (see `wrangler.toml`) that does two things on the same address:

- serves the built app (`dist/`) as static assets, and
- answers `/api/*` requests, storing data in one D1 database (Cloudflare's SQLite).

The server stores pseudonyms, hashed invitation and session tokens, book metadata (title, author, SHA-256), shared notes (including quotations you chose to share), comments and the pictures pasted into them. It never stores EPUB files. Reading position, typography and your EPUB copies stay in each reader's browser.

Same origin matters: the session cookie is `__Host-session` (Secure, HttpOnly, SameSite=Strict), which browsers only accept over HTTPS with no cross-site setup. Do not put the app and the API on different addresses.

## What you need

1. **A Cloudflare account.** The free plan is enough for a group of fewer than ten people (Workers Free and D1 Free limits are far above this usage). Sign up at dash.cloudflare.com and verify your email. A payment method is not needed for the free plan.
2. **A way to sign in from the terminal.** You run `npx wrangler login` yourself. It opens a browser to authorise Wrangler on your account. Do not paste tokens or passwords into the chat.
3. **An address for the site.** Two options:
   - **`workers.dev` (simplest, free).** Your Worker will be at `https://shared-marginalia.<your-subdomain>.workers.dev`. The first deploy asks you to pick or register the `<your-subdomain>` part for your account (one-off, and it is public in every URL).
   - **Your own domain** that is already on Cloudflare (added as a "zone"). Then add a custom domain to the Worker in the dashboard (Workers & Pages, shared-marginalia, Settings, Domains & Routes). Only do this if you already own a domain.
4. **Node 20.9 or newer** (already what this project uses) and the repository checked out with `npm install` done. Wrangler is pinned to 4.86.0 because newer versions need Node 22.

Decide before starting: workers.dev or own domain, and the exact public address friends will use (the invitation links are built from it).

## Steps

Run these in the project folder, in PowerShell. Items marked **you** need your hands; the rest I can run once you have logged in.

1. **you:** `npx wrangler login`, then confirm with `npx wrangler whoami` that it shows your account.
2. Create the database: `npx wrangler d1 create shared-marginalia`.
   It prints a `database_id`. Put it in `wrangler.toml`, replacing `00000000-0000-0000-0000-000000000000`. (Wrangler may offer to edit the file for you; either way is fine. The id is not a secret and can be committed.)
3. Apply the migrations to the real database: `npx wrangler d1 migrations apply DB --remote`.
4. Build the app: `npm run build`.
5. Deploy: `npx wrangler deploy`.
   **you** on the first run: choose or register your `workers.dev` subdomain when asked. It prints the live address.
6. Create the owner invitation for the live database, using the address from step 5:
   `node scripts/bootstrap-owner.mjs --remote --origin https://shared-marginalia.<your-subdomain>.workers.dev`
   It prints a link ending in `/join#invite=...`. It works once and expires after 24 hours.
7. **you:** open that link in your browser, choose your pseudonym, and you are the owner. Then use **Members** to create one invitation link per friend (7 days by default, one use each) and send them privately.
8. Live checks I will run or ask you to confirm: an anonymous request to `/api/me` returns 401; the `__Host-session` cookie is set with Secure; the security headers and CSP are present; two different browsers can join and exchange notes; no request contains EPUB bytes; Members, Download export works.

If a step fails, record what was wrong and the fix in `docs/OPERATIONS.md`; the runbook is meant to be corrected by the first real deployment.

## Things worth knowing

- **Backups.** D1 keeps point-in-time history for a limited period on the free plan. The Members, Download export button gives you a JSON copy of members, books and threads. Restoring from it is manual, so download one occasionally.
- **Lost owner session.** Run step 6 again with `--member "Your pseudonym"` added; it prints a link that signs you back in. For friends who lose their browser session, make a sign-in link in Members (the key beside their name).
- **Rate limits** (writes, failed invitations, exports) key on Cloudflare's `CF-Connecting-IP`, which only exists on the real edge. This is checked for the first time in the live test.
- **Privacy notice.** Tell friends what is stored (the list above) and that shared quotations are readable by everyone in the library. The "Data held on the server" section of `docs/OPERATIONS.md` lists it.
- **Updating later.** After changes: `npm run build`, then `npx wrangler deploy`. If there are new files in `migrations/`, run step 3 first.
- **Removing everything.** Delete the Worker and the D1 database from the Cloudflare dashboard.
