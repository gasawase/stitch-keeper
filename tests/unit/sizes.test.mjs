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

test('size names in slash pairs: "S/M (L/1X, 2X/3X)" is three sizes, not S, M, L', () => {
  // Folklore Cardigan: choosing the 2nd size must give L/1X, not "M"
  assert.deepEqual(names(S.readLabels('S/M (L/1X, 2X/3X)  Finished Bust  About 45 (53, 60) in.', 0)), ['S/M', 'L/1X', '2X/3X']);
  assert.deepEqual(names(S.readLabels('XS/S, M/L, XL/2XL: cast off', 0)), ['XS/S', 'M/L', 'XL/2XL']);
  // a plain slash list is still one size per name
  assert.deepEqual(names(S.readLabels('S/M/L  Finished', 0)), ['S', 'M', 'L']);
  const info = S.detectSizeInfo(['SIZES  S/M (L/1X, 2X/3X)  Finished Bust About 45 (53, 60) in. Cast on 88 (104, 120) sts. Work 10 (12, 14) rows. K2 (4, 6).']);
  assert.deepEqual(info, { labels: ['S/M', 'L/1X', '2X/3X'], count: 3 });
});

test('sizes named by letter, "A (B) C (D), E (F) G (H)", and lists grouped with commas', () => {
  // Nova and Haze: 12 and 11 sizes; reading them as 4 or 5 marked three numbers in every list
  const page = 'Size: A (B) C (D), E (F) G (H)  Chest measurement (cm): 75-80. '
    + 'Cast on 72 (76) 80 (84), 88 (92) 96 (100) sts. Knit 30 (31) 32 (34), 35, (37) 38 (39) sts. Total 1,050 (1,100) 1,200 (1,325), 1,425 (1,550) 1,600 (1,700) m.';
  const info = S.detectSizeInfo([page]);
  assert.deepEqual(info, { labels: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], count: 8 });
  assert.deepEqual(mineAt(page, { ...info, index: 1 }), ['76', '31', '1,100']);
  assert.deepEqual(mineAt(page, { ...info, index: 5 }), ['92', '37', '1,550']);
  // sections for some of the letter sizes
  assert.deepEqual(names(S.readLabels('J and K will work the following rounds', 0)), ['J', 'K']);
  assert.deepEqual(names(S.readLabels('B, G, H, and I will need to', 0)), ['B', 'G', 'H', 'I']);
  // backwards is not letter-named sizes, and one letter alone is not a heading
  assert.deepEqual(names(S.readLabels('M (L) XL', 0)), ['M', 'L', 'XL']);
  assert.equal(S.sizeHeadings('in my Size D sample garment').length, 0);
});

test('commas inside a list are only allowed for many sizes', () => {
  // "Rows 1, 3 (5)" in a 3-size pattern is a sentence, not a size list
  assert.deepEqual(mineAt('Work Rows 1, 3 (5) as set.', { count: 3, index: 1 }), []);
  // a list that carries on after a comma is not a list of its own
  assert.deepEqual(mineAt('76 (80) 84 (88), 92 (96) 100 (104)', { count: 4, index: 1 }), []);
});

test('one list in several bracket groups: (…) […] {…}', () => {
  const seven = { count: 7, index: 4 };
  assert.deepEqual(mineAt('Cast on 40 (44, 48, 52) [56, 60, 64] sts.', seven), ['56']);
  assert.deepEqual(mineAt('Materials: 8, (8, 9, 10) [11, 12, 13] skeins', seven), ['11']);
  // Hold the Line: "Work rounds 1-4, 7 (8, 9, 10) (-, -, -, -)": the 4 of "1-4" is not an entry
  const eight = (index) => ({ count: 8, index });
  const reps = 'Work rounds 1-4, 7 (8, 9, 10) (-, -, -, -) more times.';
  assert.deepEqual(mineAt(reps, eight(3)), ['10']);
  assert.deepEqual(S.findSizeHits(reps, eight(5)).map((h) => h.kind), ['skip']);
  assert.deepEqual(mineAt('have 336 (356, 376, 404) (424, 452, 472, 500) sts', eight(5)), ['452']);
  assert.deepEqual(mineAt('2 (2, 2, 2) {3, 3, 3} [3, 3, 3] balls', { count: 10, index: 8 }), ['3']);
  assert.deepEqual(mineAt('CO 94, 108 (120, 134, 154, 168){188, 194, 210, 212} sts', { count: 10, index: 6 }), ['188']);
  // the number of sizes comes from the whole list, not its first group
  const lists = 'cast on 42 (48, 48, 50) [52, 54, 54] st. 0 (1, 1, 1) [1, 1, 1] times. 14 (14, 14, 15) [16, 17, 17] times.';
  assert.equal(S.mostCommonListLength([lists]), 7);
});

test('the first group of a longer list is never marked on its own', () => {
  // Hold the Line: a "Sizes 1, 2, 3, 4" section made "336 (356, 376, 404)" a 4-size list, and
  // size 4 was told its own number wasn't for it
  const str = 'Sizes 1, 2, 3, 4 Work rounds 1-4. You should now have 336 (356, 376, 404) (424, 452, 472, 500) sts.';
  const labels = ['1', '2', '3', '4', '5', '6', '7', '8'];
  assert.deepEqual(S.findSizeHits(str, { count: 8, index: 3, labels }).map((h) => [h.kind, h.text]), [['label', undefined], ['mine', '404']]);
  assert.deepEqual(mineAt('336 (356, 376, 404) (424, 452, 472, 500)', { count: 4, index: 1 }), []);
  assert.deepEqual(mineAt('64 (72, 80, 88) [96, 104, 112] st', { count: 4, index: 1 }), []);
});

