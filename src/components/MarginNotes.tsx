import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useAuthorStyle } from '../annotations/authorColors';
import { inDocumentOrder } from '../annotations/commentOrder';
import { layoutPreviews } from '../annotations/layout';
import {
  leadComment,
  replyCount,
  summaryOf,
  type NoteThread,
  type ThreadComment,
} from '../annotations/threads';
import type { OpenRequest } from '../annotations/useCommentNavigation';
import { useMarginAnchors } from '../annotations/useMarginAnchors';
import type { NoteImage } from '../domain/types';
import type { ReaderAdapter, ReaderSelection } from '../reader/ReaderAdapter';
import { FloatingPanel } from './FloatingPanel';
import { NoteComposer, StackPanel, ThreadPanel, type NoteDestination } from './NotePanels';

export const PREVIEW_HEIGHT = 68;
/** Height of CommentNav's arrows. Notes pass under them; the actions here stay clear of them. */
export const ARROW_STRIP = 32;
const ACTION_HEIGHT = 36;
const STACK_HEIGHT = 36;
const GAP = 8;
// Previews of passages this far above the surface still reach into it (and push others around).
const REACH_ABOVE = 3 * (PREVIEW_HEIGHT + GAP);
// Sorts after every note id (UUIDs), so on a tie the transient action never displaces a note.
const SELECTION_ID = '~selection';
const CONNECTOR_X = 14;

type Panel =
  | { kind: 'compose'; selection: ReaderSelection }
  | { kind: 'thread'; threadId: string }
  | { kind: 'stack'; threadIds: string[] };

export interface MarginNotesProps {
  adapter: ReaderAdapter | null;
  /** The reading surface; previews are aligned to passages inside it. */
  hostRef: RefObject<HTMLElement | null>;
  threads: NoteThread[];
  selection: ReaderSelection | null;
  /** The note just navigated to: its preview stands out and is never stacked. */
  emphasisId?: string | null;
  /** Opens that thread's panel. */
  openRequest?: OpenRequest | null;
  /** False while the server cannot be reached: shared threads are then read-only. */
  writable: boolean;
  /** The library owner may remove anyone's shared comment. */
  isOwner: boolean;
  /** Resolves to the id of the new thread. */
  onAddNote: (
    selection: ReaderSelection,
    body: string,
    images: NoteImage[],
    destination: NoteDestination,
  ) => Promise<string>;
  onReply: (thread: NoteThread, body: string, images: NoteImage[]) => Promise<void>;
  onEdit: (
    thread: NoteThread,
    comment: ThreadComment,
    body: string,
    images: NoteImage[],
  ) => Promise<void>;
  onDelete: (thread: NoteThread, comment: ThreadComment) => Promise<void>;
}

