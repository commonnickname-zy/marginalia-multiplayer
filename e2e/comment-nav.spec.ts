import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { CH1_FIRST, CH3_TITLE, importFixture, renderedText, selectParagraph } from './helpers';

const CH2_FIRST = 'The ledger had no accounts';
const CH3_FIRST = 'By the third week';

/** Where a paragraph starts, as a fraction of the reading surface's height; null if not rendered. */
const place = (page: Page, prefix: string) =>
  page.evaluate((startsWith) => {
    const host = document.querySelector('.reader-host')!.getBoundingClientRect();
    for (const frame of document.querySelectorAll('iframe')) {
      const paragraph = [...(frame.contentDocument?.querySelectorAll('p') ?? [])].find((p) =>
        p.textContent?.startsWith(startsWith),
      );
      if (!paragraph) continue;
      const top = frame.getBoundingClientRect().top + paragraph.getBoundingClientRect().top;
      return (top - host.top) / host.height;
    }
    return null;
  }, prefix);

const onScreen = async (page: Page, prefix: string) => {
  const at = await place(page, prefix);
  return at !== null && at > -0.02 && at < 0.9;
};

async function addNote(page: Page, prefix: string, body: string, button: string) {
  await selectParagraph(page, prefix);
  await page.getByRole('button', { name: 'Add note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByRole('textbox', { name: 'Your note' }).fill(body);
  await dialog.getByRole('button', { name: button }).click();
  await expect(page.locator('.margin-preview', { hasText: body })).toBeVisible();
}

test('the arrows cover neither the notes nor "Add note"', async ({ page }) => {
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);
  await addNote(page, CH1_FIRST, 'A first note', 'Save privately');

  // Whatever line is selected, at the very top of the surface or the bottom, the action is free.
  const paragraphs = await page.evaluate(() => {
    const host = document.querySelector('.reader-host')!.getBoundingClientRect();
    const texts: string[] = [];
    for (const frame of document.querySelectorAll('iframe')) {
      for (const p of frame.contentDocument?.querySelectorAll('p') ?? []) {
        const top = frame.getBoundingClientRect().top + p.getBoundingClientRect().top;
        if (top > host.top && top < host.bottom - 20) texts.push(p.textContent!.slice(0, 40));
      }
    }
    return texts;
  });
  const covered = (selector: string) =>
    page.locator(selector).evaluateAll((elements) => {
      const boxes = [...document.querySelectorAll('.comment-nav__arrow')].map((arrow) =>
        arrow.getBoundingClientRect(),
      );
      return elements.filter((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return boxes.some((box) => top < box.bottom - 0.5 && bottom > box.top + 0.5);
      }).length;
    });
  const scrollTo = (prefix: string, where: number) =>
    page.evaluate(
      ({ startsWith, at }) => {
        const container = document.querySelector('.epub-container')!;
        const host = container.getBoundingClientRect();
        for (const frame of document.querySelectorAll('iframe')) {
          for (const p of frame.contentDocument?.querySelectorAll('p') ?? []) {
            if (!p.textContent?.startsWith(startsWith)) continue;
            const top = frame.getBoundingClientRect().top + p.getBoundingClientRect().top;
            container.scrollTop += top - host.top - (at < 0 ? host.height + at : at);
          }
        }
      },
      { startsWith: prefix, at: where },
    );
  const target = paragraphs.at(-1)!;
  for (const at of [3, -20]) {
    await scrollTo(target, at);
    await selectParagraph(page, target);
    await expect(page.getByRole('button', { name: 'Add note' })).toBeVisible();
    await expect.poll(() => covered('.margin-action'), { message: `line at ${at}` }).toBe(0);
    await page.getByRole('button', { name: 'Add note' }).click();
    await page.keyboard.press('Escape');
  }
});

test('previous and next walk every note in book order', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto('/');
  await importFixture(page);
  await expect.poll(() => renderedText(page)).toContain(CH1_FIRST);

  const nav = page.getByRole('group', { name: 'Note navigation' });
  const status = nav.getByRole('status');
  const next = nav.getByRole('button', { name: 'Next note' });
  const previous = nav.getByRole('button', { name: 'Previous note' });
  const chapters = page.getByRole('navigation', { name: 'Chapters' });
  await expect(status).toHaveText('No notes');
  await expect(next).toHaveCount(0);

  // Written out of book order.
  await chapters.getByRole('button', { name: CH3_TITLE }).click();
  await addNote(page, CH3_FIRST, 'Third in the book', 'Post to group');
  await chapters.getByRole('button', { name: 'The Lamplighter' }).click();
  await addNote(page, CH1_FIRST, 'First in the book', 'Save privately');
  await chapters.getByRole('button', { name: 'The Ledger of Small Things' }).click();
  await addNote(page, CH2_FIRST, 'Second in the book', 'Save privately');
  await chapters.getByRole('button', { name: 'The Lamplighter' }).click();
  await expect.poll(() => onScreen(page, CH1_FIRST)).toBe(true);

  const arrive = async (index: number, prefix: string, body: string) => {
    await expect(status).toHaveText(`${index} of 3`);
    const preview = page.locator('.margin-preview', { hasText: body });
    await expect(preview).toHaveAttribute('data-emphasised', 'true');
    await expect(preview.locator('.margin-preview__number')).toHaveText(`${index} of 3`);
    await expect.poll(() => onScreen(page, prefix)).toBe(true);
  };

  // Up is at the top of the notes column and down at its bottom; neither looks like a button.
  const column = (await page.locator('.app-margin').boundingBox())!;
  const up = (await previous.boundingBox())!;
  const down = (await next.boundingBox())!;
  expect(up.x).toBeGreaterThan(column.x);
  expect(up.y - column.y).toBeLessThan(8);
  expect(column.y + column.height - (down.y + down.height)).toBeLessThan(8);
  for (const arrow of [previous, next]) {
    await expect(arrow).toHaveCSS('border-top-width', '0px');
    await expect(arrow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }

  await next.click();
  await arrive(1, CH1_FIRST, 'First in the book');
  await next.click();
  await arrive(2, CH2_FIRST, 'Second in the book');
  await next.click();
  await arrive(3, CH3_FIRST, 'Third in the book');

  // The passage sits about a quarter down and stays there while chapters around it load.
  const landed = (await place(page, CH3_FIRST))!;
  expect(landed).toBeGreaterThan(0.15);
  expect(landed).toBeLessThan(0.35);
  await page.waitForTimeout(800);
  expect(Math.abs((await place(page, CH3_FIRST))! - landed)).toBeLessThan(0.01);

  // It stops at the last note: the arrow is greyed out, and the shortcut does nothing either.
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await page.keyboard.press('Alt+Shift+N');
  await arrive(3, CH3_FIRST, 'Third in the book');
  // The wheel still scrolls the book with the pointer on the greyed-out arrow.
  const scrollTop = () => page.locator('.epub-container').evaluate((c) => c.scrollTop);
  const start = await scrollTop();
  await page.mouse.move(down.x + down.width / 2, down.y + down.height / 2);
  await page.mouse.wheel(0, -40);
  await expect.poll(async () => Math.abs(start - (await scrollTop()) - 40)).toBeLessThan(3);

  await previous.click();
  await arrive(2, CH2_FIRST, 'Second in the book');
  await expect(next).toBeEnabled();
  await previous.click();
  await arrive(1, CH1_FIRST, 'First in the book');
  await expect(previous).toBeDisabled();
  await next.click();
  await arrive(2, CH2_FIRST, 'Second in the book');
  await next.click();
  await arrive(3, CH3_FIRST, 'Third in the book');

  // A reply does not change the numbers. The number sits in the note's bottom right corner.
  const third = page.locator('.margin-preview', { hasText: 'Third in the book' });
  await third.click();
  const thread = page.getByRole('dialog', { name: 'Note thread' });
  await thread.getByRole('textbox', { name: 'Reply' }).fill('A reply');
  await thread.getByRole('button', { name: 'Post reply' }).click();
  await expect(thread.locator('.thread__body')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(thread).toBeHidden();
  await expect(third).toContainText('1 reply');
  const number = third.locator('.margin-preview__number');
  await expect(number).toHaveText('3 of 3');
  const card = (await third.boundingBox())!;
  const corner = (await number.boundingBox())!;
  expect(corner.height).toBeLessThan(card.height / 2);
  expect(card.x + card.width - (corner.x + corner.width)).toBeLessThan(12);
  expect(card.y + card.height - (corner.y + corner.height)).toBeLessThan(10);
  expect(corner.y + corner.height).toBeLessThanOrEqual(card.y + card.height);

  // The shortcut also works with the focus inside the book text.
  await selectParagraph(page, CH3_FIRST);
  await page.keyboard.press('Alt+Shift+P');
  await arrive(2, CH2_FIRST, 'Second in the book');

  // After scrolling away by hand, "next" continues from where the reader is.
  await chapters.getByRole('button', { name: CH3_TITLE }).click();
  await expect(status).toHaveText('3 notes');
  await next.click();
  await arrive(3, CH3_FIRST, 'Third in the book');

  expect(errors).toEqual([]);
});
