import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { layoutPreviews } from '../annotations/layout';
import { useMarginAnchors } from '../annotations/useMarginAnchors';
import type { LocalNote } from '../domain/types';
import type { ReaderAdapter, ReaderSelection } from '../reader/ReaderAdapter';
import { FloatingPanel } from './FloatingPanel';
import { NoteComposer, StackPanel, ThreadPanel } from './NotePanels';

export const PREVIEW_HEIGHT = 68;
const ACTION_HEIGHT = 36;
const STACK_HEIGHT = 36;
const GAP = 8;
// Sorts after every note id (UUIDs), so on a tie the transient action never displaces a note.
const SELECTION_ID = '~selection';
const CONNECTOR_X = 14;

type Panel =
  | { kind: 'compose'; selection: ReaderSelection }
  | { kind: 'thread'; noteId: string }
  | { kind: 'stack'; noteIds: string[] };

export interface MarginNotesProps {
  adapter: ReaderAdapter | null;
  /** The reading surface; previews are aligned to passages inside it. */
  hostRef: RefObject<HTMLElement | null>;
  notes: LocalNote[];
  selection: ReaderSelection | null;
  onAddNote: (selection: ReaderSelection, body: string) => Promise<LocalNote>;
  onAddReply: (noteId: string, body: string) => Promise<void>;
}

export function MarginNotes({
  adapter,
  hostRef,
  notes,
  selection,
  onAddNote,
  onAddReply,
}: MarginNotesProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [panelTop, setPanelTop] = useState(0);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);

  const requests = useMemo(
    () => [
      ...notes.map((note) => ({ id: note.id, cfiRange: note.cfiRange })),
      ...(selection ? [{ id: SELECTION_ID, cfiRange: selection.cfiRange }] : []),
    ],
    [notes, selection],
  );
  const { anchors, unresolved, minY, maxY } = useMarginAnchors(
    adapter,
    hostRef,
    layerRef,
    requests,
  );
  const noteById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes]);
  const unplacedCount = unresolved.filter((id) => id !== SELECTION_ID).length;

  const layout = useMemo(
    () =>
      layoutPreviews(
        anchors.map((anchor) => ({
          id: anchor.id,
          targetY: anchor.top,
          height: anchor.id === SELECTION_ID ? ACTION_HEIGHT : PREVIEW_HEIGHT,
          pinned: anchor.id === SELECTION_ID,
        })),
        { minY, maxY, gap: GAP, stackHeight: STACK_HEIGHT },
      ),
    [anchors, minY, maxY],
  );

  // After saving, move focus to the new preview as soon as it has been placed.
  useEffect(() => {
    if (!focusNoteId) return;
    const target = layerRef.current?.querySelector<HTMLElement>(`[data-note-id="${focusNoteId}"]`);
    if (target) {
      target.focus();
      setFocusNoteId(null);
    }
  }, [focusNoteId, layout]);

  function open(next: Panel, opener: HTMLElement) {
    openerRef.current = opener;
    setPanelTop(Math.max(8, opener.getBoundingClientRect().top));
    setPanel(next);
  }

  function close() {
    setPanel(null);
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus();
  }

  const layerRect = panel ? layerRef.current?.getBoundingClientRect() : undefined;
  const openNote = panel?.kind === 'thread' ? noteById.get(panel.noteId) : undefined;

  return (
    <div ref={layerRef} className="margin-layer">
      {unplacedCount > 0 && (
        <p role="status" className="margin-warning">
          {unplacedCount === 1
            ? '1 note could not be placed in the text.'
            : `${unplacedCount} notes could not be placed in the text.`}
        </p>
      )}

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
        const note = noteById.get(item.id);
        if (!note) return null;
        const isOpen = panel?.kind === 'thread' && panel.noteId === note.id;
        return (
          <button
            key={item.id}
            type="button"
            className="margin-preview"
            data-note-id={note.id}
            data-displaced={item.displaced}
            style={style}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            onClick={(event) => open({ kind: 'thread', noteId: note.id }, event.currentTarget)}
          >
            <span className="margin-preview__author">{note.pseudonym}</span>
            <span className="margin-preview__body">{note.body}</span>
            {note.replies.length > 0 && (
              <span className="margin-preview__meta">
                {note.replies.length === 1 ? '1 reply' : `${note.replies.length} replies`}
              </span>
            )}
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
            open({ kind: 'stack', noteIds: layout.overflow }, event.currentTarget)
          }
        >
          {layout.overflow.length} more notes here
        </button>
      )}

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
          left={layerRect.left + 8}
          width={Math.max(240, layerRect.width - 16)}
          onClose={close}
        >
          {panel.kind === 'compose' && (
            <NoteComposer
              selection={panel.selection}
              onClose={close}
              onSave={async (body) => {
                const note = await onAddNote(panel.selection, body);
                adapter?.clearSelection();
                setFocusNoteId(note.id);
                openerRef.current = null;
                setPanel(null);
              }}
            />
          )}
          {panel.kind === 'thread' && openNote && (
            <ThreadPanel
              note={openNote}
              onClose={close}
              onReply={(body) => onAddReply(openNote.id, body)}
            />
          )}
          {panel.kind === 'stack' && (
            <StackPanel
              notes={panel.noteIds.flatMap((id) => noteById.get(id) ?? [])}
              onClose={close}
              onChoose={(noteId) => setPanel({ kind: 'thread', noteId })}
            />
          )}
        </FloatingPanel>
      )}
    </div>
  );
}
