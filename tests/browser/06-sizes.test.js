// Your size: finding the sizes in a pattern, highlighting your numbers in every list style,
// "Sizes … ONLY" sections, and tapping a number to set up a counter or row goal.

/* ----- Sweater: "XS (S) M (L) XL" lists ----- */
await newProject('Sweater');
await attach(await fixture('sweater.pdf'));
const pat = current().pattern;
eq(pat.sizes, ['XS', 'S', 'M', 'L', 'XL'], 'sizes read from "Sizes XS (S) M (L) XL"');
eq(pat.sizeCount, 5, 'size count saved');
eq(pat.gauge, { sts: 18, rows: 28, per: 4, unit: 'in' }, 'gauge read from the pattern');
ok(pat.noText === false && pat.analyzed === ANALYSIS_VERSION, 'pattern text was read');

q('#pattern-back').click(); await wait(200);
eq(text('.size-btn'), 'Choose your size', 'project screen offers "Choose your size"');
q('.size-btn').click(); await wait(30);
eq(qa('.size-choice').length, 5, 'size dialog lists the 5 sizes');
ok(q('#size-manual').hidden, 'no manual entry needed');
qa('.size-choice input')[2].checked = true;
q('#size-form').requestSubmit(); await wait(30);
eq(current().size, { count: 5, index: 2, highlight: true, others: 'fade' }, 'size M saved, with other sizes faded by default');
eq(text('.size-btn'), 'Your size: M', 'project screen shows "Your size: M"');

openPattern(current().id); await waitFor(() => viewer.pages.length && viewer.pages[0].page, 8000);
let hits = await marksOnPage(0);
eq(mine(hits), ['44', '96', '15'], 'page 1: your numbers in the bust, cast on and repeat lists');
ok(hits.some((h) => h.kind === 'label'), 'page 1: "M" marked on the size line');
ok(!mine(hits).includes('8') && !mine(hits).includes('16'), 'needle size and cable length are not marked');
eq(qa('.page')[0].querySelectorAll('.size-mark.mine').length, 3, '3 tappable marks drawn on page 1');

// Other sizes' numbers: fade, hide, or show
const page1 = () => qa('.page')[0];
const setOthers = async (value, highlight = true) => {
  openSizeDialog();
  q('#size-form').elements.others.value = value;
  q('#size-form').elements.highlight.checked = highlight;
  q('#size-form').requestSubmit(); await wait(30);
  await marksOnPage(0);
};
ok(page1().querySelectorAll('.size-other.fade').length >= 6, 'fade: the other sizes in each list are covered');
const rect = (e) => e.getBoundingClientRect();
const overlaps = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
const myMarks = [...page1().querySelectorAll('.size-mark.mine')].map(rect);
const covering = [...page1().querySelectorAll('.size-other')].filter((o) => myMarks.some((m) => overlaps(rect(o), m)));
ok(!covering.length, `your numbers are never covered (${covering.map((o) => JSON.stringify(rect(o))).join(' ')} vs ${JSON.stringify(myMarks)})`);
await setOthers('hide');
eq(current().size.others, 'hide', 'hide saved');
ok(page1().querySelectorAll('.size-other.hide').length >= 6 && !page1().querySelector('.size-other.fade'), 'hide: other sizes covered fully');
await setOthers('hide', false);
ok(!page1().querySelector('.size-mark') && page1().querySelector('.size-other.hide'), 'highlighting off but hiding on: only the covers are drawn');
await setOthers('show');
ok(!page1().querySelector('.size-other') && page1().querySelector('.size-mark.mine'), 'show: nothing covered, your numbers highlighted');
await setOthers('fade');

hits = await marksOnPage(1);
eq(mine(hits), ['5', '4', '10', '12¼'], 'page 2: "Sizes XS (S) M ONLY" list, decrease, times and length');
eq(hits.filter((h) => h.kind === 'skip').length, 2, 'page 2: the "L and XL only" heading and its "–" are marked not yours');
eq(hits.filter((h) => h.kind === 'label').length, 1, 'page 2: "M" marked in "Sizes XS (S) M ONLY"');

