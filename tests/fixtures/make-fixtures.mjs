// Writes the small sample patterns the tests use (made-up text, safe to commit).
// Run again after changing them:  node tests/fixtures/make-fixtures.mjs
// They copy the size-list styles found in real patterns: "XS (S) M", "48(52)56",
// "58[64:74:84]", "Sizes … ONLY" sections, plus a scanned-style PDF with no text.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// Characters outside plain ASCII, as bytes in the PDF's WinAnsi encoding.
const WIN_ANSI = { '½': 0xbd, '¼': 0xbc, '¾': 0xbe, '–': 0x96, '—': 0x97, '”': 0x94, '“': 0x93, '’': 0x92 };

function pdfString(text) {
  let out = '';
  for (const ch of text) {
    const code = WIN_ANSI[ch] ?? ch.charCodeAt(0);
    if (code > 0xff) throw new Error(`No WinAnsi byte for ${ch}`);
    if (ch === '(' || ch === ')' || ch === '\\') out += '\\' + ch;
    else if (code < 0x20 || code > 0x7e) out += '\\' + code.toString(8).padStart(3, '0');
    else out += ch;
  }
  return `(${out})`;
}

// pages: arrays of lines (strings), or { draw: '<raw PDF drawing ops>' } for a page with no text.
// producer: the Producer in the PDF's info (OCRmyPDF sets one). attachments: { name: text }, embedded
// files like the PC OCR tool's stitch-keeper-ocr.json (plain ASCII text).
function makePdf(pages, { producer = null, attachments = {} } = {}) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const kids = pages.map((page) => {
    let ops;
    if (Array.isArray(page)) {
      ops = 'BT /F1 11 Tf 14 TL 56 780 Td\n' + page.map((line) => `${pdfString(line)} Tj T*`).join('\n') + '\nET';
    } else {
      ops = page.draw;
    }
    const content = add(`<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`);
  });
  const files = Object.entries(attachments).map(([name, text]) => {
    const data = add(`<< /Type /EmbeddedFile /Subtype /application#2Fjson /Length ${Buffer.byteLength(text, 'latin1')} >>\nstream\n${text}\nendstream`);
    return [name, add(`<< /Type /Filespec /F ${pdfString(name)} /UF ${pdfString(name)} /EF << /F ${data} 0 R >> >>`)];
  });
  const names = files.length ? ` /Names << /EmbeddedFiles << /Names [${files.map(([n, f]) => `${pdfString(n)} ${f} 0 R`).join(' ')}] >> >>` : '';
  const info = producer ? add(`<< /Producer ${pdfString(producer)} >>`) : null;
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R${names} >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${info ? ` /Info ${info} 0 R` : ''} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const filler = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `Round ${from + i}: knit all stitches.`);

