// Unit tests for ocr.js: what the scan reader may have misread, and the saved reading's shape.
// The same cases as tools/test_ocr_pattern.py, since both must flag the same things.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const O = require('../../ocr.js');
const PAGE_W = 2550, PAGE_H = 3300;

// One made-up word, laid out left to right on its line.
const word = (text, conf = 96, line = 1, par = 1, left = 0, top = 100 * line) =>
  ({ text, conf, line: [1, par, line], left, top, width: 30 * text.length, height: 40 });

// The words of a made-up line, spaced out like real ones.
function lineWords(text, { line = 1, par = 1, confs = {} } = {}) {
  let x = 200;
  return text.split(/\s+/).map((t) => {
    const w = word(t, confs[t] ?? 96, line, par, x, 100 * line + 200);
    x += w.width + 20;
    return w;
  });
}

// n plain words, so a page isn't "very little text".
const filler = (n, startLine = 50) =>
  Array.from({ length: n }, (_, i) => word(`knit${i}`, 96, startLine + Math.floor(i / 10), 9, 200 + (i % 10) * 200));

const reasons = (text, conf = 96, next = '') => O.ocrWordReasons(word(text, conf), next);
const has = (list, part) => list.some((r) => r.includes(part));

test('ocr.js has no regex lookbehind (it breaks older iPads)', () => {
  assert.ok(!/\(\?<[=!]/.test(readFileSync(new URL('../../ocr.js', import.meta.url), 'utf8')));
});

test('words: low-confidence numbers are flagged, other words are not', () => {
  assert.ok(reasons('15', 60).includes('low confidence'));
  assert.ok(reasons('(16)', 74).includes('low confidence'));
  assert.ok(reasons('½', 50).includes('low confidence'));
  assert.deepEqual(reasons('knit', 40), []);
  assert.deepEqual(reasons('(16)', 75), []);
  assert.deepEqual(reasons('104', 99), []);
});

test('words: curly brackets, bars, %, Y2, typed fractions, and letters among digits', () => {
  assert.ok(has(reasons('{16)'), "'{'"));
  assert.ok(has(reasons('(16}'), "'{'"));
  assert.ok(has(reasons('|16)'), "'|'"));
  assert.ok(has(reasons('42%'), "'%'"));
  assert.ok(has(reasons('42%', 96, '(44)'), "'%'"));
  assert.ok(has(reasons('42%', 96, 'in'), "'%'"));
  assert.deepEqual(reasons('100%', 96, 'wool'), []);
  assert.deepEqual(reasons('80%', 96, 'Merino,'), []);
  assert.ok(has(reasons('42Y2'), "'Y2'"));
  assert.ok(has(reasons('Y2'), "'Y2'"));
  assert.deepEqual(reasons('Y2K'), []);
  assert.ok(has(reasons('1/2'), 'fraction'));
  assert.ok(has(reasons('(3/4)'), 'fraction'));
  assert.deepEqual(reasons('11/24'), []);
  assert.ok(has(reasons('1l2'), "'l'"));
  assert.ok(has(reasons('4I6'), "'l'"));
  assert.ok(has(reasons('1O4'), "'O'"));
  assert.ok(has(reasons('8O'), "'O'"));
});

test('words: web links and ordinary knitting words are never flagged', () => {
  assert.deepEqual(reasons('https://youtu.be/aB1O2cd', 40), []);
  assert.deepEqual(reasons('www.example.com/p1O', 40), []);
  for (const t of ['K2tog', 'M1L', 'ssk', 'k1,', 'p2', 'Row', 'sl1', '(RS)', '1x1', 'OK']) assert.deepEqual(reasons(t), [], t);
});

test('size lists: alternating and bracket styles, with the whole first number', () => {
  const lens = (t) => O.ocrFindSizeLists(t).map((l) => l[2]);
  assert.deepEqual(lens('Cast on 88 (88) 92 (96) 104 sts.'), [5]);
  assert.deepEqual(lens('CO 64 (72, 80, 88) sts'), [4]);
  assert.deepEqual(lens('CO 58[64:74:84:94] sts'), [5]);
  for (const [t, want] of [['Cast on 48 (54, 60, 66) sts', '48 (54, 60, 66)'], ['k 12(14, 16, 18) sts', '12(14, 16, 18)'],
    ['Length 5.5 (6, 6.5, 7) in', '5.5 (6, 6.5, 7)'], ['48 (54, 60, 66) at the start', '48 (54, 60, 66)']]) {
    const [[a, b, n]] = O.ocrFindSizeLists(t);
    assert.equal(t.slice(a, b), want);
    assert.equal(n, 4);
  }
  assert.deepEqual(lens('Cast on 12 (14) 15 {16) 17 sts'), [5]); // sees through a misread bracket
  assert.deepEqual(O.ocrFindSizeLists('Knit 2 rows, then k1, p1 for 4 rows.'), []);
});

test('size lists: softening keeps the length; the size count is the most common length', () => {
  const s = '12 (14) 15 {16} 1l2 1O';
  assert.equal(O.ocrSoftenMisreads(s), '12 (14) 15 (16) 112 10');
  assert.equal(O.ocrSoftenMisreads(s).length, s.length);
  assert.equal(O.ocrSoftenMisreads('O1O 1OO OK'), '010 1OO OK');
  assert.equal(O.ocrSizeCount([5, 5, 5, 4]), 5);
  assert.equal(O.ocrSizeCount([4, 4, 4, 5, 5, 5]), 5);
  assert.equal(O.ocrSizeCount([5, 5]), null);
  assert.equal(O.ocrSizeCount([]), null);
});

test('unsure areas: a page with little text is flagged whole', () => {
  const areas = O.ocrUnsureAreas(PAGE_W, PAGE_H, filler(5));
  assert.equal(areas.length, 1);
  assert.deepEqual([areas[0].x, areas[0].y, areas[0].w, areas[0].h], [0, 0, 1, 1]);
  assert.match(areas[0].reason, /very little text/);
  assert.deepEqual(O.ocrUnsureAreas(0, 0, filler(30)), []);
});

test('unsure areas: flagged words on one line merge into one area, in page fractions', () => {
  const words = lineWords('Cast on 12 (14) 15 {16) 17 sts', { confs: { 15: 61 } }).concat(filler(30));
  const areas = O.ocrUnsureAreas(PAGE_W, PAGE_H, words, 5);
  assert.equal(areas.length, 1);
  const [a] = areas, first = words[4], last = words[5];
  assert.equal(a.text, '15 {16)');
  assert.equal(a.conf, 61);
  assert.match(a.reason, /low confidence/);
  assert.match(a.reason, /'\{'/);
  assert.equal(a.x, Math.round(first.left / PAGE_W * 1e4) / 1e4);
  assert.equal(a.y, Math.round(first.top / PAGE_H * 1e4) / 1e4);
  assert.equal(a.w, Math.round((last.left + last.width - first.left) / PAGE_W * 1e4) / 1e4);
  assert.equal(a.h, Math.round(40 / PAGE_H * 1e4) / 1e4);
});

test('unsure areas: separate lines stay apart; size lists of the wrong length are flagged', () => {
  const two = lineWords('Cast on 42% sts', { line: 1 }).concat(lineWords('work 1O4 rows', { line: 2 }), filler(30));
  assert.deepEqual(O.ocrUnsureAreas(PAGE_W, PAGE_H, two).map((a) => a.text), ['42%', '1O4']);

  const short = O.ocrUnsureAreas(PAGE_W, PAGE_H, lineWords('Cast on 88 (88) 92 (96) sts').concat(filler(30)), 5);
  assert.equal(short.length, 1);
  assert.equal(short[0].text, '88 (88) 92 (96)');
  assert.match(short[0].reason, /4 entries, but the pattern has 5 sizes/);

  assert.deepEqual(O.ocrUnsureAreas(PAGE_W, PAGE_H, lineWords('Cast on 88 (88) 92 (96) 104 sts').concat(filler(30)), 5), []);
  const wrapped = lineWords('Cast on 88 (88) 92', { line: 1 }).concat(lineWords('(96) 104 sts.', { line: 2 }), filler(30));
  assert.deepEqual(O.ocrUnsureAreas(PAGE_W, PAGE_H, wrapped, 5), [], 'a list that wraps onto the next line is read as one');
  assert.deepEqual(O.ocrUnsureAreas(PAGE_W, PAGE_H, lineWords('K2tog, M1L, ssk to end.').concat(filler(30))), []);
});

test('unsure areas: places stay inside the page', () => {
  const [a] = O.ocrUnsureAreas(PAGE_W, PAGE_H, [word('{16)', 96, 1, 1, PAGE_W - 10, PAGE_H - 5)].concat(filler(30)));
  for (const k of ['x', 'y', 'w', 'h']) assert.ok(a[k] >= 0 && a[k] <= 1, k);
});

test('the reading: the same shape as the PC tool, with every word and its confidence', () => {
  const p1 = lineWords('Cast on 88 (88) 92 (96) 104 sts.', { line: 1 })
    .concat(lineWords('Sizes 1 (2) 3 (4) 5', { line: 2 }), lineWords('Work 40 (42) 44 (46) 48 rows.', { line: 3, par: 2 }),
      lineWords('Knit 12 (14) 15 {16) 17', { line: 4, par: 3 }), filler(30));
  const { sizes, entries, lists } = O.ocrAnalyzePages([{ width: PAGE_W, height: PAGE_H, words: p1 }, { width: PAGE_W, height: PAGE_H, words: filler(3) }]);
  assert.equal(sizes, 5);
  assert.equal(lists.length, 4);
  const data = O.ocrBuildJson(entries, 'tesseract.js 7.0.0', 'stitch-keeper', '2026-12-01T12:00:00Z');
  assert.deepEqual(Object.keys(data), ['version', 'tool', 'engine', 'created', 'avg_conf', 'pages']);
  assert.equal(data.version, 1);
  assert.deepEqual(data.pages.map((p) => p.page), [1, 2]);
  assert.equal(data.pages[0].words, p1.length);
  assert.deepEqual(data.pages[0].unsure.map((a) => a.text), ['{16)']);
  assert.match(data.pages[1].unsure[0].reason, /very little text/);
  for (const a of data.pages[0].unsure) assert.deepEqual(Object.keys(a).sort(), ['conf', 'h', 'reason', 'text', 'w', 'x', 'y']);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), data);
  assert.match(O.ocrBuildJson([], 'x').created, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);

  const p = lineWords('Cast on 88 (88) 92', { confs: { 88: 50, 92: 70.4 } }).concat(filler(30));
  const [e] = O.ocrAnalyzePages([{ width: PAGE_W, height: PAGE_H, words: p }]).entries;
  assert.equal(e.all_words.length, p.length);
  const [text, conf, x, y] = e.all_words[2];
  assert.deepEqual([text, conf], ['88', 50]);
  assert.equal(x, Math.round(p[2].left / PAGE_W * 1e4) / 1e4);
  assert.equal(y, Math.round(p[2].top / PAGE_H * 1e4) / 1e4);
  assert.equal(e.all_words[4][1], 70, 'confidences are whole numbers');
  const avg = Math.round(p.reduce((s, w) => s + w.conf, 0) / p.length * 10) / 10;
  assert.equal(e.avg_conf, avg);
});

