// Builds the synthetic test EPUB deterministically. All text is original and committed for testing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../e2e/fixtures');

const FIXED_MTIME = new Date(2020, 0, 1, 0, 0, 0);

const chapters = [
  {
    id: 'ch1',
    title: 'The Lamplighter',
    paragraphs: [
      'At the edge of the salt marsh stood a house with a single lantern in its highest window. Nobody remembered who had first lit it, only that it had never once gone dark.',
      'Marta arrived on the evening ferry with one suitcase and a letter she had read so many times that the folds had begun to tear. The ferryman nodded at the lantern and said that it was a good sign.',
      'She climbed the path slowly. The reeds whispered on both sides, and somewhere far off a bird repeated three notes as if trying to remember a fourth.',
      'The door was unlocked. Inside, the hallway smelled of lamp oil and old paper, and every wall was lined with shelves that leaned a little toward the center, like people sharing a secret.',
      'On the table lay a ledger open to a blank page. At its top, in careful handwriting, was written a single instruction: begin where you are.',
    ],
  },
  {
    id: 'ch2',
    title: 'The Ledger of Small Things',
    paragraphs: [
      'The ledger had no accounts in it. Instead, each page recorded something small that someone had noticed: the color of the tide on a Tuesday, a stranger whistling in the rain, a cup left warm on a windowsill.',
      'Marta read for an hour before she understood that the entries were not memories but gifts. Every visitor to the house left one observation behind, and in exchange took one away.',
      'She tried to choose which entry to borrow. The tide on Tuesday seemed too grand, and the whistling stranger too lonely. At last she settled on the warm cup, because it asked nothing of her.',
      'When she looked up, the lantern in the window had changed. Its flame was steadier now, and the light it threw across the marsh was the exact color of tea.',
      'She wrote her own entry slowly, pressing hard enough that the pen left a ghost of itself on the next page: the first night, the first lantern, the ferryman who nodded.',
    ],
  },
  {
    id: 'ch3',
    title: 'What the Marsh Remembers',
    paragraphs: [
      'By the third week Marta knew the paths well enough to walk them in the dark. The marsh rearranged itself with the tides, but the lantern was always where it should be.',
      'Visitors came more often as the season turned. A surveyor, a pair of sisters who argued about everything except the weather, a boy who wanted only to know whether the house was real.',
      'She told each of them the same thing: that the house was as real as the notes in its ledger, and that the ledger was as real as anyone who was willing to read it.',
      'On the last evening of autumn the ferryman returned. He did not come inside. He stood at the edge of the reeds, looked up at the lantern, and nodded once more.',
      'Marta nodded back. Then she climbed the stairs, trimmed the wick, and lit the lantern for another night.',
    ],
  },
];

// Pads each chapter well past one viewport so scrolling and chapter boundaries are testable.
const fillerSentences = [
  'The tide came in without hurry, as it always did.',
  'Somewhere a gate creaked and then was quiet again.',
  'A line of gulls stood along the rail, facing the wind.',
  'The lamp oil caught the light and held it a moment longer than expected.',
  'Footprints filled with water and became small mirrors.',
  'Nobody spoke of the weather, since the weather spoke for itself.',
  'A kettle ticked on the stove as it cooled.',
  'The reeds bent together and then, all at once, stood up straight.',
  'Paper curled at the edges of every shelf, patient as ever.',
  'A distant bell counted something that nobody had asked about.',
  'The path forked twice and returned to itself both times.',
  'Salt dried white on the windowsill in the shape of a coastline.',
];
chapters.forEach((chapter, c) => {
  for (let k = 0; k < 12; k += 1) {
    const sentences = [0, 1, 2].map((j) => fillerSentences[(c * 5 + k * 3 + j * 7) % 12]);
    chapter.paragraphs.push(`Note ${c + 1}.${k + 1}. ${sentences.join(' ')}`);
  }
});

const escapeXml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const xhtml = (title, body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css" />
</head>
<body>
${body}
</body>
</html>
`;

const chapterXhtml = (c) =>
  xhtml(
    c.title,
    `<h1>${escapeXml(c.title)}</h1>\n${c.paragraphs.map((p) => `<p>${escapeXml(p)}</p>`).join('\n')}`,
  );

// `prefix` is the chapter path as seen from the nav document.
const navXhtml = (prefix) =>
  xhtml(
    'Contents',
    `<nav epub:type="toc" id="toc">
<h1>Contents</h1>
<ol>
${chapters.map((c) => `<li><a href="${prefix}${c.id}.xhtml">${escapeXml(c.title)}</a></li>`).join('\n')}
</ol>
</nav>`,
  );

const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`;

// `dir` is where chapters and the stylesheet live, `navDir` where nav.xhtml lives (OPF-relative).
const contentOpf = (dir, navDir, title) => `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:5b1c3f0e-6d6a-4c52-9a53-2f5d0a7f3c11</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>Shared Marginalia Test Fixtures</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2020-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="${navDir}nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="css" href="${dir}style.css" media-type="text/css" />
${chapters.map((c) => `    <item id="${c.id}" href="${dir}${c.id}.xhtml" media-type="application/xhtml+xml" />`).join('\n')}
  </manifest>
  <spine>
${chapters.map((c) => `    <itemref idref="${c.id}" />`).join('\n')}
  </spine>
</package>
`;

const styleCss = `body { font-family: serif; line-height: 1.6; }
h1 { font-size: 1.4em; margin: 1.5em 0 1em; }
p { margin: 0 0 1em; }
`;

const stored = { level: 0, mtime: FIXED_MTIME };
const deflated = { level: 9, mtime: FIXED_MTIME };

function buildArchive({ dir, navDir, navPrefix, title }) {
  // The EPUB spec requires `mimetype` to be the first entry and stored uncompressed.
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), stored],
    'META-INF/container.xml': [strToU8(containerXml), deflated],
    'OEBPS/content.opf': [strToU8(contentOpf(dir, navDir, title)), deflated],
    [`OEBPS/${navDir}nav.xhtml`]: [strToU8(navXhtml(navPrefix)), deflated],
    [`OEBPS/${dir}style.css`]: [strToU8(styleCss), deflated],
    ...Object.fromEntries(
      chapters.map((c) => [`OEBPS/${dir}${c.id}.xhtml`, [strToU8(chapterXhtml(c)), deflated]]),
    ),
  });
}

