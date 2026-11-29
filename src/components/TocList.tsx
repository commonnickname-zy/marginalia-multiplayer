import type { TocEntry } from '../reader/ReaderAdapter';
import { Button } from './Button';

const withoutFragment = (href: string) => href.split('#')[0];

export interface TocListProps {
  entries: readonly TocEntry[];
  currentHref: string | undefined;
  onSelect: (href: string) => void;
}

export function TocList({ entries, currentHref, onSelect }: TocListProps) {
  if (entries.length === 0) return <p className="muted">No chapters.</p>;

  return (
    <ul className="toc">
      {entries.map((entry, index) => {
        const isCurrent =
          currentHref !== undefined && withoutFragment(entry.href) === withoutFragment(currentHref);
        return (
          <li key={`${index}-${entry.href}`} style={{ paddingLeft: `${entry.depth}rem` }}>
            <Button
              variant="quiet"
              className="toc__link"
              aria-current={isCurrent ? 'location' : undefined}
              onClick={() => onSelect(entry.href)}
            >
              {entry.label}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