test('the reading: pages that kept their own text, and unknown confidences', () => {
  const { entries } = O.ocrAnalyzePages([null, { width: PAGE_W, height: PAGE_H, words: filler(30) }]);
  assert.deepEqual(entries[0], { page: 1, source: 'text', words: 0, avg_conf: null, unsure: [], all_words: [] });
  assert.equal(entries[1].source, 'ocr');
  assert.equal(O.ocrBuildJson([entries[0]], 'x').avg_conf, null);
  assert.equal(O.ocrAverageConf([{ conf: 90 }, { conf: -1 }, { conf: 80 }]), 85);
  assert.equal(O.ocrAverageConf([{ conf: -1 }]), null);
});

test('words from Tesseract.js: lines and paragraphs are kept, empty words dropped', () => {
  const w = (text, confidence, x0) => ({ text, confidence, bbox: { x0, y0: 10, x1: x0 + 50, y1: 40 } });
  const data = { blocks: [{ paragraphs: [
    { lines: [{ words: [w('Cast', 95.5, 0), w('{16)', 62, 60)] }, { words: [w('Knit', 90, 0), w(' ', 90, 60)] }] },
    { lines: [{ words: [w('p2', -1, 0)] }] },
  ] }] };
  const words = O.wordsFromTesseract(data);
  assert.deepEqual(words.map((x) => x.text), ['Cast', '{16)', 'Knit', 'p2']);
  assert.deepEqual(words[1], { text: '{16)', conf: 62, line: [0, 0, 0], left: 60, top: 10, width: 50, height: 30 });
  assert.deepEqual(words[2].line, [0, 0, 1]);
  assert.deepEqual(words[3].line, [0, 1, 0]);
  assert.equal(words[3].conf, -1);
  assert.deepEqual(O.wordsFromTesseract(null), []);
  assert.deepEqual(O.wordsFromTesseract({}), []);
});

