// The "check the numbers" screen for a read scan: each size list, automatic fix, and unsure place
// next to a picture of that part of the page; "Looks right" and "Save fix", kept with the project.

const rows = () => qa('#check-list .check-row');
const rowWith = (t) => rows().find((r) => r.querySelector('input') && r.querySelector('input').value === t);
const setText = (input, v) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
const button = (row, label) => [...row.querySelectorAll('button')].find((b) => b.textContent === label && !b.hidden);

await newProject('Checked hat');
await attach(await fixture('ocrd.pdf'));
const id = current().id;

// It doesn't open by itself: the reminder above the pages offers it
await waitFor(() => !q('#scan-notice').hidden, 5000);
await wait(800);
ok(!q('#check-dialog').open, 'the check screen doesn’t open by itself');
const checkNow = [...qa('#scan-notice button')].find((b) => b.textContent === 'Check now');
ok(checkNow, 'the reminder offers Check now');
checkNow.click();
ok(await waitFor(() => q('#check-dialog').open && rows().length, 10000), 'which opens the check screen');
eq(rows().length, 3, 'one row per size list');
ok(q('#check-list .check-size') && /Choose your size first/.test(text('#check-list .check-size')), 'with no size chosen, it asks for one first');
ok(!q('.check-mine'), 'and rows show no size number yet');
ok(rows().every((r) => r.querySelector('canvas').width === 600 || checkJob.items.find((it) => it.row === r).pictured), 'each picture’s room is kept before it is drawn');
ok(rows().every((r) => { const l = r.querySelector('label'), i = r.querySelector('input'); return l && i && l.htmlFor === i.id && /What the page says/.test(l.textContent); }), 'each field has a visible label');
const firstInput = rows()[0].querySelector('input');
ok(firstInput.getAttribute('autocorrect') === 'off' && firstInput.getAttribute('enterkeyhint') === 'done' && q('#' + firstInput.getAttribute('aria-describedby')), 'no autocorrect, a Done key, and the reason read out with the field');
ok(q('#check-all-done').hidden && q('#check-count').getAttribute('aria-live') === 'polite', '"All checked" isn’t shown yet, and the count is announced');
const first = rows()[0];
ok(first.classList.contains('unsure') && first.querySelector('input').value === '12 (14) 15 (16) 17', 'the doubtful list comes first, with the slip already fixed');
ok(/read as “\{”, taken as “\(”/.test(first.textContent) && /hard to read/.test(first.textContent) && /Page 1/.test(first.textContent), 'it says why, in plain words: ' + first.querySelector('.check-why').textContent);
ok(!rows()[1].classList.contains('unsure') && /a size list/.test(rows()[1].textContent), 'the others are plain size lists');
ok(await waitFor(() => checkJob && checkJob.items.every((it) => it.pictured), 10000), 'each row gets a picture of its part of the page');
ok(rows().every((r) => r.querySelector('canvas').width > 100 && r.querySelector('canvas').height > 10), 'pictures have a size: ' + rows().map((r) => r.querySelector('canvas').width + 'x' + r.querySelector('canvas').height).join(' '));
eq(text('#check-count'), '0 of 3 checked', 'nothing is checked yet');
q('#check-dialog [data-close]').click();
ok(!q('#check-dialog').open, 'Done closes it');
// the pictures are kept: opening again shows them without drawing the page again
ok(checkPictures.size === 3, 'the pictures are kept: ' + checkPictures.size);
const pageObj = viewer.pages[0].page, render = pageObj.render.bind(pageObj);
let renders = 0;
pageObj.render = (...args) => { renders++; return render(...args); };
openScanCheck();
ok(await waitFor(() => checkJob && checkJob.items.length === 3 && checkJob.items.every((it) => it.pictured), 3000), 'opening again shows them');
ok(renders === 0, 'without drawing the page again: ' + renders);
delete pageObj.render;
q('#check-dialog [data-close]').click();

await chooseSize(2);
await waitFor(() => qa('.size-mark.mine').length >= 3, 8000);
const mineMark = (t) => qa('.size-mark.mine').find((m) => viewer.pages[0].sizeHits[Number(m.dataset.hit)].text === t);
ok(mineMark('15').classList.contains('unverified') && mineMark('44').classList.contains('unverified'), 'your numbers start with the "not checked" dot');

// A blue mark's toast leads to its row
qa('.size-mark.ocr-unsure:not(.ocr-fixed)')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
const go = await waitFor(() => q('#toast .toast-action'), 3000);
ok(go && go.textContent === 'Check', 'tapping a blue box offers Check');
go.click();
ok(await waitFor(() => q('#check-dialog').open && q('.check-row.focus'), 8000), 'which opens the check screen at that place');
ok(q('.check-row.focus') && q('.check-row.focus input').value === '12 (14) 15 (16) 17', 'the right row');

// Looks right: the marks there go
button(rowWith('12 (14) 15 (16) 17'), 'Looks right').click();
ok(rows()[0].classList.contains('done') && /Looks right: “12 \(14\) 15 \(16\) 17”/.test(rows()[0].textContent), 'the row is ticked off');
ok(document.activeElement === rows()[1].querySelector('input'), 'and the next place to check gets the focus');
const checks = () => current().pattern.checks;
eq(checks().map((c) => [c.page, c.read, c.fixed]), [[1, '12 (14) 15 (16) 17', null]], 'the check is saved with the project');
ok(await waitFor(() => !qa('.size-mark.ocr-unsure').length && mineMark('15') && !mineMark('15').classList.contains('unverified'), 5000),
  'the blue box, the underline, and the dot on that line are gone');
ok(mineMark('44').classList.contains('unverified'), 'other lines still have their dots');

// Save fix: what the page really says
const second = rowWith('40 (42) 44 (46) 48');
const input = second.querySelector('input');
ok(button(second, 'Looks right') && !button(second, 'Save fix'), 'Save fix only shows once something is changed');
setText(input, '40 (42) 45 (46) 48');
ok(button(second, 'Save fix') && !button(second, 'Looks right'), 'then it replaces Looks right');
button(second, 'Save fix').click();
ok(/Fixed: “40 \(42\) 45 \(46\) 48” \(read as “40 \(42\) 44 \(46\) 48”\)/.test(second.textContent), 'the row shows the fix');
eq(text('#check-count'), '2 of 3 checked', 'the count goes up');
ok(await waitFor(() => mine(viewer.pages[0].sizeHits).includes('45'), 5000), 'your number is now taken from the fix: ' + mine(viewer.pages[0].sizeHits).join(' '));
ok(!mine(viewer.pages[0].sizeHits).includes('44') && !mineMark('45').classList.contains('unverified'), 'the misread one is gone, and the fixed one has no dot');
// Enter works too
setText(rowWith('88 (88) 92 (96) 104').querySelector('input'), '88 (88) 92 (96) 104');
rows()[2].querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
ok(rows()[2].classList.contains('done') && checks().length === 3 && checks()[2].fixed === null, 'Enter on an unchanged line means Looks right');
ok(!q('#check-all-done').hidden && /All checked/.test(text('#check-all-done')), 'once all are checked, it says so');
q('#check-dialog [data-close]').click();

// ---- reload ----
const rows = () => qa('#check-list .check-row');
const button = (row, label) => [...row.querySelectorAll('button')].find((b) => b.textContent === label && !b.hidden);
const mineMark = (t) => qa('.size-mark.mine').find((m) => viewer.pages[0].sizeHits[Number(m.dataset.hit)].text === t);
const p2 = state.projects.find((p) => p.name === 'Checked hat');
openPattern(p2.id);
await waitFor(() => viewer.doc && viewer.scan && viewer.pages.length, 10000);
await waitFor(() => mine(viewer.pages[0].sizeHits || []).length >= 3, 8000);
eq(mine(viewer.pages[0].sizeHits), ['15', '45', '92'], 'after a reload, the fix is still used');
ok(!qa('.size-mark.mine.unverified').length && !qa('.size-mark.ocr-unsure').length, 'and nothing is left to check on the page');
q('#pattern-settings-btn').click();
ok(!q('#viewer-check-btn').hidden, 'the viewer settings offer the check screen for a read scan');
q('#viewer-check-btn').click();
ok(await waitFor(() => q('#check-dialog').open && rows().length === 3 && !q('#check-list .check-msg'), 8000), 'and open it');
eq(text('#check-count'), '3 of 3 checked', 'everything is ticked off');
ok(!q('#check-list .check-size'), 'with a size chosen, it doesn’t ask for one');
const fixedRow = rows().find((r) => /Fixed:/.test(r.textContent));
button(fixedRow, 'Undo').click();
ok(fixedRow.querySelector('input') && fixedRow.querySelector('input').value === '40 (42) 44 (46) 48', 'Undo brings back what was read');
ok(await waitFor(() => mine(viewer.pages[0].sizeHits).includes('44'), 5000) && mineMark('44').classList.contains('unverified'), 'and its number, with its dot');
eq(current().pattern.checks.length, 2, 'that check is forgotten');
q('#check-dialog [data-close]').click();

// Checks remember which reading they were made against, and what's around them
const saved = current().pattern.checks;
ok(saved.every((c) => c.basis === scanBasis(viewer.scan) && typeof c.before === 'string' && typeof c.after === 'string'),
  'each check keeps its reading and what is around it: ' + JSON.stringify(saved[0]));
// From an older reading, they no longer count: the marks come back, and the screen asks again
const kept = saved.map((c) => c.basis);
saved.forEach((c) => { c.basis = 'older|2020-01-01'; });
const pg0 = viewer.pages[0];
pg0.text = null; pg0.marksKey = null; await applySizeMarks(pg0);
ok(await waitFor(() => mineMark('92') && mineMark('92').classList.contains('unverified'), 5000), 'a check from an older reading doesn’t hide the dot');
q('#viewer-check-btn').click();
ok(await waitFor(() => q('#check-dialog').open && rows().length === 3 && !q('#check-list .check-msg'), 8000), 'the screen opens');
eq(text('#check-count'), '0 of 3 checked', 'with nothing ticked off');
ok(rows().filter((r) => /check again/.test(r.textContent)).length === 2, 'and says which were checked before');
q('#check-dialog [data-close]').click();
saved.forEach((c, i) => { c.basis = kept[i]; });
pg0.text = null; pg0.marksKey = null; await applySizeMarks(pg0);

// A list the reader missed: typed in, then placed with a tap
q('#viewer-check-btn').click();
await waitFor(() => q('#check-dialog').open && rows().length === 3, 8000);
ok(!q('#check-add-page'), 'no page to choose: the tap says where');
q('#check-add-btn').click();
ok(document.activeElement === q('#check-add-text'), '+ Missed list in the header goes to the field');
q('#check-add-text').value = '10 (12) 14 1/2 (16) 18';
q('#check-add-form').requestSubmit();
ok(!q('#check-dialog').open && viewer.placing && /Tap where “10 \(12\) 14 ½ \(16\) 18” is on the pattern/.test(text('#toast')), 'Place on the page asks for a tap: ' + text('#toast'));
const wrap = viewer.pages[0].wrap, wr = wrap.getBoundingClientRect();
// a press and hold doesn't move the bar while placing, and the message with Cancel stays
const barBefore = JSON.stringify(activeSectionOf(current()).bar);
wrap.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: wr.left + 50, clientY: wr.top + wr.height * 0.7 }));
await wait(LONG_PRESS_MS + 200);
wrap.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: wr.left + 50, clientY: wr.top + wr.height * 0.7 }));
ok(JSON.stringify(activeSectionOf(current()).bar) === barBefore && viewer.placing && /Tap where/.test(text('#toast')), 'pressing and holding while placing doesn’t move the bar');
wrap.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: wr.left + wr.width * 0.3, clientY: wr.top + wr.height * 0.5 }));
ok(!viewer.placing, 'the tap places it');
const added = current().pattern.checks.find((c) => c.added);
ok(added && added.fixed === '10 (12) 14 ½ (16) 18' && Math.abs(added.x - 0.3) < 0.01 && Math.abs(added.y + added.h / 2 - 0.5) < 0.01, 'and it is saved where it was tapped: ' + JSON.stringify(added));
const addedMark = await waitFor(() => q('.size-mark.added'), 5000);
ok(addedMark && addedMark.textContent === '14 ½', 'your number from it shows there, with a typed 1/2 taken as ½ (size M: 14 ½): ' + (addedMark && addedMark.textContent));
ok(await waitFor(() => q('#check-dialog').open && rows().length === 3 && qa('#check-added li').length, 8000), 'then the check screen comes back by itself');
ok(/Page 1: 10 \(12\) 14 ½ \(16\) 18/.test(text('#check-added')), 'the check screen lists what you added');
eq(text('#check-count'), '2 of 3 checked', 'added lists don’t change what is checked');
q('#check-dialog [data-close]').click();
addedMark.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const rm = await waitFor(() => q('#toast .toast-action'), 3000);
ok(rm && rm.textContent === 'Remove' && /You added this list/.test(text('#toast')), 'tapping it says what you added, and offers Remove');
rm.click();
ok(await waitFor(() => !q('.size-mark.added'), 3000) && !current().pattern.checks.some((c) => c.added), 'Remove takes it away');
const undoRm = await waitFor(() => q('#toast .toast-action') && text('#toast .toast-action') === 'Undo' && q('#toast .toast-action'), 3000);
ok(undoRm && /Removed/.test(text('#toast')), 'with Undo offered');
undoRm.click();
ok(await waitFor(() => q('.size-mark.added'), 3000) && current().pattern.checks.some((c) => c.added), 'Undo brings it back');
q('.size-mark.added').dispatchEvent(new MouseEvent('click', { bubbles: true }));
(await waitFor(() => q('#toast .toast-action'), 3000)).click();
await waitFor(() => !q('.size-mark.added'), 3000);
// Cancel
openScanCheck();
await waitFor(() => q('#check-dialog').open && rows().length === 3, 8000);
q('#check-add-text').value = '1 (2) 3';
q('#check-add-form').requestSubmit();
q('#toast .toast-action').click();
ok(!viewer.placing && !pagesEl.classList.contains('placing'), 'Cancel stops placing');
ok(await waitFor(() => q('#check-dialog').open, 5000), 'and goes back to the check screen');
q('#check-dialog [data-close]').click();

