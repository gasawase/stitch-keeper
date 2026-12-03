// Unit tests for sizes.js: reading sizes, size lists, gauge and what a number means.
// The example text comes from the styles used in real patterns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../sizes.js');
const NINE = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
const names = (labels) => labels.map((l) => l.label);
const mineAt = (str, size) => S.findSizeHits(str, size).filter((h) => h.kind === 'mine').map((h) => h.text);

test('sizeValue reads whole numbers, fractions and decimal commas', () => {
  assert.equal(S.sizeValue('15'), 15);
  assert.equal(S.sizeValue('40¾'), 40.75);
  assert.equal(S.sizeValue('½'), 0.5);
  assert.equal(S.sizeValue('8,6'), 8.6);
  assert.equal(S.sizeValue('42.5'), 42.5);
  assert.equal(S.sizeValue('–'), null);
});

test('size names: "Sizes XS (S) M (L) …" with or without a dash after Sizes', () => {
  assert.deepEqual(names(S.readLabels('XS (S) M (L) XL (2XL) 3XL (4XL) 5XL  Finished Bust', 0)), NINE);
  assert.deepEqual(S.sizeHeadings('Sizes - XS (S) M (L) XL (2XL) 3XL (4XL) 5XL  Finished').map((h) => names(h.labels)), [NINE]);
});

test('size names: "1(2)3" with no spaces, and "XS,S,M,L:"', () => {
  assert.deepEqual(names(S.readLabels('1(2)3  For a foot', 0)), ['1', '2', '3']);
  assert.deepEqual(names(S.readLabels('XS,S,M,L: cast off', 0)), ['XS', 'S', 'M', 'L']);
  assert.deepEqual(names(S.readLabels('XS, S and M only', 0)), ['XS', 'S', 'M']);
});

test('a needle size is not mistaken for a size list', () => {
  // "(US Size 6) 16" circular" is a needle size and a cable length
  assert.equal(S.sizeHeadings('5 mm (US Size 6) 16" circular needles').length, 0);
  assert.equal(S.sizeHeadings('Needle Size - 4 mm (US Size 6)').length, 0);
});

test('detectSizeInfo: main size line wins over shorter "Sizes … ONLY" headings', () => {
  const info = S.detectSizeInfo([
    'Sizes XS (S) M (L) XL (2XL) 3XL (4XL) 5XL  Bust 40¾ (44½) 47 (50¾) 53¼ (56) 59½ (63) 65¾"',
    'Sizes XS (S) M (L) ONLY: Break yarn. K 69 (77) 81 (85) 85 (85) 85 (89) 89 sts.',
  ]);
  assert.deepEqual(info, { labels: NINE, count: 9 });
});

test('detectSizeInfo: sizes only in a table, lists in [a:b:c] style', () => {
  const page = 'measurements XS S M L XL 71 81 91 101 111 cast on 58[64:74:84:94] stitches. '
    + '(66[72:78:86:92] stitches). until 41[42:42:42.5:43]cm. sizes XS,S,M: cast off 24[27:30] stitches.';
  assert.deepEqual(S.detectSizeInfo([page]), { labels: ['XS', 'S', 'M', 'L', 'XL'], count: 5 });
});

test('detectSizeInfo: unsized patterns give null', () => {
  assert.equal(S.detectSizeInfo(['Cast on 64 sts. Knit 10 rounds. Work Round 1 of the chart 4 times.']), null);
});

test('size lists: alternating, no spaces, decimal commas, fractions, dashes', () => {
  assert.deepEqual(mineAt('K13 (13) 15 (15) 17 (19) 23 (23) 25 sts', { count: 9, index: 2 }), ['15']);
  assert.deepEqual(mineAt('Cast on 48(52)56 st, k24(26)28 st, 8(8,6)9,4inches', { count: 3, index: 1 }), ['52', '26', '8,6']);
  assert.deepEqual(mineAt('until 40¾ (42¾) 44¾ (46¾) 48¾ (50¾) 52¾ (54¾) 56¾" long', { count: 9, index: 1 }), ['42¾']);
  const dash = S.findSizeHits('Repeat Rounds 1-4, – (–) – (–) 0 (1) 2 (2) 3 more times', { count: 9, index: 2 });
  assert.equal(dash.length, 1);
  assert.equal(dash[0].kind, 'skip');
});

test('size lists: "a (b, c, d)" and "a[b:c:d]" styles', () => {
  assert.deepEqual(mineAt('Cast on 64 (72, 80, 88, 96) sts', { count: 5, index: 3 }), ['88']);
  assert.deepEqual(mineAt('cast on 58[64:74:84:94] stitches', { count: 5, index: 0 }), ['58']);
  assert.deepEqual(mineAt('measures 41[42:42:42.5:43]cm', { count: 5, index: 3 }), ['42.5']);
});