test('a read page as text: words joined by spaces, each character traced back to its word', () => {
  const rows = [['Cast', 96, 0.1, 0.2, 0.08, 0.02], ['on', 96, 0.2, 0.2, 0.04, 0.02], ['12', 90, 0.26, 0.2, 0.04, 0.02],
    ['bad', 90, 1.5, 0.2, 0.1, 0.02], ['', 90, 0.1, 0.1, 0.1, 0.1], 'junk', ['(14)', 70, 0.32, 0.2, 0.08, 0.02]];
  const t = O.ocrPageText(rows);
  assert.equal(t.str, 'Cast on 12 (14)');
  assert.equal(t.ocr, true);
  assert.equal(t.items.length, 4, 'rows with no text or a place off the page are left out');
  assert.equal(t.map.length, t.str.length);
  assert.deepEqual(t.map[8], [2, 0]);
  assert.equal(t.map[4], null);
  assert.deepEqual(O.ocrPageText(null), { str: '', map: [], items: [], ocr: true });

  const b = O.ocrCharBox(t.items[3], 1, 3); // "14" of "(14)"
  assert.ok(Math.abs(b.x - 0.34) < 1e-9 && Math.abs(b.w - 0.04) < 1e-9 && b.y === 0.2 && b.h === 0.02);
});

