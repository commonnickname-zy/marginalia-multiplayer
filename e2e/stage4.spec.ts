import { expect } from '@playwright/test';
import { ORIGIN, createInvitation, joinAsMember, redeem, test } from './fixtures';
import { EXPIRED_TOKEN, tokenFor } from './support/slots.mjs';
import { epubLeaks, fixtureSha256, importFixture, watchRequests } from './helpers';

const LANTERN = 'The Lantern Index (Synthetic Test Book)';
const NOT_VALID = /This invitation is not valid/;

const inviteUrl = (token: string) => `/join#invite=${token}`;

test.describe('invitation-only access', () => {
  test('an anonymous visitor sees only the invitation screen and gets 401 from every API route', async ({
    browser,
  }) => {
    const context = await browser.newContext({ baseURL: ORIGIN });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByText(/private reading room/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add EPUB' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Books' })).toHaveCount(0);

    for (const path of [
      '/api/me',
      '/api/library',
      '/api/library/export',
      '/api/books',
      '/api/members',
    ]) {
      expect((await context.request.get(`${ORIGIN}${path}`)).status(), path).toBe(401);
    }
    const attempt = await context.request.post(`${ORIGIN}/api/books`, {
      headers: { Origin: ORIGIN },
      data: { title: 'x', fileSha256: fixtureSha256 },
    });
    expect(attempt.status()).toBe(401);
    await context.close();
  });

  test('joining from a link removes the secret from the address bar and starts a hardened session', async ({
    browser,
    library,
  }) => {
    const context = await browser.newContext({ baseURL: ORIGIN });
    const page = await context.newPage();
    await page.goto(inviteUrl(library.ownerToken));

    await expect(page).toHaveURL(`${ORIGIN}/join`); // fragment is cleared immediately
    await page.getByLabel('Pseudonym').fill('Ada');
    await page.getByRole('button', { name: 'Join' }).click();

    await expect(page.getByTestId('account-pseudonym')).toHaveText('Ada');
    await expect(page).toHaveURL(`${ORIGIN}/`);
    expect(page.url()).not.toContain(library.ownerToken);

    const session = (await context.cookies()).find((cookie) => cookie.name === 'session');
    expect(session, 'session cookie is set').toBeDefined();
    expect(session).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
    // HttpOnly: the page's own script cannot read it. (Secure and the __Host- prefix apply only
    // to the deployed HTTPS configuration; local development runs over plain HTTP.)
    expect(await page.evaluate(() => document.cookie)).toBe('');

    // The session survives a reload; no new invitation is needed.
    await page.reload();
    await expect(page.getByTestId('account-pseudonym')).toHaveText('Ada');
    await context.close();
  });

  test('an invitation works once; reuse, unknown and expired tokens fail with the same message', async ({
    browser,
    library,
  }) => {
    const first = await browser.newContext({ baseURL: ORIGIN });
    expect((await redeem(first, library.ownerToken, 'First')).status()).toBe(201);

    const attempts = [library.ownerToken, tokenFor('never-issued'), EXPIRED_TOKEN];
    const messages: string[] = [];
    for (const token of attempts) {
      const context = await browser.newContext({ baseURL: ORIGIN });
      const page = await context.newPage();
      await page.goto(inviteUrl(token));
      await page.getByLabel('Pseudonym').fill('Latecomer');
      await page.getByRole('button', { name: 'Join' }).click();
      const alert = page.getByRole('alert');
      await expect(alert).toHaveText(NOT_VALID);
      messages.push((await alert.textContent()) ?? '');
      expect(await context.cookies()).toEqual([]);
      await context.close();
    }
    expect(new Set(messages).size).toBe(1);
    await first.close();
  });

  test('a link without a well-formed token explains itself and never calls the server', async ({
    browser,
  }) => {
    const context = await browser.newContext({ baseURL: ORIGIN });
    const page = await context.newPage();
    const requests = watchRequests(page);
    await page.goto('/join#invite=not-a-token');
    await expect(page.getByRole('alert')).toContainText('does not contain a valid invitation');
    expect(requests.filter((r) => new URL(r.url).pathname.startsWith('/api/'))).toEqual([]);
    await context.close();
  });

  test('a taken pseudonym is refused without using up the invitation', async ({
    page,
    browser,
  }) => {
    // `page` is signed in as the owner, "Owner"; invite a second person.
    const token = await createInvitation(page.context());
    const context = await browser.newContext({ baseURL: ORIGIN });
    const joiner = await context.newPage();
    await joiner.goto(inviteUrl(token));
    await joiner.getByLabel('Pseudonym').fill('owner'); // case-insensitive clash
    await joiner.getByRole('button', { name: 'Join' }).click();
    await expect(joiner.getByRole('alert')).toHaveText('That pseudonym is already taken.');

    await joiner.getByLabel('Pseudonym').fill('Marta');
    await joiner.getByRole('button', { name: 'Join' }).click();
    await expect(joiner.getByTestId('account-pseudonym')).toHaveText('Marta');
    await context.close();
  });
});

