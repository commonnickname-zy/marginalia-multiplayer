import type { BrowserContext, Page } from '@playwright/test';
import { ORIGIN, expect, joinAsMember, redeem, test } from './fixtures';
import {
  CH1_FIRST,
  apiPaths,
  epubLeaks,
  importFixture,
  renderedText,
  selectParagraph,
  watchRequests,
} from './helpers';

const P1 = 'At the edge of the salt marsh';
const P2 = 'Marta arrived on the evening ferry';
const IGNORED_CONSOLE = /unload is not allowed/; // EPUB.js registers an unload handler in each frame
const sameOrigin = { Origin: ORIGIN };

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !IGNORED_CONSOLE.test(message.text())) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function openBook(page: Page) {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
}

const preview = (page: Page, text: string) => page.locator('.margin-preview', { hasText: text });
const thread = (page: Page) => page.getByRole('dialog', { name: 'Note thread' });
const refresh = (page: Page) => page.getByRole('button', { name: 'Refresh notes' }).click();

/** First visual line of a paragraph in outer-document coordinates, measured from the iframe DOM. */
function passageTop(page: Page, prefix: string): Promise<number | null> {
  return page.evaluate((startsWith) => {
    for (const frame of document.querySelectorAll('iframe')) {
      const doc = frame.contentDocument;
      const paragraph = [...(doc?.querySelectorAll('p') ?? [])].find((p) =>
        p.textContent?.startsWith(startsWith),
      );
      if (!doc || !paragraph) continue;
      const range = doc.createRange();
      range.selectNodeContents(paragraph);
      const first = range.getClientRects()[0];
      return first ? frame.getBoundingClientRect().top + first.top : null;
    }
    return null;
  }, prefix);
}

/** The preview sits within 2px of its passage's first line (waits for scrolling to settle). */
async function expectAligned(page: Page, prefix: string, text: string) {
  await expect(preview(page, text)).toBeVisible();
  await expect
    .poll(
      async () => {
        const top = await passageTop(page, prefix);
        const box = await preview(page, text).boundingBox();
        return top === null || !box ? Infinity : Math.abs(box.y - top);
      },
      { message: `"${text}" is aligned with the paragraph starting "${prefix}"` },
    )
    .toBeLessThanOrEqual(2);
}

async function compose(page: Page, prefix: string, body: string) {
  await selectParagraph(page, prefix);
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  return dialog;
}

