import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteThread } from '../src/annotations/threads';
import { OverviewStrip } from '../src/overview/OverviewStrip';
import { FakeReader } from './fakeReader';

const chapter = (index: number) => ({
  index,
  textLength: 1000,
  imageOffsets: [] as number[],
  chapterStarts: index === 1 ? [] : [{ textOffset: 0, imagesBefore: 0 }],
});

const thread = (id: string, cfiRange: string): NoteThread => ({
  id,
  cfiRange,
  quote: 'q',
  authorKey: 'someone',
  pseudonym: 'Someone',
  color: null,
  createdAt: '2024-01-01T00:00:00.000Z',
  comments: [],
});

/** jsdom has no layout: the strip is 800px tall. */
function stubGeometry() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    top: 100,
    bottom: 900,
    left: 0,
    right: 16,
    x: 0,
    y: 100,
    width: 16,
    height: 800,
    toJSON: () => ({}),
  }));
  HTMLElement.prototype.setPointerCapture = vi.fn();
}

/** jsdom has no PointerEvent, so `fireEvent.pointerDown` would drop the coordinates. */
function pressStrip(clientY: number) {
  fireEvent(
    screen.getByTestId('overview'),
    new MouseEvent('pointerdown', { bubbles: true, button: 0, clientY }),
  );
}

describe('overview strip', () => {
  let reader: FakeReader;
  beforeEach(() => {
    stubGeometry();
    reader = new FakeReader();
    reader.outline = [0, 1, 2, 3].map(chapter); // 1600px estimated
    reader.metrics = { scrollTop: 0, viewportHeight: 400, viewportTop: 0, sections: [] };
    reader.locations = [
      { id: 'a', index: 1, textOffset: 0 }, // 400 of 1600
      { id: 'b', index: 3, textOffset: 500 }, // 1400 of 1600
    ];
  });
  afterEach(() => vi.restoreAllMocks());

  const threads = [thread('a', 'epubcfi(/6/4!/4/2)'), thread('b', 'epubcfi(/6/8!/4/2)')];

  async function renderStrip() {
    const view = render(<OverviewStrip adapter={reader} ready threads={threads} />);
    await waitFor(() => expect(view.container.querySelector('.overview__viewport')).not.toBeNull());
    await waitFor(() => expect(view.container.querySelectorAll('.overview__mark')).toHaveLength(2));
    return view;
  }

  it('shows the visible part of the book and a mark for each comment', async () => {
    const { container } = await renderStrip();
    const viewport = container.querySelector<HTMLElement>('.overview__viewport')!;
    expect(viewport.style.top).toBe('0%');
    expect(viewport.style.height).toBe('25%');
    const marks = [...container.querySelectorAll<HTMLElement>('.overview__mark')];
    expect(marks.map((m) => m.style.top)).toEqual(['25%', '87.5%']);
  });

  it('shows a border between chapters', async () => {
    const { container } = await renderStrip();
    const borders = [...container.querySelectorAll<HTMLElement>('.overview__chapter')];
    expect(borders.map((b) => b.style.top)).toEqual(['50%', '75%']);
  });

  it('follows the scroll position', async () => {
    const { container } = await renderStrip();
    reader.metrics = {
      scrollTop: 100,
      viewportHeight: 400,
      viewportTop: 0,
      sections: [{ index: 1, top: 0, height: 400 }],
    };
    reader.layoutListener();
    await waitFor(() =>
      expect(container.querySelector<HTMLElement>('.overview__viewport')!.style.top).toBe('31.25%'),
    );
  });

  it('jumps to the clicked position, centring the surface on it', async () => {
    await renderStrip();
    // Half way down the 800px strip: the surface starts at 600 of 1600, half way into chapter 1.
    pressStrip(500);
    await waitFor(() => expect(reader.scrollToSectionFraction).toHaveBeenCalledWith(1, 0.5));
    expect(reader.scrollToCfi).not.toHaveBeenCalled();
  });

  it('goes to the comment when a mark is clicked', async () => {
    await renderStrip();
    // Mark a sits at 25% of 800px = 200px below the strip top (100).
    pressStrip(303);
    expect(reader.scrollToCfi).toHaveBeenCalledWith('epubcfi(/6/4!/4/2)');
    expect(reader.scrollToSectionFraction).not.toHaveBeenCalled();
  });

  it('draws nothing until the book is ready', () => {
    const { container } = render(
      <OverviewStrip adapter={reader} ready={false} threads={threads} />,
    );
    expect(container.querySelector('.overview__viewport')).toBeNull();
    expect(reader.getOutline).not.toHaveBeenCalled();
  });
});