test('a reading from a file is checked: known fields only, right types, places on the page', () => {
  const good = O.ocrBuildJson(O.ocrAnalyzePages([{ width: PAGE_W, height: PAGE_H, words: lineWords('Knit 12 (14) 15 {16) 17').concat(filler(30)) }]).entries, 'tesseract.js 7.0.0');
  assert.deepEqual(O.ocrCleanReading(good), good, 'a reading the app made comes through unchanged');
  assert.deepEqual(O.ocrCleanReading(JSON.parse(JSON.stringify(good))), good);

  for (const bad of [null, 'x', [], {}, { version: 2, pages: [] }, { version: 1, pages: 'x' }, { version: 1, pages: [] },
    { version: 1, pages: Array(2001).fill(null) }]) assert.equal(O.ocrCleanReading(bad), null, JSON.stringify(bad)?.slice(0, 40));

  const crafted = O.ocrCleanReading({
    version: 1, tool: 7, engine: 'e'.repeat(500), created: {}, avg_conf: 900, extra: 'x', pages: [
      { source: 'ocr', page: 99, words: 1e9, avg_conf: -5, all_words: [['ok', 'high', -3, 2, NaN, 0.5], [5, 90, 0, 0, 0, 0], 'junk', ['', 9, 0, 0, 0, 0], ['x'.repeat(999), 101, 0.5, 0.5, 0.1, 0.1]],
        unsure: [{ x: 7, y: -1, w: 'w', h: 0.1, text: 5, conf: 50.4, reason: 'r'.repeat(999), evil: '<img>' }, null] },
      { source: 'pdf' }, 'nonsense',
    ],
  });
  assert.equal(crafted.tool, '');
  assert.equal(crafted.engine.length, 100);
  assert.equal(crafted.created, '');
  assert.equal(crafted.avg_conf, null);
  assert.deepEqual(crafted.pages[0].all_words, [['ok', -1, 0, 1, 0, 0.5], ['x'.repeat(60), -1, 0.5, 0.5, 0.1, 0.1]]);
  assert.equal(crafted.pages[0].words, 2, 'the word count is counted again');
  assert.equal(crafted.pages[0].page, 1);
  assert.equal(crafted.pages[0].avg_conf, null);
  assert.deepEqual(crafted.pages[0].unsure, [{ x: 1, y: 0, w: 0, h: 0.1, text: '', conf: 50, reason: 'r'.repeat(300) }]);
  assert.deepEqual(crafted.pages.slice(1).map((p) => [p.page, p.source, p.all_words.length]), [[2, 'text', 0], [3, 'text', 0]]);
});

// A made-up photo: a block of short, unsure "words" like the reader makes of a picture, at the
// right of the page, beside lines of text (as on the sock pattern's pages).
function photo({ left = 1700, top = 300, rows = 6, cols = 5 } = {}) {
  const junk = ['AA', 'Te', '|', 'RN', '~', 'ee', '7', 'Ba', 'ARAN', '=', 'pe', '4'];
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      out.push({ text: junk[k % junk.length], conf: k % 7 === 3 ? 70 : (k * 13) % 45, line: [5, 1, r], left: left + c * 110, top: top + r * 55, width: 60, height: 40 });
    }
  }
  return out;
}
// A line of text starting at x, with even word spacing (a real line's gaps are under a word's height).
function textLine(text, top, { left = 200, line = 1, confs = {} } = {}) {
  let x = left;
  return text.split(' ').map((t) => {
    const w = { text: t, conf: confs[t] ?? 95, line: [1, 1, line], left: x, top, width: 25 * t.length, height: 40 };
    x += w.width + 18;
    return w;
  });
}

