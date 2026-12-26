/** Text matching shared by the book search and the note search. Nothing here leaves the device. */
export interface Excerpt {
  before: string;
  match: string;
  after: string;
}

const CONTEXT = 40;
const BLOCKS = new Set(
  (
    'address article aside blockquote br caption dd div dl dt figcaption figure footer h1 h2 h3 ' +
    'h4 h5 h6 header hr li main nav ol p pre section table td th tr ul'
  ).split(' '),
);

/** Ignores case and quote style. One code unit in, one out, so indexes agree with the original. */
export function foldText(value: string): string {
  let folded = '';
  for (let i = 0; i < value.length; i += 1) {
    const unit = value[i]!;
    const plain = unit === '‘' || unit === '’' ? "'" : unit === '“' || unit === '”' ? '"' : unit;
    const lower = plain.toLowerCase();
    folded += lower.length === 1 ? lower : plain;
  }
  return folded;
}

/** Drops soft hyphens and collapses white space. */
export const cleanText = (value: string): string =>
  value.replace(/\u00ad/g, '').replace(/\s+/g, ' ');

export const normalizeQuery = (query: string): string => foldText(cleanText(query).trim());

/** Start indexes of non-overlapping occurrences. */
export function findOccurrences(folded: string, needle: string, limit: number): number[] {
  const found: number[] = [];
  if (!needle) return found;
  for (
    let at = folded.indexOf(needle);
    at !== -1 && found.length < limit;
    at = folded.indexOf(needle, at + needle.length)
  ) {
    found.push(at);
  }
  return found;
}

export function excerptAt(text: string, start: number, length: number): Excerpt {
  const from = Math.max(0, start - CONTEXT);
  const to = Math.min(text.length, start + length + CONTEXT);
  return {
    before: (from > 0 ? '…' : '') + text.slice(from, start),
    match: text.slice(start, start + length),
    after: text.slice(start + length, to) + (to < text.length ? '…' : ''),
  };
}

export interface SectionText {
  /** The chapter as one line of text. */
  text: string;
  folded: string;
  /** The range in the chapter's document that holds `text.slice(start, start + length)`. */
  rangeAt(start: number, length: number): Range;
}

/** Flattens a chapter so a phrase is found across inline markup, but not glued across blocks. */
export function indexSection(doc: Document): SectionText {
  const chars: string[] = [];
  const nodes: Text[] = [];
  const offsets: number[] = [];
  let atBreak = false;

  const push = (char: string, node: Text, offset: number) => {
    if (char === ' ' && (chars.length === 0 || chars[chars.length - 1] === ' ')) return;
    chars.push(char);
    nodes.push(node);
    offsets.push(offset);
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const { data } = node as Text;
      for (let i = 0; i < data.length; i += 1) {
        const unit = data[i]!;
        if (unit === '\u00ad') continue;
        if (atBreak) push(' ', node as Text, i);
        atBreak = false;
        push(/\s/.test(unit) ? ' ' : unit, node as Text, i);
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const name = (node as Element).localName.toLowerCase();
    if (name === 'script' || name === 'style' || (node as Element).hasAttribute('hidden')) return;
    const block = BLOCKS.has(name);
    if (block) atBreak = true;
    node.childNodes.forEach(walk);
    if (block) atBreak = true;
  };
  walk(doc.body ?? doc.documentElement);

  const text = chars.join('');
  return {
    text,
    folded: foldText(text),
    rangeAt(start, length) {
      const last = start + length - 1;
      const range = doc.createRange();
      range.setStart(nodes[start]!, offsets[start]!);
      range.setEnd(nodes[last]!, offsets[last]! + 1);
      return range;
    },
  };
}
