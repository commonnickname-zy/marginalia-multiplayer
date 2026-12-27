import type { SharedStatus } from '../annotations/useSharedNotes';
import { ErrorMessage } from './ErrorMessage';

export interface SharedNotesPanelProps {
  status: SharedStatus;
  error: string | null;
  sharedCount: number;
}

function statusText({ status, error, sharedCount }: SharedNotesPanelProps): string {
  switch (status) {
    case 'loading':
      return 'Loading notes…';
    case 'ready':
      return '';
    case 'offline':
      return sharedCount > 0
        ? 'Offline. The notes already loaded stay visible but are read-only until you reconnect.'
        : 'Offline. Notes are unavailable until you reconnect.';
    case 'error':
      return error ?? 'The notes could not be loaded.';
  }
}

/** Sidebar section on the group's notes: loading and trouble. Empty when all is well. */
export function SharedNotesPanel(props: SharedNotesPanelProps) {
  const text = statusText(props);
  return (
    <section className="shared-notes" aria-label="Notes">
      {text && <h2 className="section-label">Notes</h2>}
      {props.status === 'error' ? (
        <ErrorMessage text={text} />
      ) : (
        <p role="status" className="muted">
          {text}
        </p>
      )}
    </section>
  );
}
