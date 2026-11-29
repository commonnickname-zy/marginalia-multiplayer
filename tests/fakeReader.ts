import { vi } from 'vitest';
import type { LocalNote, LocalReply } from '../src/domain/types';
import type { NoteRepository } from '../src/annotations/noteRepository';
import type {
  AnchorMeasurement,
  ReaderAdapter,
  ReaderLocation,
  ReaderSelection,
  TocEntry,
} from '../src/reader/ReaderAdapter';

export class FakeReader implements ReaderAdapter {
  openError: Error | null = null;
  toc: TocEntry[] = [
    { label: 'One', href: 'one.xhtml', depth: 0 },
    { label: 'Two', href: 'two.xhtml', depth: 0 },
  ];
  /** Client-space top of each passage, by CFI. Passages not listed are 'unmounted'. */
  anchorTops = new Map<string, number>();
  /** CFIs that are rendered but do not resolve. */
  unresolvedCfis = new Set<string>();

  open = vi.fn<ReaderAdapter['open']>(async () => {
    if (this.openError) throw this.openError;
  });
  close = vi.fn();
  getToc = vi.fn(async () => this.toc);
  getLocation = vi.fn((): ReaderLocation | null => null);
  goToHref = vi.fn<ReaderAdapter['goToHref']>(async () => undefined);
  scrollToCfi = vi.fn<ReaderAdapter['scrollToCfi']>(async () => undefined);
  setPreferences = vi.fn();
  clearSelection = vi.fn();
  setHighlights = vi.fn<ReaderAdapter['setHighlights']>();
  measureAnchors = vi.fn<ReaderAdapter['measureAnchors']>((requests) =>
    requests.map((request): AnchorMeasurement => {
      if (this.unresolvedCfis.has(request.cfiRange))
        return { id: request.id, status: 'unresolved' };
      const top = this.anchorTops.get(request.cfiRange);
      return top === undefined
        ? { id: request.id, status: 'unmounted' }
        : {
            id: request.id,
            status: 'placed',
            rect: { top, bottom: top + 20, left: 100, right: 400 },
          };
    }),
  );
  selectionListener: ((s: ReaderSelection | null) => void) | undefined;
  locationListener: ((l: ReaderLocation) => void) | undefined;
  layoutListener: (() => void) | undefined;
  onSelection = (listener: (s: ReaderSelection | null) => void) => {
    this.selectionListener = listener;
    return () => undefined;
  };
  onLocationChange = (listener: (l: ReaderLocation) => void) => {
    this.locationListener = listener;
    return () => undefined;
  };
  onLayoutChange = (listener: () => void) => {
    this.layoutListener = listener;
    return () => undefined;
  };
}

export class MemoryNoteRepository implements NoteRepository {
  notes: LocalNote[] = [];
  failNextAdd = false;

  async listForBook(fileSha256: string): Promise<LocalNote[]> {
    return this.notes.filter((n) => n.fileSha256 === fileSha256);
  }

  async add(note: LocalNote): Promise<void> {
    if (this.failNextAdd) {
      this.failNextAdd = false;
      throw new Error('disk full');
    }
    this.notes.push(note);
  }

  async addReply(noteId: string, reply: LocalReply): Promise<LocalNote> {
    const index = this.notes.findIndex((n) => n.id === noteId);
    const note = this.notes[index];
    if (!note) throw new Error('That note no longer exists.');
    const updated = { ...note, replies: [...note.replies, reply] };
    this.notes[index] = updated;
    return updated;
  }
}
