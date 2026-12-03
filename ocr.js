'use strict';

/*
 * Reading scanned patterns: the rules for what the scan reader (Tesseract.js) may have misread.
 * No DOM here, so tests/unit/ocr.test.mjs can test it in Node (like sizes.js).
 *
 * The same rules as the PC tool (tools/ocr_pattern.py), giving the same JSON, so a reading made
 * on the PC and one made in the app look alike:
 *   { version, tool, engine, created, avg_conf, pages: [{ page, source, words, avg_conf,
 *     unsure: [{ x, y, w, h, text, conf, reason }], all_words: [[text, conf, x, y, w, h]] }] }
 * Places are fractions of the page (0–1) from the top-left. Confidences are 0–100, -1 if unknown.
 * If you change a rule here, change it there too (and the tests on both sides).
 *
 * A word, as these functions take it: { text, conf, line: [block, paragraph, line], left, top,
 * width, height }, in the pixels of the picture that was read. wordsFromTesseract() makes them.
 *
 * Names start with OCR_ / ocr: this file shares the page with sizes.js, which has its own NUM_TOKEN etc.
 * No regex lookbehind: it breaks the whole file on iPads before Safari 16.4.
 */

// A word is "unsure" below this confidence if it holds a number, a bracket, or a fraction:
// the things a wrong size number is made of.
const OCR_LOW_CONFIDENCE = 75;
// A page with fewer words than this was probably mostly unreadable.
const OCR_MIN_PAGE_WORDS = 20;
// Size lists need at least this many of one length to tell the size count.
const OCR_MIN_LISTS_FOR_COUNT = 3;

/* ---------- Size lists (a simpler copy of the patterns in sizes.js, as in the PC tool) ---------- */

const OCR_FRACTIONS = '½¼¾⅓⅔⅛⅜⅝⅞';
const OCR_NUM = `(?:\\d+(?:[.,]\\d+)?(?:\\s?[${OCR_FRACTIONS}])?|[${OCR_FRACTIONS}]|[–—-])`;
const OCR_NUM_NO_COMMA = `(?:\\d+(?:\\.\\d+)?(?:\\s?[${OCR_FRACTIONS}])?|[${OCR_FRACTIONS}]|[–—-])`;
const OCR_QUOTE = '["”″]?';
// 88 (88) 92 (96) 104, or 4 (4) 5 (5) 6 (6) 7. The first group is the character before the list.
const OCR_SIZE_RUN = new RegExp(
  `(^|[^\\d.,${OCR_FRACTIONS}])(${OCR_NUM}${OCR_QUOTE}(?:\\s*\\(\\s*${OCR_NUM}\\s*${OCR_QUOTE}\\s*\\)|\\s+${OCR_NUM}(?![\\d${OCR_FRACTIONS}])${OCR_QUOTE}){2,})`, 'g');
// 64 (72, 80, 88)  or  58[64:74:84]
const OCR_BRACKET_LIST = new RegExp(
  `(^|[^\\d.,${OCR_FRACTIONS}])((?:\\d+(?:\\.\\d+)?(?:\\s?[${OCR_FRACTIONS}])?|[${OCR_FRACTIONS}])${OCR_QUOTE}\\s*[[(]\\s*(${OCR_NUM_NO_COMMA}(?:\\s*[:,;/]\\s*${OCR_NUM_NO_COMMA})+)\\s*${OCR_QUOTE}[\\])])`, 'g');

// The same text, the same length, with the slips that would hide a size list undone
// ("{16)" → "(16)", "1l2" → "112", "1O" → "10"). Only for finding lists.
function ocrSoftenMisreads(text) {
  return text
    .replace(/\{(?=\s*\d)/g, '(')
    .replace(/(\d)(\s*)\}/g, '$1$2)')
    .replace(/(\d)[lI](?=\d)/g, (m, d) => d + '1')
    .replace(/(\d)O(?![A-Za-z_])/g, (m, d) => d + '0')
    .replace(/(^|[^A-Za-z0-9_])O(?=\d)/g, (m, before) => before + '0');
}

