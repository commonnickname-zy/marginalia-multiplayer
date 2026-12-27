# Cloudflare setup: what you need to do

This is the checklist for the first real deployment (Stage 7). It lists what only you can do (account, login, decisions) and what the commands do, so you do not need the chat history. The steps were rehearsed on a clean copy of the project, with a local database in place of Cloudflare's. Nothing has been created on Cloudflare yet.

## What gets deployed

One Cloudflare Worker named `marginalia-multiplayer` (see `wrangler.toml`) that does two things on the same address:

- serves the built app (`dist/`) as static assets, and
- answers `/api/*` requests, storing data in one D1 database (Cloudflare's SQLite).

The server stores pseudonyms, hashed invitation and session tokens, book metadata (title, author, SHA-256), shared notes (including quotations you chose to share), comments and the pictures pasted into them. It never stores EPUB files. Reading position, typography and your EPUB copies stay in each reader's browser.

Same origin matters: the session cookie is `__Host-session` (Secure, HttpOnly, SameSite=Strict), which browsers only accept over HTTPS with no cross-site setup. Do not put the app and the API on different addresses.

## What you need

1. **A Cloudflare account.** The free plan is enough for a group of fewer than ten people (Workers Free and D1 Free limits are far above this usage). Sign up at dash.cloudflare.com and verify your email. The account is only visible to you, but use one that is yours and not an employer's: whoever controls it controls the data. A payment method is not needed for the free plan.
2. **A way to sign in from the terminal.** You run `npx wrangler login` yourself. It opens a browser to authorise Wrangler on your account. Do not paste tokens or passwords into the chat.
3. **An address for the site.** Two options:
   - **`workers.dev` (simplest, free).** Your Worker will be at `https://marginalia-multiplayer.<your-subdomain>.workers.dev`. The first deploy asks you to pick or register the `<your-subdomain>` part for your account. It is in every link you send, so choose one that does not give away your name, and do not accept a suggestion without reading it. (It can be changed in the dashboard, but that breaks links already sent and signs everyone out.)
   - **Your own domain** that is already on Cloudflare (added as a "zone"). Then add a custom domain to the Worker in the dashboard (Workers & Pages, marginalia-multiplayer, Settings, Domains & Routes). Only do this if you already own a domain.
4. **Node 20.9 or newer** (already what this project uses) and the repository checked out with `npm install` done. Wrangler is pinned to 4.86.0 because newer versions need Node 22.

Decide before starting:

- **workers.dev or own domain**, and the exact public address friends will use (the invitation links are built from it). Signing in and the books kept in the browser belong to that address: after a move everyone needs a sign-in link and has to import their books again.
- **Where the database lives.** This cannot be changed later. Add `--location weur` (Western Europe) or another hint to step 2 to have it near you, or `--jurisdiction eu` to have it guaranteed to stay in the EU. Without either, Cloudflare picks a place near whoever runs the command.

## Steps

Run these in the project folder, in PowerShell, with `main` checked out and `npm install` done. Items marked **you** need your hands; the rest I can run once you have logged in.

1. **you:** `npx wrangler login`, then confirm with `npx wrangler whoami` that it shows the account you mean to use.
2. Create the database: `npx wrangler d1 create marginalia-multiplayer --location weur` (or as decided above).
   It prints a `database_id`. Put it in `wrangler.toml` as `database_id`, replacing the zeros. Leave `preview_database_id` alone: local data is kept under it. If Wrangler offers to add it to the file for you, say no: it would add a second entry beside the one that is there. The id is not a secret and can be committed.
3. Apply the migrations to the real database: `npx wrangler d1 migrations apply DB --remote`.
4. Build the app: `npm run build`.
5. Deploy: `npx wrangler deploy`.
   **you** on the first run: choose or register your `workers.dev` subdomain when asked. It prints the live address.
6. Create the owner invitation for the live database, using the address from step 5:
   `node scripts/bootstrap-owner.mjs --remote --origin https://marginalia-multiplayer.<your-subdomain>.workers.dev`
   It prints a link ending in `/join#invite=...`. It works once and expires after 24 hours.
7. **you:** open that link in your browser, choose your pseudonym, and you are the owner. Then use **Members** to create one invitation link per friend (7 days by default, one use each) and send them privately.
8. Check it from outside: `node scripts/check-live.mjs https://marginalia-multiplayer.<your-subdomain>.workers.dev`. It signs in nowhere and changes nothing. It checks that the app is served with its security headers, that every private route answers 401 (which also shows that the database is reachable and has its tables), and that requests from other sites are refused.
9. Checks that need someone signed in, which I will run or ask you to confirm: the `__Host-session` cookie is Secure; two different browsers can join and exchange notes; **a note with four large pictures can be posted** (see the 10 ms below); no request contains EPUB bytes; Members, Download export works; a sign-in link brings the owner back.

If a step fails, record what was wrong and the fix in `docs/OPERATIONS.md`; the runbook is meant to be corrected by the first real deployment.

## Limits of the free plan

As documented by Cloudflare in December 2026, with what this app needs:

| Limit                  | Free plan                        | This app                                                      |
| ---------------------- | -------------------------------- | ------------------------------------------------------------- |
| Requests               | 100,000 a day                    | far fewer for ten readers                                     |
| Computing time         | 10 ms a request                  | about 3 ms for the heaviest, a note with four 100 KB pictures |
| Database size          | 500 MB                           | text is negligible; about 1000 full-size pictures make 100 MB |
| Restoring the database | to any moment of the last 7 days | `npx wrangler d1 time-travel --help`                          |
| Logs                   | 0.5 GB a day, kept up to 7 days  | only server errors are logged                                 |

The computing time was measured on a developer machine, not on Cloudflare. If requests fail there with "error code: 1102", they took too long; the paid plan (5 USD a month when this was written) lifts that limit.

## Things worth knowing

- **Backups.** D1 can go back to any moment of the last 7 days on the free plan. The Members, Download export button gives you a JSON copy of members, books and threads. Restoring from it is manual, so download one occasionally.
- **Lost owner session.** Run step 6 again with `--member "Your pseudonym"` added; it prints a link that signs you back in. For friends who lose their browser session, make a sign-in link in Members (the key beside their name).
- **Rate limits** (writes, failed invitations, exports) key on Cloudflare's `CF-Connecting-IP`, which only exists on the real edge. This is checked for the first time in the live test.
- **Logs.** Workers & Pages, marginalia-multiplayer, Logs shows server errors with the reference readers see (`docs/OPERATIONS.md`, "Looking into an error report"). Cloudflare's own record of each request is switched off in `wrangler.toml`, because it holds the readers' IP addresses.
- **Versions.** Preview addresses, which would make every uploaded version public under its own address, are switched off in `wrangler.toml`.
- **Privacy notice.** Tell friends what is stored (the list above) and that shared quotations are readable by everyone in the library. The "Data held on the server" section of `docs/OPERATIONS.md` lists it.
- **Updating later.** After changes: `npm run build`, then `npx wrangler deploy`. If there are new files in `migrations/`, run step 3 first. To undo a bad deploy: `npx wrangler rollback` (it does not undo migrations).
- **Removing everything.** Delete the Worker and the D1 database from the Cloudflare dashboard.
