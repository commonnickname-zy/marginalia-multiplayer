import { useEffect, useRef, useState } from 'react';
import type { ReaderAdapter } from '../reader/ReaderAdapter';
import type { Excerpt } from '../reader/textSearch';
import type { useSearch } from '../search/useSearch';
import { AuthorName } from './AuthorName';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { closeIcon, findIcon } from './icons';

export interface SearchPanelProps {
  adapter: ReaderAdapter | null;
  ready: boolean;
  search: ReturnType<typeof useSearch>;
  onOpenNote: (threadId: string) => void;
}

const count = (n: number) => (n === 1 ? '1 match' : `${n} matches`);

function statusLine({ book, noteMatches }: SearchPanelProps['search']): string {
  const found = book.matches.length + noteMatches.length;
  const progress = `${book.done} of ${book.total} sections`;
  if (book.status === 'searching') {
    return book.total === 0 ? 'Searching…' : `Searching… ${progress}, ${count(found)}`;
  }
  if (book.status === 'stopped') return `Stopped after ${progress}. ${count(found)}.`;
  if (book.status === 'failed') return 'The book text could not be searched.';
  return found === 0 ? 'No matches in the book or the notes.' : count(found);
}

function Snippet({ before, match, after }: Excerpt) {
  return (
    <span className="search-result__text">
      {before}
      <mark>{match}</mark>
      {after}
    </span>
  );
}

/**
 * Search box for the header; the results open below it, over the notes column, and stay open while
 * stepping through them. Alt+Shift+F focuses it; the browser's own find is left alone.
 */
export function SearchPanel({ adapter, ready, search, onOpenNote }: SearchPanelProps) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const { query, book, noteMatches } = search;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
      if (event.code !== 'KeyF' || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    const unsubscribe = adapter?.onKeyDown(onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe?.();
    };
  }, [adapter]);

  const close = () => {
    setDraft('');
    search.close();
  };

  return (
    <div
      className="search"
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <form
        role="search"
        className="search__form"
        onSubmit={(event) => {
          event.preventDefault();
          search.run(draft);
        }}
      >
        <input
          ref={inputRef}
          type="search"
          className="search__input"
          aria-label="Search book and notes"
          aria-keyshortcuts="Alt+Shift+F"
          title="Search book and notes (Alt+Shift+F)"
          placeholder="Search"
          disabled={!ready}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        <IconButton icon={findIcon} label="Find" type="submit" disabled={!ready || !draft.trim()} />
      </form>

      {query !== null && (
        <section aria-label="Search results" className="search__results">
          <div className="panel__header">
            <p role="status" className="search__status">
              {statusLine(search)}
            </p>
            <IconButton
              icon={closeIcon}
              label="Close search"
              data-tooltip="Close"
              onClick={close}
            />
          </div>
          {book.truncated && (
            <p className="search__status">
              Only the first {book.matches.length} matches in the book are listed.
            </p>
          )}
          {book.unreadable > 0 && (
            <p className="search__status">Sections that could not be read: {book.unreadable}.</p>
          )}
          {book.status === 'searching' && (
            <div className="search__actions">
              <Button variant="quiet" onClick={search.stop}>
                Stop
              </Button>
            </div>
          )}

          {noteMatches.length > 0 && (
            <>
              <h2 className="section-label">In the notes</h2>
              <ul className="search__list">
                {noteMatches.map((match) => (
                  <li key={match.threadId}>
                    <button
                      type="button"
                      className="search-result"
                      onClick={() => onOpenNote(match.threadId)}
                    >
                      <span className="search-result__source">
                        <AuthorName author={match.author} />
                        {match.field === 'quote' && ' · quoted passage'}
                      </span>
                      <Snippet {...match} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {book.matches.length > 0 && (
            <>
              <h2 className="section-label">In the book</h2>
              <ul className="search__list">
                {book.matches.map((match) => (
                  <li key={match.cfiRange}>
                    <button
                      type="button"
                      className="search-result"
                      onClick={() => void search.show(match)}
                    >
                      {match.chapter && (
                        <span className="search-result__source">{match.chapter}</span>
                      )}
                      <Snippet {...match} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}
