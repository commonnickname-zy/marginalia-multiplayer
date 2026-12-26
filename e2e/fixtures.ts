import {
  expect,
  test as base,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { SLOT_COUNT, slotToken } from './support/slots.mjs';

export const ORIGIN = 'http://localhost:5173';
/** The Worker serving the built app (see playwright.config.ts, `production` project). */
export const PRODUCTION_ORIGIN = 'http://127.0.0.1:8787';

/** Opens the Sign out window and confirms it. */
export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Yes, sign out' }).click();
  await expect(page.getByText(/private reading room/)).toBeVisible();
}

/** Redeems an invitation with the context's cookie jar, as the join page does. */
export const redeem = (
  context: BrowserContext,
  token: string,
  pseudonym: string,
  origin: string = ORIGIN,
) =>
  context.request.post(`${origin}/api/invitations/redeem`, {
    headers: { Origin: origin },
    data: { token, pseudonym },
  });

/** Owner-only: mints a one-use member invitation and returns its secret token. */
export async function createInvitation(
  owner: BrowserContext,
  origin: string = ORIGIN,
): Promise<string> {
  const response = await owner.request.post(`${origin}/api/invitations`, {
    headers: { Origin: origin },
    data: {},
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { invitation: { token: string } };
  return body.invitation.token;
}

/** A second reader in a separate browser context (separate cookies and IndexedDB). */
export async function joinAsMember(
  browser: Browser,
  owner: BrowserContext,
  pseudonym: string,
  origin: string = ORIGIN,
): Promise<{ context: BrowserContext; page: Page }> {
  const token = await createInvitation(owner, origin);
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
  });
  const response = await redeem(context, token, pseudonym, origin);
  expect(response.status()).toBe(201);
  return { context, page: await context.newPage() };
}

const CLAIMS = path.join('.wrangler', 'e2e', 'claims');

/**
 * Claims a seeded library that no other test (in any worker, repeat or retry) has used, by
 * atomically creating a marker file. Returns that library's owner invitation token.
 */
function claimOwnerToken(hint: number): string {
  for (let offset = 0; offset < SLOT_COUNT; offset += 1) {
    const slot = (hint * 500 + offset) % SLOT_COUNT;
    try {
      writeFileSync(path.join(CLAIMS, String(slot)), '', { flag: 'wx' });
      return slotToken(slot);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('All seeded E2E libraries are in use; raise SLOT_COUNT.');
}

interface Library {
  /** One-use owner invitation for this test's private, pre-seeded library. */
  ownerToken: string;
}

/**
 * Every test gets its own library. The default `page` is already signed in as its owner, so the
 * reader specs that predate accounts keep working unchanged.
 */
export const test = base.extend<{
  claimOwnerToken: () => string;
  library: Library;
  ownerPseudonym: string;
}>({
  // eslint-disable-next-line no-empty-pattern
  claimOwnerToken: async ({}, provide, testInfo) => {
    await provide(() => claimOwnerToken(testInfo.parallelIndex));
  },
  library: async ({ claimOwnerToken }, provide) => {
    await provide({ ownerToken: claimOwnerToken() });
  },
  ownerPseudonym: 'Owner',
  page: async ({ page, context, library, ownerPseudonym, baseURL }, provide) => {
    const response = await redeem(context, library.ownerToken, ownerPseudonym, baseURL ?? ORIGIN);
    expect(response.status(), 'owner invitation redeems').toBe(201);
    await provide(page);
  },
});

export { expect };