test('photos: their noise words are found, real text beside them is not', () => {
  const pic = photo();
  const text = [
    ...textLine('There are 70 (78, 86, 94) sts on the needles.', 300, { confs: { 70: 40 } }),
    ...textLine('Knit 2 rounds.', 355, { line: 2 }),
    ...textLine('The heel flap is finished', 410, { line: 3, confs: { heel: 30 } }),
  ];
  const words = [...text, ...pic];
  const found = new Set(O.ocrPictureWords(words, PAGE_W));
  const lost = text.filter((_, i) => found.has(i)).map((w) => w.text);
  assert.deepEqual(lost, [], 'no real word is taken for a picture, even unsure ones ("70", "heel")');
  const missed = pic.filter((_, i) => !found.has(text.length + i));
  assert.ok(missed.length <= 3, `nearly all the photo's words are found (${missed.length} missed: ${missed.map((w) => `${w.text}:${w.conf}`).join(' ')})`);
  assert.ok(missed.every((w) => w.conf >= 50), 'and any it misses are ones the reader was fairly sure of');

  // A photo's word right beside a line isn't text just because a sure "A" in the photo is next to it
  const lone = { text: 'A', conf: 95, line: [5, 1, 9], left: 1700, top: 300 + 2 * 55, width: 30, height: 40 };
  const withLone = [...pic, lone];
  const found2 = new Set(O.ocrPictureWords(withLone, PAGE_W));
  assert.ok(pic.filter((_, i) => found2.has(i)).length >= pic.length - 3, 'a single sure letter in a photo does not bring its neighbours back');

  assert.deepEqual(O.ocrPictureWords(textLine('Knit 2 rounds.', 300), PAGE_W), [], 'a page of plain text has no picture');
  assert.deepEqual(O.ocrPictureWords([], PAGE_W), []);
});

test('photos: left out of size lists, flags, and averages, but every word is still saved', () => {
  const pic = photo({ top: 1000, rows: 8, cols: 8 });
  const text = [
    ...textLine('Cast on 12 (14) 16 (18) 20 sts.', 300),
    ...textLine('Knit 40 (42) 44 (46) 48 rows.', 355, { line: 2 }),
    ...textLine('Purl 4 (5) 6 (7) 8 sts.', 410, { line: 3 }),
    ...filler(30),
  ];
  const { entries, sizes } = O.ocrAnalyzePages([{ width: PAGE_W, height: PAGE_H, words: [...text, ...pic] }]);
  const entry = entries[0];
  assert.equal(sizes, 5);
  assert.equal(entry.all_words.length, text.length + pic.length, 'every word is kept, with its confidence');
  assert.ok(entry.picture_words.length >= pic.length - 3 && entry.picture_words.every((i) => i >= text.length), 'the photo’s words are listed');
  assert.ok(entry.unsure.every((a) => a.y < 1000 / PAGE_H), 'no flags in the photo: ' + JSON.stringify(entry.unsure.map((a) => a.text)));
  assert.ok(entry.avg_conf > 90, `the page's average leaves the photo out (${entry.avg_conf})`);
  const json = O.ocrBuildJson(entries, 'e');
  assert.ok(json.avg_conf > 90, 'so does the whole reading’s');
  const shown = O.ocrPageText(O.ocrTextRows(entry)).str;
  assert.ok(shown.startsWith('Cast on 12 (14) 16') && !/ARAN/.test(shown), 'the text used for highlighting leaves the photo out');

  // Checked when it comes from a file: indices follow the words when bad rows are left out
  const crafted = O.ocrCleanReading({ version: 1, pages: [{ source: 'ocr', all_words: [['a', 9, 0, 0, 0, 0], 'bad', ['b', 9, 0, 0, 0, 0], ['c', 9, 0, 0, 0, 0]], picture_words: [2, 3, 99, -1, 'x'] }] });
  assert.deepEqual(crafted.pages[0].picture_words, [1, 2]);
  assert.deepEqual(O.ocrTextRows(crafted.pages[0]).map((r) => r[0]), ['a']);
  assert.deepEqual(O.ocrTextRows({ all_words: [['a', 9, 0, 0, 0, 0]] }).map((r) => r[0]), ['a'], 'a reading without the list (the PC tool’s) keeps every word');
});