// Checks belong to that PDF: attaching another one clears them
await attach(await fixture('ocrd-plain.pdf'));
await waitFor(() => current().pattern.name === 'ocrd-plain', 5000);
eq(current().pattern.checks, [], 'a new PDF starts with no checks');

// An ordinary PDF has no check screen
await attach(await fixture('sweater.pdf'));
q('#pattern-settings-btn').click();
ok(q('#viewer-check-btn').hidden, 'an ordinary PDF doesn’t offer it');
q('#pattern-settings-dialog [data-close]').click();
ok(!q('#check-dialog').open, 'and it doesn’t open by itself');

// Checks from a file are cleaned
const crafted = migrate({ version: 4, projects: [{ id: 'c1', name: 'C', pattern: { name: 'x', pages: 1, checks: [
  { page: 1, x: 0.1, y: 0.1, w: 0.5, h: 0.05, at: 3, read: '1 (2) 3', fixed: '1 (2) 4', basis: 'b'.repeat(300), before: 'Cast on ', after: 7 },
  { page: 1, x: 0.1, y: 0.2, w: 0.5, h: 0.05, at: 0, read: '7?', fixed: null, look: true, basis: 'e|t', before: 'x'.repeat(50), after: 'y' },
  { page: 'x', x: 2, y: 0, w: 0, h: 0, read: 'bad' },
  { page: 1, x: 0.1, y: 0.1, w: 0.5, h: 0.05, read: '' },
  { page: 1, x: 0.9, y: 0.9, w: 0.5, h: 0.5, at: -4, read: 'y'.repeat(500), fixed: '   ', evil: true },
  'nope',
  { page: 1, x: 0.2, y: 0.3, w: 0.02, h: 0.01, read: '', fixed: ' 1 (2) 3 ', added: true },
  { page: 1, x: 0.2, y: 0.3, w: 0.02, h: 0.01, read: '', fixed: '', added: true },
  { page: 9, x: 0.2, y: 0.3, w: 0.1, h: 0.01, at: 0, read: 'past the end', fixed: null },
] } }] }).projects[0].pattern.checks;
ok(!crafted.some((c) => c.read === 'past the end'), 'a check past the PDF’s last page is dropped');
eq(crafted.length, 4, 'unusable checks are dropped');
ok(crafted[0].basis.length === 140 && !('before' in crafted[0]), 'a check’s reading is trimmed, and half a context dropped');
eq(crafted[1], { page: 1, x: 0.1, y: 0.2, w: 0.5, h: 0.05, at: 0, read: '7?', fixed: null, basis: 'e|t', look: true, before: 'x'.repeat(20), after: 'y' }, 'a look-only check is kept');
eq(crafted[3], { page: 1, x: 0.2, y: 0.3, w: 0.02, h: 0.01, at: 0, read: '', fixed: '1 (2) 3', added: true }, 'an added list is kept');
ok(crafted[2].read.length === 200 && crafted[2].fixed === null && crafted[2].at === 0 && crafted[2].w <= 0.1 + 1e-9 && !('evil' in crafted[2]), 'the rest are trimmed to known fields: ' + JSON.stringify({ ...crafted[2], read: '…' }));