// Tap "15" in "Repeat Rounds 1-4, 12 (14) 15 (16) 17 more times"
viewer.pages[0].wrap.scrollIntoView(); await marksOnPage(0);
const markFor = (pageIndex, value) => {
  const pg = viewer.pages[pageIndex];
  const i = pg.sizeHits.findIndex((h) => h.kind === 'mine' && h.text === value);
  return pg.markLayer.querySelector(`.size-mark[data-hit="${i}"]`);
};
markFor(0, '15').click(); await wait(50);
ok(q('#number-dialog').open, 'tapping your number opens a dialog');
eq(text('#number-value'), '15', 'it shows your number');
ok(/Repeat Rounds 1-4, 12 \(14\) 15 \(16\) 17 more times/.test(text('#number-quote')), 'and the instruction it is in');
eq(text('#number-quote mark'), '15', 'with your number marked');
const first = q('#number-actions .btn');
eq(first.textContent, 'Add counter: 4 rounds per repeat, 16 repeats', 'suggests a counter: 4 rounds, 16 repeats (15 more + the first)');
ok(/15 more times” means 16 in all/.test(text('#number-actions')), 'explains why it is 16');
first.click(); await wait(50);
ok(q('#counter-dialog').open, 'the counter dialog opens, filled in');
const cf = q('#counter-form').elements;
eq([cf.name.value, cf.max.value, cf.times.value, cf.follow.checked], ['Repeat Rounds 1–4', '4', '16', true], 'counter fields filled in');
q('#counter-form').requestSubmit(); await wait(50);
eq(current().counters.map((c) => [c.name, c.max, c.times]), [['Repeat Rounds 1–4', 4, 16]], 'counter added');
ok(/Repeat Rounds 1–4/.test(text('#pattern-counters')), 'and shown as a chip in the viewer');

// "every 4 rounds … 10 times"
await marksOnPage(1);
markFor(1, '4').click(); await wait(50);
eq(q('#number-actions .btn').textContent, 'Add counter: decrease every 4 rounds, 10 times', 'decrease suggestion');
q('#number-actions .btn').click(); await wait(50);
eq([cf.max.value, cf.times.value, cf.alertRounds.value, cf.alertText.value], ['4', '10', '4', 'Decrease round'], 'decrease counter filled in with a reminder');
q('#counter-dialog').close();

// A length → the gauge calculator, with the pattern's gauge
markFor(1, '12¼').click(); await wait(50);
eq(q('#number-actions .btn').textContent, 'Work out rows for 12¼ in', 'length suggestion');
q('#number-actions .btn').click(); await wait(50);
const sf = q('#section-form').elements;
ok(q('#section-dialog').open && q('#gauge-box').open, 'section dialog opens with the gauge calculator');
eq([sf.gaugeRows.value, sf.gaugePer.value, sf.workLength.value], ['28', '4', '12¼'], "pattern's gauge and the length filled in");
ok(!q('#gauge-source').hidden, 'says the gauge came from the pattern');
ok(text('#gauge-result').includes('≈ 86 rows'), '12¼ in ≈ 86 rows');
q('#section-dialog').close();

// Rows → row goal; anything → notes
markFor(1, '5').click(); await wait(50);
eq(q('#number-actions .btn').textContent, 'Use 5 as the row goal for Main', 'rows suggestion');
qa('#number-actions .btn').at(-1).click(); await wait(50);
ok(/^p\.2: .*Work 3 \(4\) 5 rounds even/.test(current().notes), 'copied the instruction to notes: ' + current().notes);

// Long press on a number moves the bar and does not open the dialog
const m5 = markFor(1, '5'), mr = m5.getBoundingClientRect();
m5.dispatchEvent(pointer('pointerdown', mr.left + 2, mr.top + 2)); await wait(650);
m5.dispatchEvent(pointer('pointerup', mr.left + 2, mr.top + 2)); m5.click(); await wait(50);
ok(!q('#number-dialog').open, 'press and hold on a number moves the bar instead of opening the dialog');

// Turning highlighting off and clearing the size
q('#pattern-settings-btn').click(); await wait(30); q('#viewer-size-btn').click(); await wait(30);
q('#size-form').elements.highlight.checked = false; q('#size-form').requestSubmit(); await wait(50);
await marksOnPage(0);
ok(!qa('.page')[0].querySelector('.size-mark'), 'no highlights when highlighting is off');
q('#pattern-settings-btn').click(); await wait(30); q('#viewer-size-btn').click(); await wait(30);
q('#size-clear').click(); await wait(50);
ok(current().size === null && qa('.size-mark').length === 0, 'clearing the size removes the marks');
q('#pattern-back').click(); await wait(200);

