/*
 * Reading a pattern's text: which sizes it comes in, where your size's numbers are,
 * its gauge, and what a number means ("15 more times", "every 4 rounds", "11¾ in").
 *
 * Only plain functions on strings live here (no pages, no DOM), so they can be tested on
 * their own. pattern.js gets the text out of the PDF and draws the highlights.
 *
 * Size lists come in a few styles, all handled:
 *   88 (88) 92 (96) 104        alternating, the most common ("Sizes XS (S) M (L) XL")
 *   48(52)56                   the same with no spaces
 *   64 (72, 80, 88)            first size, then the rest in brackets
 *   58[64:74:84:94]            first size, then the rest in square brackets
 *   – (–) – (6) 8              a dash means "not in this size"
 *   76 (80) 84 (88), 92 (96)   grouped with commas (6 or more sizes)
 *   42 (48, 50) [52, 54]       one list in several bracket groups: (…) […] {…}
 * plus "Sizes XS, S, M only:" sections that apply to just some sizes, and "skip rnd size XS, S"
 * chart notes. Size names can be letters (XS…6XL, SM, ML), pairs (S/M), A–O, numbers, or ages.
 */

const FRACTIONS = '½¼¾⅓⅔⅛⅜⅝⅞';
const FRACTION_VALUES = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
const DASHES = '–—-';
// One entry in a size list: 84, 40¾, 10.5, 8,6 (a decimal comma), ½, or a dash.
const NUM_TOKEN = `(?:\\d+(?:[.,]\\d+)?(?:\\s?[${FRACTIONS}])?|[${FRACTIONS}]|[${DASHES}])`;
// The same, but a comma always separates entries (used where commas split the list).
const NUM_TOKEN_NO_COMMA = `(?:\\d+(?:\\.\\d+)?(?:\\s?[${FRACTIONS}])?|[${FRACTIONS}]|[${DASHES}])`;
// Text that can't come right before a list (so "1234" isn't read as a list starting at "34").
const LIST_START = `(?:^|[^\\d.,${FRACTIONS}])`;
const QUOTE = '["”″]?';
const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];
// One bracket group of a size list, with two or more entries: "(48, 48, 50)", "[52, 54, 54]",
// "{3, 3, 3}", "(-, -, -, -)". (A single "(8)" is the "a (b) c (d)" style instead.)
const GROUP = `[([{]\\s*${NUM_TOKEN_NO_COMMA}(?:\\s*[,;]\\s*${NUM_TOKEN_NO_COMMA})+\\s*${QUOTE}\\s*[)\\]}]${QUOTE}`;
// One list printed in several bracket groups: "42 (48, 48, 50) [52, 54, 54]",
// "1 (2, 3, 4) (5, 6, 7, 8)", "2 (2, 2, 2) {3, 3, 3} [3, 3, 3]", "94, 108 (120, 134){188, 194}".
// (Not straight after a dash: in "Work rounds 1-4, 7 (8, 9, 10) (-, -, -, -)" the 4 isn't an entry.)
const GROUPED = new RegExp(`(?:^|[^\\d.,${FRACTIONS}${DASHES}])(${NUM_TOKEN_NO_COMMA}(?:\\s*,\\s*${NUM_TOKEN_NO_COMMA})*${QUOTE}(?:\\s*,?\\s*${GROUP}){2,})`, 'gd');
// Right after a list's last number: "2: (k1, m1l…" or "13. k8": that number is the next step's,
// and "k10 (10)" before it is a stitch count, not a size list.
const STEP_AFTER = /^\s*(?::|\.\s*[a-z(*])/;
// Right after a list: another bracket group of numbers, so the list goes on.
const CONTINUES = new RegExp(`^\\s*${QUOTE}\\s*,?\\s*${GROUP}`);
const MAX_SIZES = 20;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isDash = (s) => s.length === 1 && DASHES.includes(s);

// "40¾" → 40.75, "8,6" → 8.6, "–" → null
function sizeValue(text) {
  const t = String(text).trim().replace(',', '.');
  const m = t.match(new RegExp(`^(\\d+(?:\\.\\d+)?)?\\s?([${FRACTIONS}])?$`));
  if (!m || (!m[1] && !m[2])) return null;
  return (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? FRACTION_VALUES[m[2]] : 0);
}

/* ---------- Size names ("Sizes XS (S) M (L) XL") ---------- */

// What kind of size name a word is, or null if it isn't one.
function labelKind(word) {
  const w = word.replace(/^\(|\)$/g, '');
  if (isDash(w)) return 'dash';
  if (/^(?:XXS|XS|S|SM|M|ML|L|XL|XXL|XXXL|[1-6]XL?)$/i.test(w)) return 'letter';
  if (/^(?:\d{1,2}[-–]\d{1,2}|\d{1,2})\s?(?:y|yrs?|mo|m|months?|years?)$/i.test(w)) return 'age';
  if (/^\d{1,3}(?:[.,]\d)?\s?(?:"|”|″|in|cm)$/i.test(w)) return 'measure';
  if (/^\d{1,3}$/.test(w)) return 'number';
  return null;
}

/*
 * Reads size names from str starting at `from`, in any list style:
 * "XS (S) M (L)", "1(2)3", "XS, S, M and L", "S/M/L", "XS-S-M" is not supported.
 * Returns [{ label, start, end }]; stops at the first word that isn't a size name,
 * or when the kind changes ("Size 6) 16"" is a needle size and a length, not a list).
 */
function readLabels(str, from) {
  const pairs = readLabelPairs(str, from);
  if (pairs.length >= 2) return pairs;
  const re = /\s*(?:and\s+|&\s*)?[([{]?\s*([^\s()[\]{},;:/]+)\s*[)\]}]?\s*(?:[,;/](?!\d))?/y;
  const out = [];
  let m;
  // Sizes named by letter, "A (B) C (D), E (F)" or "Sizes J and K": capitals A–O, in order.
  // ("M (L)" goes backwards, so it's read as letter sizes below.)
  re.lastIndex = from;
  while (out.length < MAX_SIZES && (m = re.exec(str))) {
    const word = m[1].replace(/\.$/, '');
    if (!/^[A-O]$/.test(word) || (out.length && word <= out[out.length - 1].label)) break;
    const start = m.index + m[0].indexOf(word, m[0].search(/\S/));
    out.push({ label: word, start, end: start + 1 });
  }
  if (out.length >= 2) return out;
  out.length = 0;
  // Ages may have a space before the unit: "0-6 mo (6-12 mo, 1-2 yrs, …"
  const words = /\s*(?:and\s+|&\s*)?[([{]?\s*([^\s()[\]{},;:/]+(?:\s(?:mo|mos|months?|yrs?|years?)\b)?)\s*[)\]}]?\s*(?:[,;/](?!\d))?/y;
  words.lastIndex = from;
  let kind = null;
  while (out.length < MAX_SIZES && (m = words.exec(str))) {
    const word = m[1].replace(/\.$/, '');
    // "… 8-10 yrs, Adult XS, S, …": children's sizes, then adults'
    if (kind && /^(?:adults?|child(?:ren)?|kids?)$/i.test(word)) continue;
    const k = labelKind(word);
    if (!k) break;
    if (k !== 'dash') {
      if (kind && k !== kind && !(kind === 'age' && k === 'letter')) break;
      kind = k;
    }
    const start = m.index + m[0].indexOf(word, m[0].search(/\S/));
    out.push({ label: word, start, end: start + word.length });
    if (!m[0].length) break;
  }
  // a trailing "ONLY" or ":" is fine; lone dashes with no real names are not a size list
  if (!kind) return [];
  return out;
}

// Paired size names, "S/M (L/1X, 2X/3X)": one size each, not two. Only when every name is a
// pair of letter sizes; "S/M/L" (a third name after a second slash) is three sizes, read above.
function readLabelPairs(str, from) {
  const re = /\s*(?:and\s+|&\s*)?[([{]?\s*([A-Za-z0-9]+)\/([A-Za-z0-9]+)(?![/\w])\s*[)\]}]?\s*(?:[,;](?!\d))?/y;
  re.lastIndex = from;
  const out = [];
  let m;
  while (out.length < MAX_SIZES && (m = re.exec(str))) {
    if (labelKind(m[1]) !== 'letter' || labelKind(m[2]) !== 'letter') break;
    const word = `${m[1]}/${m[2]}`;
    const start = m.index + m[0].indexOf(word);
    out.push({ label: word, start, end: start + word.length });
  }
  return out;
}

// Every "Sizes …" / "Size: …" heading in a page's text, with the names that follow it.
function sizeHeadings(str) {
  const found = [];
  for (const m of str.matchAll(/\b(?:sizes?|sizing)\b\s*[-–:]?\s*/gi)) {
    const labels = readLabels(str, m.index + m[0].length);
    if (labels.length < 2) continue;
    // "skip rnd size XS, S" (a chart note): the sizes named leave this round out
    const skip = /\b(?:skip|omit|leave\s+out)\b[^.:;\d]{0,16}$/i.test(str.slice(Math.max(0, m.index - 30), m.index));
    found.push(skip ? { start: m.index, labels, skip: true } : { start: m.index, labels });
  }
  return found;
}

/*
 * Works out which sizes a pattern comes in, from the text of its pages (an array of strings).
 * Returns { labels, count } (labels may be null when only the number of sizes is known),
 * or null when the pattern doesn't seem to be sized.
 */
function detectSizeInfo(pages) {
  // 1. A "Sizes XS (S) M (L) ..." line near the start: take the longest one.
  let best = null;
  pages.slice(0, 4).forEach((str) => {
    for (const h of sizeHeadings(str)) {
      const names = h.labels.map((l) => l.label);
      if (h.skip || names.some(isDash)) continue;
      if (!best || names.length > best.length) best = names;
    }
  });
  const count = mostCommonListLength(pages);
  if (best && (!count || best.length >= count)) return { labels: best, count: best.length };

  // 2. No usable heading (e.g. sizes only in a table): count the entries in the pattern's lists,
  //    and use the standard size names found in the text if there are that many.
  if (!count) return best ? { labels: best, count: best.length } : null;
  const all = pages.join(' ');
  const names = LETTER_SIZES.filter((s) => new RegExp(`(?:^|[\\s,(\\[/])${s}(?=[\\s,)\\]/:]|$)`).test(all));
  return { labels: names.length === count ? names : null, count };
}

// Lists printed in several bracket groups (see GROUPED), each as { start, end, entries }.
function groupedLists(str, from = 0, to = str.length) {
  const out = [];
  const tokenRe = new RegExp(NUM_TOKEN_NO_COMMA, 'g');
  for (const m of str.slice(0, to).matchAll(GROUPED)) {
    const [a, b] = m.indices[1];
    if (a < from) continue;
    const entries = [...m[1].matchAll(tokenRe)].map((t) => ({ start: a + t.index, end: a + t.index + t[0].length, text: t[0] }));
    out.push({ start: a, end: b, entries });
  }
  return out;
}

// The most frequent number of entries in the pattern's size lists (at least 3 such lists).
function mostCommonListLength(pages) {
  let all = pages.join(' ');
  const tally = new Map();
  const add = (n) => { if (n >= 2 && n <= MAX_SIZES) tally.set(n, (tally.get(n) || 0) + 1); };
  // 42 (48, 48, 50) [52, 54, 54] — counted whole, then blanked so its groups aren't counted again
  for (const g of groupedLists(all)) {
    add(g.entries.length);
    all = all.slice(0, g.start) + ' '.repeat(g.end - g.start) + all.slice(g.end);
  }
  // 58[64:74:84]  or  64 (72, 80, 88)
  for (const m of all.matchAll(new RegExp(`\\d${QUOTE}\\s*[[(]\\s*(${NUM_TOKEN_NO_COMMA}(?:\\s*[:,;/]\\s*${NUM_TOKEN_NO_COMMA})+)\\s*${QUOTE}[\\])]`, 'g'))) {
    add(m[1].split(/[:,;/]/).length + 1);
  }
  // 88 (88) 92 (96) 104 — count the run of entries
  const runRe = new RegExp(`${LIST_START}(${NUM_TOKEN}(?:\\s*${QUOTE}\\s*\\(\\s*${NUM_TOKEN}\\s*${QUOTE}\\s*\\)\\s*${QUOTE}\\s*(?:${NUM_TOKEN}(?![\\d${FRACTIONS}]))?)+)`, 'g');
  for (const m of all.matchAll(runRe)) {
    const n = (m[1].match(new RegExp(NUM_TOKEN, 'g')) || []).length;
    const end = m.index + m[0].length;
    if (/\(/.test(m[1]) && !STEP_AFTER.test(all.slice(end, end + 4))) add(n);
  }
  let bestN = 0, bestCount = 2;
  for (const [n, c] of tally) if (c > bestCount || (c === bestCount && n > bestN)) { bestN = n; bestCount = c; }
  return bestN || null;
}

/* ---------- Size lists ---------- */

// Regular expressions for a list of exactly `count` entries, one per list style.
// Group i+1 is the entry for size i. The last one is "loose": any mix of brackets, for
// patterns that print them unevenly ("40 (40) 40 (42) (46) (46) 46 (46) 46"). Cached.
const listRegexCache = new Map();
function sizeListRegexes(count) {
  if (listRegexCache.has(count)) return listRegexCache.get(count);
  const T = NUM_TOKEN, TN = NUM_TOKEN_NO_COMMA;
  const end = `(?![\\d${FRACTIONS}])`;
  // Not followed by another "(n)" (that would make it the start of a longer list).
  // "[…]" after it is fine: that's usually the metric version, "65¾" [165 cm]".
  // Nor by ", 92 (96)": the next group of a list split with commas.
  const noMore = `(?!\\s*${QUOTE}\\s*,?\\s*\\(\\s*[\\d${FRACTIONS}${DASHES}]|\\s*${QUOTE}\\s*,\\s*${TN}\\s*${QUOTE}\\s*\\(\\s*[\\d${FRACTIONS}${DASHES}])`;
  // Patterns with many sizes often split their lists into groups with commas:
  // "76 (80) 84 (88), 92 (96) 100 (104), …" or "92, (96) 98". Not for a few sizes, where
  // "Rows 1, 3 (5)" is far more likely to be a sentence.
  const sep = count >= 6 ? `\\s*${QUOTE}\\s*,?\\s*` : `\\s*${QUOTE}\\s*`;
  const regexes = [];
  // a (b) c (d) e
  const alt = [];
  for (let i = 0; i < count; i++) alt.push(i % 2 ? `\\(\\s*(${T})\\s*${QUOTE}\\s*\\)` : `(${T})${end}`);
  regexes.push(new RegExp(LIST_START + alt.join(sep) + noMore, 'gd'));
  if (count >= 3) {
    const rest = Array.from({ length: count - 2 }, () => `\\s*[,;]\\s*(${TN})`).join('');
    // a (b, c, d)
    regexes.push(new RegExp(`${LIST_START}(${TN})\\s*${QUOTE}\\s*\\(\\s*(${TN})${rest}\\s*${QUOTE}\\s*\\)`, 'gd'));
    // a [b:c:d]  or  a [b, c, d]
    const restB = Array.from({ length: count - 2 }, () => `\\s*[:,;/]\\s*(${TN})`).join('');
    regexes.push(new RegExp(`${LIST_START}(${TN})\\s*${QUOTE}\\s*\\[\\s*(${TN})${restB}\\s*${QUOTE}\\s*\\]`, 'gd'));
  } else {
    regexes.push(new RegExp(`${LIST_START}(${TN})\\s*${QUOTE}\\s*\\[\\s*(${TN})\\s*${QUOTE}\\s*\\]`, 'gd'));
  }
  // loose: each entry may or may not be in brackets (checked further in findSizeLists)
  // (the first entry is never in brackets, so a match can't start halfway through a list)
  const loose = [`(${T})${end}`, ...Array.from({ length: count - 1 }, () => `(?:\\(\\s*(${T})\\s*${QUOTE}\\s*\\)|(${T})${end})`)].join(sep);
  const re = new RegExp(LIST_START + loose + noMore, 'gd');
  re.loose = true;
  regexes.push(re);
  listRegexCache.set(count, regexes);
  return regexes;
}

const NUMBER_BEFORE = new RegExp(`[\\d${FRACTIONS}]["”″]?\\s+$`);
const TAIL_OF_LIST = new RegExp(`\\(\\s*[\\d${FRACTIONS}${DASHES}][^()]{0,8}\\)\\s*["”″]?\\s*,?\\s*$`);

// Every size list of `count` entries in str: [{ start, end, entries: [{ start, end, text }], loose }]
function findSizeLists(str, count, from = 0, to = str.length) {
  const lists = groupedLists(str, from, to).filter((g) => g.entries.length === count).map((g) => ({ ...g, loose: false }));
  const part = str.slice(0, to);
  for (const re of sizeListRegexes(count)) {
    re.lastIndex = from;
    let m;
    while ((m = re.exec(part))) {
      // In the loose style each entry has two groups (bracketed or not); keep whichever matched.
      const groups = m.indices.slice(1).filter(Boolean);
      const entries = groups.slice(0, count).map(([a, b]) => ({ start: a, end: b, text: str.slice(a, b) }));
      const start = entries[0].start;
      const listEnd = m.index + m[0].length;
      re.lastIndex = Math.max(re.lastIndex, entries[0].end);
      // Right after "(56) " means this is the tail end of a longer list, not a list of its own.
      if (TAIL_OF_LIST.test(str.slice(Math.max(0, start - 14), start))) continue;
      // Followed by another group, "(424, 452, 472, 500)": only the first part of a longer list.
      if (CONTINUES.test(str.slice(listEnd, listEnd + 80))) continue;
      if (STEP_AFTER.test(str.slice(listEnd, listEnd + 4))) continue;
      if (re.loose) {
        // Needs brackets around at least two entries (one for 2–3 sizes), and no "1-4" ranges,
        // so ordinary numbers in a sentence aren't taken for a list.
        const brackets = (m[0].match(/\(/g) || []).length;
        if (brackets < (count <= 3 ? 1 : 2)) continue;
        if (NUMBER_BEFORE.test(str.slice(Math.max(0, start - 6), start))) continue; // "47 " before it: mid-list
        if (entries.some((e) => isDash(e.text) && /\d\s*$/.test(str.slice(Math.max(0, e.start - 2), e.start)))) continue;
      }
      if (!lists.some((l) => start < l.end && listEnd > l.start)) lists.push({ start, end: listEnd, entries, loose: !!re.loose });
    }
  }
  return lists.sort((a, b) => a.start - b.start);
}

// How far a "Sizes … only" section's lists are looked for (characters).
const SECTION_REACH = 1500;

// For a "Sizes …" heading's names, which entries of a full list they stand for:
// "– (–) M (L) XL" → [2, 3, 4]; "XS,S,M" → [0, 1, 2]. null if it isn't about these sizes.
function sectionPositions(names, count, labels) {
  if (names.length > count) return null;
  const find = (x) => (labels ? labels.findIndex((l) => l.toUpperCase() === x.toUpperCase()) : -1);
  if (labels && !names.every((x) => isDash(x) || find(x) >= 0)) return null;
  if (names.length === count) return names.map((x, i) => (isDash(x) ? -1 : i)).filter((i) => i >= 0);
  if (!labels) return null;
  return names.filter((x) => !isDash(x)).map(find);
}

// The size names of the last "Sizes … only" heading on a page, so its section can carry on
// onto the next page. null if the page has none, or ends with the main size line.
function lastSectionNames(str, size) {
  const headings = sizeHeadings(str).filter((h) => !h.skip);
  const last = headings[headings.length - 1];
  if (!last) return null;
  const names = last.labels.map((l) => l.label);
  const positions = sectionPositions(names, size.count, size.labels && size.labels.length === size.count ? size.labels : null);
  return positions && positions.length < size.count && str.length - last.start < SECTION_REACH * 2 ? names : null;
}

// Runs like "4 (4) 5 (5) 6 (6) 7 (7) (8)" that look like size lists, of any length.
const SIZE_RUN = new RegExp(`${LIST_START}(${NUM_TOKEN}${QUOTE}(?:\\s*\\(\\s*${NUM_TOKEN}\\s*${QUOTE}\\s*\\)|\\s+${NUM_TOKEN}(?![\\d${FRACTIONS}])${QUOTE}){2,})`, 'gd');

/*
 * Everything to mark on one page for your size.
 * size = { count, index, labels? }. Returns [{ start, end, kind, text?, list? }] where kind is
 *   'mine'  — your number (list is the whole list it's in, for working out what it means)
 *   'label' — your size's name in a "Sizes …" heading
 *   'skip'  — your entry is "–", or a "Sizes … only" section that isn't for your size
 *   'check' — looks like a size list but doesn't have one number per size (a pattern typo?)
 */
function findSizeHits(str, size) {
  const { count, index } = size;
  const labels = size.labels && size.labels.length === count ? size.labels : null;
  const myLabel = labels ? labels[index].toUpperCase() : null;
  const hits = [];
  const headings = sizeHeadings(str);
  const headingEnd = (h) => h.labels[h.labels.length - 1].end;
  const inHeading = (r) => headings.some((h) => r.start < headingEnd(h) && r.end > h.start);
  const taken = (r) => hits.some((x) => { const a = x.list || x; return r.start < a.end && r.end > a.start; });
  const addList = (list, at) => {
    const e = list.entries[at];
    hits.push({ start: e.start, end: e.end, kind: isDash(e.text) ? 'skip' : 'mine', text: e.text, list });
  };

  for (const list of findSizeLists(str, count)) {
    if (!inHeading(list)) addList(list, index); // "Sizes 1(2)3" is the size names, not a list of numbers
  }

  // Lists in a section for some sizes have one entry per size it names, until the next
  // "Sizes" heading. In a section that isn't for you, they're marked as not yours.
  const sectionLists = (positions, from, to) => {
    if (positions.length < 2 || positions.length === count) return;
    const at = positions.indexOf(index);
    for (const list of findSizeLists(str, positions.length, from, to)) {
      if (inHeading(list) || taken(list)) continue;
      if (at >= 0) addList(list, at);
      else hits.push({ start: list.start, end: list.end, kind: 'skip', list });
    }
  };

  // A section that started on the previous page (size.carry = its size names).
  if (size.carry) {
    const positions = sectionPositions(size.carry, count, labels);
    if (positions) sectionLists(positions, 0, Math.min(headings.length ? headings[0].start : str.length, SECTION_REACH));
  }

  // "Sizes …" headings: the main size line, and sections for only some sizes
  // ("Sizes XS (S) M ONLY:", "Sizes – (–) – (L) XL ONLY:", "sizes XS,S,M,L:").
  headings.forEach((h, n) => {
    const positions = sectionPositions(h.labels.map((l) => l.label), count, labels);
    if (!positions) return;
    const at = positions.indexOf(index);
    if (h.skip) { // "skip rnd size XS, S": not yours to work if your size is named; no section
      if (at >= 0) hits.push({ start: h.start, end: headingEnd(h), kind: 'skip' });
      return;
    }
    if (at < 0) hits.push({ start: h.start, end: headingEnd(h), kind: 'skip' });
    else {
      const mine = h.labels.length === count ? h.labels[index] : h.labels.find((l) => l.label.toUpperCase() === myLabel);
      hits.push({ start: mine.start, end: mine.end, kind: 'label' });
    }
    const next = headings[n + 1];
    sectionLists(positions, headingEnd(h), Math.min(next ? next.start : str.length, headingEnd(h) + SECTION_REACH));
  });

  // Anything else that looks like a size list, but with the wrong number of entries.
  for (const m of str.matchAll(SIZE_RUN)) {
    const [a, b] = m.indices[1];
    const run = { start: a, end: b };
    const entries = (m[1].match(new RegExp(NUM_TOKEN, 'g')) || []).length;
    const brackets = (m[1].match(/\(/g) || []).length;
    if (entries < 3 || brackets < 2 || inHeading(run) || taken(run)) continue;
    hits.push({ start: a, end: b, kind: 'check' });
  }
  return hits.sort((a, b) => a.start - b.start);
}

/* ---------- Is there a pattern to read? ---------- */

// False for a scanned PDF (pictures only) and for a web page that was saved blank: just its title
// and the "Saved from …" line that tools/web_to_pdf.py adds. The shortest real pattern so far has
// over 1,200 letters; the blank saves have about 130.
function hasPatternText(pages) {
  const text = pages.join(' ').replace(/Saved from\s+\S+/gi, '');
  return text.replace(/\s/g, '').length > 200;
}

/* ---------- Gauge ("18 sts and 28 rows = 4"", "28 st x 40 rows for 10x10cm") ---------- */

function parseGauge(text) {
  const n = '(\\d+(?:[.,]\\d+)?)';
  const re = new RegExp(`${n}\\s*(?:sts?|stitches)\\.?\\s*(?:and|x|&|,|by|\\/|\\+)\\s*${n}\\s*(?:rows?|rounds?|rnds?)\\b[^.;]{0,45}?${n}\\s*(?:x\\s*\\d+(?:[.,]\\d+)?\\s*)?("|”|″|in(?:ch(?:es)?)?\\b|cm\\b)`, 'i');
  const m = text.match(re);
  if (!m) return null;
  const f = (s) => parseFloat(s.replace(',', '.'));
  return { sts: f(m[1]), rows: f(m[2]), per: f(m[3]), unit: /cm/i.test(m[4]) ? 'cm' : 'in' };
}

/* ---------- What a number means ---------- */

/*
 * Given a page's text and one of your numbers in it (a 'mine' hit from findSizeHits),
 * suggests what to do with it. `hits` are all hits on the page (to find a "… times" that
 * goes with an "every N rounds"). Returns { value, quote, suggestions: [...] }.
 *   { type: 'repeat', name, max, times, more }   "Repeat Rounds 1-4, 15 more times"
 *   { type: 'every', name, max, times }          "decrease every 4 rounds 10 times"
 *   { type: 'rows', rows }                       "work 34 rounds"
 *   { type: 'length', length, unit }             "until sleeve measures 11¾""
 *   { type: 'stitches', sts }                    "240 sts"
 */
function explainNumber(str, hit, hits = []) {
  const value = sizeValue(hit.text);
  const list = hit.list || { start: hit.start, end: hit.end };
  const before = str.slice(Math.max(0, list.start - 90), list.start);
  const after = str.slice(list.end, list.end + 60);
  const sentenceStart = Math.max(before.lastIndexOf('. ') + 1, 0);
  // The sentence, with the whole size list and your number in «»: "Repeat Rounds 1-4, 12 (14) «15» (16) 17 more times"
  const listText = str.slice(list.start, hit.start) + '«' + hit.text + '»' + str.slice(hit.end, list.end);
  const quote = (before.slice(sentenceStart) + listText + after.split(/\.\s/)[0]).replace(/\s+/g, ' ').trim();
  const suggestions = [];
  if (value === null) return { value, quote, suggestions };
  const whole = Number.isInteger(value);

  // "N more times", "N times more", and "another N times" all mean N + 1 repeats in all.
  const timesMatch = after.match(/^\s*(more\s+)?times?\b(\s+more\b)?/i);
  const rowsMatch = after.match(/^\s*(?:more\s+)?(rows?|rounds?|rnds?)\b/i);
  if (timesMatch && whole) {
    const more = !!(timesMatch[1] || timesMatch[2]) || /\banother\s*$/i.test(before);
    const range = before.match(/(rows?|rounds?|rnds?)\s+(\d+)\s*(?:[-–]|to|through)\s*(\d+)\s*,?\s*(?:\w+\s*){0,2}$/i);
    const max = range ? Number(range[3]) - Number(range[2]) + 1 : null;
    const unit = range ? range[1].replace(/s$/i, '').toLowerCase() : 'round';
    const name = range ? `Repeat ${range[1][0].toUpperCase()}${range[1].slice(1).toLowerCase().replace(/s?$/, 's')} ${range[2]}–${range[3]}` : 'Repeat';
    suggestions.push({ type: 'repeat', name, max, times: value + (more ? 1 : 0), more, unit });
  } else if (rowsMatch && whole) {
    const every = /every\s*(?:other\s*)?$/i.test(before);
    if (every) {
      const verb = (before.match(/(decrease|increase|dec|inc)/gi) || []).pop();
      const name = verb ? `${/^dec/i.test(verb) ? 'Decrease' : 'Increase'} every ${value} ${rowsMatch[1].replace(/s$/i, '')}s` : `Every ${value} rows`;
      // "… every 4 rounds 10 (11) 12 times": your entry of the next list, if it's followed by "times".
      const nextHit = hits.find((h) => h.list && h.kind === 'mine' && h.list.start > list.end && h.list.start - list.end < 80);
      const times = nextHit && /^\s*(?:more\s+)?times?\b/i.test(str.slice(nextHit.list.end, nextHit.list.end + 15)) ? sizeValue(nextHit.text) : null;
      suggestions.push({ type: 'every', name, max: value, times });
    } else {
      suggestions.push({ type: 'rows', rows: value });
    }
  } else if (/^\s*(?:["”″]|in\b|inch|cm\b)/i.test(after) || /^\s*["”″]/.test(str.slice(hit.end, hit.end + 2))) {
    const unit = /^\s*cm/i.test(after) ? 'cm' : 'in';
    suggestions.push({ type: 'length', length: value, text: hit.text, unit });
  } else if (/^\s*(?:sts?|stitches)\b/i.test(after) && whole) {
    suggestions.push({ type: 'stitches', sts: value });
  }
  return { value, quote, suggestions };
}

// Lets the test runner (Node) load this file too; in the browser these are plain globals.
if (typeof module !== 'undefined') {
  module.exports = { hasPatternText, sizeValue, labelKind, readLabels, sizeHeadings, detectSizeInfo, mostCommonListLength, sizeListRegexes, findSizeLists, findSizeHits, sectionPositions, lastSectionNames, parseGauge, explainNumber, escapeRegex };
}
