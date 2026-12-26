import { describe, expect, it } from 'vitest';
import { LIMITS, parseCreateAnnotationRequest } from '../shared/api';
import { passageForServer, type PassageFields } from '../src/annotations/passage';

/** What the server makes of a note on this passage. */
const sent = (passage: Partial<PassageFields>) =>
  parseCreateAnnotationRequest({
    id: crypto.randomUUID(),
    commentId: crypto.randomUUID(),
    body: 'A note',
    ...passageForServer({ cfiRange: 'epubcfi(/6/2!/4/2,/1:0,/1:5)', quote: 'quote', ...passage }),
  });

describe('passageForServer', () => {
  it('drops the invisible characters that books contain and the server refuses', () => {
    expect(
      sent({ quote: 'lan\u00adtern\u200b light', prefix: 'the\ufeff old', suffix: '\u00ad' }),
    ).toMatchObject({ ok: true, value: { quote: 'lantern light', prefix: 'the old' } });
  });

  it('drops half a character left over from cutting the context', () => {
    expect(sent({ prefix: '\u{1f3ee}'.slice(1) + ' lamp' })).toMatchObject({
      ok: true,
      value: { prefix: 'lamp' },
    });
  });

  it('cuts long text to the limits, keeping the context nearest the quote', () => {
    const result = sent({
      quote: 'q'.repeat(LIMITS.quoteMax + 50),
      prefix: `far${'p'.repeat(LIMITS.contextMax)}`,
      suffix: `${'s'.repeat(LIMITS.contextMax)}far`,
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        quote: 'q'.repeat(LIMITS.quoteMax),
        prefix: 'p'.repeat(LIMITS.contextMax),
        suffix: 's'.repeat(LIMITS.contextMax),
      },
    });
  });
});
