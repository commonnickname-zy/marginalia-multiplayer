import { useRef, type PointerEvent } from 'react';
import { useAuthorStyle } from '../annotations/authorColors';
import type { NoteThread } from '../annotations/threads';
import type { ReaderAdapter } from '../reader/ReaderAdapter';
import { useOverview } from './useOverview';

/** A click this close to a comment mark (px) goes to that comment rather than to the position. */
const MARK_HIT_PX = 6;

export interface OverviewStripProps {
  adapter: ReaderAdapter | null;
  ready: boolean;
  threads: readonly NoteThread[];
}

const percent = (fraction: number) => `${(fraction * 100).toFixed(3)}%`;

/**
 * A narrow strip at the left edge of the reading surface that stands for the whole book: the
 * visible part, chapters, images and comments. Click or drag to jump. Pointer-only, so hidden from
 * assistive technology; keyboard users have the chapter list.
 */
export function OverviewStrip({ adapter, ready, threads }: OverviewStripProps) {
  const requests = threads.map(({ id, cfiRange }) => ({ id, cfiRange }));
  const { overview, jumpTo } = useOverview(adapter, ready, requests);
  const authorStyle = useAuthorStyle();
  const stripRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const fractionAt = (event: PointerEvent) => {
    const rect = stripRef.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!overview || !adapter || event.button !== 0) return;
    const rect = stripRef.current!.getBoundingClientRect();
    const y = event.clientY - rect.top;
    const near = overview.marks
      .map((mark) => ({ mark, distance: Math.abs(mark.at * rect.height - y) }))
      .filter(({ distance }) => distance <= MARK_HIT_PX)
      .sort((a, b) => a.distance - b.distance)[0];
    const thread = near && threads.find((t) => t.id === near.mark.id);
    if (thread) {
      void adapter.scrollToCfi(thread.cfiRange).catch(() => undefined);
      return;
    }
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    jumpTo(fractionAt(event));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragging.current) jumpTo(fractionAt(event));
  }

  function onPointerUp() {
    dragging.current = false;
  }

  if (!ready) return <div className="overview" aria-hidden="true" />;

  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  return (
    <div
      ref={stripRef}
      className="overview"
      aria-hidden="true"
      data-testid="overview"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {overview && (
        <>
          {overview.chapters.map((at) => (
            <span key={at} className="overview__chapter" style={{ top: percent(at) }} />
          ))}
          <div
            className="overview__viewport"
            style={{
              top: percent(overview.viewport.start),
              height: percent(overview.viewport.end - overview.viewport.start),
            }}
          />
          {overview.images.map((at, i) => (
            <span key={i} className="overview__image" style={{ top: percent(at) }} />
          ))}
          {overview.marks.map((mark) => {
            const thread = byId.get(mark.id);
            if (!thread) return null;
            return (
              <span
                key={mark.id}
                className="overview__mark"
                style={{ top: percent(mark.at), ...authorStyle(thread) }}
              />
            );
          })}
        </>
      )}
    </div>
  );
}
