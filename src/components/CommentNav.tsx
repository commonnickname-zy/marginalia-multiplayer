import { Button } from './Button';

export interface CommentNavProps {
  count: number;
  /** 1-based, or null when no note is current. */
  position: number | null;
  onPrevious: () => void;
  onNext: () => void;
  onOpen: () => void;
}

export function CommentNav({ count, position, onPrevious, onNext, onOpen }: CommentNavProps) {
  const total = count === 0 ? 'No notes' : count === 1 ? '1 note' : `${count} notes`;
  return (
    <div className="comment-nav" role="group" aria-label="Note navigation">
      <Button
        variant="quiet"
        disabled={count === 0}
        aria-label="Previous note"
        aria-keyshortcuts="Alt+Shift+P"
        title="Previous note (Alt+Shift+P)"
        onClick={onPrevious}
      >
        ‹
      </Button>
      <span role="status" className="comment-nav__position">
        {position === null ? total : `${position} of ${count}`}
      </span>
      <Button
        variant="quiet"
        disabled={count === 0}
        aria-label="Next note"
        aria-keyshortcuts="Alt+Shift+N"
        title="Next note (Alt+Shift+N)"
        onClick={onNext}
      >
        ›
      </Button>
      <Button variant="quiet" disabled={position === null} aria-label="Open note" onClick={onOpen}>
        Open
      </Button>
    </div>
  );
}
