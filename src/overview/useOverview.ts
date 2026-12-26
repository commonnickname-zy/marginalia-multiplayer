import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnchorLocation,
  AnchorRequest,
  OutlineSection,
  ReaderAdapter,
} from '../reader/ReaderAdapter';
import { buildOverview, targetForFraction, type MarkInput, type Overview } from './model';

const PRECISION = 10_000;
const round = (value: number) => Math.round(value * PRECISION) / PRECISION;

function rounded(overview: Overview): Overview {
  return {
    viewport: { start: round(overview.viewport.start), end: round(overview.viewport.end) },
    images: overview.images.map(round),
    chapters: overview.chapters.map(round),
    marks: overview.marks.map(({ id, at }) => ({ id, at: round(at) })),
  };
}

const same = (a: Overview | null, b: Overview | null) => JSON.stringify(a) === JSON.stringify(b);

export interface UseOverview {
  overview: Overview | null;
  /** Scrolls so the reading surface is centred on `fraction` (0..1) of the book. */
  jumpTo: (fraction: number) => void;
}

/**
 * The whole book on one axis for the overview strip: chapter sizes come from the local copy, real
 * heights replace estimates as chapters are laid out, and passages are placed by their text offset
 * (or exactly, while their chapter is on screen). Everything stays on the device.
 */
export function useOverview(
  adapter: ReaderAdapter | null,
  ready: boolean,
  requests: readonly AnchorRequest[],
): UseOverview {
  const [outline, setOutline] = useState<OutlineSection[] | null>(null);
  const [locations, setLocations] = useState<AnchorLocation[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const requestsRef = useRef(requests);
  requestsRef.current = requests;
  // Re-locate only when the set of passages changes, not on every new array.
  const requestKey = requests.map((r) => `${r.id}\n${r.cfiRange}`).join('\n\n');

  useEffect(() => {
    if (!adapter || !ready) {
      setOutline(null);
      return;
    }
    let cancelled = false;
    adapter
      .getOutline()
      .then((result) => !cancelled && setOutline(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [adapter, ready]);

  useEffect(() => {
    if (!adapter || !ready) {
      setLocations([]);
      return;
    }
    let cancelled = false;
    adapter
      .locateAnchors(requestsRef.current)
      .then((result) => !cancelled && setLocations(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [adapter, ready, requestKey]);

  useEffect(() => {
    if (!adapter || !outline) {
      setOverview(null);
      return;
    }
    const measure = () => {
      const metrics = adapter.getScrollMetrics();
      if (!metrics) return;
      const rects = new Map(
        adapter
          .measureAnchors(requestsRef.current)
          .flatMap((m) => (m.status === 'placed' ? [[m.id, m.rect.top] as const] : [])),
      );
      const marks: MarkInput[] = locations.map((location) => {
        const clientTop = rects.get(location.id);
        const section = metrics.sections.find((s) => s.index === location.index);
        const pixelTop =
          clientTop !== undefined && section
            ? clientTop - metrics.viewportTop + metrics.scrollTop - section.top
            : undefined;
        return { ...location, pixelTop };
      });
      const built = buildOverview(outline, metrics, marks);
      const next = built && rounded(built);
      setOverview((previous) => (same(previous, next) ? previous : next));
    };
    measure();
    return adapter.onLayoutChange(measure);
  }, [adapter, outline, locations]);

  const busy = useRef(false);
  const pending = useRef<number | null>(null);
  const jumpTo = useCallback(
    (fraction: number) => {
      if (!adapter || !outline) return;
      if (busy.current) {
        pending.current = fraction;
        return;
      }
      const metrics = adapter.getScrollMetrics();
      const target = metrics && targetForFraction(outline, metrics, fraction);
      if (!target) return;
      busy.current = true;
      void adapter
        .scrollToSectionFraction(target.index, target.fraction)
        .catch(() => undefined)
        .finally(() => {
          busy.current = false;
          const next = pending.current;
          pending.current = null;
          if (next !== null) jumpTo(next);
        });
    },
    [adapter, outline],
  );

  return { overview, jumpTo };
}