// Size-list-like runs in text: [[start, end, entries]], in order.
function ocrFindSizeLists(text) {
  const soft = ocrSoftenMisreads(text);
  const found = [];
  for (const m of soft.matchAll(OCR_SIZE_RUN)) {
    const run = m[2];
    const entries = (run.match(new RegExp(OCR_NUM, 'g')) || []).length;
    const start = m.index + m[1].length;
    if (entries >= 3 && (run.match(/\(/g) || []).length >= 2) found.push([start, start + run.length, entries]);
  }
  for (const m of soft.matchAll(OCR_BRACKET_LIST)) {
    const start = m.index + m[1].length, end = m.index + m[0].length;
    if (found.some(([a, b]) => start < b && end > a)) continue;
    found.push([start, end, m[3].split(/[:,;/]/).length + 1]);
  }
  return found.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

// The pattern's number of sizes: the most common size-list length, if it turns up at least
// OCR_MIN_LISTS_FOR_COUNT times (ties go to the longer list). null if it can't be told.
function ocrSizeCount(lengths) {
  const tally = new Map();
  for (const n of lengths) if (n >= 2 && n <= 15) tally.set(n, (tally.get(n) || 0) + 1);
  let best = null, bestCount = OCR_MIN_LISTS_FOR_COUNT - 1;
  for (const [n, c] of [...tally].sort((a, b) => a[0] - b[0])) {
    if (c > bestCount || (c === bestCount && best !== null && n > best)) { best = n; bestCount = c; }
  }
  return best;
}

/* ---------- Fixing common slips (Step 4) ---------- */

// The slips a scan reader makes in knitting numbers, fixed so your size's numbers are found:
// "{16)" → "(16)", "[16)" → "(16)", "1l2" → "112", "1O" → "10", "2 1/2" → "2 ½", and, only inside
// a size list, "42%" or "42Y2" → "42½". Returns { str, keep, span, changes }: keep[j] is the
// position in the old text of new character j, span[j] how many old characters it stands for,
// and changes = [{ start, end (in the new text), from, to }]. Every change is shown to the user.
const OCR_FRACTION_FOR = { '1/2': '½', '1/4': '¼', '3/4': '¾' };

// Text with some pieces replaced: edits = [{ at, len, to }] in the old text (an edit that overlaps
// an earlier one is left out). Returns { str, keep, span, changes } as ocrFixSlips() describes.
function ocrApplyEdits(text, edits) {
  const taken = ocrEditMarker(text.length);
  const sorted = edits.filter((e) => taken(e.at, e.len)).sort((a, b) => a.at - b.at);
  let str = '', i = 0;
  const keep = [], span = [], changes = [];
  for (const e of sorted) {
    for (; i < e.at; i++) { str += text[i]; keep.push(i); span.push(1); }
    changes.push({ start: str.length, end: str.length + e.to.length, from: text.slice(e.at, e.at + e.len), to: e.to, ...(e.choices ? { choices: e.choices } : {}) });
    // the same length: character for character; otherwise the first stands for all the old ones
    if (e.to.length === e.len) for (let k = 0; k < e.len; k++) { keep.push(e.at + k); span.push(1); }
    else for (let k = 0; k < e.to.length; k++) { keep.push(e.at); span.push(k === 0 ? e.len : 0); }
    str += e.to;
    i = e.at + e.len;
  }
  for (; i < text.length; i++) { str += text[i]; keep.push(i); span.push(1); }
  return { str, keep, span, changes };
}

// Tracks which characters an edit already covers, so overlaps are found in linear time (a crafted
// reading can have millions of possible edits). taken(at, len) is true, and marks them, if free.
function ocrEditMarker(length) {
  const used = new Uint8Array(length + 1);
  return (at, len) => {
    if (len === 0) { if (at > 0 && used[at - 1] && used[at]) return false; return true; } // an insertion inside an edit
    for (let k = at; k < at + len; k++) if (used[k]) return false;
    used.fill(1, at, at + len);
    return true;
  };
}

function ocrFixSlips(text) {
  const edits = []; // { at, len, to } in the old text
  const free = ocrEditMarker(text.length);
  const add = (at, len, to, choices) => { if (free(at, len)) edits.push(choices ? { at, len, to, choices } : { at, len, to }); };
  const each = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };
  // A brace takes the shape of the bracket it pairs with: "[sl 1, k1}" → "[sl 1, k1]".
  each(/\{(?=\s*\d)/g, (m) => add(m.index, 1, /^[^()[\]{}]*\]/.test(text.slice(m.index + 1, m.index + 40)) ? '[' : '('));
  each(/(\d\s*)\}/g, (m) => {
    const at = m.index + m[1].length;
    add(at, 1, /\[[^()[\]{}]*$/.test(text.slice(Math.max(0, at - 40), at)) ? ']' : ')');
  });
  each(/\[(?=\s*\d+(?:[.,]\d+)?\s*\))/g, (m) => add(m.index, 1, '('));
  each(/(\(\s*\d+(?:[.,]\d+)?\s*)\]/g, (m) => add(m.index + m[1].length, 1, ')'));
  // "1l2" is most often 112, but the l may be a slash (1/2): the check screen offers both
  each(/(\d)[lI](?=\d)/g, (m) => add(m.index + 1, 1, '1', ['1', '/']));
  each(/(\d)O(?![A-Za-z_])/g, (m) => add(m.index + 1, 1, '0'));
  each(/(^|[^A-Za-z0-9_])O(?=\d)/g, (m) => add(m.index + m[1].length, 1, '0'));
  // an O alone in a list: "2 (O, 2)" (old patterns are full of zero entries)
  each(/([([,]\s*)O(?=\s*[,)\]])/g, (m) => add(m.index + m[1].length, 1, '0'));
  each(/(\d )(1\/2|1\/4|3\/4)(?![\d/])/g, (m) => add(m.index + m[1].length, 3, OCR_FRACTION_FOR[m[2]]));
  const sure = edits.slice();
  // "%" and "Y2" for "½": only where that makes a size list ("42% (44%)"), not in "100% wool".
  const maybe = [];
  // a faded ¼ or ¾ looks like % too, so the check screen asks which (Y2 is only ever ½)
  each(/(\d)(%|Y2)/g, (m) => maybe.push({ at: m.index + 1, len: m[2].length, to: '½', ...(m[2] === '%' ? { choices: ['½', '¼', '¾'] } : {}) }));
  // a fraction alone as an entry, "1/2 (3/4, 1, 1 1/4)": only where it makes a size list
  each(/(^|[\s([,:])(1\/2|1\/4|3\/4)(?=\s*[\s()[\],:])/g, (m) => maybe.push({ at: m.index + m[1].length, len: 3, to: OCR_FRACTION_FOR[m[2]] }));
  const build = (list) => ocrApplyEdits(text, list);
  if (maybe.length) {
    const trial = build(sure.concat(maybe.filter((e) => free(e.at, e.len))));
    // which of the trial's "½" changes sit inside a size list (both lists and changes are in order)
    const lists = ocrFindSizeLists(trial.str);
    const good = new Set();
    let li = 0;
    for (const c of trial.changes) {
      while (li < lists.length && lists[li][1] < c.end) li++;
      if ('½¼¾'.includes(c.to) && li < lists.length && c.start >= lists[li][0] && c.end <= lists[li][1]) good.add(trial.keep[c.start]);
    }
    return build(sure.concat(maybe.filter((e) => good.has(e.at))));
  }
  return build(sure);
}

// Fractions typed on a keyboard with no ½ key: "42 1/2" or "42-1/2" (US style) → "42 ½", "1/4" → "¼". For text you type
// (fixes and added lists), where a fraction is always meant.
function ocrTypedFractions(text) {
  return text
    .replace(/(\d)(?:\s*-\s*|\s+)(1\/2|1\/4|3\/4)(?![\d/])/g, (m, d, f) => d + ' ' + OCR_FRACTION_FOR[f])
    .replace(/(^|[^\d/])(1\/2|1\/4|3\/4)(?![\d/])/g, (m, before, f) => before + OCR_FRACTION_FOR[f]);
}

/* ---------- Your checks of a read scan ("check the numbers") ---------- */

// A box on the page, in fractions of it: { x, y, w, h }.
const unionBox = (boxes) => {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w)), b2 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: b2 - y };
};
const boxesOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Whether a box's middle is inside one of these checks' boxes.
function scanBoxChecked(checks, box) {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, slack = 0.004;
  return checks.some((c) => !c.added && cx >= c.x - slack && cx <= c.x + c.w + slack && cy >= c.y - slack && cy <= c.y + c.h + slack);
}