test('size lists: a longer list is not cut short, other numbers are left alone', () => {
  // 9 entries must not be read as a 5-size list
  assert.deepEqual(mineAt('40¾ (44½) 47 (50¾) 53¼ (56) 59½ (63) 65¾', { count: 5, index: 0 }), []);
  assert.deepEqual(mineAt('Gauge 18 sts and 28 rows = 4 x 4" [10 x 10 cm] on 5 mm (US 8) needles', { count: 5, index: 1 }), []);
  assert.deepEqual(mineAt('Work Rounds 1-4. Repeat 3 times.', { count: 3, index: 1 }), []);
});

test('the main size line marks your size name', () => {
  const hits = S.findSizeHits('Sizes XS (S) M (L) XL (2XL) 3XL (4XL) 5XL', { count: 9, index: 2, labels: NINE });
  assert.deepEqual(hits.map((h) => [h.kind, 'Sizes XS (S) M (L) XL (2XL) 3XL (4XL) 5XL'.slice(h.start, h.end)]), [['label', 'M']]);
});

test('"Sizes … ONLY" sections: yours is marked, others are marked as not yours', () => {
  const str = 'Sizes XS (S) M (L) ONLY: Break yarn. Sizes – (–) – (–) XL (2XL) 3XL (4XL) 5XL ONLY: Next, work increases.';
  const forM = S.findSizeHits(str, { count: 9, index: 2, labels: NINE });
  assert.deepEqual(forM.map((h) => h.kind), ['label', 'skip']);
  const forXL = S.findSizeHits(str, { count: 9, index: 4, labels: NINE });
  assert.deepEqual(forXL.map((h) => h.kind), ['skip', 'label']);
});

test('"sizes XS,S,M:" sections use lists with one entry per size they name', () => {
  const sizes = { count: 5, index: 2, labels: ['XS', 'S', 'M', 'L', 'XL'] };
  const str = 'sizes XS,S,M: cast off the remaining 24[27:30] stitches. sizes L,XL: k1, skp, knit to end.';
  const hits = S.findSizeHits(str, sizes);
  assert.deepEqual(hits.map((h) => [h.kind, h.text || str.slice(h.start, h.end)]), [['label', 'M'], ['mine', '30'], ['skip', 'sizes L,XL']]);
});

test('gauge in several wordings', () => {
  assert.deepEqual(S.parseGauge('Gauge 18 sts and 28 rows = 4 x 4" [10 x 10 cm] in stockinette'), { sts: 18, rows: 28, per: 4, unit: 'in' });
  assert.deepEqual(S.parseGauge('Gauge - 15 sts and 30 rows=4x4"/10x10 cm in half fisherman\'s rib'), { sts: 15, rows: 30, per: 4, unit: 'in' });
  assert.deepEqual(S.parseGauge('Gauge 28 st x 40 rows for 10x10cm (4x4in) square'), { sts: 28, rows: 40, per: 10, unit: 'cm' });
  assert.deepEqual(S.parseGauge('tension 13 stitches and 20 rows to a 10cm square'), { sts: 13, rows: 20, per: 10, unit: 'cm' });
  assert.equal(S.parseGauge('No gauge given here.'), null);
});

const explain = (str, index, count = 9) => {
  const hits = S.findSizeHits(str, { count, index });
  const first = hits.find((h) => h.kind === 'mine');
  return S.explainNumber(str, first, hits);
};

test('"Repeat Rounds 1-4, N more times" → a counter: 4 rounds per repeat, N + 1 repeats for your size', () => {
  const str = 'Rounds 3 and 4: Work as established. Repeat Rounds 1-4, 12 (14) 15 (16) 16 (16) 16 (17) 17 more times. 208 (240) 256 (272) 272 (272) 272 (288) 288 sts increased.';
  const forM = explain(str, 2);
  assert.equal(forM.value, 15);
  assert.deepEqual(forM.suggestions, [{ type: 'repeat', name: 'Repeat Rounds 1–4', max: 4, times: 16, more: true, unit: 'round' }]);
  assert.ok(forM.quote.includes('Repeat Rounds 1-4, 12 (14) «15» (16) 16 (16) 16 (17) 17 more times'), forM.quote);
  assert.equal(explain(str, 0).suggestions[0].times, 13); // XS: 12 more times
  assert.equal(explain(str, 8).suggestions[0].times, 18); // 5XL: 17 more times
});

test('"every N rounds … M times" → a decrease counter with a reminder', () => {
  const str = 'Work decrease round every 6 (5) 4 (4) 3 rounds 8 (9) 10 (11) 12 times.';
  const r = explain(str, 2, 5);
  assert.deepEqual(r.suggestions, [{ type: 'every', name: 'Decrease every 4 rounds', max: 4, times: 10 }]);
});

test('rows, lengths and stitch counts', () => {
  assert.equal(explain('Work 30 (32) 34 rounds even.', 2, 3).suggestions[0].type, 'rows');
  assert.deepEqual(explain('until sleeve measures 11¾ (12) 12¼ (12½) 13" from underarm', 2, 5).suggestions,
    [{ type: 'length', length: 12.25, text: '12¼', unit: 'in' }]);
  assert.equal(explain('until it measures 30 (32) 34 cm', 1, 3).suggestions[0].unit, 'cm');
  assert.deepEqual(explain('Cast on 80 (88) 96 sts.', 1, 3).suggestions, [{ type: 'stitches', sts: 88 }]);
});

