import { useState, type FormEvent, type ReactNode } from 'react';
import { useAuthorStyle } from '../annotations/authorColors';
import { leadComment, type NoteThread, type ThreadComment } from '../annotations/threads';
import { MAX_NOTE_LENGTH } from '../annotations/useNotes';
import type { ReaderSelection } from '../reader/ReaderAdapter';
import { AuthorName } from './AuthorName';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { closeIcon, deleteIcon, editIcon, postIcon, privateIcon, saveIcon } from './icons';

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

const messageOf = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

interface PanelHeaderProps {
  title: ReactNode;
  onClose: () => void;
}

function PanelHeader({ title, onClose }: PanelHeaderProps) {
  return (
    <header className="panel__header">
      <h2 className="panel__title">{title}</h2>
      <IconButton icon={closeIcon} label="Close" onClick={onClose} />
    </header>
  );
}

interface SubmitAction {
  label: string;
  icon: ReactNode;
  run: (body: string) => Promise<void>;
}

interface BodyFormProps {
  label: string;
  submit: SubmitAction;
  initialBody?: string;
  /** A second way to submit the same text, for example saving privately instead of posting. */
  secondary?: SubmitAction;
  /** Disables the main button without disabling the second one. */
  submitDisabled?: boolean;
  onCancel?: () => void;
  autoFocus?: boolean;
}

/** A textarea form that keeps its draft and shows the error if saving fails. */
function BodyForm(props: BodyFormProps) {
  const { label, submit, initialBody = '', secondary, submitDisabled } = props;
  const [body, setBody] = useState(initialBody);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: (text: string) => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action(body);
      setBody(initialBody);
    } catch (cause) {
      setError(messageOf(cause, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  }

  const empty = body.trim() === '';
  return (
    <form
      className="panel__form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void run(submit.run);
      }}
    >
      <label className="panel__label">
        {label}
        <textarea
          value={body}
          maxLength={MAX_NOTE_LENGTH}
          rows={3}
          autoFocus={props.autoFocus ?? false}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <div className="panel__actions">
        {props.onCancel && <IconButton icon={closeIcon} label="Cancel" onClick={props.onCancel} />}
        {secondary && (
          <IconButton
            icon={secondary.icon}
            label={secondary.label}
            disabled={busy || empty}
            onClick={() => void run(secondary.run)}
          />
        )}
        <IconButton
          type="submit"
          variant="primary"
          icon={submit.icon}
          label={submit.label}
          disabled={busy || empty || submitDisabled === true}
        />
      </div>
    </form>
  );
}

export type NoteDestination = 'group' | 'private';

export interface NoteComposerProps {
  selection: ReaderSelection;
  /** False while the server cannot be reached: posting to the group is unavailable. */
  writable: boolean;
  onSave: (body: string, destination: NoteDestination) => Promise<void>;
  onClose: () => void;
}

export function NoteComposer({ selection, writable, onSave, onClose }: NoteComposerProps) {
  return (
    <>
      <PanelHeader title="New note" onClose={onClose} />
      <blockquote className="panel__quote">{selection.quote}</blockquote>
      <p className="panel__hint">
        Posting to the group shares this passage and your note with everyone in this library. Saving
        privately keeps it on this device only; you can publish it later.
      </p>
      {!writable && (
        <p className="panel__hint" role="status">
          You are offline, so you can only save privately for now.
        </p>
      )}
      <BodyForm
        label="Your note"
        submit={{ label: 'Post to group', icon: postIcon, run: (body) => onSave(body, 'group') }}
        submitDisabled={!writable}
        secondary={{
          label: 'Save privately',
          icon: privateIcon,
          run: (body) => onSave(body, 'private'),
        }}
      />
    </>
  );
}

interface CommentItemProps {
  comment: ThreadComment;
  canEdit: boolean;
  canDelete: boolean;
  /** Deleting this one would remove the whole thread. */
  isLastLive: boolean;
  onEdit: (body: string) => Promise<void>;
  onDelete: () => Promise<void>;
}