test('flags: only on the page’s text, not on photo leftovers', () => {
  const text = [
    ...textLine('Cast on 12 (14) 16 (18) 20 sts.', 300, { confs: { 16: 40, '(18)': 30 } }),
    ...textLine('an inch/2.5cm.', 355, { line: 2, confs: { 'an': 9, 'inch/2.5cm.': 9 } }).slice(1),
    ...filler(30),
  ];
  const leftovers = [
    { text: '33', conf: 40, line: [7, 1, 1], left: 1800, top: 1500, width: 50, height: 40 }, // alone in white space
    { text: '7', conf: 20, line: [7, 1, 2], left: 600, top: 1700, width: 40, height: 100 }, // far taller than the text
    { text: '4', conf: 30, line: [7, 1, 3], left: 200, top: 1900, width: 15, height: 12 }, // far smaller
  ];
  const inText = O.ocrInText([...text, ...leftovers]);
  assert.deepEqual(inText.slice(text.length), [false, false, false], 'photo leftovers are not text');
  assert.ok(inText.slice(0, text.length).every(Boolean), 'every real word is, even unsure ones and a long misread alone on its line');
  const flagged = O.ocrUnsureAreas(PAGE_W, PAGE_H, [...text, ...leftovers]).map((a) => a.text);
  assert.deepEqual(flagged, ['16 (18)', 'inch/2.5cm.']);
});

test('fixing slips: each rule, and what each change was', () => {
  const fix = (t) => O.ocrFixSlips(t).str;
  assert.equal(fix('Cast on 12 (14) 15 {16) 17 sts.'), 'Cast on 12 (14) 15 (16) 17 sts.');
  assert.equal(fix('15 (16} 17'), '15 (16) 17');
  assert.equal(fix('K2 [sl 1, k1}. Turn work.'), 'K2 [sl 1, k1]. Turn work.', 'a brace pairs with a square bracket (a real sock pattern)');
  assert.equal(fix('rep {k2, p2] 3 times; {12) 14'), 'rep {k2, p2] 3 times; (12) 14', 'only braces next to digits change');
  assert.equal(fix('rep {2 sts] to end'), 'rep [2 sts] to end');
  assert.equal(fix('12 [14) 16 (18] 20'), '12 (14) 16 (18) 20', 'a square bracket paired with a round one');
  assert.equal(fix('k 1l2 sts, 1I4 rows'), 'k 112 sts, 114 rows');
  assert.equal(fix('1O rows, O4 sts'), '10 rows, 04 sts');
  assert.equal(fix('work 2 1/2 inches'), 'work 2 ½ inches');
  assert.equal(fix('42% (44%) 46% (48%) 50%'), '42½ (44½) 46½ (48½) 50½', '% in a size list');
  assert.equal(fix('12Y2 (14Y2) 16Y2 (18Y2) 20'), '12½ (14½) 16½ (18½) 20', 'Y2 in a size list');
  const r = O.ocrFixSlips('ab 2 1/2 (3) {4) 5');
  assert.equal(r.str, 'ab 2 ½ (3) (4) 5');
  assert.deepEqual(r.changes, [{ start: 5, end: 6, from: '1/2', to: '½' }, { start: 11, end: 12, from: '{', to: '(' }]);
  assert.equal(r.keep.length, r.str.length);
  assert.deepEqual([r.keep[5], r.span[5], r.keep[6]], [5, 3, 8], 'the ½ stands for the three characters it replaced');
});

test('fixing slips: ordinary pattern text is left alone', () => {
  for (const t of ['K2tog, M1L, ssk, k1', 'Round 1/2 of the yoke', '100% wool, 50% of the yarn', 'cast on 58[64:74:84:94] sts',
    'Sizes XS (S, M, L, XL)', 'OK, Ombre yarn', 'Row 1: [sl 1, k1] to end', '7 Y2 rows', '42% wool']) {
    const r = O.ocrFixSlips(t);
    assert.equal(r.str, t, t);
    assert.deepEqual(r.changes, []);
  }
});

test('applying edits: a same-length change keeps each character’s place', () => {
  const r = O.ocrApplyEdits('40 (42) 44 (46)', [{ at: 9, len: 1, to: '5' }]);
  assert.equal(r.str, '40 (42) 45 (46)');
  assert.deepEqual(r.keep, [...Array(15).keys()]);
  assert.deepEqual(r.span, Array(15).fill(1));
  const longer = O.ocrApplyEdits('a 1/2 b', [{ at: 2, len: 3, to: '½' }, { at: 3, len: 1, to: 'x' }]);
  assert.equal(longer.str, 'a ½ b', 'an edit overlapping an earlier one is left out');
  assert.deepEqual([longer.keep[2], longer.span[2]], [2, 3]);
});


