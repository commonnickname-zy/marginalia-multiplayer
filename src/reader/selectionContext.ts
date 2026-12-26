const CONTEXT_CHARS = 40;

const normalize = (text: string) => text.replace(/\s+/g, ' ');

export interface RangeDescription {
  quote: string;
  prefix?: string;
  suffix?: string;
}

/** Extracts the selected quote plus a little surrounding text as a diagnostic aid. */
export function describeRange(range: Range): RangeDescription {
  const result: RangeDescription = { quote: normalize(range.toString()).trim() };

  const root = range.startContainer.ownerDocument?.body;
  const doc = range.startContainer.ownerDocument;
  if (!root || !doc) return result;

  const before = doc.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const prefix = normalize(before.toString()).slice(-CONTEXT_CHARS).trim();

  const after = doc.createRange();
  after.selectNodeContents(root);
  after.setStart(range.endContainer, range.endOffset);
  const suffix = normalize(after.toString()).slice(0, CONTEXT_CHARS).trim();

  if (prefix) result.prefix = prefix;
  if (suffix) result.suffix = suffix;
  return result;
}

/**
 * The selected text alone: `range` without white space at either end, and with both ends inside
 * text nodes. Null if no text is selected. A selection can end on an element (a triple click on a
 * paragraph that is followed by a rule or a picture does), and EPUB.js turns such a boundary into a
 * CFI that points somewhere else.
 */
export function snapToText(range: Range): Range | null {
  const doc = range.startContainer.ownerDocument;
  if (!doc) return null;
  const root = range.commonAncestorContainer;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let first: { node: Node; offset: number } | null = null;
  let last: { node: Node; offset: number } | null = null;
  // A walker never returns its own root, which is the text node when only one is involved.
  let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
  for (; node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) {
      if (last) break;
      continue;
    }
    const data = (node as Text).data;
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : data.length;
    const text = data.slice(from, to);
    if (!text.trim()) continue;
    first ??= { node, offset: from + (text.length - text.trimStart().length) };
    last = { node, offset: from + text.trimEnd().length };
  }
  if (!first || !last) return null;
  const snapped = doc.createRange();
  snapped.setStart(first.node, first.offset);
  snapped.setEnd(last.node, last.offset);
  return snapped;
}
