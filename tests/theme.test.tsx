import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTHOR_COLORS } from '../src/annotations/authorColors';
import { ThemePicker } from '../src/components/ThemePicker';
import { colorsCss } from '../src/reader/colorsCss';
import {
  contrast,
  hue,
  isDark,
  mix,
  parseHex,
  readable,
  toHex,
  type Rgb,
} from '../src/theme/color';
import { DEFAULT_AREAS, paletteOf } from '../src/theme/palette';
import { sortThemes } from '../src/theme/sortThemes';
import { fetchThemes, loadTheme, saveTheme, toTheme, type Theme } from '../src/theme/themes';
import { useTheme } from '../src/theme/useTheme';

const bundled = JSON.parse(readFileSync('public/themes/themes.json', 'utf8')) as Theme[];
const licences = readFileSync('public/themes/LICENSES.txt', 'utf8');
const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const night: Theme = {
  id: 'night',
  name: 'Night',
  type: 'dark',
  colors: { 'editor.background': '#101820', 'editor.foreground': '#dddddd' },
};
const day: Theme = {
  ...night,
  id: 'day',
  name: 'Day',
  type: 'light',
  colors: {
    'editor.background': '#ffffff',
  },
};

const serve = (body: unknown, ok = true) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })),
  );
const page = () => document.documentElement.style;

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('colours', () => {
  it('reads every form of hex, laying see-through colours over what is below', () => {
    expect(parseHex('#fa0')).toEqual([255, 170, 0]);
    expect(parseHex('#FFAA00')).toEqual([255, 170, 0]);
    expect(toHex(parseHex('#ffffff80', [0, 0, 0]))).toBe('#808080');
    expect(toHex(parseHex('#0008', [255, 255, 255]))).toBe('#777777');
  });

  it('measures contrast as WCAG does', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast(parseHex('#767676'), [255, 255, 255])).toBeCloseTo(4.54, 2);
  });
});

