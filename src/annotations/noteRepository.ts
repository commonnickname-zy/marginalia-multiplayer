import type { LocalNote, LocalReply } from '../domain/types';
import { openMarginaliaDb, type MarginaliaDatabase } from '../storage/db';

export interface NoteRepository {
  listForBook(fileSha256: string): Promise<LocalNote[]>;
  /** Number of notes per file hash; books without notes are absent. */
  countsByBook(): Promise<Record<string, number>>;
  add(note: LocalNote): Promise<void>;
  /** Appends a reply and returns the updated note; rejects if the note no longer exists. */
  addReply(noteId: string, reply: LocalReply): Promise<LocalNote>;
  /** Deletes a note and its replies from this device; a missing note is not an error. */
  remove(noteId: string): Promise<void>;
}

export class IndexedDbNoteRepository implements NoteRepository {
  private db: Promise<MarginaliaDatabase> | null = null;

  constructor(private readonly databaseName?: string) {}

  private open(): Promise<MarginaliaDatabase> {
    this.db ??= openMarginaliaDb(this.databaseName);
    return this.db;
  }

  async listForBook(fileSha256: string): Promise<LocalNote[]> {
    const db = await this.open();
    const notes = await db.getAllFromIndex('notes', 'by-book', fileSha256);
    return notes.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async add(note: LocalNote): Promise<void> {
    const db = await this.open();
    await db.add('notes', note);
  }

  async countsByBook(): Promise<Record<string, number>> {
    const db = await this.open();
    const counts: Record<string, number> = {};
    for (const { fileSha256 } of await db.getAll('notes')) {
      counts[fileSha256] = (counts[fileSha256] ?? 0) + 1;
    }
    return counts;
  }

  async remove(noteId: string): Promise<void> {
    const db = await this.open();
    await db.delete('notes', noteId);
  }

  async addReply(noteId: string, reply: LocalReply): Promise<LocalNote> {
    const db = await this.open();
    const tx = db.transaction('notes', 'readwrite');
    const note = await tx.store.get(noteId);
    if (!note) {
      await tx.done; // nothing was written; let the transaction finish instead of aborting it
      throw new Error('That note no longer exists.');
    }
    const updated: LocalNote = { ...note, replies: [...note.replies, reply] };
    await tx.store.put(updated);
    await tx.done;
    return updated;
  }
}
