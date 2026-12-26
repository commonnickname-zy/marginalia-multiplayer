/** ISO-8601 timestamp string, as used on the wire. */
export type IsoTimestamp = string;

/** Hex-encoded SHA-256 of the entire EPUB file, computed in the browser. */
export type FileSha256 = string;

export type MemberRole = 'owner' | 'member';

export interface Library {
  id: string;
  name: string;
  createdAt: IsoTimestamp;
}

/** Shared (server-side) book metadata. Never contains EPUB bytes or covers. */
export interface Book {
  id: string;
  libraryId: string;
  title: string;
  author?: string;
  description?: string;
  fileSha256: FileSha256;
  addedBy: string;
  createdAt: IsoTimestamp;
}

/** A passage-anchored thread. `cfiRange` is the authoritative location; never store pixels. */
export interface Annotation {
  id: string;
  bookId: string;
  createdBy: string;
  cfiRange: string;
  quote: string;
  prefix?: string;
  suffix?: string;
  createdAt: IsoTimestamp;
  deletedAt?: IsoTimestamp;
}

/** Root note and replies are both comments; `parentId` is unset for the root. */
export interface Comment {
  id: string;
  annotationId: string;
  authorId: string;
  parentId?: string;
  /** Plain text only; never render as HTML. */
  body: string;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  deletedAt?: IsoTimestamp;
}

/**
 * Shelf entry: the metadata a library would share about a book. Holds no EPUB bytes or covers.
 * Stage 3 keeps it on this device; Stage 4 moves it behind the hosted API.
 */
export interface ShelfBook {
  id: string;
  title: string;
  author?: string;
  /** Identity of the one exact file this entry stands for. */
  fileSha256: FileSha256;
  addedAt: IsoTimestamp;
  /** Shared notes on this book, as last reported by the server. Absent for a local-only shelf. */
  noteCount?: number;
  /** The server holds a cover picture for this book. */
  hasThumbnail?: boolean;
}

/** Device-local copy of an imported EPUB, keyed by file hash. */
export interface LocalBook {
  fileSha256: FileSha256;
  epubBlob: Blob;
  importedAt: IsoTimestamp;
  title?: string;
  author?: string;
}

/**
 * A picture in a note. With `blob` the bytes are on this device (just pasted, or in a private note);
 * without, the server has them.
 */
export interface NoteImage {
  id: string;
  width: number;
  height: number;
  blob?: Blob;
}

/** A reply inside a local-only thread. `body` is plain text. */
export interface LocalReply {
  id: string;
  pseudonym: string;
  body: string;
  images?: NoteImage[];
  createdAt: IsoTimestamp;
}

/** Device-local prototype note (Stage 2): an annotation and its thread, keyed by EPUB hash. */
export interface LocalNote {
  id: string;
  fileSha256: FileSha256;
  cfiRange: string;
  quote: string;
  prefix?: string;
  suffix?: string;
  pseudonym: string;
  /** Plain text of the root note. */
  body: string;
  images?: NoteImage[];
  createdAt: IsoTimestamp;
  replies: LocalReply[];
}

/** Where this device stopped reading a book. Never synchronized. */
export interface LocalPreferences {
  fileSha256: FileSha256;
  lastLocationCfi?: string;
}

export type ReaderFont =
  'book' | 'literata' | 'source-serif' | 'source-sans' | 'atkinson' | 'opendyslexic';

/** How a member likes to read, in every book. Device-local, never synchronized. */
export interface ReaderPreferences {
  font: ReaderFont;
  fontSizePx: number;
  /** The widest the text column gets; a narrower window narrows it further. */
  textWidthPx: number;
  /** A multiple of the text size, or null to keep the book's own. */
  lineHeight: number | null;
}