test.describe('shared shelf between members', () => {
  test('a book added by one member appears for another, while the file stays on the first device', async ({
    page,
    browser,
  }) => {
    const ownerRequests = watchRequests(page);
    await page.goto('/');
    await importFixture(page);
    await page.getByRole('button', { name: 'Back to shelf' }).click();
    await expect(page.getByRole('list', { name: 'Books' }).getByText(LANTERN)).toBeVisible();

    const { context, page: friend } = await joinAsMember(browser, page.context(), 'Marta');
    const friendRequests = watchRequests(friend);
    await friend.goto('/');
    const books = friend.getByRole('list', { name: 'Books' });
    await expect(books.getByText(LANTERN)).toBeVisible();
    await expect(books.getByText('Not on this device')).toBeVisible();
    await expect(page.getByTestId('account-pseudonym')).toHaveText('Owner');
    await expect(friend.getByTestId('account-pseudonym')).toHaveText('Marta');

    // Nothing resembling the book file crossed the network from either browser.
    expect(epubLeaks(ownerRequests)).toEqual([]);
    expect(epubLeaks(friendRequests)).toEqual([]);

    // The server knows the hash and metadata, and nothing else about the book.
    const listing = await context.request.get(`${ORIGIN}/api/books`);
    const body = (await listing.json()) as { books: Record<string, unknown>[] };
    expect(body.books).toHaveLength(1);
    expect(Object.keys(body.books[0]!).sort()).toEqual([
      'addedAt',
      'author',
      'fileSha256',
      'id',
      'noteCount',
      'title',
    ]);
    expect(body.books[0]!['fileSha256']).toBe(fixtureSha256);
    await context.close();
  });

  test('libraries are isolated from one another', async ({ page, browser, claimOwnerToken }) => {
    await page.goto('/');
    await importFixture(page);
    await page.getByRole('button', { name: 'Back to shelf' }).click();
    await expect(page.getByRole('list', { name: 'Books' })).toBeVisible();

    const other = await browser.newContext({ baseURL: ORIGIN });
    expect((await redeem(other, claimOwnerToken(), 'Zed')).status()).toBe(201);
    const listing = await other.request.get(`${ORIGIN}/api/books`);
    expect(await listing.json()).toEqual({ books: [] });
    await other.close();
  });
});

test.describe('membership', () => {
  test('revoking a member ends their access immediately', async ({ page, browser }) => {
    const { context, page: friend } = await joinAsMember(browser, page.context(), 'Marta');
    await friend.goto('/');
    await expect(friend.getByTestId('account-pseudonym')).toHaveText('Marta');

    await page.goto('/');
    await page.getByRole('button', { name: 'Members' }).click();
    await page.getByRole('button', { name: 'Revoke Marta' }).click();
    await page.getByRole('button', { name: 'Confirm: revoke Marta' }).click();
    await expect(
      page.locator('.members__row', { hasText: 'Marta' }).filter({ hasText: 'revoked' }),
    ).toBeVisible();

    expect((await context.request.get(`${ORIGIN}/api/books`)).status()).toBe(401);
    await friend.reload();
    await expect(friend.getByText(/private reading room/)).toBeVisible();
    await context.close();
  });

  test('members cannot manage invitations or other members', async ({ page, browser }) => {
    const { context } = await joinAsMember(browser, page.context(), 'Marta');
    const invite = await context.request.post(`${ORIGIN}/api/invitations`, {
      headers: { Origin: ORIGIN },
      data: {},
    });
    expect(invite.status()).toBe(403);
    expect((await context.request.get(`${ORIGIN}/api/members`)).status()).toBe(403);
    await context.close();
  });

  test('state-changing requests from another origin are refused', async ({ page }) => {
    const response = await page.context().request.post(`${ORIGIN}/api/invitations`, {
      headers: { Origin: 'https://evil.example' },
      data: {},
    });
    expect(response.status()).toBe(403);
  });

  test('signing out ends the session on the server', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByText(/private reading room/)).toBeVisible();
    expect((await page.context().request.get(`${ORIGIN}/api/me`)).status()).toBe(401);
  });
});