// ---- guesses to ask about, "Can't tell", and "Not part of the pattern" ----
await newProject('Guessed cowl');
await attach(await fixture('ocrd-guess.pdf'));
await waitFor(() => viewer.doc && viewer.scan && viewer.pages.length, 10000);
openSizeDialog();
q('#size-form').elements.count.value = 5;
q('#size-form').elements.index.value = 1;
q('#size-form').requestSubmit();
await wait(50);
q('#viewer-check-btn').click();
ok(await waitFor(() => q('#check-dialog').open && qa('#check-list .check-row').length >= 3 && !q('#check-list .check-msg'), 8000), 'the check screen opens');
const grows = () => qa('#check-list .check-row');
const chest = grows().find((r) => r.querySelector('input') && /^34½ \(36½\)/.test(r.querySelector('input').value));
ok(chest, 'the % list is taken as ½ for now: ' + grows().map((r) => r.querySelector('input') && r.querySelector('input').value).join(' | '));
const groups = chest.querySelectorAll('.check-choices');
eq(groups.length, 2, 'each % gets its own question');
ok(/“34%” could be:/.test(groups[0].textContent) && [...groups[0].querySelectorAll('button')].map((b) => b.textContent).join() === '½,¼,¾', 'with ½, ¼, and ¾ to choose from: ' + groups[0].textContent);
ok(/Your size \(.*\): 34½/.test(chest.querySelector('.check-mine').textContent), 'the row shows your size’s number big: ' + chest.querySelector('.check-mine').textContent);
groups[0].querySelectorAll('button')[1].click();
groups[1].querySelectorAll('button')[2].click();
eq(chest.querySelector('input').value.slice(0, 12), '34¼ (36¾) 39', 'tapping ¼ and ¾ puts them in the line');
ok(groups[0].querySelectorAll('button')[1].getAttribute('aria-pressed') === 'true', 'and shows which is chosen');
[...chest.querySelectorAll('button')].find((b) => b.textContent === 'Save fix' && !b.hidden).click();
ok(await waitFor(() => mine(viewer.pages[0].sizeHits).includes('34¼'), 5000), 'saved, your number is 34¼: ' + mine(viewer.pages[0].sizeHits).join(' '));
const l12 = grows().find((r) => r.querySelector('input') && r.querySelector('input').value.startsWith('112'));
ok(l12 && [...l12.querySelectorAll('.check-choices button')].map((b) => b.textContent).join() === '1,/', '"1l2" asks: 1 or /');
// Can't tell keeps the marks
const knit = grows().find((r) => r.querySelector('input') && r.querySelector('input').value === '10 (12) 14 (16) 18');
[...knit.querySelectorAll('button')].find((b) => b.textContent === 'Can’t tell').click();
ok(/Left for later/.test(knit.textContent) && current().pattern.checks.some((c) => c.later), 'Can’t tell leaves it for later');
ok(await waitFor(() => { const m = qa('.size-mark.mine').find((x) => viewer.pages[0].sizeHits[Number(x.dataset.hit)].text === '10'); return m && m.classList.contains('unverified'); }, 5000), 'and its number keeps the blue dot');
eq(text('#check-count'), '1 of 3 checked', 'it isn’t counted as checked (only the saved fix is)');
// Not part of the pattern hides them
[...l12.querySelectorAll('button')].find((b) => b.textContent === 'Not part of the pattern').click();
ok(/Not part of the pattern/.test(l12.textContent) && current().pattern.checks.some((c) => c.ignore), 'Not part of the pattern is saved');
for (const r of grows()) { const b = [...r.querySelectorAll('button')].find((x) => x.textContent === 'Looks right' && !x.hidden); if (b) b.click(); }
ok(!q('#check-all-done').hidden && /All looked at\. The one you couldn’t tell keeps its blue marks/.test(text('#check-all-done')), 'when all are looked at, it says what is left: ' + text('#check-all-done'));
q('#check-dialog [data-close]').click();


