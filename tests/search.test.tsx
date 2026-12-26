import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoteThread } from '../src/annotations/threads';
import { SearchPanel } from '../src/components/SearchPanel';
import type { BookMatch, SearchOptions } from '../src/reader/ReaderAdapter';
import { parseSection } from '../src/reader/sectionScan';
import { findOccurrences, indexSection, normalizeQuery, excerptAt } from '../src/reader/textSearch';
import { searchNotes } from '../src/search/noteSearch';
import { useSearch } from '../src/search/useSearch';
import { FakeReader } from './fakeReader';

afterEach(cleanup);

const chapter = (body: string) =>
  indexSection(
    parseSection(`<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`),
  );

const find = (body: string, query: string) => {
  const section = chapter(body);
  const needle = normalizeQuery(query);
  return findOccurrences(section.folded, needle, 10).map((at) =>
    section.rangeAt(at, needle.length).toString(),
  );
};

describe('text search', () => {
  it('skips text that is never shown', () => {
    expect(find('<p>One lamp</p><nav hidden=""><p>lamp</p></nav>', 'lamp')).toEqual(['lamp']);
  });

  it('finds a phrase across inline markup and line breaks, ignoring case', () => {
    expect(find('<p>The <em>Salt</em>\n   marsh</p>', 'the salt MARSH')).toEqual([
      'The Salt\n   marsh',
    ]);
  });

  it('matches straight quotes to curly ones and skips soft hyphens', () => {
    expect(find('<p>the ferry\u00adman’s “sign”</p>', 'ferryman\'s "sign"')).toHaveLength(1);
  });

  it('does not glue neighbouring paragraphs into one word', () => {
    expect(find('<p>a lan</p><p>tern</p>', 'lantern')).toEqual([]);
    expect(find('<p>a lamp</p><p>burned</p>', 'lamp burned')).toHaveLength(1);
  });

  it('ignores script and style text', () => {
    expect(find('<style>p{}</style><script>lantern()</script><p>x</p>', 'lantern')).toEqual([]);
  });

  it('cuts an excerpt around the match', () => {
    const text = `${'a'.repeat(60)}MATCH${'b'.repeat(60)}`;
    expect(excerptAt(text, 60, 5)).toEqual({
      before: `…${'a'.repeat(40)}`,
      match: 'MATCH',
      after: `${'b'.repeat(40)}…`,
    });
  });
});

const note = (
  id: string,
  spine: number,
  quote: string,
  ...comments: [string, string, boolean?][]
) =>
  ({
    id,
    cfiRange: `epubcfi(/6/${spine}!/4/2,/1:0,/1:5)`,
    quote,
    authorKey: comments[0]?.[0] ?? '',
    pseudonym: comments[0]?.[0] ?? '',
    comments: comments.map(([pseudonym, body, deleted = false], i) => ({
      id: `${id}-${i}`,
      authorKey: pseudonym,
      pseudonym,
      body,
      deleted,
    })),
  }) as NoteThread;

const THREADS = [
  note('late', 4, 'the warm cup', ['Ada', 'nothing to see']),
  note('early', 2, 'a single lantern', ['Ben', 'Why one?'], ['Ada', 'The LANTERN again']),
  note('gone', 6, 'quote', ['Cleo', 'lantern', true]),
];

describe('note search', () => {
  it('prefers a comment, lists threads in book order, and skips deleted text', () => {
    expect(searchNotes(THREADS, 'lantern')).toMatchObject([
      { threadId: 'early', field: 'comment', author: { pseudonym: 'Ada' }, match: 'LANTERN' },
    ]);
    expect(searchNotes(THREADS, 'ada').map((m) => [m.threadId, m.field])).toEqual([
      ['early', 'author'],
      ['late', 'author'],
    ]);
    expect(searchNotes(THREADS, 'warm cup')).toMatchObject([{ field: 'quote' }]);
  });
});

const bookMatch: BookMatch = {
  cfiRange: 'epubcfi(/6/6!/4/2,/1:0,/1:7)',
  chapter: 'Three',
  before: 'by the ',
  match: '<b>lantern</b>',
  after: ' light',
};

function setup() {
  const fake = new FakeReader();
  const openNote = vi.fn();
  let options!: SearchOptions;
  let finish!: () => void;
  fake.searchText.mockImplementation((_query, given) => {
    options = given;
    return new Promise<void>((resolve) => (finish = resolve));
  });
  function Panel() {
    const search = useSearch(fake, THREADS);
    return <SearchPanel adapter={fake} ready search={search} onOpenNote={openNote} />;
  }
  render(<Panel />);
  const submit = (text: string) => {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
    fireEvent.submit(screen.getByRole('search'));
  };
  const report = (matches: BookMatch[], done: number) =>
    act(() => options.onProgress({ done, total: 3, matches, unreadable: false, truncated: false }));
  return {
    fake,
    openNote,
    submit,
    report,
    finish: () => act(async () => finish()),
    get: () => options,
  };
}

const status = () => screen.getAllByRole('status')[0]!.textContent;

describe('search panel', () => {
  it('streams results, shows excerpts as plain text, and jumps to them', async () => {
    const { fake, openNote, submit, report, finish } = setup();
    submit('lantern');
    report([bookMatch], 2);
    expect(status()).toBe('Searching… 2 of 3 sections, 2 matches');
    await finish();
    expect(status()).toBe('2 matches');

    await act(async () => fireEvent.click(screen.getByText('<b>lantern</b>')));
    expect(fake.setSearchHighlight).toHaveBeenLastCalledWith(bookMatch.cfiRange);
    expect(fake.scrollToCfi).toHaveBeenCalledWith(bookMatch.cfiRange);

    fireEvent.click(screen.getByText('LANTERN'));
    expect(openNote).toHaveBeenCalledWith('early');
  });

  it('says when there is nothing', async () => {
    const { submit, finish } = setup();
    submit('zeppelin');
    await finish();
    expect(status()).toBe('No matches in the book or the notes.');
  });

  it('cancels on Stop and ignores late results', () => {
    const { submit, report, get } = setup();
    submit('zeppelin');
    report([], 1);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(get().signal.aborted).toBe(true);
    report([bookMatch], 2);
    expect(status()).toBe('Stopped after 1 of 3 sections. 0 matches.');
  });

  it('cancels the earlier search when a new one starts or the panel closes', () => {
    const { fake, submit, get } = setup();
    submit('one');
    const first = get().signal;
    submit('two');
    expect(first.aborted).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
    expect(get().signal.aborted).toBe(true);
    expect(fake.setSearchHighlight).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole('region', { name: 'Search results' })).toBeNull();
  });

  it('is focused by Alt+Shift+F, not by the browser find keys', () => {
    setup();
    fireEvent.keyDown(window, { code: 'KeyF', ctrlKey: true });
    expect(document.activeElement).not.toBe(screen.getByRole('searchbox'));
    fireEvent.keyDown(window, { code: 'KeyF', altKey: true, shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });
});
