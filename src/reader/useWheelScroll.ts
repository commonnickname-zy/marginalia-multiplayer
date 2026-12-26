import { useEffect, type RefObject } from 'react';
import type { ReaderAdapter } from './ReaderAdapter';

const LINE_PX = 20;

/** Lets the wheel scroll the book while the pointer is over `ref`, a column beside the text. */
export function useWheelScroll(
  ref: RefObject<HTMLElement | null>,
  adapter: ReaderAdapter | null,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || !adapter) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return; // zoom
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? LINE_PX
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? element.clientHeight
            : 1;
      adapter.scrollBy(event.deltaY * unit);
    };
    // Not React's onWheel: that would also fire for a note's window, which React nests in here.
    element.addEventListener('wheel', onWheel, { passive: true });
    return () => element.removeEventListener('wheel', onWheel);
  }, [ref, adapter]);
}