export function MarginNotes({
  adapter,
  hostRef,
  threads,
  selection,
  emphasisId = null,
  openRequest = null,
  writable,
  isOwner,
  onAddNote,
  onReply,
  onEdit,
  onDelete,
}: MarginNotesProps) {
  const authorStyle = useAuthorStyle();
  const layerRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [panelTop, setPanelTop] = useState(0);
  const [focusThreadId, setFocusThreadId] = useState<string | null>(null);

  const requests = useMemo(
    () => [
      ...threads.map((thread) => ({ id: thread.id, cfiRange: thread.cfiRange })),
      ...(selection ? [{ id: SELECTION_ID, cfiRange: selection.cfiRange }] : []),
    ],
    [threads, selection],
  );
  const { anchors, unresolved, minY, maxY } = useMarginAnchors(
    adapter,
    hostRef,
    layerRef,
    requests,
    REACH_ABOVE,
  );
  const strip = threads.length > 0 ? ARROW_STRIP : 0;
  const threadById = useMemo(
    () => new Map(threads.map((thread) => [thread.id, thread])),
    [threads],
  );
  // The place of each discussion in the book, as previous/next counts them. Replies do not count.
  const numberById = useMemo(
    () => new Map(inDocumentOrder(threads).map((thread, i) => [thread.id, i + 1])),
    [threads],
  );
  const unplacedCount = unresolved.filter((id) => id !== SELECTION_ID).length;

  const layout = useMemo(
    () =>
      layoutPreviews(
        anchors
          // A note that starts below the visible part must not push the ones in it.
          .filter((anchor) => anchor.id === SELECTION_ID || anchor.top < maxY)
          .map((anchor) => ({
            id: anchor.id,
            // The action for a selected line that is in view must be in view too.
            targetY:
              anchor.id === SELECTION_ID && anchor.top >= minY
                ? Math.min(Math.max(anchor.top, minY + strip), maxY - strip - ACTION_HEIGHT)
                : anchor.top,
            height: anchor.id === SELECTION_ID ? ACTION_HEIGHT : PREVIEW_HEIGHT,
            pinned: anchor.id === SELECTION_ID || anchor.id === emphasisId,
          })),
        // The stack usually ends up at the bottom, where it must not be under the arrow.
        { minY, maxY, gap: GAP, stackHeight: STACK_HEIGHT + strip },
      ),
    [anchors, minY, maxY, strip, emphasisId],
  );

  // After saving, move focus to the new preview as soon as it has been placed.
  useEffect(() => {
    if (!focusThreadId) return;
    const target = layerRef.current?.querySelector<HTMLElement>(
      `[data-note-id="${focusThreadId}"]`,
    );
    if (target) {
      target.focus();
      setFocusThreadId(null);
    }
  }, [focusThreadId, layout]);

  // A thread can vanish while it is open (someone deleted the last comment): close its panel.
  const openThreadMissing = panel?.kind === 'thread' && !threadById.has(panel.threadId);
  useEffect(() => {
    if (openThreadMissing) {
      openerRef.current = null;
      setPanel(null);
    }
  }, [openThreadMissing]);

  function open(next: Panel, opener: HTMLElement) {
    openerRef.current = opener;
    setPanelTop(Math.max(8, opener.getBoundingClientRect().top));
    setPanel(next);
  }

  useEffect(() => {
    if (!openRequest) return;
    const preview = layerRef.current?.querySelector<HTMLElement>(
      `[data-note-id="${openRequest.threadId}"]`,
    );
    const opener = preview ?? (document.activeElement as HTMLElement | null) ?? document.body;
    open({ kind: 'thread', threadId: openRequest.threadId }, opener);
  }, [openRequest]);

  function close() {
    setPanel(null);
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus();
  }

  const layerRect = panel ? layerRef.current?.getBoundingClientRect() : undefined;
  // Readable whatever the width of the column.
  const panelWidth = Math.min(560, Math.max(280, (layerRect?.width ?? 0) - 16));
  const openThread = panel?.kind === 'thread' ? threadById.get(panel.threadId) : undefined;

  return (
    <div ref={layerRef} className="margin-layer">
      {unplacedCount > 0 && (
        <p role="status" className="margin-warning">
          {unplacedCount === 1
            ? '1 note could not be placed in the text.'
            : `${unplacedCount} notes could not be placed in the text.`}
        </p>
      )}

      <div
        className="margin-clip"
        style={{ clipPath: `inset(${minY}px 0 calc(100% - ${maxY}px) 0)` }}
      >
        <svg className="margin-connectors" aria-hidden="true">
          {layout.placed
            .filter((item) => item.displaced)
            .map((item) => (
              <line
                key={item.id}
                x1={0}
                y1={item.targetY + 10}
                x2={CONNECTOR_X}
                y2={item.y + item.height / 2}
              />
            ))}
        </svg>

        {layout.placed.map((item) => {
          // A preview with no visible part is not mounted (it would be an invisible tab stop).
          if (item.y + item.height <= minY || item.y >= maxY) return null;
          const style = { top: item.y, height: item.height };
          if (item.id === SELECTION_ID) {
            return selection ? (
              <button
                key={item.id}
                type="button"
                className="margin-action"
                style={style}
                onClick={(event) => open({ kind: 'compose', selection }, event.currentTarget)}
              >
                Add note
              </button>
            ) : null;
          }
          const thread = threadById.get(item.id);
          const lead = thread ? leadComment(thread) : undefined;
          if (!thread || !lead) return null;
          const isOpen = panel?.kind === 'thread' && panel.threadId === thread.id;
          const replies = replyCount(thread);
          const meta = [
            thread.source === 'private' ? 'Private' : null,
            replies === 0 ? null : replies === 1 ? '1 reply' : `${replies} replies`,
          ].filter(Boolean);
          return (
            <button
              key={item.id}
              type="button"
              className="margin-preview"
              data-note-id={thread.id}
              data-source={thread.source}
              data-displaced={item.displaced}
              data-emphasised={thread.id === emphasisId}
              style={{ ...style, ...authorStyle(lead) }}
              aria-haspopup="dialog"
              aria-expanded={isOpen}
              onClick={(event) =>
                open({ kind: 'thread', threadId: thread.id }, event.currentTarget)
              }
            >
              <span className="margin-preview__header">
                <span className="margin-preview__author">{lead.pseudonym}</span>
                {meta.length > 0 && (
                  <span className="margin-preview__meta">{meta.join(' · ')}</span>
                )}
              </span>
              <span className="margin-preview__body">{summaryOf(lead)}</span>
              <span className="margin-preview__number">
                {numberById.get(thread.id)} of {threads.length}
              </span>
            </button>
          );
        })}

        {layout.overflow.length > 0 && layout.stackY !== null && (
          <button
            type="button"
            className="margin-stack"
            style={{ top: layout.stackY, height: STACK_HEIGHT }}
            aria-haspopup="dialog"
            onClick={(event) =>
              open({ kind: 'stack', threadIds: layout.overflow }, event.currentTarget)
            }
          >
            {layout.overflow.length} more notes here
          </button>
        )}
      </div>

      {panel && layerRect && (
        <FloatingPanel
          key={panel.kind}
          label={
            panel.kind === 'compose'
              ? 'New note'
              : panel.kind === 'stack'
                ? 'Notes in this area'
                : 'Note thread'
          }
          top={panelTop}
          left={Math.min(layerRect.left + 8, window.innerWidth - panelWidth - 8)}
          width={panelWidth}
          onClose={close}
        >
          {panel.kind === 'compose' && (
            <NoteComposer
              selection={panel.selection}
              writable={writable}
              onClose={close}
              onSave={async (body, images, destination) => {
                const threadId = await onAddNote(panel.selection, body, images, destination);
                adapter?.clearSelection();
                setFocusThreadId(threadId);
                openerRef.current = null;
                setPanel(null);
              }}
            />
          )}
          {panel.kind === 'thread' && openThread && (
            <ThreadPanel
              thread={openThread}
              writable={writable}
              isOwner={isOwner}
              onClose={close}
              onReply={(body, images) => onReply(openThread, body, images)}
              onEdit={(comment, body, images) => onEdit(openThread, comment, body, images)}
              onDelete={(comment) => onDelete(openThread, comment)}
            />
          )}
          {panel.kind === 'stack' && (
            <StackPanel
              threads={panel.threadIds.flatMap((id) => threadById.get(id) ?? [])}
              onClose={close}
              onChoose={(threadId) => setPanel({ kind: 'thread', threadId })}
            />
          )}
        </FloatingPanel>
      )}
    </div>
  );
}
