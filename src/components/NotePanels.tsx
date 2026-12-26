import { useState, type ClipboardEvent, type FormEvent, type ReactNode } from 'react';
import { NOTE_IMAGE } from '../../shared/api';
import { useAuthorStyle } from '../annotations/authorColors';
import { picturesIn, preparePicture } from '../annotations/images';
import {
  leadComment,
  summaryOf,
  type NoteThread,
  type ThreadComment,
} from '../annotations/threads';
import { MAX_NOTE_LENGTH } from '../annotations/useNotes';
import type { NoteImage } from '../domain/types';
import type { ReaderSelection } from '../reader/ReaderAdapter';
import { AuthorName } from './AuthorName';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { NotePicture, PictureThumbnail } from './NotePicture';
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
  run: (body: string, images: NoteImage[]) => Promise<void>;
}

interface BodyFormProps {
  label: string;
  submit: SubmitAction;
  initialBody?: string;
  initialImages?: NoteImage[];
  /** A second way to submit the same text, for example saving privately instead of posting. */
  secondary?: SubmitAction;
  /** Disables the main button without disabling the second one. */
  submitDisabled?: boolean;
  onCancel?: () => void;
  autoFocus?: boolean;
}

const NO_IMAGES: NoteImage[] = [];

/** A form for text and pasted pictures. It keeps its draft and shows the error if saving fails. */
function BodyForm(props: BodyFormProps) {
  const { label, submit, initialBody = '', secondary, submitDisabled } = props;
  const initialImages = props.initialImages ?? NO_IMAGES;
  const [body, setBody] = useState(initialBody);
  const [images, setImages] = useState(initialImages);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addPictures(files: File[]) {
    setBusy(true);
    setError(null);
    try {
      if (images.length + files.length > NOTE_IMAGE.maxPerComment) {
        throw new Error(`At most ${NOTE_IMAGE.maxPerComment} pictures fit in one note.`);
      }
      for (const file of files) {
        const picture = await preparePicture(file);
        setImages((current) => [...current, picture]);
      }
    } catch (cause) {
      setError(messageOf(cause, 'The picture could not be added.'));
    } finally {
      setBusy(false);
    }
  }

  function onPaste(event: ClipboardEvent) {
    const files = picturesIn(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    if (!busy) void addPictures(files);
  }

  async function run(action: SubmitAction['run']) {
    setBusy(true);
    setError(null);
    try {
      await action(body, images);
      setBody(initialBody);
      setImages(initialImages);
    } catch (cause) {
      setError(messageOf(cause, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  }

  const empty = body.trim() === '' && images.length === 0;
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
          placeholder="Pictures can be pasted here too"
          autoFocus={props.autoFocus ?? false}
          onChange={(event) => setBody(event.target.value)}
          onPaste={onPaste}
        />
      </label>
      {images.length > 0 && (
        <ul className="draft-pictures" aria-label="Pictures to go with it">
          {images.map((image, index) => (
            <li key={image.id}>
              <PictureThumbnail image={image} alt={`Picture ${index + 1}`} />
              <IconButton
                icon={closeIcon}
                label={`Remove picture ${index + 1}`}
                data-tooltip="Remove"
                disabled={busy}
                onClick={() => setImages((current) => current.filter((i) => i !== image))}
              />
            </li>
          ))}
        </ul>
      )}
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
  onSave: (body: string, images: NoteImage[], destination: NoteDestination) => Promise<void>;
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
        submit={{
          label: 'Post to group',
          icon: postIcon,
          run: (body, images) => onSave(body, images, 'group'),
        }}
        submitDisabled={!writable}
        secondary={{
          label: 'Save privately',
          icon: privateIcon,
          run: (body, images) => onSave(body, images, 'private'),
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
  onEdit: (body: string, images: NoteImage[]) => Promise<void>;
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
            run: async (body, images) => {
              await onEdit(body, images);
              setMode('view');
            },
          }}
          initialBody={comment.body}
          initialImages={comment.images ?? NO_IMAGES}
          autoFocus
          onCancel={() => setMode('view')}
        />
      ) : (
        <>
          {comment.body && <p className="thread__body">{comment.body}</p>}
          {comment.images?.map((image) => (
            <NotePicture key={image.id} image={image} alt={`Picture from ${comment.pseudonym}`} />
          ))}
          {mode === 'confirm' && (
            <div role="group" aria-label="Confirm deletion" className="thread__confirm">
              <p>
                {verb} this comment? {comment.images ? 'Its text and pictures are' : 'Its text is'}{' '}
                erased for everyone.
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
  onReply: (body: string, images: NoteImage[]) => Promise<void>;
  onEdit: (comment: ThreadComment, body: string, images: NoteImage[]) => Promise<void>;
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
            onEdit={(body, images) => onEdit(comment, body, images)}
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
                <span>{lead && summaryOf(lead)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
