import { nextIcon, previousIcon } from './icons';

export interface CommentNavProps {
  count: number;
  /** 1-based, or null when no note is current. */
  position: number | null;
  onPrevious: () => void;
  onNext: () => void;
}

/** Arrows that float over the notes column: up to the previous note, down to the next. */
export function CommentNav({ count, position, onPrevious, onNext }: CommentNavProps) {
  const total = count === 0 ? 'No notes' : count === 1 ? '1 note' : `${count} notes`;
  return (
    <div className="comment-nav" role="group" aria-label="Note navigation">
      {count > 0 && (
        <button
          type="button"
          className="comment-nav__arrow comment-nav__arrow--previous"
          aria-label="Previous note"
          aria-keyshortcuts="Alt+Shift+P"
          title="Previous note (Alt+Shift+P)"
          onClick={onPrevious}
        >
          {previousIcon}
        </button>
      )}
      {/* On screen each note shows its own number; this announces the one jumped to. */}
      <span role="status" className="visually-hidden">
        {position === null ? total : `${position} of ${count}`}
      </span>
      {count > 0 && (
        <button
          type="button"
          className="comment-nav__arrow comment-nav__arrow--next"
          aria-label="Next note"
          aria-keyshortcuts="Alt+Shift+N"
          title="Next note (Alt+Shift+N)"
          onClick={onNext}
        >
          {nextIcon}
        </button>
      )}
    </div>
  );
}