function CommentItem({
  comment,
  canEdit,
  canDelete,
  isLastLive,
  onEdit,
  onDelete,
}: CommentItemProps) {
  const authorStyle = useAuthorStyle();
  const [mode, setMode] = useState<'view' | 'edit' | 'confirm'>('view');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    try {
      await onDelete();
    } catch (cause) {
      setError(messageOf(cause, 'Could not delete.'));
      setBusy(false);
    }
  }

  const meta = (
    <p className="thread__meta">
      <strong className="author-name">{comment.pseudonym}</strong> · {formatTime(comment.createdAt)}
      {comment.edited && <span> (edited)</span>}
    </p>
  );

  if (comment.deleted) {
    return (
      <li className="thread__comment thread__comment--deleted" style={authorStyle(comment)}>
        {meta}
        <p className="thread__body">This comment was deleted.</p>
      </li>
    );
  }

  const verb = comment.mine ? 'Delete' : 'Remove';
  return (
    <li className="thread__comment" style={authorStyle(comment)}>
      <div className="thread__head">
        {meta}
        {mode === 'view' && (canEdit || canDelete) && (
          <div className="thread__actions">
            {canEdit && (
              <IconButton
                icon={editIcon}
                label={`Edit comment by ${comment.pseudonym}`}
                data-tooltip="Edit"
                onClick={() => setMode('edit')}
              />
            )}
            {canDelete && (
              <IconButton
                icon={deleteIcon}
                label={`${verb} comment by ${comment.pseudonym}`}
                data-tooltip={verb}
                onClick={() => setMode('confirm')}
              />
            )}
          </div>
        )}
      </div>
      {mode === 'edit' ? (
        <BodyForm
          label="Edit comment"
          submit={{
            label: 'Save changes',
            icon: saveIcon,
            run: async (body) => {
              await onEdit(body);
              setMode('view');
            },
          }}
          initialBody={comment.body}
          autoFocus
          onCancel={() => setMode('view')}
        />
      ) : (
        <>
          <p className="thread__body">{comment.body}</p>
          {mode === 'confirm' && (
            <div role="group" aria-label="Confirm deletion" className="thread__confirm">
              <p>
                {verb} this comment? Its text is erased for everyone.
                {isLastLive && ' It is the last one, so the whole note goes too.'}
              </p>
              {error && (
                <p role="alert" className="alert">
                  {error}
                </p>
              )}
              <div className="panel__actions">
                <Button variant="quiet" disabled={busy} onClick={() => setMode('view')}>
                  Keep
                </Button>
                <Button disabled={busy} onClick={() => void confirmDelete()}>
                  {verb} comment
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </li>
  );
}

export interface ThreadPanelProps {
  thread: NoteThread;
  /** False while the server cannot be reached: shared threads are then read-only. */
  writable: boolean;
  /** The library owner may remove anyone's comment. */
  isOwner: boolean;
  onReply: (body: string) => Promise<void>;
  onEdit: (comment: ThreadComment, body: string) => Promise<void>;
  onDelete: (comment: ThreadComment) => Promise<void>;
  onClose: () => void;
}

export function ThreadPanel({
  thread,
  writable,
  isOwner,
  onReply,
  onEdit,
  onDelete,
  onClose,
}: ThreadPanelProps) {
  const shared = thread.source === 'shared';
  const canWrite = !shared || writable;
  const liveCount = thread.comments.filter((comment) => !comment.deleted).length;
  return (
    <>
      <PanelHeader
        title={
          <>
            Note by <AuthorName author={thread} />
          </>
        }
        onClose={onClose}
      />
      {!shared && <p className="panel__hint">Private: this note is only on this device.</p>}
      <blockquote className="panel__quote">{thread.quote}</blockquote>
      <ol className="thread">
        {thread.comments.map((comment) => (
          <CommentItem
            key={comment.id}
            comment={comment}
            canEdit={shared && writable && comment.mine}
            canDelete={shared && writable && (comment.mine || isOwner)}
            isLastLive={liveCount === 1}
            onEdit={(body) => onEdit(comment, body)}
            onDelete={() => onDelete(comment)}
          />
        ))}
      </ol>
      {canWrite ? (
        <BodyForm label="Reply" submit={{ label: 'Post reply', icon: postIcon, run: onReply }} />
      ) : (
        <p className="panel__hint" role="status">
          You are offline. Replies, edits and deletions need a connection.
        </p>
      )}
    </>
  );
}

export interface StackPanelProps {
  threads: NoteThread[];
  onChoose: (threadId: string) => void;
  onClose: () => void;
}

export function StackPanel({ threads, onChoose, onClose }: StackPanelProps) {
  return (
    <>
      <PanelHeader title={`${threads.length} more notes here`} onClose={onClose} />
      <ul className="stack-list">
        {threads.map((thread) => {
          const lead = leadComment(thread);
          return (
            <li key={thread.id}>
              <button
                type="button"
                className="stack-list__item"
                onClick={() => onChoose(thread.id)}
              >
                <strong>{lead && <AuthorName author={lead} />}</strong>{' '}
                <span>{lead?.deleted ? 'Comment deleted' : lead?.body}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
