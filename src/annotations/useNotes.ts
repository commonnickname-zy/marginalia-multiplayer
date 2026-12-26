import { useCallback, useEffect, useState } from 'react';
import type { LocalNote, NoteImage } from '../domain/types';
import type { ReaderSelection } from '../reader/ReaderAdapter';
import type { NoteRepository } from './noteRepository';

export const MAX_NOTE_LENGTH = 4000;

export interface UseNotes {
  notes: LocalNote[];
  /** Set when saved notes could not be read; the reader keeps working without them. */
  loadError: string | null;
  /** Rejects (without losing the draft) if the note could not be saved. */
  addNote: (selection: ReaderSelection, body: string, images?: NoteImage[]) => Promise<LocalNote>;
  addReply: (noteId: string, body: string, images?: NoteImage[]) => Promise<void>;
  /** Removes a note from this device (after it has been published). */
  removeNote: (noteId: string) => Promise<void>;
}

const nowIso = () => new Date().toISOString();

/** Trims and checks note text; throws a message fit to show the writer. */
export function cleanBody(body: string, images: readonly NoteImage[] = []): string {
  const trimmed = body.trim();
  if (!trimmed && images.length === 0) throw new Error('Write something first.');
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new Error(`Keep it under ${MAX_NOTE_LENGTH} characters.`);
  }
  return trimmed;
}

/**
 * Local notes for the EPUB with this hash; they follow the file hash, not the file name. New notes
 * are stamped with the signed-in member's pseudonym and stay on this device until published.
 */
export function useNotes(
  fileSha256: string | null,
  repository: NoteRepository,
  pseudonym: string,
): UseNotes {
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setNotes([]);
    setLoadError(null);
    if (!fileSha256) return;
    let cancelled = false;
    repository
      .listForBook(fileSha256)
      .then((saved) => {
        if (!cancelled) setNotes(saved);
      })
      .catch(() => {
        if (!cancelled) setLoadError('Your saved notes could not be loaded on this device.');
      });
    return () => {
      cancelled = true;
    };
  }, [fileSha256, repository]);

  const addNote = useCallback(
    async (selection: ReaderSelection, body: string, images: NoteImage[] = []) => {
      if (!fileSha256) throw new Error('Open a book first.');
      const note: LocalNote = {
        id: crypto.randomUUID(),
        fileSha256,
        cfiRange: selection.cfiRange,
        quote: selection.quote,
        ...(selection.prefix !== undefined && { prefix: selection.prefix }),
        ...(selection.suffix !== undefined && { suffix: selection.suffix }),
        pseudonym,
        body: cleanBody(body, images),
        ...(images.length > 0 ? { images } : {}),
        createdAt: nowIso(),
        replies: [],
      };
      await repository.add(note);
      setNotes((current) => (current.some((n) => n.id === note.id) ? current : [...current, note]));
      return note;
    },
    [fileSha256, repository, pseudonym],
  );

  const addReply = useCallback(
    async (noteId: string, body: string, images: NoteImage[] = []) => {
      const updated = await repository.addReply(noteId, {
        id: crypto.randomUUID(),
        pseudonym,
        body: cleanBody(body, images),
        ...(images.length > 0 ? { images } : {}),
        createdAt: nowIso(),
      });
      setNotes((current) => current.map((n) => (n.id === updated.id ? updated : n)));
    },
    [repository, pseudonym],
  );

  const removeNote = useCallback(
    async (noteId: string) => {
      await repository.remove(noteId);
      setNotes((current) => current.filter((n) => n.id !== noteId));
    },
    [repository],
  );

  return { notes, loadError, addNote, addReply, removeNote };
}
