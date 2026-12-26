// Builds public/themes/ (the bundled colour themes and their licences) from pinned releases of
// VS Code, of the tm-themes collection and of single themes' repositories. Needs the network; the result is committed.
//   npm run themes:build
// Only themes under the MIT licence are taken, and the script checks the licence text itself.
// Marketplace packages are not a source: their terms allow use with Microsoft's products only.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { format, resolveConfig } from 'prettier';

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '../public/themes');

const VSCODE = 'https://raw.githubusercontent.com/microsoft/vscode/1.151.1/';
const COLLECTION = 'https://cdn.jsdelivr.net/npm/tm-themes@1.12.13/';

/** [file, name] by where it comes from. The app sorts them. */
const FROM_VSCODE = [
  ['theme-defaults/themes/light_modern.json', 'Light Modern'],
  ['theme-quietlight/themes/quietlight-color-theme.json', 'Quiet Light'],
  ['theme-solarized-light/themes/solarized-light-color-theme.json', 'Solarized Light'],
  ['theme-defaults/themes/dark_modern.json', 'Dark Modern'],
  ['theme-abyss/themes/abyss-color-theme.json', 'Abyss'],
  ['theme-kimbie-dark/themes/kimbie-dark-color-theme.json', 'Kimbie Dark'],
  ['theme-monokai/themes/monokai-color-theme.json', 'Monokai'],
  ['theme-red/themes/Red-color-theme.json', 'Red'],
  ['theme-solarized-dark/themes/solarized-dark-color-theme.json', 'Solarized Dark'],
  ['theme-tomorrow-night-blue/themes/tomorrow-night-blue-color-theme.json', 'Tomorrow Night Blue'],
];
const FROM_COLLECTION = [
  ['ayu-light', 'Ayu Light'],
  ['catppuccin-latte', 'Catppuccin Latte'],
  ['everforest-light', 'Everforest Light'],
  ['github-light-default', 'GitHub Light'],
  ['github-light-high-contrast', 'GitHub Light High Contrast'],
  ['gruvbox-light-medium', 'Gruvbox Light'],
  ['horizon-bright', 'Horizon Bright'],
  ['kanagawa-lotus', 'Kanagawa Lotus'],
  ['min-light', 'Min Light'],
  ['night-owl-light', 'Night Owl Light'],
  ['one-light', 'One Light'],
  ['rose-pine-dawn', 'Rosé Pine Dawn'],
  ['snazzy-light', 'Snazzy Light'],
  ['vitesse-light', 'Vitesse Light'],
  ['andromeeda', 'Andromeda'],
  ['ayu-dark', 'Ayu Dark'],
  ['ayu-mirage', 'Ayu Mirage'],
  ['catppuccin-frappe', 'Catppuccin Frappé'],
  ['catppuccin-macchiato', 'Catppuccin Macchiato'],
  ['catppuccin-mocha', 'Catppuccin Mocha'],
  ['dracula', 'Dracula'],
  ['everforest-dark', 'Everforest Dark'],
  ['github-dark-default', 'GitHub Dark'],
  ['github-dark-dimmed', 'GitHub Dark Dimmed'],
  ['github-dark-high-contrast', 'GitHub Dark High Contrast'],
  ['gruvbox-dark-medium', 'Gruvbox Dark'],
  ['horizon', 'Horizon'],
  ['houston', 'Houston'],
  ['kanagawa-dragon', 'Kanagawa Dragon'],
  ['kanagawa-wave', 'Kanagawa Wave'],
  ['laserwave', 'LaserWave'],
  ['min-dark', 'Min Dark'],
  ['night-owl', 'Night Owl'],
  ['nord', 'Nord'],
  ['one-dark-pro', 'One Dark Pro'],
  ['poimandres', 'Poimandres'],
  ['rose-pine', 'Rosé Pine'],
  ['rose-pine-moon', 'Rosé Pine Moon'],
  ['synthwave-84', 'SynthWave ’84'],
  ['tokyo-night', 'Tokyo Night'],
  ['vesper', 'Vesper'],
  ['vitesse-dark', 'Vitesse Dark'],
];

/** [repository at a fixed commit, theme file, id, name]; each has its LICENSE beside it. */
const FROM_REPOSITORIES = [
  [
    'manekinekko/windows-nt-vscode-theme/eab1655d22adad886c2fe10d427150b7577c5920',
    'themes/windows-nt-color-theme.json',
    'windows-nt',
    'Windows NT',
  ],
];

