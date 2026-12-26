import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { DEFAULT_NOTES_WIDTH, MIN_NOTES_WIDTH, MIN_TEXT_WIDTH } from '../app/notesWidth';
import type { ReaderAdapter } from '../reader/ReaderAdapter';
import { useWheelScroll } from '../reader/useWheelScroll';

const KEY_STEP = 20;

export interface NotesSplitterProps {
  width: number;
  /** The two columns it lies between; their sizes on screen limit how far it goes. */
  textRef: RefObject<HTMLElement | null>;
  notesRef: RefObject<HTMLElement | null>;
  adapter: ReaderAdapter | null;
  onChange: (width: number) => void;
}

/** The line between the text and the notes. Drag it, or use the arrow keys; double-click resets. */
export function NotesSplitter({ width, textRef, notesRef, adapter, onChange }: NotesSplitterProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  useWheelScroll(ref, adapter);

  // What is on screen, which is less than `width` where the window has no room for it.
  const shown = () => notesRef.current?.offsetWidth || width;
  const resize = (wanted: number) => {
    const widest = shown() + (textRef.current?.offsetWidth ?? 0) - MIN_TEXT_WIDTH;
    onChange(Math.round(Math.max(MIN_NOTES_WIDTH, Math.min(wanted, widest))));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Captured, or the pointer would be lost to the book's frames.
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width: shown() };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) resize(drag.current.width + drag.current.x - event.clientX);
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0;
    if (!step) return;
    event.preventDefault();
    resize(shown() + step);
  };

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the notes column"
      aria-valuenow={width}
      aria-valuemin={MIN_NOTES_WIDTH}
      tabIndex={0}
      className="splitter"
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={() => onChange(DEFAULT_NOTES_WIDTH)}
      onKeyDown={onKeyDown}
    />
  );
}
