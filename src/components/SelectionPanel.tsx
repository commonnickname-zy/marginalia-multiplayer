import type { ReaderSelection } from '../reader/ReaderAdapter';

export function SelectionPanel({ selection }: { selection: ReaderSelection | null }) {
  if (!selection) {
    return <p className="muted">Select text in the book to see its quote and CFI range.</p>;
  }

  return (
    <dl className="selection">
      <dt>Quote</dt>
      <dd data-testid="selection-quote">{selection.quote}</dd>
      <dt>CFI range</dt>
      <dd>
        <code data-testid="selection-cfi">{selection.cfiRange}</code>
      </dd>
    </dl>
  );
}