/* ----- Socks: "1(2)3", no spaces ----- */
await newProject('Socks');
await attach(await fixture('socks.pdf'));
eq(current().pattern.sizes, ['1', '2', '3'], 'socks: sizes "1(2)3"');
eq(current().pattern.gauge, { sts: 28, rows: 40, per: 10, unit: 'cm' }, 'socks: gauge per 10 cm');
await chooseSize(1);
eq(mine(await marksOnPage(0)), ['22', '8,6', '52', '26'], 'socks: size 2 marked in 20(22)24, 8(8,6)9,4, 48(52)56, 24(26)28');
q('#pattern-back').click(); await wait(200);

/* ----- Brackets: sizes only in a table, 58[64:74:84:94] ----- */
await newProject('Crew neck');
await attach(await fixture('brackets.pdf'));
eq([current().pattern.sizes, current().pattern.sizeCount], [['XS', 'S', 'M', 'L', 'XL'], 5], 'brackets: 5 sizes found from the lists and the table');
eq(current().pattern.gauge, { sts: 13, rows: 20, per: 10, unit: 'cm' }, 'brackets: gauge');
await chooseSize(2);
hits = await marksOnPage(0);
eq(mine(hits), ['74', '78', '42', '30'], 'brackets: M marked in every [a:b:c] list and in the "sizes XS,S,M" section');
eq(hits.filter((h) => h.kind === 'skip').length, 1, 'brackets: "sizes L,XL" marked not yours');
await chooseSize(4);
hits = await marksOnPage(0);
eq(mine(hits), ['94', '92', '43'], 'brackets: XL marked, and nothing in the "XS,S,M" section');
q('#pattern-back').click(); await wait(200);

/* ----- Scanned: no text ----- */
await newProject('Scanned');
await attach(await fixture('scanned.pdf'));
ok(current().pattern.noText === true && current().pattern.sizes === null, 'scanned PDF: no text found');
openSizeDialog();
ok(/scanned picture/.test(text('#size-detected')) && !q('#size-manual').hidden, 'size dialog explains, and still lets you note your size');
q('#size-dialog').close();

/* ----- Patterns attached by an older version get re-read ----- */
current().pattern = { name: 'old', pages: 1, sizes: undefined };
await attach(await fixture('socks.pdf'));
current().pattern.analyzed = 1; delete current().pattern.sizeCount; save();
q('#pattern-back').click(); await wait(200);
closePatternDoc();
openPattern(current().id);
await waitFor(() => current().pattern.analyzed === ANALYSIS_VERSION, 8000);
eq(current().pattern.sizeCount, 3, 'an older pattern is re-read when opened');

// Your size (kept by its place in the lists) is checked against what's read now.
const reread = async (pattern, size) => {
  Object.assign(current().pattern, { analyzed: 1, ...pattern });
  current().size = size; save();
  q('#pattern-back').click(); await wait(200);
  closePatternDoc();
  openPattern(current().id);
  await waitFor(() => current().pattern.analyzed === ANALYSIS_VERSION, 8000);
};
// A different number of sizes (Nova was read as 4, now 12): choose your size again
await reread({ sizeCount: 4, sizes: null }, { count: 4, index: 1, highlight: true, others: 'show' });
ok(current().size === null && /has 3 sizes, so choose your size again/.test(text('#toast')), 're-read with a different number of sizes: you choose your size again, and are told why');
// The same number, new names (Folklore's "M" is really "L/1X"): your place is kept, and you're told its name
await reread({ sizes: ['S', 'M', 'L'] }, { count: 3, index: 1, highlight: true, others: 'show' });
ok(current().size && current().size.index === 1 && /size names were updated: you're on 2\./.test(text('#toast')), 're-read with new size names: your size is kept, and its new name is shown');
// Reading fails halfway (the pattern was closed while it was read): nothing is saved as "no text"
eq(await analyzePattern({ numPages: 3, getPage: () => Promise.reject(new Error('closed')) }), null, 'a pattern that could not be read all the way is not saved as "no text"');
