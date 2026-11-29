import { useState, type FormEvent } from 'react';
import { MAX_NOTE_LENGTH } from '../annotations/useNotes';
import type { LocalNote } from '../domain/types';
import type { ReaderSelection } from '../reader/ReaderAdapter';
import { Button } from './Button';

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

interface PanelHeaderProps {
  title: string;
  onClose: () => void;
}

function PanelHeader({ title, onClose }: PanelHeaderProps) {
  return (
    <header className="panel__header">
      <h2 className="panel__title">{title}</h2>
      <Button variant="quiet" aria-label="Close" onClick={onClose}>
        ×
      </Button>
    </header>
  );
}

/** A textarea form that keeps its draft and shows the error if saving fails. */
function BodyForm(props: {
  label: string;
  submitLabel: string;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const { label, submitLabel, onSubmit, onCancel } = props;
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(body);
      setBody('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel__form" onSubmit={(event) => void submit(event)}>
      <label className="panel__label">
        {label}
        <textarea
          value={body}
          maxLength={MAX_NOTE_LENGTH}
          rows={3}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <div className="panel__actions">
        {onCancel && (
          <Button variant="quiet" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || body.trim() === ''}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export interface NoteComposerProps {
  selection: ReaderSelection;
  onSave: (body: string) => Promise<void>;
  onClose: () => void;
}

export function NoteComposer({ selection, onSave, onClose }: NoteComposerProps) {
  return (
    <>
      <PanelHeader title="New note" onClose={onClose} />
      <blockquote className="panel__quote">{selection.quote}</blockquote>
      <BodyForm label="Your note" submitLabel="Save note" onSubmit={onSave} onCancel={onClose} />
    </>
  );
}

export interface ThreadPanelProps {
  note: LocalNote;
  onReply: (body: string) => Promise<void>;
  onClose: () => void;
}

export function ThreadPanel({ note, onReply, onClose }: ThreadPanelProps) {
  return (
    <>
      <PanelHeader title={`Note by ${note.pseudonym}`} onClose={onClose} />
      <blockquote className="panel__quote">{note.quote}</blockquote>
      <ol className="thread">
        {[
          { id: note.id, pseudonym: note.pseudonym, body: note.body, createdAt: note.createdAt },
          ...note.replies,
        ].map((comment) => (
          <li key={comment.id} className="thread__comment">
            <p className="thread__meta">
              <strong>{comment.pseudonym}</strong> · {formatTime(comment.createdAt)}
            </p>
            <p className="thread__body">{comment.body}</p>
          </li>
        ))}
      </ol>
      <BodyForm label="Reply" submitLabel="Post reply" onSubmit={onReply} />
    </>
  );
}

export interface StackPanelProps {
  notes: LocalNote[];
  onChoose: (noteId: string) => void;
  onClose: () => void;
}

export function StackPanel({ notes, onChoose, onClose }: StackPanelProps) {
  return (
    <>
      <PanelHeader title={`${notes.length} more notes here`} onClose={onClose} />
      <ul className="stack-list">
        {notes.map((note) => (
          <li key={note.id}>
            <button type="button" className="stack-list__item" onClick={() => onChoose(note.id)}>
              <strong>{note.pseudonym}</strong> <span>{note.body}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