test('a crafted reading can’t freeze the app', () => {
  // the biggest page a reading may have, full of possible slips and almost-lists
  for (const unit of ['1}', '1{', '1l1', '1O', '1%', '1 1/2', '1 (1', '1 (1) ', '(1, ', '1[1:', '1 1 ']) {
    const words = Array.from({ length: 6000 }, () => [unit.repeat(30), 90, 0.1, 0.1, 0.01, 0.01]);
    const clean = O.ocrCleanReading({ version: 1, pages: [{ source: 'ocr', all_words: words }] });
    assert.equal(clean.pages[0].all_words.length, 5000, 'words on a page are capped');
    assert.ok(clean.pages[0].all_words.every((r) => r[0].length <= 60), 'and so are their lengths');
    const text = O.ocrPageText(clean.pages[0].all_words).str;
    const t0 = Date.now();
    O.ocrFixSlips(text);
    O.ocrFindSizeLists(text);
    assert.ok(Date.now() - t0 < 1500, `"${unit}" pages are handled quickly (${Date.now() - t0} ms)`);
  }
  const many = Array.from({ length: 400 }, () => ({ source: 'ocr', all_words: Array.from({ length: 5000 }, () => ['x'.repeat(60), 90, 0, 0, 0, 0]) }));
  assert.equal(O.ocrCleanReading({ version: 1, pages: many }), null, 'a reading with too much text in all is refused');
  assert.equal(O.ocrCleanReading({ version: 1, pages: Array(501).fill({ source: 'text' }) }), null, 'and so is one with too many pages');
});

test('fixing slips: zeros alone in a list, and what else a fix could be', () => {
  assert.equal(O.ocrFixSlips('Rep to last 2 (O, 2) sts').str, 'Rep to last 2 (0, 2) sts', 'an O alone in a list is 0');
  assert.equal(O.ocrFixSlips('k 4 (6, O) sts; Oh, (Oak)').str, 'k 4 (6, 0) sts; Oh, (Oak)', 'but not an O in a word');
  const pct = O.ocrFixSlips('Chest 34% (36%) 39% (41%) 43 in');
  assert.ok(pct.changes.every((c) => c.to === '½' && c.choices.join() === '½,¼,¾'), '% could be ½, ¼, or ¾, and says so');
  assert.ok(O.ocrFixSlips('12Y2 (14Y2) 16Y2 (18Y2) 20').changes.every((c) => !c.choices), 'Y2 is only ever ½');
  assert.deepEqual(O.ocrFixSlips('k 1l2 sts').changes[0].choices, ['1', '/'], '"1l2" may be 112 or 1/2');
  assert.ok(!O.ocrFixSlips('15 {16) 17').changes[0].choices, 'a brace has nothing else it could be');
});

test('fractions you type', () => {
  const t = O.ocrTypedFractions;
  assert.equal(t('42 1/2 (44 1/2) 46'), '42 ½ (44 ½) 46');
  assert.equal(t('1/2 (3/4, 1, 1 1/4)'), '½ (¾, 1, 1 ¼)');
  assert.equal(t('2-1/2'), '2 ½', 'US style "2-1/2" is two and a half');
  assert.equal(t('2 - 1/2'), '2 ½');
  assert.equal(t('11/2 and 1/25 and 3/8'), '11/2 and 1/25 and 3/8', 'other numbers with slashes are left alone');
  assert.equal(t('40 (42) 45'), '40 (42) 45');
});


test('your checks notice when what was read has changed', () => {
  const str = 'Cast on 12 (14) 15 (16) 17 sts. Work 40 (42) 44 (46) 48 rows.';
  const at = str.indexOf('40 (42)');
  const c = { read: '40 (42) 44 (46) 48', at, before: str.slice(at - 8, at), after: ' rows.', basis: 'tess|2026-12-01', fixed: null };
  assert.equal(O.matchScanCheck(str, c, 'tess|2026-12-01'), at, 'found at its place');
  assert.equal(O.matchScanCheck('Row 1. ' + str, c, 'tess|2026-12-01'), at + 7, 'and when text before it moved');
  assert.equal(O.matchScanCheck(str, c, 'tess|2026-12-05'), -1, 'not against another reading');
  assert.equal(O.matchScanCheck(str.replace('44', '45'), c, 'tess|2026-12-01'), -1, 'not when what was read there changed');
  assert.equal(O.matchScanCheck(str.replace('Work', 'Knit'), c, 'tess|2026-12-01'), -1, 'nor what is around it');
  assert.equal(O.matchScanCheck(str, { read: '40 (42) 44 (46) 48', at: 0 }, ''), at, 'older checks (no context) still found nearby');
  assert.equal(O.matchScanCheck('anything', { read: '7?', at: 0, look: true, basis: 'b' }, 'b'), 0, 'a look-only place counts for its reading');
  assert.equal(O.matchScanCheck('anything', { read: '7?', at: 0, look: true, basis: 'b' }, 'c'), -1, 'but not another');
});