// Which reading a check was made against: a check from another reading no longer counts.
const scanBasis = (scan) => (scan ? `${scan.engine || ''}|${scan.created || ''}`.slice(0, 140) : '');

// How many characters on each side of a checked piece are kept, to find it again for sure.
const CHECK_CONTEXT = 8;

// Where a check's text is in the page's text (with the automatic fixes, without yours), or -1 if
// it's gone: from another reading, or what was read there has changed. Then it doesn't count, and
// the place is asked about again.
function matchScanCheck(str, c, basis = '') {
  if (c.basis && basis && c.basis !== basis) return -1;
  if (c.look) return 0; // a place that could only be looked at: only the reading can change it
  const hasContext = typeof c.before === 'string' && typeof c.after === 'string';
  const fits = (k) => str.startsWith(c.read, k)
    && (!hasContext || (str.slice(Math.max(0, k - c.before.length), k) === c.before && str.startsWith(c.after, k + c.read.length)));
  if (fits(c.at)) return c.at;
  if (!hasContext) return findReadAt(str, c.read, c.at); // checks saved before the context was kept
  const whole = c.before + c.read + c.after;
  let best = -1;
  for (let k = str.indexOf(whole); k >= 0; k = str.indexOf(whole, k + 1)) {
    const at = k + c.before.length;
    if (best < 0 || Math.abs(at - c.at) < Math.abs(best - c.at)) best = at;
  }
  return best;
}

// Where a checked piece of text is now: at its old place, or the nearest copy of it.
function findReadAt(str, read, at) {
  if (str.startsWith(read, at)) return at;
  let best = -1;
  for (let i = str.indexOf(read); i >= 0; i = str.indexOf(read, i + 1)) {
    if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i;
  }
  return best >= 0 && Math.abs(best - at) <= 300 ? best : -1;
}

// The text after edits (from ocrApplyEdits), with its map rebuilt: a new character that stands for
// several old ones ("½" for "1/2") maps to all of them, as [item, start, how many].
function remapText(text, edited) {
  const map = edited.keep.map((k, j) => {
    const n = edited.span[j];
    if (n === 1) return text.map[k];
    if (n === 0) return null;
    const old = text.map.slice(k, k + n).filter(Boolean);
    if (!old.length) return null;
    const first = old[0], last = old[old.length - 1];
    const end = last[0] === first[0] ? last[1] + (last[2] || 1) : first[1] + (first[2] || 1);
    return [first[0], first[1], end - first[1]];
  });
  return { ...text, str: edited.str, map };
}

