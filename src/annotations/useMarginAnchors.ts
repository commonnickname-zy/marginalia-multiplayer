import { useEffect, useState, type RefObject } from 'react';
import type { AnchorRequest, ReaderAdapter } from '../reader/ReaderAdapter';

export interface VisibleAnchor {
  id: string;
  /** Top of the passage's first line, relative to the margin layer. */
  top: number;
}

export interface MarginAnchors {
  anchors: VisibleAnchor[];
  /** Rendered passages whose CFI did not resolve. Chapters that are not mounted are not listed. */
  unresolved: string[];
  /** Vertical extent of the reading surface, relative to the margin layer. */
  minY: number;
  maxY: number;
}

const EMPTY: MarginAnchors = { anchors: [], unresolved: [], minY: 0, maxY: 0 };

function same(a: MarginAnchors, b: MarginAnchors): boolean {
  return (
    a.minY === b.minY &&
    a.maxY === b.maxY &&
    a.unresolved.join('\n') === b.unresolved.join('\n') &&
    a.anchors.length === b.anchors.length &&
    a.anchors.every(
      (anchor, i) => anchor.id === b.anchors[i]?.id && anchor.top === b.anchors[i]?.top,
    )
  );
}

/**
 * Measures `requests` against the reader whenever layout may have changed and returns the ones
 * whose first line is inside the reading surface, or up to `reachAbove` px above it (a preview is
 * taller than the line it belongs to, so it is still partly visible there), in margin-layer
 * coordinates.
 */
export function useMarginAnchors(
  adapter: ReaderAdapter | null,
  hostRef: RefObject<HTMLElement | null>,
  layerRef: RefObject<HTMLElement | null>,
  requests: readonly AnchorRequest[],
  reachAbove: number,
): MarginAnchors {
  const [state, setState] = useState<MarginAnchors>(EMPTY);

  useEffect(() => {
    const host = hostRef.current;
    const layer = layerRef.current;
    if (!adapter || !host || !layer) {
      setState(EMPTY);
      return;
    }

    const measure = () => {
      const hostRect = host.getBoundingClientRect();
      const layerTop = layer.getBoundingClientRect().top;
      const anchors: VisibleAnchor[] = [];
      const unresolved: string[] = [];
      for (const m of adapter.measureAnchors(requests)) {
        if (m.status === 'unresolved') unresolved.push(m.id);
        else if (
          m.status === 'placed' &&
          m.rect.top >= hostRect.top - reachAbove &&
          m.rect.top < hostRect.bottom
        ) {
          anchors.push({ id: m.id, top: Math.round(m.rect.top - layerTop) });
        }
      }
      const next: MarginAnchors = {
        anchors,
        unresolved,
        minY: Math.round(hostRect.top - layerTop),
        maxY: Math.round(hostRect.bottom - layerTop),
      };
      setState((previous) => (same(previous, next) ? previous : next));
    };

    measure();
    const unsubscribe = adapter.onLayoutChange(measure);
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(host);
    observer?.observe(layer);
    return () => {
      unsubscribe();
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [adapter, hostRef, layerRef, requests, reachAbove]);

  return state;
}