/** What src/theme/palette.ts reads. The rest of a VS Code theme is about code editing. */
const KEYS = [
  'editor.background',
  'editor.foreground',
  'foreground',
  'sideBar.background',
  'editorWidget.background',
  'panel.border',
  'sideBar.border',
  'editorGroup.border',
  'textLink.foreground',
  'button.background',
  'activityBarBadge.background',
  'focusBorder',
  'errorForeground',
  'terminal.ansiRed',
  'terminal.ansiYellow',
  'terminal.ansiBlue',
];

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return (await response.text()).replaceAll('\r\n', '\n');
}

/** VS Code's own files have comments and trailing commas, and build on one another. */
async function readTheme(url) {
  const { config, error } = ts.parseConfigFileTextToJson(url, await download(url));
  if (error) throw new Error(`Cannot parse ${url}`);
  if (!config.include) return config;
  const base = await readTheme(new URL(config.include, url).href);
  return { ...base, ...config, colors: { ...base.colors, ...config.colors } };
}

const isMit = (text) =>
  /Permission is hereby granted, free of charge, to any person obtaining a copy/.test(
    text.replace(/\s+/g, ' '),
  );

function requireMit(name, text) {
  if (!text || !isMit(text)) throw new Error(`${name} is not under the MIT licence`);
  return text.trim();
}

const entry = (id, name, type, colors) => ({
  id,
  name,
  type,
  colors: Object.fromEntries(KEYS.filter((key) => colors[key]).map((key) => [key, colors[key]])),
});

const notice = await download(`${COLLECTION}NOTICE`);
/** One section per project: the files it covers, where the licence is from, and its text. */
const sections = notice
  .split(/^=+$/m)
  .map((text) => ({ text, files: /^Files:\s*(.*)$/m.exec(text)?.[1]?.split(/,\s*/) ?? [] }));

const thirdParty = await download(`${VSCODE}ThirdPartyNotices.txt`);
const colorsublime = thirdParty
  .split(/^-{20,}$/m)
  .find((text) => text.trim().startsWith('Colorsublime-Themes'));

const licences = new Map();
licences.set(
  `VS Code (${FROM_VSCODE.map(([, name]) => name).join(', ')})\n${VSCODE}LICENSE.txt`,
  requireMit('VS Code', await download(`${VSCODE}LICENSE.txt`)),
);
licences.set(
  'Colorsublime-Themes (origin of several of the VS Code themes above)',
  requireMit('Colorsublime', colorsublime),
);

const themes = [];
for (const [file, name] of FROM_VSCODE) {
  const theme = await readTheme(`${VSCODE}extensions/${file}`);
  const id = name.toLowerCase().replaceAll(' ', '-');
  // Older files leave the type to the extension's manifest; their names say it here.
  themes.push(
    entry(id, name, theme.type ?? (/light/i.test(name) ? 'light' : 'dark'), theme.colors),
  );
}
for (const [id, name] of FROM_COLLECTION) {
  const theme = await readTheme(`${COLLECTION}themes/${id}.json`);
  themes.push(entry(id, name, theme.type, theme.colors));
  const section = sections.find(({ files }) => files.includes(`${id}.json`));
  const url = /^License:\s*(\S+)$/m.exec(section?.text ?? '')?.[1];
  const text = section?.text.split(/^SPDX:.*$/m)[1]?.replace(/^-+$/gm, '');
  const names = FROM_COLLECTION.filter(([other]) => section?.files.includes(`${other}.json`));
  licences.set(`${names.map(([, n]) => n).join(', ')}\n${url}`, requireMit(name, text));
}
for (const [repository, file, id, name] of FROM_REPOSITORIES) {
  const base = `https://raw.githubusercontent.com/${repository}/`;
  const theme = await readTheme(`${base}${file}`);
  themes.push(entry(id, name, theme.type, theme.colors));
  licences.set(`${name}\n${base}LICENSE`, requireMit(name, await download(`${base}LICENSE`)));
}

const save = async (file, text) => {
  const path = resolve(outDir, file);
  const parser = file.endsWith('.json') ? { filepath: path } : null;
  const config = await resolveConfig(path);
  writeFileSync(path, parser ? await format(text, { ...config, ...parser }) : text);
};
mkdirSync(outDir, { recursive: true });
await save('themes.json', JSON.stringify(themes));
const rule = '='.repeat(80);
await save(
  'LICENSES.txt',
  `The colour themes in themes.json are taken from the projects below, all under the MIT licence.
Only the interface colours are included.

${[...licences].map(([title, text]) => `${rule}\n${title}\n${rule}\n\n${text}\n`).join('\n')}`,
);
const count = (type) => themes.filter((theme) => theme.type === type).length;
console.log(`${count('light')} light and ${count('dark')} dark themes, ${licences.size} licences`);
