import { useState } from 'react';
import type { PublishOutcome } from '../annotations/publishNotes';
import type { SharedStatus } from '../annotations/useSharedNotes';
import { Button } from './Button';

export interface SharedNotesPanelProps {
  status: SharedStatus;
  error: string | null;
  sharedCount: number;
  privateCount: number;
  onRefresh: () => Promise<void>;
  onPublish: () => Promise<PublishOutcome>;
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

function statusText(status: SharedStatus, error: string | null, sharedCount: number): string {
  switch (status) {
    case 'loading':
      return 'Loading shared notes…';
    case 'ready':
      return `${sharedCount} shared ${plural(sharedCount, 'note', 'notes')} in this book.`;
    case 'offline':
      return sharedCount > 0
        ? 'Offline. The shared notes already loaded stay visible but are read-only until you reconnect.'
        : 'Offline. Shared notes are unavailable; private notes still work.';
    case 'error':
      return error ?? 'Shared notes could not be loaded.';
  }
}

function outcomeText({ published, total, stoppedOffline, failure }: PublishOutcome): string {
  const head = `Published ${published} of ${total} private ${plural(total, 'note', 'notes')}.`;
  if (stoppedOffline) return `${head} The connection was lost; try again when you are back online.`;
  return failure ? `${head} ${failure}` : head;
}

/** Sidebar controls for the group's notes on this book: state, refresh and publishing. */
export function SharedNotesPanel({
  status,
  error,
  sharedCount,
  privateCount,
  onRefresh,
  onPublish,
}: SharedNotesPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function publish() {
    setBusy(true);
    try {
      setResult(outcomeText(await onPublish()));
    } catch {
      setResult('Publishing failed. Your private notes are still on this device.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section className="shared-notes" aria-label="Shared notes">
      <h2 className="section-label">Shared notes</h2>
      <p role="status" className={status === 'error' ? 'alert' : 'muted'}>
        {statusText(status, error, sharedCount)}
      </p>
      <Button variant="quiet" onClick={() => void onRefresh()}>
        Refresh
      </Button>

      {privateCount > 0 && (
        <div className="shared-notes__publish">
          <p className="muted">
            {privateCount} private {plural(privateCount, 'note is', 'notes are')} only on this
            device.
          </p>
          {confirming ? (
            <div role="group" aria-label="Confirm publishing">
              <p>
                Publish {privateCount} private {plural(privateCount, 'note', 'notes')}? The quoted
                passages, your notes and replies will be sent to the server and become visible to
                everyone in this library. They are removed from this device once published.
              </p>
              <div className="panel__actions">
                <Button variant="quiet" disabled={busy} onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
                <Button disabled={busy} onClick={() => void publish()}>
                  Publish
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="quiet"
              disabled={status === 'offline'}
              onClick={() => {
                setResult(null);
                setConfirming(true);
              }}
            >
              Publish {privateCount} private {plural(privateCount, 'note', 'notes')}…
            </Button>
          )}
        </div>
      )}
      {result && <p role="status">{result}</p>}
    </section>
  );
}
