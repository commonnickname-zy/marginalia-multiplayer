import { LIMITS } from '../../shared/api';

/** A passage, however it was captured (a live selection or a saved private note). */
export interface PassageFields {
  cfiRange: string;
  quote: string;
  prefix?: string | undefined;
  suffix?: string | undefined;
}

const clampStart = (text: string, max: number) => Array.from(text).slice(0, max).join('');
const clampEnd = (text: string, max: number) => Array.from(text).slice(-max).join('');

/**
 * The passage fields of a request to the server, cut to its limits: a quote beyond the limit is
 * shortened (it is only a human-readable aid; the CFI is what anchors the note), and the context
 * either side keeps the part nearest the quote.
 */
export function passageForServer(passage: PassageFields) {
  return {
    cfiRange: passage.cfiRange,
    quote: clampStart(passage.quote, LIMITS.quoteMax),
    ...(passage.prefix ? { prefix: clampEnd(passage.prefix, LIMITS.contextMax) } : {}),
    ...(passage.suffix ? { suffix: clampStart(passage.suffix, LIMITS.contextMax) } : {}),
  };
}
