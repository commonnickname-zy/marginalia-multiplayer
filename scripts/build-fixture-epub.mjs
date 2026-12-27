// Builds the synthetic test EPUB deterministically. All text is original and committed for testing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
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
    <dc:creator>Marginalia Multiplayer Test Fixtures</dc:creator>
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

// Full-page illustrations on their own spine items, styled the way commercial EPUBs do it
// (`max-height: 98%`, which depends on a frame height that is itself sized to the image).
const solidPng = (width, height, [r, g, b]) => {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill([r, g, b]).flat())]);
  const raw = Buffer.concat(Array(height).fill(row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const illustrationIds = ['pic1', 'pic2', 'pic3'];
const illustratedSpine = ['text1', 'pic1', 'pic2', 'pic3', 'text2'];
const illustratedCss = `${styleCss}img { max-width: 100%; }
img.insert { max-height: 98%; width: auto !important; clear: both; }
`;
const illustratedOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:2c6f8d14-93a1-4e07-b5d2-71a0c4e8f913</dc:identifier>
    <dc:title>The Lantern Index (Illustrated)</dc:title>
    <dc:creator>Marginalia Multiplayer Test Fixtures</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2020-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="css" href="style.css" media-type="text/css" />
${illustratedSpine.map((id) => `    <item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml" />`).join('\n')}
${illustrationIds.map((id) => `    <item id="${id}-img" href="${id}.png" media-type="image/png" />`).join('\n')}
  </manifest>
  <spine>
${illustratedSpine.map((id) => `    <itemref idref="${id}" />`).join('\n')}
  </spine>
</package>
`;
const illustratedNav = xhtml(
  'Contents',
  `<nav epub:type="toc" id="toc">
<ol>
<li><a href="text1.xhtml">Before the Pictures</a></li>
<li><a href="pic1.xhtml">The Pictures</a></li>
<li><a href="text2.xhtml">After the Pictures</a></li>
</ol>
</nav>`,
);
const textPage = (title, lead) =>
  xhtml(
    title,
    `<h1>${title}</h1>\n${Array.from({ length: 14 }, (_, k) => `<p>${lead} ${k + 1}. ${fillerSentences[k % 12]} ${fillerSentences[(k + 5) % 12]}</p>`).join('\n')}`,
  );
const illustrated = zipSync({
  mimetype: [strToU8('application/epub+zip'), stored],
  'META-INF/container.xml': [strToU8(containerXml), deflated],
  'OEBPS/content.opf': [strToU8(illustratedOpf), deflated],
  'OEBPS/nav.xhtml': [strToU8(illustratedNav), deflated],
  'OEBPS/style.css': [strToU8(illustratedCss), deflated],
  'OEBPS/text1.xhtml': [strToU8(textPage('Before the Pictures', 'Opening line')), deflated],
  'OEBPS/text2.xhtml': [strToU8(textPage('After the Pictures', 'Closing line')), deflated],
  ...Object.fromEntries(
    illustrationIds.flatMap((id, i) => [
      [
        `OEBPS/${id}.xhtml`,
        [
          strToU8(
            xhtml(
              `Picture ${i + 1}`,
              `<section><img class="insert" alt="Picture ${i + 1}" src="${id}.png" /></section>`,
            ),
          ),
          deflated,
        ],
      ],
      [
        `OEBPS/${id}.png`,
        [
          solidPng(
            800,
            1200,
            [
              [200, 90, 60],
              [60, 120, 200],
              [70, 160, 90],
            ][i],
          ),
          stored,
        ],
      ],
    ]),
  ),
});
writeFileSync(resolve(fixturesDir, 'synthetic-illustrated.epub'), illustrated);
console.log(`Wrote synthetic-illustrated.epub (${illustrated.length} bytes)`);

// A book that declares a cover, for the shared shelf thumbnails.
const coveredOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:7b0d3a52-5c1e-4f8a-9d64-2e9f1a6c4b17</dc:identifier>
    <dc:title>The Lantern Index (Covered)</dc:title>
    <dc:creator>Marginalia Multiplayer Test Fixtures</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2020-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="cover" href="cover.png" media-type="image/png" properties="cover-image" />
    <item id="text1" href="text1.xhtml" media-type="application/xhtml+xml" />
  </manifest>
  <spine>
    <itemref idref="text1" />
  </spine>
</package>
`;
const covered = zipSync({
  mimetype: [strToU8('application/epub+zip'), stored],
  'META-INF/container.xml': [strToU8(containerXml), deflated],
  'OEBPS/content.opf': [strToU8(coveredOpf), deflated],
  'OEBPS/nav.xhtml': [
    strToU8(
      xhtml(
        'Contents',
        '<nav epub:type="toc" id="toc"><ol><li><a href="text1.xhtml">Only Chapter</a></li></ol></nav>',
      ),
    ),
    deflated,
  ],
  'OEBPS/text1.xhtml': [strToU8(textPage('Only Chapter', 'Covered line')), deflated],
  'OEBPS/cover.png': [solidPng(600, 900, [190, 60, 90]), stored],
});
writeFileSync(resolve(fixturesDir, 'synthetic-covered.epub'), covered);
console.log(`Wrote synthetic-covered.epub (${covered.length} bytes)`);

// Shapes found in commercial EPUBs that the plain fixtures lack: a chapter split over files the
// table of contents does not name, two chapters in one file, a rule straight after a paragraph, soft hyphens and zero-width
// spaces in the text, pages that hold only a picture, and a navigation block hidden with `hidden`.
const splitSpine = ['part1', 'part1_1', 'plate1', 'plate2', 'plate3', 'part2'];
const splitPlates = splitSpine.filter((id) => id.startsWith('plate'));
const splitFiller = (lead) =>
  Array.from(
    { length: 14 },
    (_, k) =>
      `<p>${lead} ${k + 1}. ${fillerSentences[k % 12]} ${fillerSentences[(k + 5) % 12]}</p>`,
  ).join('\n');
const splitOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:8e0b7a52-41d6-4c1f-9f3e-6a2d95c7b041</dc:identifier>
    <dc:title>The Lan\u00adtern In\u00addex (Split)</dc:title>
    <dc:creator>Marginalia Multiplayer Test Fixtures</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">2020-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="css" href="style.css" media-type="text/css" />
${splitSpine.map((id) => `    <item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml" />`).join('\n')}
${splitPlates.map((id) => `    <item id="${id}-img" href="${id}.png" media-type="image/png" />`).join('\n')}
  </manifest>
  <spine>
${splitSpine.map((id) => `    <itemref idref="${id}" />`).join('\n')}
  </spine>
</package>
`;
const splitPages = {
  nav: xhtml(
    'Contents',
    `<nav epub:type="toc" id="toc">
<ol>
<li><a href="part1.xhtml">Part One</a></li>
<li><a href="plate1.xhtml">Plates</a></li>
<li><a href="part2.xhtml">Part Two</a></li>
<li><a href="part2.xhtml#coda">Coda</a></li>
</ol>
</nav>`,
  ),
  part1: xhtml(
    'Part One',
    `<section id="part1"><div class="main">
<h1>Part One</h1>
<p>The lan\u00adtern\u200b keeper wrote one line and drew a rule beneath it.</p>
<hr />
${splitFiller('Opening line')}
</div></section>`,
  ),
  part1_1: xhtml('Part One', splitFiller('Continued line')),
  part2: xhtml(
    'Part Two',
    `<h1>Part Two</h1>
${splitFiller('Closing line')}
<h1 id="coda">Coda</h1>
${splitFiller('Last line')}
<nav hidden="hidden"><p>Landmark zeppelin</p></nav>`,
  ),
  ...Object.fromEntries(
    splitPlates.map((id) => [
      id,
      xhtml('Plate', `<section><img class="insert" alt="${id}" src="${id}.png" /></section>`),
    ]),
  ),
};
const split = zipSync({
  mimetype: [strToU8('application/epub+zip'), stored],
  'META-INF/container.xml': [strToU8(containerXml), deflated],
  'OEBPS/content.opf': [strToU8(splitOpf), deflated],
  'OEBPS/style.css': [strToU8(illustratedCss), deflated],
  ...Object.fromEntries(
    Object.entries(splitPages).map(([id, page]) => [
      `OEBPS/${id}.xhtml`,
      [strToU8(page), deflated],
    ]),
  ),
  ...Object.fromEntries(
    splitPlates.map((id, i) => [
      `OEBPS/${id}.png`,
      [solidPng(400, 600, [60 + i * 60, 110, 180 - i * 50]), stored],
    ]),
  ),
});
writeFileSync(resolve(fixturesDir, 'synthetic-split.epub'), split);
console.log(`Wrote synthetic-split.epub (${split.length} bytes)`);