// A dotted number can be checked from its own dialog, with its piece of the page
const tenMark = () => qa('.size-mark.mine').find((x) => viewer.pages[0].sizeHits[Number(x.dataset.hit)].text === '10');
ok(tenMark() && tenMark().classList.contains('unverified'), 'the number left for later still has its dot');
await waitFor(() => viewer.pages[0].text && viewer.pages[0].text.fixes, 5000); // the page's text is rebuilt after each check
tenMark().dispatchEvent(new MouseEvent('click', { bubbles: true }));
ok(await waitFor(() => q('#number-dialog').open && !q('#number-scan').hidden, 3000), 'its dialog has a scan part');
ok(/Read from a scan\. Does 10 match the page\?/.test(text('#number-scan')), 'asking if it matches: ' + text('#number-scan'));
const numberCanvas = q('#number-scan canvas');
ok(await waitFor(() => numberCanvas.width !== 600 || checkPictures.size > 3, 5000), 'with a picture of its place');
[...qa('#number-scan button')].find((b) => b.textContent === 'Looks right').click();
ok(!q('#number-dialog').open && /Checked: 10/.test(text('#toast')), 'Looks right closes it and says so');
ok(await waitFor(() => tenMark() && !tenMark().classList.contains('unverified'), 5000), 'and the dot is gone');
const tenChecks = current().pattern.checks.filter((c) => c.read === '10 (12) 14 (16) 18');
ok(tenChecks.length === 1 && !tenChecks[0].later && tenChecks[0].fixed === null, 'it replaces the "can’t tell": ' + JSON.stringify(tenChecks));
// a number that's been checked has no scan part
tenMark().dispatchEvent(new MouseEvent('click', { bubbles: true }));
await waitFor(() => q('#number-dialog').open, 3000);
ok(q('#number-scan').hidden, 'a checked number’s dialog doesn’t ask');
q('#number-dialog [data-close]').click();