async function postToGroup(page: Page, prefix: string, body: string) {
  const dialog = await compose(page, prefix, body);
  await dialog.getByRole('button', { name: 'Post to group' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(preview(page, body)).toBeVisible();
}

async function savePrivately(page: Page, prefix: string, body: string) {
  const dialog = await compose(page, prefix, body);
  await dialog.getByRole('button', { name: 'Save privately' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(preview(page, body)).toBeVisible();
}

async function friendReads(browser: Parameters<typeof joinAsMember>[0], owner: BrowserContext) {
  const { context, page } = await joinAsMember(browser, owner, 'Marta');
  await openBook(page);
  return { context, page };
}

test.describe('shared annotation threads', () => {
  test('a posted note appears for another member at the same passage, and replies and edits sync', async ({
    page,
    browser,
  }) => {
    const errors = trackErrors(page);
    const ownerRequests = watchRequests(page);
    await openBook(page);
    await postToGroup(page, P1, 'Why a single lantern?');
    await expectAligned(page, P1, 'Why a single lantern?');

    const { context, page: friend } = await friendReads(browser, page.context());
    const friendRequests = watchRequests(friend);
    await friend.reload();
    await importFixture(friend);
    await expectAligned(friend, P1, 'Why a single lantern?');
    await expect(preview(friend, 'Why a single lantern?')).toContainText('Owner');

    // The friend replies in the floating thread; they cannot edit or delete the owner's words.
    await preview(friend, 'Why a single lantern?').click();
    await expect(thread(friend).getByRole('button', { name: /^(Edit|Delete|Remove)/ })).toHaveCount(
      0,
    );
    await thread(friend).getByRole('textbox', { name: 'Reply' }).fill('Because it never goes out.');
    await thread(friend).getByRole('button', { name: 'Post reply' }).click();
    await expect(
      thread(friend).locator('.thread__body', { hasText: 'Because it never goes out.' }),
    ).toBeVisible();
    await friend.keyboard.press('Escape');

    // The owner sees it after refreshing, and edits their own note.
    await refresh(page);
    await expect(preview(page, 'Why a single lantern?')).toContainText('1 reply');
    await preview(page, 'Why a single lantern?').click();
    await expect(thread(page).getByText('Because it never goes out.')).toBeVisible();
    await thread(page).getByRole('button', { name: 'Edit comment by Owner' }).click();
    await thread(page).getByRole('textbox', { name: 'Edit comment' }).fill('Why only one lantern?');
    await thread(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(thread(page).getByText('(edited)')).toBeVisible();
    await page.keyboard.press('Escape');

    await refresh(friend);
    await expect(preview(friend, 'Why only one lantern?')).toBeVisible();
    await preview(friend, 'Why only one lantern?').click();
    await expect(thread(friend).getByText('(edited)')).toBeVisible();

    // Quotations and note text travel as JSON; no EPUB bytes ever do.
    expect(epubLeaks(ownerRequests)).toEqual([]);
    expect(epubLeaks(friendRequests)).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('notes at different passages each stay aligned for both members', async ({
    page,
    browser,
  }) => {
    await openBook(page);
    await postToGroup(page, P1, 'Owner on the first paragraph');
    const { context, page: friend } = await friendReads(browser, page.context());
    await postToGroup(friend, P2, 'Marta on the second paragraph');

    for (const reader of [page, friend]) {
      await refresh(reader);
      await expectAligned(reader, P1, 'Owner on the first paragraph');
      await expectAligned(reader, P2, 'Marta on the second paragraph');
      await expect(reader.locator('.margin-preview')).toHaveCount(2);
    }
    // Each writer has their own colour on every device.
    const colour = (reader: Page, text: string) =>
      preview(reader, text)
        .locator('.margin-preview__author')
        .evaluate((name) => getComputedStyle(name).color);
    expect(await colour(page, 'Owner on the first paragraph')).toBe(
      await colour(friend, 'Owner on the first paragraph'),
    );
    await context.close();
  });

  test('the owner can remove a member comment; the thread disappears for everyone', async ({
    page,
    browser,
  }) => {
    await openBook(page);
    const { context, page: friend } = await friendReads(browser, page.context());
    await postToGroup(friend, P1, 'Off-topic remark');

    await refresh(page);
    await preview(page, 'Off-topic remark').click();
    await expect(thread(page).getByRole('button', { name: /^Edit/ })).toHaveCount(0);
    await thread(page).getByRole('button', { name: 'Remove comment by Marta' }).click();
    await thread(page).getByRole('button', { name: 'Remove comment' }).click();
    await expect(thread(page)).toHaveCount(0);
    await expect(preview(page, 'Off-topic remark')).toHaveCount(0);

    await refresh(friend);
    await expect(preview(friend, 'Off-topic remark')).toHaveCount(0);
    await context.close();
  });

  test('deleting a comment that has replies leaves a tombstone, not the old text', async ({
    page,
    browser,
  }) => {
    await openBook(page);
    await postToGroup(page, P1, 'Soon to be deleted');
    const { context, page: friend } = await friendReads(browser, page.context());
    await preview(friend, 'Soon to be deleted').click();
    await thread(friend).getByRole('textbox', { name: 'Reply' }).fill('A reply stays');
    await thread(friend).getByRole('button', { name: 'Post reply' }).click();
    await expect(
      thread(friend).locator('.thread__body', { hasText: 'A reply stays' }),
    ).toBeVisible();

    await refresh(page);
    await preview(page, 'Soon to be deleted').click();
    await thread(page).getByRole('button', { name: 'Delete comment by Owner' }).click();
    await thread(page).getByRole('button', { name: 'Delete comment' }).click();
    await expect(thread(page).getByText('This comment was deleted.')).toBeVisible();

    await friend.keyboard.press('Escape');
    await refresh(friend);
    await expect(friend.getByText('Soon to be deleted')).toHaveCount(0);
    await expect(preview(friend, 'A reply stays')).toBeVisible();
    await context.close();
  });
});

test.describe('connection and publishing', () => {
  test('shared notes become read-only while the server is unreachable, then recover', async ({
    page,
    browser,
  }) => {
    await openBook(page);
    await postToGroup(page, P1, 'Already shared');
    const { context, page: friend } = await friendReads(browser, page.context());
    await preview(friend, 'Already shared').click();
    await expect(thread(friend).getByRole('textbox', { name: 'Reply' })).toBeVisible();

    const isApi = (url: URL) => url.pathname.startsWith('/api/');
    await friend.route(isApi, (route) => route.abort('connectionrefused'));
    // The open thread covers the sidebar, so the window regaining focus triggers the refresh.
    await friend.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(friend.getByText(/^Offline\. The shared notes already loaded/)).toBeVisible();
    // What was on screen stays; writing is off; the reader keeps working.
    await expect(preview(friend, 'Already shared')).toBeVisible();
    await expect(thread(friend).getByText(/You are offline/)).toBeVisible();
    await expect(thread(friend).getByRole('textbox', { name: 'Reply' })).toHaveCount(0);
    await friend.keyboard.press('Escape');
    const dialog = await compose(friend, P2, 'Written offline');
    await expect(dialog.getByRole('button', { name: 'Post to group' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Save privately' }).click();
    await expect(preview(friend, 'Written offline')).toHaveAttribute('data-source', 'private');

    await friend.unroute(isApi);
    await refresh(friend);
    await expect(friend.getByText(/^Offline\./)).toHaveCount(0);
    await context.close();
  });

  test('a book held here still opens when the server is down from the start', async ({ page }) => {
    await openBook(page);
    await savePrivately(page, P1, 'Kept on this device');

    const isApi = (url: URL) => url.pathname.startsWith('/api/');
    await page.route(isApi, (route) => route.abort('connectionrefused'));
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('You are offline');
    await page.getByRole('list', { name: 'Books' }).getByRole('button').click();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
    await expectAligned(page, P1, 'Kept on this device');

    // Back online with a session that has ended meanwhile, it closes again.
    await page.unroute(isApi);
    await page.context().clearCookies();
    await page.reload();
    await expect(page.getByText(/need an invitation link/)).toBeVisible();
  });

  test('private notes stay on the device until published, then become shared and local copies go', async ({
    page,
    browser,
  }) => {
    const requests = watchRequests(page);
    await openBook(page);
    await savePrivately(page, P1, 'My secret thought');
    await expect(preview(page, 'My secret thought')).toHaveAttribute('data-source', 'private');
    // Only shelf metadata has been written to the server so far.
    const writes = requests.filter((r) => r.method !== 'GET' && !r.url.endsWith('/api/books'));
    expect(writes).toEqual([]);

    const { context, page: friend } = await friendReads(browser, page.context());
    await expect(friend.locator('.margin-preview')).toHaveCount(0);

    await page.getByRole('button', { name: 'Publish 1 private note…' }).click();
    await expect(page.getByRole('group', { name: 'Confirm publishing' })).toContainText(
      'visible to everyone in this library',
    );
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Published 1 of 1 private note.')).toBeVisible();
    await expect(preview(page, 'My secret thought')).toHaveAttribute('data-source', 'shared');

    await refresh(friend);
    await expect(preview(friend, 'My secret thought')).toBeVisible();

    // After a reload nothing is duplicated: the local copy was removed.
    await page.reload();
    await importFixture(page);
    await expect(preview(page, 'My secret thought')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Publish/ })).toHaveCount(0);
    expect(epubLeaks(requests)).toEqual([]);
    expect(apiPaths(requests)).toContain('/api/books/:id/annotations');
    await context.close();
  });
});

test.describe('access to shared notes', () => {
  test('annotations are invitation-only and never cross libraries', async ({
    page,
    browser,
    claimOwnerToken,
  }) => {
    await openBook(page);
    await postToGroup(page, P1, 'Library one only');

    const books = (await (await page.context().request.get(`${ORIGIN}/api/books`)).json()) as {
      books: { id: string; noteCount: number }[];
    };
    const bookId = books.books[0]!.id;
    expect(books.books[0]!.noteCount).toBe(1);
    const listing = (await (
      await page.context().request.get(`${ORIGIN}/api/books/${bookId}/annotations`)
    ).json()) as { annotations: { id: string; comments: { id: string }[] }[] };
    const annotation = listing.annotations[0]!;
    const commentId = annotation.comments[0]!.id;

    // Anonymous: refused.
    const anonymous = await browser.newContext({ baseURL: ORIGIN });
    expect(
      (await anonymous.request.get(`${ORIGIN}/api/books/${bookId}/annotations`)).status(),
    ).toBe(401);
    await anonymous.close();

    // A member of another library cannot see, reply to, edit or delete anything.
    const other = await browser.newContext({ baseURL: ORIGIN });
    expect((await redeem(other, claimOwnerToken(), 'Zed')).status()).toBe(201);
    const request = other.request;
    expect((await request.get(`${ORIGIN}/api/books/${bookId}/annotations`)).status()).toBe(404);
    expect(
      (
        await request.post(`${ORIGIN}/api/annotations/${annotation.id}/comments`, {
          headers: sameOrigin,
          data: { id: crypto.randomUUID(), body: 'intruder' },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await request.patch(`${ORIGIN}/api/comments/${commentId}`, {
          headers: sameOrigin,
          data: { body: 'hacked', version: 1 },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await request.delete(`${ORIGIN}/api/comments/${commentId}`, { headers: sameOrigin })
      ).status(),
    ).toBe(404);
    await other.close();

    // The author field is never taken from the client.
    const forged = await page.context().request.post(`${ORIGIN}/api/books/${bookId}/annotations`, {
      headers: sameOrigin,
      data: {
        id: crypto.randomUUID(),
        commentId: crypto.randomUUID(),
        cfiRange: 'epubcfi(/6/2!/4/2,/1:0,/1:5)',
        quote: 'q',
        body: 'forged',
        authorId: 'someone-else',
      },
    });
    expect(forged.status()).toBe(201);
    const after = (await (
      await page.context().request.get(`${ORIGIN}/api/books/${bookId}/annotations`)
    ).json()) as { annotations: { authorId: string; comments: { body: string }[] }[] };
    const forgedNote = after.annotations.find((a) => a.comments[0]?.body === 'forged');
    expect(forgedNote?.authorId).toBeDefined();
    expect(forgedNote?.authorId).not.toBe('someone-else');
  });
});
