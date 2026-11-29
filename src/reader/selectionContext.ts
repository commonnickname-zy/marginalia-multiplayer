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