const outputs = {
  'synthetic-lantern.epub': {
    dir: '',
    navDir: '',
    navPrefix: '',
    title: 'The Lantern Index (Synthetic Test Book)',
  },
  // Real-world layout: nav.xhtml lives elsewhere, so its hrefs are not OPF-relative.
  'synthetic-nested-toc.epub': {
    dir: 'Text/',
    navDir: 'Nav/',
    navPrefix: '../Text/',
    title: 'The Lantern Index (Nested Navigation)',
  },
};

mkdirSync(fixturesDir, { recursive: true });
for (const [name, layout] of Object.entries(outputs)) {
  const archive = buildArchive(layout);
  writeFileSync(resolve(fixturesDir, name), archive);
  console.log(`Wrote ${name} (${archive.length} bytes)`);
}

// A hostile book for the sandbox tests: every way an EPUB might try to run script, call home or
// navigate the reader away. Nothing here should execute or reach the network. The tracker host is
// a closed local port; tests watch for any attempt to contact it.
const HOSTILE_HOST = 'http://127.0.0.1:9';
const hostileBody = `<h1>Hostile Chapter</h1>
<p>The hostile book begins here, and it keeps its manners.</p>
<script>window.parent.__pwned = 'script'; window.__pwnedSelf = 'script'; new Image().src = '${HOSTILE_HOST}/script.png';</script>
<img src="${HOSTILE_HOST}/tracker.png" alt="tracker" onerror="window.parent.__pwned = 'onerror'" />
<p onclick="window.parent.__pwned = 'onclick'">A paragraph with a handler.</p>
<p><a id="evil-link" href="javascript:window.parent.__pwned = 'link'">A script link.</a></p>
<svg xmlns="http://www.w3.org/2000/svg" onload="window.parent.__pwned = 'svg'"><circle r="1" /></svg>
<iframe src="${HOSTILE_HOST}/frame.html"></iframe>
<object data="${HOSTILE_HOST}/object.swf"></object>
<meta http-equiv="refresh" content="0;url=${HOSTILE_HOST}/redirect" />
<p>The second paragraph is ordinary text that a reader can select.</p>`;

const hostileXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="utf-8" />
  <title>Hostile</title>
  <link rel="stylesheet" type="text/css" href="${HOSTILE_HOST}/evil.css" />
  <style>@import url('${HOSTILE_HOST}/import.css'); body { background: url('${HOSTILE_HOST}/bg.png'); }</style>
</head>
<body onload="window.parent.__pwned = 'bodyload'">
${hostileBody}
</body>
</html>
`;

const hostileOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:7e2d1a90-4b0e-4f55-8d1c-0a3b6c9d2e77</dc:identifier>
    <dc:title>Hostile &lt;img src=x onerror="window.__pwned='title'"&gt; Book</dc:title>
    <dc:creator>&lt;script&gt;window.__pwned='author'&lt;/script&gt;</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2020-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="hostile" href="hostile.xhtml" media-type="application/xhtml+xml" properties="scripted remote-resources" />
  </manifest>
  <spine>
    <itemref idref="hostile" />
  </spine>
</package>
`;

const hostileNav = xhtml(
  'Contents',
  `<nav epub:type="toc" id="toc">
<ol>
<li><a href="hostile.xhtml">Hostile &lt;b onmouseover="window.parent.__pwned='toc'"&gt;Chapter&lt;/b&gt;</a></li>
</ol>
</nav>`,
);

const hostile = zipSync({
  mimetype: [strToU8('application/epub+zip'), stored],
  'META-INF/container.xml': [strToU8(containerXml), deflated],
  'OEBPS/content.opf': [strToU8(hostileOpf), deflated],
  'OEBPS/nav.xhtml': [strToU8(hostileNav), deflated],
  'OEBPS/hostile.xhtml': [strToU8(hostileXhtml), deflated],
});
writeFileSync(resolve(fixturesDir, 'synthetic-hostile.epub'), hostile);
console.log(`Wrote synthetic-hostile.epub (${hostile.length} bytes)`);