const fixtures = {
  // Alternating style, like most sweater patterns. 5 sizes.
  'sweater.pdf': [
    [
      'FIXTURE SWEATER (made-up test pattern)',
      '',
      'Sizes XS (S) M (L) XL',
      'Finished Bust 36½ (40) 44 (48¾) 52”',
      'Gauge 18 sts and 28 rows = 4” [10 cm] in stockinette.',
      'Needle Size 5 mm (US Size 8) 16” circular needle.',
      '',
      'Cast on 80 (88) 96 (104) 112 sts.',
      'Repeat Rounds 1-4, 12 (14) 15 (16) 17 more times.',
      ...filler(1, 30),
    ],
    [
      'Sizes XS (S) M ONLY:',
      'Work 3 (4) 5 rounds even.',
      '',
      'Sizes – (–) – (L) XL ONLY:',
      'K – (–) – (6) 8, then continue.',
      '',
      'Work decrease round every 6 (5) 4 (4) 3 rounds 8 (9) 10 (11) 12 times.',
      'Work until sleeve measures 11¾ (12) 12¼ (12½) 13” from underarm.',
      'Work 34 rounds.',
      ...filler(31, 60),
    ],
    ['Notes', ...filler(61, 80)],
  ],
  // No spaces and decimal commas, like many European sock patterns. 3 sizes.
  'socks.pdf': [
    [
      'FIXTURE SOCKS (made-up test pattern)',
      'Sizes 1(2)3',
      'For a foot circumference of about 20(22)24cm / 8(8,6)9,4inches.',
      'Gauge 28 st x 40 rows for 10x10cm (4x4in) square.',
      'Cast on 48(52)56 st using the german twisted cast-on.',
      'Setup row: k24(26)28 st in pattern.',
    ],
  ],
  // Square brackets with colons, sizes only in a table, and sections for some sizes. 5 sizes.
  'brackets.pdf': [
    [
      'FIXTURE CREW NECK (made-up test pattern)',
      'measurements',
      'XS   S   M   L   XL',
      '71   81   91   101   111',
      'tension 13 stitches and 20 rows to a 10cm square.',
      'step 1: cast on 58[64:74:84:94] stitches.',
      'step 2: work even. (66[72:78:86:92] stitches).',
      'step 3: work until back measures 41[42:42:42.5:43]cm.',
      'sizes XS,S,M: cast off 24[27:30] stitches.',
      'sizes L,XL: k1, skp, knit to end.',
    ],
  ],
  // A scanned pattern that the PC tool has read: OCRmyPDF's text, its Producer, and the tool's reading
  // attached (stitch-keeper-ocr.json), with one unsure place on line 3 ("15 {16)"). 5 sizes.
  'ocrd.pdf': {
    producer: 'ocrmypdf 16.4.2 / Tesseract OCR-hOCR 5.4.0',
    pages: [[
      'FIXTURE SCANNED HAT (made-up test pattern)',
      'Sizes XS (S, M, L, XL)',
      'Cast on 12 (14) 15 {16) 17 sts.',
      'Work 40 (42) 44 (46) 48 rows.',
      'Knit 88 (88) 92 (96) 104 sts.',
      ...filler(1, 20),
    ]],
    attachments: { 'stitch-keeper-ocr.json': JSON.stringify({
      version: 1, tool: 'ocr_pattern.py', engine: 'tesseract 5.4.0 (OCRmyPDF 16.4.2)', created: '2026-12-01T12:00:00Z', avg_conf: 91.5,
      pages: [{
        page: 1, source: 'ocr', words: 3, avg_conf: 91.5, picture_words: [],
        // line 3's text sits about 81 to 92 points from the top of the 842-point page
        unsure: [{ x: 0.2, y: 0.0962, w: 0.15, h: 0.0143, text: '15 {16)', conf: 60, reason: "low confidence; '{' or '}' next to digits" }],
        all_words: [['Cast', 96, 0.0915, 0.0962, 0.05, 0.0143], ['on', 96, 0.15, 0.0962, 0.03, 0.0143], ['12', 96, 0.19, 0.0962, 0.03, 0.0143]],
      }],
    }) },
  },
  // OCRmyPDF's output without the tool's reading: only its Producer says it came from a scan. 3 sizes.
  'ocrd-plain.pdf': {
    producer: 'ocrmypdf 16.4.2 / Tesseract OCR-hOCR 5.4.0',
    pages: [[
      'FIXTURE SCANNED SCARF (made-up test pattern)',
      'Cast on 30 (40) 50 sts.',
      'Knit 10 (12) 14 rows.',
      'Purl 2 (3) 4 rows.',
      ...filler(1, 20),
    ]],
  },
  // The PC tool run on a PDF that already had text: its reading says no page was read. Not a scan. 5 sizes.
  'ocrd-text.pdf': {
    producer: 'pikepdf 10.13.0',
    pages: [[
      'FIXTURE TEXT PULLOVER (made-up test pattern)',
      'Sizes XS (S) M (L) XL',
      'Cast on 80 (88) 96 (104) 112 sts.',
      'Work 10 (12) 14 (16) 18 rows.',
      'Knit 20 (22) 24 (26) 28 sts.',
      ...filler(1, 20),
    ]],
    attachments: { 'stitch-keeper-ocr.json': JSON.stringify({
      version: 1, tool: 'ocr_pattern.py', engine: 'tesseract 5.4.0 / ocrmypdf 16.13.0', created: '2026-12-03T15:52:32Z', avg_conf: null,
      pages: [{ page: 1, source: 'text', words: 0, avg_conf: null, picture_words: [], unsure: [], all_words: [] }],
    }) },
  },
  // OCRmyPDF's output with guesses to ask about: "%" may be ½, ¼, or ¾, and "1l2" may be 112 or 1/2. 5 sizes.
  'ocrd-guess.pdf': {
    producer: 'ocrmypdf 16.4.2 / Tesseract OCR-hOCR 5.4.0',
    pages: [[
      'FIXTURE SCANNED COWL (made-up test pattern)',
      'Chest 34% (36%) 39 (41) 43 in.',
      'Knit 10 (12) 14 (16) 18 sts.',
      'Work 1l2 rows.',
      ...filler(1, 20),
    ]],
  },
  // A two-page scan, pictures only: for a read that's cut off and carries on.
  'scanned-two.pdf': [
    { draw: '0.8 g 56 600 500 180 re f 0.2 g 80 640 300 20 re f' },
    { draw: '0.8 g 56 600 500 180 re f 0.2 g 80 680 420 20 re f' },
  ],
  // A scanned pattern: pictures only, no text to read.
  'scanned.pdf': [
    { draw: '0.8 g 56 600 500 180 re f 0.2 g 80 640 300 20 re f 80 680 420 20 re f' },
  ],
};

for (const [name, spec] of Object.entries(fixtures)) {
  writeFileSync(join(here, name), Array.isArray(spec) ? makePdf(spec) : makePdf(spec.pages, spec));
  console.log('wrote', name);
}