test('fixing a read page: your fixes, kept where they were read', () => {
  const words = 'Cast on 12 (14) 15 {16) 17 sts. Work 40 (42) 44 (46) 48 rows.'.split(' ').map((w, i) => [w, 90, i / 20, 0.1, 0.04, 0.01]);
  const text = O.ocrPageText(words);
  const plain = O.fixScanText(text);
  assert.ok(plain.str.includes('15 (16) 17'), 'the slip is fixed');
  const at = plain.auto.indexOf('40 (42) 44');
  const c = { read: '40 (42) 44 (46) 48', at, before: plain.auto.slice(at - 8, at), after: plain.auto.slice(at + 18, at + 26), fixed: '40 (42) 45 (46) 48', basis: 'b' };
  const fixed = O.fixScanText(text, [c], 'b');
  assert.ok(fixed.str.includes('45 (46)') && fixed.checked.length === 1, 'your fix is applied');
  assert.equal(fixed.auto, plain.auto, 'and the text before it is unchanged, so the check is found again');
  assert.equal(O.toAutoPos(fixed, fixed.str.indexOf('rows')), plain.auto.indexOf('rows'), 'places map back to it');
  const again = O.fixScanText(fixed, [c], 'b');
  assert.equal(again.str, fixed.str, 'fixing the fixed text again gives the same');
  const other = O.fixScanText(text, [c], 'newer');
  assert.ok(!other.str.includes('45') && !other.checked.length, 'a check from another reading isn’t applied');
});

test('fixing slips: fractions alone as entries in a list', () => {
  const r = O.ocrFixSlips('Work 1/2 (3/4, 1, 1 1/4) in even.');
  assert.equal(r.str, 'Work ½ (¾, 1, 1 ¼) in even.');
  assert.equal(O.ocrFindSizeLists(r.str)[0][2], 4, 'giving a list of 4 entries');
  assert.equal(O.ocrFixSlips('Use 1/2 of the yarn, then 3/4 of the rest.').str, 'Use 1/2 of the yarn, then 3/4 of the rest.', 'not outside a list');
});

test('reasons in plain words', () => {
  assert.equal(O.ocrPlainReason("low confidence; '%' after a number (may be ½)"), 'hard to read; a % that may be ½, ¼, or ¾');
  assert.equal(O.ocrPlainReason("'{' or '}' next to digits"), 'a { or } where a bracket should be');
  assert.equal(O.ocrPlainReason('size list has 4 entries, but the pattern has 5 sizes'), '4 numbers in this list, but the pattern has 5 sizes');
  assert.equal(O.ocrPlainReason('very little text read on this page (3 words)'), 'very little text here (a chart or picture?)');
  assert.equal(O.ocrPlainReason('something new'), 'something new', 'unknown reasons stay');
  assert.equal(O.ocrPlainReason(undefined), '');
});

test('a number that doesn’t fit the rest of its list', () => {
  const odd = O.ocrListOddity;
  assert.equal(odd('48 (54, 12, 66)'), '12', 'a dip');
  assert.equal(odd('20.5 (205, 23)'), '205', 'a tenfold jump (a lost point)');
  assert.equal(odd('38 (395, 40.5)'), '395');
  assert.equal(odd('40 (42) 44 (46) 48'), null, 'climbing is fine');
  assert.equal(odd('every 6th (5th, 4th)'), null, 'and so is falling');
  assert.equal(odd('4 (4) 5 (5) 6'), null, 'and repeats');
  assert.equal(odd('88 (88) 92 (90) 104'), null, 'a little out is fine');
  assert.equal(odd('34¼ (36¾) 39¼'), null, 'fractions count');
  assert.equal(odd('2 (3)'), null, 'too short to tell');
});

test('inches and centimetres that don’t agree', () => {
  const m = O.ocrUnitMismatch;
  assert.equal(m('34 (36, 38)', ' in / 86 (91, 97) cm'), null, 'they agree');
  assert.equal(m('34 (36, 38)', ' in [86 (81, 97) cm]'), '36 in and 81 cm', 'one doesn’t');
  assert.equal(m('86 (91, 97)', ' cm (34 (36, 38) in)'), null, 'centimetres first');
  assert.equal(m('96.5 (101.5)', ' cm/38 (395) in'), '395 in and 101.5 cm', 'a lost point');
  assert.equal(m('34½ (36¾)', ' in / 87.5 (93.5) cm'), null, 'fractions count');
  assert.equal(m('34 (36, 38)', ' in. Cast on 88 (96) sts'), null, 'no second measurement');
  assert.equal(m('34 (36)', ' in / 86 (91, 97) cm'), null, 'different lengths: can’t pair them');
  assert.equal(m('86 (81, 97)', ' cm / 34 (36, 38)” chest'), '36 in and 81 cm', 'inch marks count as inches');
});

