import type { ChapterStart } from './ReaderAdapter';

/** Text length and image positions of one chapter, measured on its parsed source (not rendered). */
export interface SectionScan {
  textLength: number;
  /** Text offset at which each image occurs, in document order. */
  imageOffsets: number[];
}

interface WalkState {
  offset: number;
  images: number[];
  stop: { node: Node; offset: number } | null;
}

const SKIPPED = new Set(['script', 'style']);
const IMAGES = new Set(['img', 'image']);

/** Length of a text node's visible text; whitespace-only nodes (indentation) count as nothing. */
function weigh(data: string): number {
  return data.trim() ? data.replace(/\s+/g, ' ').length : 0;
}

/** Returns true when the stop point was reached. */
function walk(node: Node, state: WalkState): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    const data = (node as Text).data;
    if (state.stop?.node === node) {
      state.offset += weigh(data.slice(0, state.stop.offset));
      return true;
    }
    state.offset += weigh(data);
    return false;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  const name = element.localName.toLowerCase();
  if (SKIPPED.has(name)) return false;
  if (IMAGES.has(name)) state.images.push(state.offset);
  const children = element.childNodes;
  for (let i = 0; i < children.length; i += 1) {
    if (state.stop?.node === element && state.stop.offset === i) return true;
    if (walk(children[i]!, state)) return true;
  }
  return state.stop?.node === element;
}

function bodyOf(doc: Document): Node {
  return doc.body ?? doc.documentElement;
}

export function scanSection(doc: Document): SectionScan {
  const state: WalkState = { offset: 0, images: [], stop: null };
  walk(bodyOf(doc), state);
  return { textLength: state.offset, imageOffsets: state.images };
}

/** The text offset of the start of `range` (same units as `scanSection`). */
export function textOffsetOfRangeStart(doc: Document, range: Range): number {
  const state: WalkState = {
    offset: 0,
    images: [],
    stop: { node: range.startContainer, offset: range.startOffset },
  };
  walk(bodyOf(doc), state);
  return state.offset;
}

function unescaped(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/**
 * Where the element a table of contents points at starts (same units as `scanSection`). Without a
 * fragment, or with one that is not there, that is the start of the file, which is what opens.
 */
export function startOfFragment(doc: Document, fragment: string): ChapterStart {
  const element = doc.getElementById(fragment) ?? doc.getElementById(unescaped(fragment));
  if (!element?.parentNode) return { textOffset: 0, imagesBefore: 0 };
  const range = doc.createRange();
  range.setStartBefore(element);
  const state: WalkState = {
    offset: 0,
    images: [],
    stop: { node: range.startContainer, offset: range.startOffset },
  };
  walk(bodyOf(doc), state);
  return { textOffset: state.offset, imagesBefore: state.images.length };
}

/** Parses chapter source; chapters that are not well-formed XML are read as HTML. */
export function parseSection(source: string): Document {
  const parser = new DOMParser();
  const xml = parser.parseFromString(source, 'application/xhtml+xml');
  if (xml.getElementsByTagName('parsererror').length === 0) return xml;
  return parser.parseFromString(source, 'text/html');
}
