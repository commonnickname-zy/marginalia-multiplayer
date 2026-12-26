import { inDocumentOrder } from '../annotations/commentOrder';
import type { Author } from '../annotations/authorColors';
import type { NoteThread } from '../annotations/threads';
import { cleanText, excerptAt, foldText, type Excerpt } from '../reader/textSearch';

export interface NoteMatch extends Excerpt {
  threadId: string;
  cfiRange: string;
  /** Who wrote the matched text, or who marked the passage. */
  author: Author;
  field: 'comment' | 'quote' | 'author';
}

function excerptOf(value: string, needle: string): Excerpt | null {
  const text = cleanText(value).trim();
  const at = foldText(text).indexOf(needle);
  return at === -1 ? null : excerptAt(text, at, needle.length);
}

/** One result per thread, in book order: a comment if one matches, else the quote, else a name. */
export function searchNotes(threads: readonly NoteThread[], needle: string): NoteMatch[] {
  if (!needle) return [];
  return inDocumentOrder(threads).flatMap((thread): NoteMatch[] => {
    const live = thread.comments.filter((comment) => !comment.deleted);
    const candidates = [
      ...live.map((c) => ({ field: 'comment' as const, value: c.body, author: c })),
      { field: 'quote' as const, value: thread.quote, author: thread },
      ...live.map((c) => ({
        field: 'author' as const,
        value: c.pseudonym,
        author: c,
      })),
    ];
    for (const { field, value, author } of candidates) {
      const excerpt = excerptOf(value, needle);
      if (excerpt) {
        return [{ threadId: thread.id, cfiRange: thread.cfiRange, author, field, ...excerpt }];
      }
    }
    return [];
  });
}
