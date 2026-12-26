import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inDocumentOrder, indexFromPosition, stepIndex } from '../src/annotations/commentOrder';
import type { NoteThread } from '../src/annotations/threads';
import { useCommentNavigation } from '../src/annotations/useCommentNavigation';
import type { ScrollMetrics } from '../src/reader/ReaderAdapter';
import { FakeReader } from './fakeReader';

afterEach(cleanup);

const thread = (id: string, cfiRange: string, source: NoteThread['source'] = 'shared') =>
  ({ id, cfiRange, source }) as NoteThread;

// Chapter 1 (two passages, paragraph 2 before paragraph 10), chapter 2, chapter 3.
const EARLY = thread('early', 'epubcfi(/6/2!/4/4,/1:0,/1:5)');
const LATE = thread('late', 'epubcfi(/6/2!/4/20,/1:0,/1:5)', 'private');
const SECOND = thread('second', 'epubcfi(/6/4!/4/2,/1:0,/1:5)');
const THIRD = thread('third', 'epubcfi(/6/6!/4/2,/1:0,/1:5)', 'private');
const ALL = [THIRD, LATE, SECOND, EARLY];

const metrics = (scrollTop: number): ScrollMetrics => ({
  scrollTop,
  viewportHeight: 600,
  viewportTop: 100,
  sections: [
    { index: 0, top: 0, height: 1000 },
    { index: 1, top: 1000, height: 1000 },
  ],
});

/** A reader whose jumps put only the target passage on screen. */
function reader(scrollTop = 0) {
  const fake = new FakeReader();
  fake.metrics = metrics(scrollTop);
  fake.scrollToCfi.mockImplementation(async (cfi) => {
    fake.anchorTops = new Map([[cfi, 250]]);
    fake.metrics = metrics(500 + fake.scrollToCfi.mock.calls.length);
  });
  return fake;
}

const visited = (fake: FakeReader) =>
  fake.scrollToCfi.mock.calls.map(([cfi]) => ALL.find((t) => t.cfiRange === cfi)!.id);

const render = (fake: FakeReader, threads = ALL) =>
  renderHook(() => useCommentNavigation(fake, true, threads));

const flush = () => act(async () => undefined);

describe('note order', () => {
  it('sorts by chapter, then place in the chapter', () => {
    expect(inDocumentOrder(ALL).map((t) => t.id)).toEqual(['early', 'late', 'second', 'third']);
  });

  it('stops at both ends', () => {
    expect(stepIndex(2, 1, 4)).toBe(3);
    expect(stepIndex(3, 1, 4)).toBeNull();
    expect(stepIndex(0, -1, 4)).toBeNull();
    expect(indexFromPosition([true, true], 1)).toBeNull();
    expect(indexFromPosition([false, false], -1)).toBeNull();
    expect(indexFromPosition([true, false, false], 1)).toBe(1);
    expect(indexFromPosition([true, false, false], -1)).toBe(0);
  });
});

describe('useCommentNavigation', () => {
  it('visits every note once in order, including unrendered chapters, then stops', async () => {
    const fake = reader();
    const { result } = render(fake);
    expect(result.current.position).toBeNull();
    for (let i = 0; i < 5; i++) {
      act(() => result.current.next());
      await flush();
    }
    expect(visited(fake)).toEqual(['early', 'late', 'second', 'third']);
    expect(result.current).toMatchObject({ position: 4, hasPrevious: true, hasNext: false });
    expect(result.current.emphasisId).toBe('third');
    act(() => result.current.previous());
    await flush();
    expect(result.current).toMatchObject({ position: 3, hasPrevious: true, hasNext: true });
  });

  it('knows whether there are notes before and after the reading position', () => {
    const fake = reader(0);
    const { result } = render(fake);
    // The start of the book, with the first note still ahead.
    expect(result.current).toMatchObject({ position: null, hasPrevious: false, hasNext: true });

    fake.metrics = metrics(1200);
    act(() => fake.layoutListener());
    expect(result.current).toMatchObject({ hasPrevious: true, hasNext: true });

    // Past the last chapter with a note.
    fake.metrics = { ...metrics(9000), sections: [{ index: 9, top: 0, height: 10000 }] };
    act(() => fake.layoutListener());
    expect(result.current).toMatchObject({ hasPrevious: true, hasNext: false });
  });

  it('starts from the reading position', async () => {
    // Reading chapter 2: both notes of chapter 1 are behind.
    const fake = reader(1200);
    const { result } = render(fake);
    act(() => result.current.previous());
    await flush();
    expect(visited(fake)).toEqual(['late']);
  });

  it('forgets the current note once the reader has scrolled away', async () => {
    const fake = reader();
    const { result } = render(fake);
    act(() => result.current.next());
    await flush();
    fake.anchorTops = new Map();
    fake.metrics = metrics(1200);
    act(() => fake.layoutListener());
    expect(result.current.position).toBeNull();
    act(() => result.current.next());
    await flush();
    expect(visited(fake)).toEqual(['early', 'second']);
  });

  it('keeps stepping past a passage that does not resolve', async () => {
    const fake = new FakeReader();
    fake.metrics = metrics(0);
    fake.scrollToCfi.mockRejectedValue(new Error('no such place'));
    const { result } = render(fake);
    for (let i = 0; i < 2; i++) {
      act(() => result.current.next());
      await flush();
    }
    expect(visited(fake)).toEqual(['early', 'late']);
  });

  it('runs one scroll at a time and ends on the last request', async () => {
    const fake = reader();
    let finish = () => {};
    fake.scrollToCfi.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const { result } = render(fake);
    act(() => result.current.next());
    act(() => result.current.next());
    act(() => result.current.next());
    expect(fake.scrollToCfi).toHaveBeenCalledTimes(1);
    expect(result.current.position).toBe(3);
    await act(async () => finish());
    expect(visited(fake)).toEqual(['early', 'second']);
  });

  it('answers Alt+Shift+N and P from the page and the book, but not while typing', async () => {
    const fake = reader();
    render(fake);
    const press = (target: Element | Window, code: string) =>
      act(async () => {
        target.dispatchEvent(
          new KeyboardEvent('keydown', { code, altKey: true, shiftKey: true, bubbles: true }),
        );
      });
    await press(window, 'KeyN');
    await act(async () => {
      fake.keyListeners.forEach((listener) =>
        listener(new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, shiftKey: true })),
      );
    });
    expect(visited(fake)).toEqual(['early', 'late']);

    const textarea = document.body.appendChild(document.createElement('textarea'));
    await press(textarea, 'KeyP');
    textarea.remove();
    expect(fake.scrollToCfi).toHaveBeenCalledTimes(2);
    await press(window, 'KeyP');
    expect(visited(fake)).toEqual(['early', 'late', 'early']);
  });

  it('does nothing without notes', () => {
    const fake = reader();
    const spy = vi.spyOn(fake, 'getScrollMetrics');
    const { result } = render(fake, []);
    act(() => result.current.next());
    expect(spy).not.toHaveBeenCalled();
    expect(result.current.count).toBe(0);
  });
});