// A page read from a scan ({ str, map, items }), with its common slips fixed ("{16)" → "(16)"),
// then the fixes you made. The map still leads from each character to where it is on the page.
// Also: fixes (the automatic changes, shown on the page), yours, checked (the checks that still
// match, with checkedAt their place in auto), auto (the text before your fixes), toAuto (each
// character's place in auto, or null if it's the same), and raw (the text as read, to redo this).
function fixScanText(text, checks = [], basis = '') {
  const raw = text.raw || text;
  const slips = ocrFixSlips(raw.str);
  const auto = remapText(raw, slips);
  const edits = [], checked = [], checkedAt = new Map();
  for (const c of checks) {
    if (c.added || c.later) continue; // "can't tell" keeps its marks
    const at = matchScanCheck(auto.str, c, basis);
    if (at < 0) continue;
    checked.push(c);
    checkedAt.set(c, at);
    if (c.fixed === null || c.look) continue;
    // only what differs ("44" → "45" in "40 (42) 44 (46) 48"), so the rest keeps its place
    const from = c.read, to = c.fixed;
    let a = 0, b = 0;
    while (a < from.length && a < to.length && from[a] === to[a]) a++;
    while (b < from.length - a && b < to.length - a && from[from.length - 1 - b] === to[to.length - 1 - b]) b++;
    edits.push({ at: at + a, len: from.length - a - b, to: to.slice(a, to.length - b) });
  }
  const extra = { raw, auto: auto.str, checked, checkedAt };
  if (!edits.length) return { ...auto, ...extra, fixes: slips.changes, yours: [], toAuto: null };
  const mine = ocrApplyEdits(auto.str, edits);
  // Where each automatic fix is now (one inside a piece you fixed is gone).
  const now = [];
  mine.keep.forEach((k, j) => { if (mine.span[j] === 1) now[k] = j; });
  const fixes = [];
  for (const f of slips.changes) {
    const a = now[f.start], b = now[f.end - 1];
    if (a !== undefined && b !== undefined && b - a === f.end - 1 - f.start) fixes.push({ ...f, start: a, end: b + 1 });
  }
  return { ...remapText(auto, mine), ...extra, fixes, yours: mine.changes, toAuto: mine.keep };
}

// A place in fixScanText()'s text, in its text before your fixes.
const toAutoPos = (text, k) => (text.toAuto ? (k < text.toAuto.length ? text.toAuto[k] : text.auto.length) : k);

// A reader's reason (from this app or the PC tool, "low confidence; '%' after a number (may be ½)")
// in plain words: "hard to read; a % that may be ½, ¼, or ¾". Reasons it doesn't know stay as they are.
const OCR_PLAIN_REASONS = [
  [/^low confidence$/, 'hard to read'],
  [/^'\{' or '\}' next to digits$/, 'a { or } where a bracket should be'],
  [/^'\|' next to digits$/, 'a | that may be a 1 or a bracket'],
  [/^'%' after a number.*$/, 'a % that may be ½, ¼, or ¾'],
  [/^'Y2'.*$/, 'a “Y2” that may be ½'],
  [/^fraction typed as digits.*$/, 'a fraction written as 1/2'],
  [/^'l' or 'I' between digits.*$/, 'a letter l that may be 1'],
  [/^'O' among digits.*$/, 'a letter O that may be 0'],
  [/^very little text read on this page.*$/, 'very little text here (a chart or picture?)'],
  [/^size list has (\d+) entries, but the pattern has (\d+) sizes$/, '$1 numbers in this list, but the pattern has $2 sizes'],
];
function ocrPlainReason(reason) {
  return String(reason || '').split(/;\s*/).filter(Boolean).map((r) => {
    for (const [re, plain] of OCR_PLAIN_REASONS) if (re.test(r)) return r.replace(re, plain);
    return r;
  }).join('; ');
}