test('a list followed by its metric version in [brackets] is still found', () => {
  const str = 'Finished Bust 40¾ (44½) 47 (50¾) 53¼ (56) 59½ (63) 65¾"  [102 (111) 118 (127) 133.5 (140) 149 (158) 165 cm]';
  assert.deepEqual(mineAt(str, { count: 9, index: 2 }), ['47', '118']);
});

test('a list with uneven brackets but one number per size is still found', () => {
  assert.deepEqual(mineAt('in grey brown 4 (4) 5 (5) 6 (6) 7 (7) (8) skeins', { count: 9, index: 8 }), ['8']);
  assert.deepEqual(mineAt('have been made =40 (40) 40 (42) (46) (46) 46 (46) 46 sts remain', { count: 9, index: 3 }), ['42']);
  assert.deepEqual(mineAt('have been made =40 (40) 40 (42) (46) (46) 46 (46) 46 sts remain', { count: 9, index: 4 }), ['46']);
});

test('a size list with the wrong number of entries is flagged to check, not guessed', () => {
  // 8 numbers for 9 sizes
  const hits = S.findSizeHits('in grey brown 4 (4) 5 (5) 6 (6) 7 (8) skeins', { count: 9, index: 8 });
  assert.deepEqual(hits.map((h) => h.kind), ['check']);
  // ordinary sentences are not flagged
  assert.deepEqual(S.findSizeHits('Work Rounds 1-4, then 2 more rounds (6 rounds total). K2 (RS).', { count: 9, index: 2 }), []);
});

test('"Sizes – (–) – (L) XL ONLY" sections use lists with one entry per size they name', () => {
  const five = { count: 5, labels: ['XS', 'S', 'M', 'L', 'XL'] };
  const str = 'Sizes – (–) – (L) XL ONLY: Work increases a total of 2 (3) times.';
  assert.deepEqual(S.findSizeHits(str, { ...five, index: 4 }).map((h) => [h.kind, h.text || str.slice(h.start, h.end)]), [['label', 'XL'], ['mine', '3']]);
  assert.deepEqual(S.findSizeHits(str, { ...five, index: 1 }).map((h) => h.kind), ['skip', 'skip']); // heading and its list
});

test('a "Sizes … only" section that runs onto the next page still applies there', () => {
  const nine = { count: 9, labels: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'] };
  const page1 = 'Sizes XL (2XL) 3XL (4XL) 5XL will now work the yoke with raglan increases on body only.';
  const carry = S.lastSectionNames(page1, { ...nine, index: 2 });
  assert.deepEqual(carry, ['XL', '2XL', '3XL', '4XL', '5XL']);
  const page2 = 'Work raglan increases at body only a total of 2 (3) 4 (5) 9 times.';
  const forM = S.findSizeHits(page2, { ...nine, index: 2, carry });
  assert.deepEqual(forM.map((h) => h.kind), ['skip']); // M doesn't work this section
  const for3XL = S.findSizeHits(page2, { ...nine, index: 6, carry });
  assert.deepEqual(for3XL.map((h) => [h.kind, h.text]), [['mine', '4']]);
  // the main size line doesn't carry over
  assert.equal(S.lastSectionNames('Sizes XS (S) M (L) XL (2XL) 3XL (4XL) 5XL', { ...nine, index: 2 }), null);
});

test('detectSizeInfo: older patterns’ ways of giving the sizes', () => {
  assert.deepEqual(S.vintageSizeNames('To fit bust 32 (34, 36, 38) in. Actual measurement 34 (36, 38, 40) in.'), [['32 bust', '34 bust', '36 bust', '38 bust']]);
  assert.deepEqual(S.vintageSizeNames('To fit chest 81 (86, 91) cm'), [['81 chest', '86 chest', '91 chest']]);
  assert.deepEqual(S.vintageSizeNames('Directions are for size 12. Changes for sizes 14 and 16 are in parentheses.'), [['12', '14', '16']]);
  assert.deepEqual(S.vintageSizeNames('Directions are given for the smallest size 10; changes for the larger sizes 12, 14 and 16 are in brackets.'), [['10', '12', '14', '16']]);
  assert.deepEqual(S.vintageSizeNames('Knit to fit snugly.'), []);
  const info = S.detectSizeInfo([
    'Directions are for size 12. Changes for sizes 14 and 16 are in parentheses.\nCast on 88 (96, 104) sts. Work 10 (12, 14) rows. Knit 20 (22, 24) sts. Purl 3 (4, 5) rows.',
  ]);
  assert.deepEqual(info, { labels: ['12', '14', '16'], count: 3 }, 'and they become the size names');
  const bust = S.detectSizeInfo(['To fit bust 32 (34, 36, 38) in\nCast on 88 (96, 104, 112) sts. Work 1 (2, 3, 4) rows. Knit 5 (6, 7, 8).']);
  assert.deepEqual(bust.labels, ['32 bust', '34 bust', '36 bust', '38 bust']);
});