describe('the bundled themes', () => {
  it('are a broad choice of whole themes with different names', () => {
    expect(bundled.filter(({ type }) => type === 'light').length).toBeGreaterThan(10);
    expect(bundled.filter(({ type }) => type === 'dark').length).toBeGreaterThan(20);
    expect(new Set(bundled.map(({ id }) => id)).size).toBe(bundled.length);
    expect(new Set(bundled.map(({ name }) => name)).size).toBe(bundled.length);
    for (const theme of bundled) expect(toTheme(theme), theme.name).toEqual(theme);
  });

  it('each have their licence with them', () => {
    const titles = licences
      .replaceAll('\r', '') // Git may check it out with Windows line ends
      .split(/^=+$/m)
      .join('\n')
      .split('\n')
      .flatMap((line) => line.replace(/^VS Code \((.*)\)$/, '$1').split(', '));
    for (const { name } of bundled) expect(titles, name).toContain(name);
  });

  it.each(bundled.map((theme) => [theme.name, theme] as const))('%s can be read', (_, theme) => {
    const { scheme, properties, chapter, areas: names } = paletteOf(theme);
    expect(scheme).toBe(theme.type);
    const color = (name: string) => parseHex(properties[`--color-${name}`]!);
    const areas = ['bg', 'side', 'surface', 'raised'].map(color);
    expect(names).toEqual(areas);
    // Whatever members choose, down to what is invisible on the page itself.
    const authors = [...AUTHOR_COLORS.map((c) => c.color), '#ffffff', '#000000', '#ffff00'].map(
      (chosen) => readable(parseHex(chosen), names, 4.5),
    );
    const texts = [color('ink'), color('ink-muted'), color('accent'), color('danger'), ...authors];
    for (const area of areas) {
      for (const text of texts) expect(contrast(text, area)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color('focus'), area)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(color('accent-ink'), color('accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('danger'), color('danger-bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('side'), color('bg'))).toBeGreaterThanOrEqual(1.03);
    expect(contrast(color('border'), color('surface'))).toBeGreaterThanOrEqual(1.2);

    const ink = parseHex(chapter.ink);
    expect(contrast(ink, color('bg'))).toBeGreaterThanOrEqual(5.5);
    expect(contrast(parseHex(chapter.link), color('bg'))).toBeGreaterThanOrEqual(4.5);
    for (const tint of [chapter.note, chapter.searchHit]) {
      const [r, g, b, share] = tint.match(/[\d.]+/g)!.map(Number);
      const marked = mix(color('bg'), [r!, g!, b!] as Rgb, share!);
      expect(contrast(ink, marked), tint).toBeGreaterThanOrEqual(4.5);
      expect(contrast(marked, color('bg')), tint).toBeGreaterThan(1.1);
    }
  });
});

describe('paletteOf', () => {
  it('gets by with nothing but a page colour', () => {
    const { properties } = paletteOf(day);
    expect(properties['--color-bg']).toBe('#ffffff');
    expect(contrast(parseHex(properties['--color-ink']!), [255, 255, 255])).toBeGreaterThan(5.5);
  });

  it('does not take a side bar that its text could not be read on', () => {
    const { properties } = paletteOf({
      ...day,
      colors: { ...day.colors, 'sideBar.background': '#101010' },
    });
    expect(isDark(parseHex(properties['--color-side']!))).toBe(false);
  });

  it('knows the areas of the default theme', () => {
    const areas = ['bg', 'side', 'surface', 'raised'].map(
      (name) => new RegExp(`--color-${name}: (#\\w+)`).exec(tokens)![1]!,
    );
    expect(DEFAULT_AREAS).toEqual(areas.map((area) => parseHex(area)));
  });

  it('sets every colour the default theme has, and no other', () => {
    const defaults = [...tokens.matchAll(/^\s*(--color-[\w-]+):/gm)].map(([, name]) => name);
    const set = Object.keys(paletteOf(night).properties).filter((n) => n.startsWith('--color'));
    expect(set.sort()).toEqual(defaults.sort());
  });
});

describe('themes from outside', () => {
  it('are only taken with real colours', () => {
    const unsafe = { ...night, colors: { ...night.colors, 'button.background': 'red;} body{x:y' } };
    expect(toTheme(unsafe)).toEqual(night);
    for (const broken of [
      null,
      'night',
      { ...night, id: 7 },
      { ...night, type: 'hc' },
      { ...night, colors: null },
      { ...night, colors: {} },
      { ...night, colors: { 'editor.background': 'url(x)' } },
      { ...night, colors: { 'editor.background': '#10182000' } },
    ]) {
      expect(toTheme(broken)).toBeNull();
    }
  });

  it('are loaded without the broken ones', async () => {
    serve([night, { id: 'x' }, day]);
    expect(await fetchThemes()).toEqual([night, day]);
    serve({});
    await expect(fetchThemes()).rejects.toThrow();
    serve([], false);
    await expect(fetchThemes()).rejects.toThrow();
  });

  it('are kept per member, and damage means the default', () => {
    saveTheme('ada', night);
    expect(loadTheme('ada')).toEqual(night);
    expect(loadTheme('bob')).toBeNull();
    localStorage.setItem('marginalia-theme:ada', '{oops');
    expect(loadTheme('ada')).toBeNull();
    saveTheme('ada', null);
    expect(localStorage.getItem('marginalia-theme:ada')).toBeNull();
  });
});

describe('sorting', () => {
  const page = (name: string, background: string): Theme => ({
    ...night,
    id: name,
    name,
    colors: { 'editor.background': background },
  });
  const names = (themes: Theme[]) => themes.map(({ name }) => name);

  it('goes by name, whatever the accents', () => {
    const themes = [page('Zen', '#000000'), page('Émile', '#000000'), page('Ada', '#000000')];
    expect(names(sortThemes(themes, 'name'))).toEqual(['Ada', 'Émile', 'Zen']);
  });

  it('goes round the rainbow by the page’s colour, then through the greys', () => {
    const themes = [
      page('Black', '#000000'),
      page('Violet', '#8000ff'),
      page('Almost grey', '#808182'),
      page('Blue', '#002451'),
      page('White', '#ffffff'),
      page('Dark green', '#002200'),
      page('Green', '#00ff00'),
      page('Cream', '#fdf6e3'),
      page('Red', '#390000'),
    ];
    expect(names(sortThemes(themes, 'color'))).toEqual([
      'Red',
      'Cream',
      'Green',
      'Dark green',
      'Blue',
      'Violet',
      'White',
      'Almost grey',
      'Black',
    ]);
    expect([hue([255, 0, 0]), hue([0, 255, 0]), hue([0, 0, 255])]).toEqual([0, 120, 240]);
    expect(hue([255, 0, 64])).toBeCloseTo(345, 0);
  });
});

describe('the colours of a chapter', () => {
  it('backs see-through pictures only on a dark page', () => {
    expect(colorsCss(paletteOf(night).chapter)).toContain('#fff');
    expect(colorsCss(paletteOf(day).chapter)).not.toContain('#fff');
  });
});

function Harness() {
  const { theme, chooseTheme } = useTheme('ada');
  return <ThemePicker current={theme} onChoose={chooseTheme} />;
}
const open = () => userEvent.click(screen.getByRole('button', { name: 'Theme' }));

describe('the theme window', () => {
  it('applies a choice at once, keeps it, and goes back to the default', async () => {
    serve([day, night]);
    const { unmount } = render(<Harness />);
    expect(page().getPropertyValue('--color-bg')).toBe('');
    await open();
    expect(screen.getByRole('radio', { name: 'Default' })).toBeChecked();
    await userEvent.click(await screen.findByRole('radio', { name: 'Night' }));
    expect(screen.getByRole('radio', { name: 'Night' })).toBeChecked();
    expect(page().getPropertyValue('--color-bg')).toBe('#101820');
    expect(page().getPropertyValue('color-scheme')).toBe('dark');
    expect(loadTheme('ada')).toEqual(night);

    // Signing out ends it; the next time the same member finds it again.
    unmount();
    expect(page().length).toBe(0);
    render(<Harness />);
    expect(page().getPropertyValue('--color-bg')).toBe('#101820');
    await open();
    await userEvent.click(screen.getByRole('radio', { name: 'Default' }));
    expect(page().length).toBe(0);
    expect(loadTheme('ada')).toBeNull();
  });

  it('takes over a newer version of the chosen theme', async () => {
    saveTheme('ada', night);
    const newer = { ...night, colors: { ...night.colors, 'editor.background': '#000000' } };
    serve([newer]);
    render(<Harness />);
    await open();
    await vi.waitFor(() => expect(page().getPropertyValue('--color-bg')).toBe('#000000'));
    expect(loadTheme('ada')).toEqual(newer);
  });

  it('sorts by name or by colour, and remembers which', async () => {
    const red: Theme = {
      ...night,
      id: 'red',
      name: 'Zinnia',
      colors: { 'editor.background': '#390000' },
    };
    serve([red, night]);
    const { unmount } = render(<Harness />);
    await open();
    const shown = () =>
      screen.getAllByRole('radio').map((radio) => radio.closest('label')!.textContent);
    await screen.findByRole('radio', { name: 'Night' });
    expect(shown()).toEqual(['Default', 'Night', 'Zinnia']);
    await userEvent.click(screen.getByRole('button', { name: 'Color' }));
    expect(shown()).toEqual(['Default', 'Zinnia', 'Night']);
    expect(screen.getByRole('button', { name: 'Color' })).toHaveAttribute('aria-pressed', 'true');

    unmount();
    render(<Harness />);
    await open();
    await screen.findByRole('radio', { name: 'Night' });
    expect(shown()).toEqual(['Default', 'Zinnia', 'Night']);
    await userEvent.click(screen.getByRole('button', { name: 'A–Z' }));
    expect(shown()).toEqual(['Default', 'Night', 'Zinnia']);
  });

  it('says when the themes cannot be loaded, and tries again', async () => {
    serve([], false);
    render(<Harness />);
    await open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
    serve([night]);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('radio', { name: 'Night' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
