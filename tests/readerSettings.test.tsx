import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadNotesWidth, saveNotesWidth } from '../src/app/notesWidth';
import { loadReaderSettings, saveReaderSettings } from '../src/app/readerSettings';
import { ReaderSettings } from '../src/components/ReaderSettings';
import type { ReaderPreferences } from '../src/domain/types';
import { withAbsoluteUrls } from '../src/reader/fontFaces';
import { DEFAULT_PREFERENCES, toPreferences } from '../src/reader/preferences';
import { preferencesCss } from '../src/reader/preferencesCss';

const custom: ReaderPreferences = {
  font: 'literata',
  fontSizePx: 24,
  textWidthPx: 1500,
  lineHeight: 1.8,
};

describe('stored reader settings', () => {
  beforeEach(() => localStorage.clear());

  it('are kept per member', () => {
    saveReaderSettings('ada', custom);
    expect(loadReaderSettings('ada')).toEqual(custom);
    expect(loadReaderSettings('bob')).toEqual(DEFAULT_PREFERENCES);
  });

  it('fall back to usable values when damaged', () => {
    localStorage.setItem('marginalia-reader-settings:ada', '{oops');
    expect(loadReaderSettings('ada')).toEqual(DEFAULT_PREFERENCES);
    expect(
      toPreferences({ font: 'toString', fontSizePx: 900, textWidthPx: 'x', lineHeight: 0 }),
    ).toEqual({ font: 'book', fontSizePx: 48, textWidthPx: 680, lineHeight: 1 });
  });
});

describe('stored width of the notes column', () => {
  beforeEach(() => localStorage.clear());

  it('is kept per member and falls back to the usual width', () => {
    expect(loadNotesWidth('ada')).toBe(320);
    saveNotesWidth('ada', 455);
    expect(loadNotesWidth('ada')).toBe(455);
    expect(loadNotesWidth('bob')).toBe(320);
    for (const damaged of ['oops', '-5', '12', 'Infinity']) {
      localStorage.setItem('marginalia-notes-width:ada', damaged);
      expect(loadNotesWidth('ada')).toBe(320);
    }
  });
});

describe('preferencesCss', () => {
  it('leaves the font and line spacing to the book unless they were chosen', () => {
    const css = preferencesCss(DEFAULT_PREFERENCES, 500);
    expect(css).not.toContain('font-family');
    expect(css).not.toContain('line-height');
  });

  it('applies a chosen font and line spacing', () => {
    const css = preferencesCss(custom, 500);
    expect(css).toContain("font-family: 'Literata Variable', serif !important");
    expect(css).toContain('line-height: 1.8 !important');
    expect(css).toContain('max-width: 1500px');
  });

  it('gives font files an address that works in a chapter frame', () => {
    expect(
      withAbsoluteUrls(`url(/a.woff2) url("/b.woff2") url(data:x) url(//cdn/c)`, 'http://app'),
    ).toBe(`url(http://app/a.woff2) url("http://app/b.woff2") url(data:x) url(//cdn/c)`);
  });
});

describe('ReaderSettings', () => {
  let latest: ReaderPreferences;
  function Harness({ surface }: { surface: number }) {
    const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
    const ref = useRef<HTMLDivElement>(null);
    latest = preferences;
    return (
      <>
        <ReaderSettings preferences={preferences} onChange={setPreferences} surfaceRef={ref} />
        <div
          ref={(element) => {
            if (element) Object.defineProperty(element, 'clientWidth', { value: surface });
            ref.current = element;
          }}
        />
      </>
    );
  }
  const open = async (surface = 880) => {
    const user = userEvent.setup();
    render(<Harness surface={surface} />);
    await user.click(screen.getByRole('button', { name: 'Reader settings' }));
    return user;
  };

  it('changes every setting, and resets them', async () => {
    const user = await open();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Font'), 'atkinson');
    await user.click(screen.getByRole('button', { name: 'Larger text' }));
    await user.click(screen.getByRole('button', { name: 'Narrower text' }));
    expect(screen.getByLabelText('Line spacing')).toBeDisabled();
    await user.click(screen.getByLabelText(/own spacing/));
    await user.click(screen.getByRole('button', { name: 'Looser lines' }));
    expect(latest).toEqual({
      font: 'atkinson',
      fontSizePx: 19,
      textWidthPx: 660,
      lineHeight: 1.6,
    });
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(latest).toEqual(DEFAULT_PREFERENCES);
  });

  it('lets the text be as wide as the reading surface', async () => {
    await open(2885);
    const slider = screen.getByLabelText('Text width');
    expect(slider).toHaveAttribute('max', '2880');
    fireEvent.change(slider, { target: { value: '2880' } });
    expect(latest.textWidthPx).toBe(2880);
    expect(screen.getByRole('button', { name: 'Wider text' })).toBeDisabled();
  });

  it('closes on Escape and gives the focus back', async () => {
    const user = await open();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reader settings' })).toHaveFocus();
  });
});