test('stitch counts after numbered steps are not size lists', () => {
  // pocket chicken (one size): "1: k10 (10) 2: …" was read as 3 sizes, and 11 numbers were marked
  const page = 'Rounds: 1: k10 (10) 2: (k1, m1l, k3, m1r, k1)*2 (14) 3: k14 (14) 4: (k1, m1l, k5, m1r, k1)*2 (18) 5: k18 (18) 6: k18 (18) 7: k18 (18) 8: k18 (18) '
    + '11. k7, k2tog (8) 12. k8 (8) 13. k8 (8) 14. k8 (8)';
  assert.equal(S.detectSizeInfo([page]), null);
  assert.deepEqual(mineAt(page, { count: 3, index: 1 }), []);
  // a list at the end of a sentence is still a list
  assert.deepEqual(mineAt('Cast on 80 (88) 96. Join to work in the round.', { count: 3, index: 1 }), ['88']);
});

test('baby to adult: "sizing: 0-6 mo (6-12 mo, … Adult XS, S, SM, M, ML, …)", up to 20 sizes', () => {
  // HARVEST has 19 sizes: more than the old limit of 15, so its lists were thrown out
  const NINETEEN = ['0-6 mo', '6-12 mo', '1-2 yrs', '2-4 yrs', '4-6 yrs', '6-8 yrs', '8-10 yrs', 'XS', 'S', 'SM', 'M', 'ML', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', '6XL'];
  const heading = 'sizing: 0-6 mo (6-12 mo, 1-2 yrs, 2-4 yrs, 4-6 yrs, 6-8 yrs, 8-10 yrs, Adult XS, S, SM, M, ML, L, XL, XXL, 3XL, 4XL, 5XL, 6XL). Sizes listed in this order';
  assert.deepEqual(S.sizeHeadings(heading).map((h) => names(h.labels)), [NINETEEN]);
  const list = 'cast on 10 (10, 12, 12, 14, 14, 14, 14, 14, 16, 16, 16, 16, 18, 18, 18, 18, 18, 18) sts';
  const info = S.detectSizeInfo([`${heading} ${list}. ${list}. ${list}.`]);
  assert.deepEqual(info, { labels: NINETEEN, count: 19 });
  assert.deepEqual(mineAt(list, { ...info, index: 3 }), ['12']);
  // "size SM (37”)" in a sentence is not a heading (SM, then a measurement)
  assert.equal(S.sizeHeadings('Nina is wearing a size SM (37”) with 2” of negative ease').length, 0);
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

test('a scanned PDF, or a web page saved blank, has no pattern text', () => {
  assert.equal(S.hasPatternText(['', ' ', '']), false);
  // Better Dorm Boots: only the title and the "Saved from" line came out
  assert.equal(S.hasPatternText(['Better Dorm Boots - Free Knitting Pattern!  Saved from https://example.blogspot.com/2016/09/better-dorm-boots-free-knitting-pattern.html']), false);
  // a short real pattern is readable
  assert.equal(S.hasPatternText(['Sampler scarf. Cast on 40 sts. Rows 1-10: knit. Rows 11-20: *k2, p2; rep from *. Rows 21-30: seed stitch. Repeat rows 1-30 until the scarf measures 150 cm. Bind off loosely and weave in the ends. Block to measurements. '
    + 'Yarn: 2 skeins of worsted weight wool. Needles: 5 mm straight needles. Gauge: 18 sts and 24 rows = 10 cm in stockinette stitch.']), true);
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
  assert.deepEqual(S.parseGauge('GAUGE 16 sts + 22 rows = about 4 in. (10 cm) in pattern'), { sts: 16, rows: 22, per: 4, unit: 'in' });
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

test('"N times more" and "another N times" also mean N + 1 repeats', () => {
  // THE INDOORSY SOCKS: the size 1 heel flap counter was one repeat (two rows) short
  const four = 'Rep Rows 1-2, 8 (9, 9, 10) times more – 18 (20, 20, 22) sts.';
  assert.deepEqual(explain(four, 0, 4).suggestions, [{ type: 'repeat', name: 'Repeat Rows 1–2', max: 2, times: 9, more: true, unit: 'row' }]);
  assert.equal(explain('Repeat rows 3 and 4 another 4 (5) 6 times.', 1, 3).suggestions[0].times, 6);
  // plain "N times" is still N
  assert.equal(explain('Repeat Rows 1-2, 8 (9) 10 times.', 1, 3).suggestions[0].times, 9);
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

test('"skip rnd size XS, S" chart notes: skipped for the sizes named, nothing for the rest', () => {
  // Lopi Gjöf: these were read as sections *for* XS and S, the wrong way round
  const seven = { count: 7, labels: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'] };
  const str = '48 skip rnd size XS, S 47 skip rnd size XS, S, M, L, XL, 2XL 46 45';
  assert.deepEqual(S.findSizeHits(str, { ...seven, index: 1 }).map((h) => h.kind), ['skip', 'skip']);
  assert.deepEqual(S.findSizeHits(str, { ...seven, index: 4 }).map((h) => [h.kind, str.slice(h.start, h.end)]), [['skip', 'size XS, S, M, L, XL, 2XL']]);
  assert.deepEqual(S.findSizeHits(str, { ...seven, index: 6 }), []);
  assert.equal(S.lastSectionNames(str, { ...seven, index: 6 }), null);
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