// A number in a size list that doesn't fit the others, as a misread one often doesn't: "12" in
// "48 (54, 12, 66)", "205" in "20.5 (205, 23)". Counts usually climb (or fall) with the size, so
// a list that does is fine, and so is one that's only a little out. Returns the odd entry's text,
// or null.
// A measurement given in both inches and centimetres ("34 (36, 38) in / 86 (91, 97) cm") whose
// two lists don't agree (cm ≈ 2.54 × in, give or take rounding): a sign one number was misread.
// `after` is the text right after a size list ending in "in" or "cm". Returns "36 in and 81 cm"
// for the first pair that's out by more than 8%, or null.
function ocrUnitMismatch(list, after) {
  const nums = (t) => [...String(t).matchAll(/\d+(?:[.,]\d+)?(?:\s?[½¼¾])?/g)].map((m) => ({ raw: m[0].trim(),
    v: parseFloat(m[0].replace(',', '.')) + ({ '½': 0.5, '¼': 0.25, '¾': 0.75 }[m[0].slice(-1)] || 0) }));
  const unitA = String(after).match(/^\s*(in(?:ch(?:es)?)?|"|”|cm)(?![a-z])/i);
  if (!unitA) return null;
  const rest = String(after).slice(unitA[0].length);
  const other = rest.match(/^\s*[/([]?\s*(\d[\d.,½¼¾\s()[\]:;]*?)\s*(in(?:ch(?:es)?)?|"|”|cm)(?![a-z])/i);
  if (!other) return null;
  const aCm = /cm/i.test(unitA[1]), bCm = /cm/i.test(other[2]);
  if (aCm === bCm) return null;
  const a = nums(list), b = nums(other[1]);
  if (a.length < 2 || a.length !== b.length) return null;
  for (let k = 0; k < a.length; k++) {
    const inch = aCm ? b[k] : a[k], cm = aCm ? a[k] : b[k];
    if (!(inch.v > 0) || Math.abs(cm.v / (inch.v * 2.54) - 1) > 0.08) return `${inch.raw} in and ${cm.raw} cm`;
  }
  return null;
}

function ocrListOddity(list) {
  const entries = [...String(list).matchAll(/\d+(?:[.,]\d+)?(?:\s?[½¼¾])?/g)].map((m) => {
    const raw = m[0];
    const frac = { '½': 0.5, '¼': 0.25, '¾': 0.75 }[raw.slice(-1)] || 0;
    return { raw, v: parseFloat(raw.replace(',', '.')) + frac };
  });
  if (entries.length < 3) return null;
  const v = entries.map((e) => e.v);
  const monotone = (a) => a.every((x, i) => i === 0 || x >= a[i - 1]) || a.every((x, i) => i === 0 || x <= a[i - 1]);
  if (monotone(v)) return null;
  // of the entries whose removal leaves a steady list, the one furthest from the rest
  let best = null, bestScore = 0;
  for (let k = 0; k < v.length; k++) {
    const rest = v.filter((_, i) => i !== k);
    if (!monotone(rest)) continue;
    const near = [v[k - 1], v[k + 1]].filter((x) => x !== undefined);
    if (!(v[k] < 0.5 * Math.min(...near) || v[k] > 2 * Math.max(...near))) continue;
    const sorted = rest.slice().sort((a, b) => a - b), h = sorted.length / 2;
    const mid = sorted.length % 2 ? sorted[Math.floor(h)] : (sorted[h - 1] + sorted[h]) / 2;
    const score = v[k] > 0 && mid > 0 ? Math.max(v[k] / mid, mid / v[k]) : Infinity;
    if (score > bestScore) { best = entries[k].raw; bestScore = score; }
  }
  return best;
}

/* ---------- One word ---------- */

// Words that follow a real percentage in a pattern ("100% wool", "50% of").
const OCR_FIBER_WORD = /^(wool|merino|cotton|alpaca|silk|nylon|polyamide|polyester|acrylic|mohair|linen|cashmere|yak|bamboo|viscose|rayon|camel|angora|hemp|superwash|of|recycled|organic|extrafine|fine)\b/i;
const OCR_URL = /https?:\/\/|www\.|\.(com|org|net|be|ly)\//i;

// Why one word may be misread: a list of short reasons, maybe empty.
function ocrWordReasons(word, nextWord = '') {
  const text = word.text, reasons = [];
  if (OCR_URL.test(text)) return reasons; // web links are never knitting numbers
  if (word.conf >= 0 && word.conf < OCR_LOW_CONFIDENCE && /[\d()[\]{}½¼¾]/.test(text)) reasons.push('low confidence');
  if (/\d\s*[{}]|[{}]\s*\d/.test(text)) reasons.push("'{' or '}' next to digits");
  if (/\d\s*\||\|\s*\d/.test(text)) reasons.push("'|' next to digits");
  // "42%" may be "42½"; "100% wool" is ordinary.
  if (/\d%/.test(text) && !OCR_FIBER_WORD.test(nextWord || '')) reasons.push("'%' after a number (may be ½)");
  if (/\dY2|^Y2$/.test(text)) reasons.push("'Y2' (may be ½)");
  if (/(?:^|[^\d/])(?:1\/2|1\/4|3\/4)(?:$|[^\d/])/.test(text)) reasons.push('fraction typed as digits (may be ½, ¼, or ¾)');
  if (/\d[lI]\d/.test(text)) reasons.push("'l' or 'I' between digits (may be 1)");
  if (/\d/.test(text) && /\dO|O\d/.test(text)) reasons.push("'O' among digits (may be 0)");
  return reasons;
}

/* ---------- One page ---------- */

const ocrClamp = (v) => Math.max(0, Math.min(1, v));
const ocrRound = (v, places) => Math.round(v * 10 ** places) / 10 ** places;
const ocrSameLine = (a, b) => a.line.join() === b.line.join();

function ocrMergeArea(words, reasons, pageW, pageH) {
  const left = Math.min(...words.map((w) => w.left));
  const top = Math.min(...words.map((w) => w.top));
  const right = Math.max(...words.map((w) => w.left + w.width));
  const bottom = Math.max(...words.map((w) => w.top + w.height));
  const confs = words.map((w) => w.conf).filter((c) => c >= 0);
  return {
    x: ocrRound(ocrClamp(left / pageW), 4),
    y: ocrRound(ocrClamp(top / pageH), 4),
    w: ocrRound(ocrClamp((right - left) / pageW), 4),
    h: ocrRound(ocrClamp((bottom - top) / pageH), 4),
    text: words.map((w) => w.text).join(' '),
    conf: confs.length ? Math.round(Math.min(...confs)) : -1,
    reason: [...new Set(reasons)].join('; '),
  };
}

// Words grouped by paragraph (a size list may wrap onto the next line), each with its text
// and where each word starts and ends in it: [{ text, spans: [[word index, start, end]] }].
function ocrParagraphs(words) {
  const groups = new Map();
  words.forEach((w, i) => {
    const key = w.line.slice(0, 2).join();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  return [...groups.values()].map((idxs) => {
    let text = '';
    const spans = idxs.map((i) => {
      if (text) text += ' ';
      const span = [i, text.length, text.length + words[i].text.length];
      text += words[i].text;
      return span;
    });
    return { text, spans };
  });
}

// One page's size lists: [{ text (of its paragraph), list: [start, end, entries], idxs (its words) }].
function ocrPageSizeLists(words) {
  const found = [];
  for (const { text, spans } of ocrParagraphs(words)) {
    for (const list of ocrFindSizeLists(text)) {
      const idxs = spans.filter(([, a, b]) => a < list[1] && b > list[0]).map(([i]) => i);
      found.push({ text, list, idxs });
    }
  }
  return found;
}

// The unsure areas on one page, merged per line. sizes = the pattern's number of sizes
// (from ocrSizeCount), or null if unknown.
function ocrUnsureAreas(pageW, pageH, words, sizes = null) {
  if (!pageW || !pageH) return [];
  if (words.length < OCR_MIN_PAGE_WORDS) {
    return [{ x: 0, y: 0, w: 1, h: 1, text: words.map((w) => w.text).join(' '), conf: -1,
      reason: `very little text read on this page (${words.length} words)` }];
  }
  const flags = new Map(); // word index → reasons
  const flag = (i, rs) => { if (!flags.has(i)) flags.set(i, []); flags.get(i).push(...rs); };
  const inText = ocrInText(words);
  words.forEach((w, i) => {
    if (!inText[i]) return;
    const next = words[i + 1] && ocrSameLine(words[i + 1], w) ? words[i + 1].text : '';
    const rs = ocrWordReasons(w, next);
    if (rs.length) flag(i, rs);
  });
  if (sizes) {
    for (const { list, idxs } of ocrPageSizeLists(words)) {
      if (list[2] !== sizes) idxs.forEach((i) => flag(i, [`size list has ${list[2]} entries, but the pattern has ${sizes} sizes`]));
    }
  }
  const byLine = new Map();
  for (const i of [...flags.keys()].sort((a, b) => a - b)) {
    const key = words[i].line.join();
    if (!byLine.has(key)) byLine.set(key, []);
    byLine.get(key).push(i);
  }
  const areas = [...byLine.values()].map((idxs) => {
    const span = words.slice(idxs[0], idxs[idxs.length - 1] + 1);
    return ocrMergeArea(span, idxs.flatMap((i) => flags.get(i)), pageW, pageH);
  });
  return areas.sort((a, b) => a.y - b.y || a.x - b.x);
}

// Photos on a scanned page come back as a scatter of short, unsure "words" (cover photos give
// hundreds). They're found by where they are: a word is in a picture if most words around it
// are very unsure. A word close beside real text on its line stays, though, so an unsure
// number next to a photo ("you have 70 (78, 86, 94) sts") isn't lost.
// Returns the indices of those words.
const OCR_PICTURE_CONF = 50; // a word below this counts as noise when deciding
const OCR_PICTURE_KEEP_CONF = 85; // a word this sure is never taken for a picture
const OCR_WORD_GAP = 0.75; // the most space between two words of a line, in word heights
const OCR_TWO_ALNUM = /[A-Za-z0-9].*[A-Za-z0-9]/;

function ocrPictureWords(words, pageW) {
  const n = words.length;
  if (n < 3 || !pageW) return [];
  const heights = words.map((w) => w.height).sort((a, b) => a - b);
  const lh = heights[Math.floor(n / 2)] || 1;
  const gapX = (a, b) => Math.max(a.left, b.left) - Math.min(a.left + a.width, b.left + b.width);
  const gapY = (a, b) => Math.max(a.top, b.top) - Math.min(a.top + a.height, b.top + b.height);
  const isLow = (w) => w.conf >= 0 && w.conf < OCR_PICTURE_CONF;
  const dx = 0.04 * pageW, dy = 1.5 * lh;
  const pic = words.map((w) => {
    if (!(w.conf < OCR_PICTURE_KEEP_CONF)) return false;
    let near = 0, low = 0;
    for (const v of words) {
      if (gapX(w, v) <= dx && gapY(w, v) <= dy) { near++; if (isLow(v)) low++; }
    }
    return near >= 3 && low * 2 >= near;
  });
  // Bring back words beside real text on the same line (word spacing apart), and words beside
  // those. Only a word with two letters or digits counts as text here: a photo can give a lone
  // "A" or "\" that the reader is sure of.
  const sameLine = (a, b) => Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) <= 0.6 * Math.max(a.height, b.height);
  const text = words.map((w, i) => !pic[i] && OCR_TWO_ALNUM.test(w.text));
  for (let changed = true, rounds = 0; changed && rounds < 50; rounds++) {
    changed = false;
    for (let i = 0; i < n; i++) {
      if (!pic[i]) continue;
      const w = words[i];
      if (words.some((v, k) => text[k] && sameLine(w, v) && gapX(w, v) <= OCR_WORD_GAP * Math.max(w.height, v.height))) {
        pic[i] = false;
        text[i] = OCR_TWO_ALNUM.test(w.text);
        changed = true;
      }
    }
  }
  return pic.flatMap((p, i) => (p ? [i] : []));
}

// Which words are part of the page's text, for flagging: a word of about the text's size that is
// fairly sure and has two letters or digits, or six or more of them, and the words linked to those
// along their line at word spacing. Leftovers of photos (a lone "33", a "7" twice the text's height,
// a "4" a third of it) aren't, so they aren't flagged.
const OCR_ANCHOR_CONF = 60;
const OCR_LONG_WORD = /(?:[A-Za-z0-9][^A-Za-z0-9]*){6}/;

function ocrInText(words) {
  const n = words.length;
  if (!n) return [];
  const heights = words.map((w) => w.height).sort((a, b) => a - b);
  const lh = heights[Math.floor(n / 2)] || 1;
  const okSize = (w) => w.height >= 0.6 * lh && w.height <= 2 * lh;
  const sameLine = (a, b) => Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) <= 0.6 * Math.max(a.height, b.height);
  const gapX = (a, b) => Math.max(a.left, b.left) - Math.min(a.left + a.width, b.left + b.width);
  const inText = words.map((w) => okSize(w) && ((w.conf >= OCR_ANCHOR_CONF && OCR_TWO_ALNUM.test(w.text)) || OCR_LONG_WORD.test(w.text)));
  for (let changed = true, rounds = 0; changed && rounds < 200; rounds++) {
    changed = false;
    words.forEach((w, i) => {
      if (inText[i] || !okSize(w)) return;
      if (words.some((v, k) => inText[k] && sameLine(v, w) && gapX(v, w) <= 1.5 * Math.max(v.height, w.height))) {
        inText[i] = true;
        changed = true;
      }
    });
  }
  return inText;
}

// The mean confidence (0–100, one decimal) of the words with a known one, or null.
function ocrAverageConf(words) {
  const confs = words.map((w) => w.conf).filter((c) => c >= 0);
  return confs.length ? ocrRound(confs.reduce((a, b) => a + b, 0) / confs.length, 1) : null;
}

// Every word with its confidence and place, compactly: [[text, conf, x, y, w, h]].
function ocrWordRows(pageW, pageH, words) {
  const f = (v) => ocrRound(ocrClamp(v), 4);
  return words.map((w) => [w.text, Math.round(w.conf), f(w.left / pageW), f(w.top / pageH), f(w.width / pageW), f(w.height / pageH)]);
}

/* ---------- The whole pattern ---------- */

// pages = [{ width, height, words }, or null for a page that kept its own text and wasn't read]
// → { sizes, entries (the JSON's pages), lists: [{ page, text, entries }] }
function ocrAnalyzePages(pages) {
  // Words in photos are kept (with their confidences) but left out of everything else.
  const pictures = pages.map((page) => (page && page.width ? ocrPictureWords(page.words, page.width) : []));
  const textWords = pages.map((page, n) => {
    if (!page) return [];
    const skip = new Set(pictures[n]);
    return page.words.filter((_, i) => !skip.has(i));
  });
  const lists = [];
  pages.forEach((page, n) => {
    for (const { text, list } of ocrPageSizeLists(textWords[n])) {
      lists.push({ page: n + 1, text: text.slice(list[0], list[1]), entries: list[2] });
    }
  });
  const sizes = ocrSizeCount(lists.map((l) => l.entries));
  const entries = pages.map((page, n) => {
    if (!page || !page.width || !page.height) {
      return { page: n + 1, source: 'text', words: 0, avg_conf: null, unsure: [], all_words: [] };
    }
    return {
      page: n + 1, source: 'ocr', words: page.words.length, avg_conf: ocrAverageConf(textWords[n]),
      unsure: ocrUnsureAreas(page.width, page.height, textWords[n], sizes),
      all_words: ocrWordRows(page.width, page.height, page.words),
      picture_words: pictures[n], // indices into all_words of the words found in photos
    };
  });
  return { sizes, entries, lists };
}

function ocrBuildJson(entries, engine, tool = 'stitch-keeper', created = new Date().toISOString().replace(/\.\d+Z$/, 'Z')) {
  const all = entries.flatMap((p) => ocrTextRows(p).map((row) => ({ conf: row[1] })));
  return { version: 1, tool, engine, created, avg_conf: ocrAverageConf(all), pages: entries };
}

/* ---------- From Tesseract.js ---------- */

// Tesseract.js's result (recognize(..., { blocks: true })) → words in the shape above.
function wordsFromTesseract(data) {
  const words = [];
  (data && data.blocks || []).forEach((block, b) => {
    (block.paragraphs || []).forEach((par, p) => {
      (par.lines || []).forEach((line, l) => {
        for (const w of line.words || []) {
          const text = String(w.text || '').trim();
          if (!text || !w.bbox) continue;
          const conf = typeof w.confidence === 'number' && w.confidence >= 0 ? w.confidence : -1;
          words.push({ text, conf, line: [b, p, l], left: w.bbox.x0, top: w.bbox.y0,
            width: w.bbox.x1 - w.bbox.x0, height: w.bbox.y1 - w.bbox.y0 });
        }
      });
    });
  });
  return words;
}

/* ---------- Using a reading in the viewer ---------- */

// A read page's word rows without the words found in photos.
function ocrTextRows(entry) {
  const rows = entry && Array.isArray(entry.all_words) ? entry.all_words : [];
  if (!entry || !Array.isArray(entry.picture_words) || !entry.picture_words.length) return rows;
  const skip = new Set(entry.picture_words);
  return rows.filter((_, i) => !skip.has(i));
}

// A saved word row is usable if it has text and a place inside the page.
const ocrUsableRow = (r) => Array.isArray(r) && typeof r[0] === 'string' && r[0].length > 0 && r[0].length <= 200
  && [2, 3, 4, 5].every((k) => Number.isFinite(r[k]) && r[k] >= 0 && r[k] <= 1);

// A read page's words as one string, like pattern.js's pageText() makes from a PDF's text:
// { str, map, items, ocr: true }, where map[k] = [word, character] (null for the spaces between words).
function ocrPageText(rows) {
  const items = (Array.isArray(rows) ? rows : []).filter(ocrUsableRow);
  let str = '';
  const map = [];
  items.forEach((row, i) => {
    if (i) { str += ' '; map.push(null); }
    for (let k = 0; k < row[0].length; k++) map.push([i, k]);
    str += row[0];
  });
  return { str, map, items, ocr: true };
}

// The box (fractions of the page) of characters start..end of a word row. Tesseract gives a box
// per word, so the characters are taken to be equally wide.
function ocrCharBox(row, start, end) {
  const [text, , x, y, w, h] = row;
  const n = text.length || 1;
  return { x: x + (w * start) / n, y, w: (w * (end - start)) / n, h };
}

/* ---------- A reading from a file (someone else's project file): check everything ---------- */

// Generous for real patterns (the busiest real page so far has under 500 words), small enough that a
// crafted reading can't freeze the app each time the pattern opens.
const OCR_MAX_PAGES = 500;
const OCR_MAX_ROWS = 5000; // words on one page
const OCR_MAX_AREAS = 500; // unsure areas on one page
const OCR_MAX_WORD = 60; // characters in one word
const OCR_MAX_CHARS = 3e6; // characters in all the words

// A clean copy of a reading, keeping only known fields of the right types, with places clamped to
// the page; null if it isn't a usable reading at all.
function ocrCleanReading(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.version !== 1 || !Array.isArray(data.pages)) return null;
  if (!data.pages.length || data.pages.length > OCR_MAX_PAGES) return null;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const frac = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
  const conf = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? v : -1);
  const avg = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);
  let chars = 0;
  const pages = data.pages.map((pg, i) => {
    if (!pg || typeof pg !== 'object' || pg.source !== 'ocr') {
      return { page: i + 1, source: 'text', words: 0, avg_conf: null, unsure: [], all_words: [] };
    }
    const given = new Set(Array.isArray(pg.picture_words) ? pg.picture_words.slice(0, OCR_MAX_ROWS) : []);
    const rows = [], pictures = [];
    (Array.isArray(pg.all_words) ? pg.all_words : []).slice(0, OCR_MAX_ROWS).forEach((r, i) => {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || !r[0].length) return;
      if (given.has(i)) pictures.push(rows.length); // the word's index once bad rows are left out
      const word = r[0].slice(0, OCR_MAX_WORD);
      chars += word.length + 1;
      rows.push([word, Math.round(conf(r[1])), frac(r[2]), frac(r[3]), frac(r[4]), frac(r[5])]);
    });
    const unsure = (Array.isArray(pg.unsure) ? pg.unsure : []).slice(0, OCR_MAX_AREAS)
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({ x: frac(a.x), y: frac(a.y), w: frac(a.w), h: frac(a.h), text: str(a.text, 200), conf: Math.round(conf(a.conf)), reason: str(a.reason, 300) }));
    return { page: i + 1, source: 'ocr', words: rows.length, avg_conf: avg(pg.avg_conf), unsure, all_words: rows, picture_words: pictures };
  });
  if (chars > OCR_MAX_CHARS) return null;
  return { version: 1, tool: str(data.tool, 50), engine: str(data.engine, 100), created: str(data.created, 30), avg_conf: avg(data.avg_conf), pages };
}

// Lets the test runner (Node) load this file too; in the browser these are plain globals.
if (typeof module !== 'undefined') {
  module.exports = { OCR_LOW_CONFIDENCE, OCR_MIN_PAGE_WORDS, ocrSoftenMisreads, ocrFindSizeLists, ocrSizeCount,
    ocrWordReasons, ocrParagraphs, ocrUnsureAreas, ocrAverageConf, ocrWordRows, ocrAnalyzePages, ocrBuildJson,
    wordsFromTesseract, ocrPageText, ocrCharBox, ocrCleanReading, ocrPictureWords, ocrTextRows, ocrInText, ocrFixSlips, ocrApplyEdits, ocrTypedFractions,
    unionBox, boxesOverlap, scanBoxChecked, scanBasis, matchScanCheck, findReadAt, remapText, fixScanText, toAutoPos, CHECK_CONTEXT, ocrPlainReason, ocrListOddity, ocrUnitMismatch };
}
