// Row counting, counters, repeats, reminders and undo on the project screen.

ok(!window.pdfjsLib, 'pdf.js is not loaded at startup (only when a pattern opens)');
ok(!q('#projects-view').hidden && !q('#empty-projects').hidden, 'starts on an empty project list');

await newProject('Counting test');
ok(!q('#project-view').hidden, 'new project opens');
eq(text('#project-title'), 'Counting test', 'project title');
eq(text('#row-number'), '0', 'starts at row 0');

// +1 / −1, double tap, keys
q('#row-plus').click(); q('#row-plus').click(); await wait(20);
eq(text('#row-number'), '1', 'a double tap within 300 ms counts once');
await wait(320);
document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await wait(20);
eq(text('#row-number'), '2', 'a page-turner / arrow key counts a row');
document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true })); await wait(20);
eq(text('#row-number'), '1', 'PageUp counts back a row');
q('#row-minus').click(); q('#row-minus').click(); await wait(20);
eq(text('#row-number'), '0', 'row count never goes below 0');
q('#undo-btn').click(); await wait(20);
eq(text('#row-number'), '1', 'undo restores the last change');

// stepUp / stepDown
ok(stepUp({ value: 4, max: 4, laps: 0 }) === true && stepUp({ value: 1, max: 4, laps: 0 }) === false, 'stepUp reports a repeat rollover');

// A linked repeat counter
const raglan = await addCounter({ name: 'Raglan repeat', max: '4', times: '13', alertRounds: '1-2', alertText: 'Increase round', follow: true });
eq([raglan.max, raglan.times, raglan.alertRounds], [4, 13, [1, 2]], 'counter saved with 4 rows, 13 repeats, reminder on rounds 1–2');
ok(text('.counter .tag') === 'auto', 'linked counter shows an "auto" tag');
await plusRow();
ok(q('.counter').classList.contains('due') && /Increase round/.test(text('.due-note')), 'round 1: reminder shown on the counter');
ok(/Raglan repeat: Increase round/.test(text('#toast')), 'round 1: reminder toast');
eq(text('.counter .sub'), 'repeat 1 of 13', 'shows repeat 1 of 13');
await plusRow(); ok(q('.counter.due'), 'round 2 is still a reminder round');
await plusRow(); ok(!q('.counter.due'), 'round 3 is not');
await plusRow(2);
eq(text('.counter .value'), '1/4', 'counter rolls over after 4 rows');
eq(text('.counter .sub'), 'repeat 2 of 13', 'and moves to repeat 2');

// Last repeat notices
const c = current().counters[0];
c.laps = 12; c.value = 3; save(); renderProject();
await plusRow(); ok(/last row of the last repeat/.test(text('#toast')), 'notice on the last row of the last repeat');
await plusRow(); ok(/all 13 repeats are done/.test(text('#toast')), 'notice when all repeats are done');
eq(parseRoundList('1, 3-5, 99, x', 6), [1, 3, 4, 5], 'reminder rows parser ignores rows out of range');

// A manual counter
await addCounter({ name: 'Sleeves done', max: '', follow: false });
const before = current().rows;
await plusRow();
eq(current().counters[1].value, 0, 'a manual counter does not move with "+1 row"');
ok(current().rows === before + 1, 'row count still went up');
q('[aria-label="Sleeves done plus one"]').click(); await wait(20);
eq(current().counters[1].value, 1, 'a manual counter has its own + button');

// Edit dialog round trip, reset and delete
q('.counter .info').click(); await wait(30);
const f = q('#counter-form').elements;
eq([f.alertRounds.value, f.times.value, f.name.value], ['1, 2', '13', 'Raglan repeat'], 'edit dialog shows saved values');
q('#reset-counter-btn').click(); await wait(30);
eq([current().counters[0].value, current().counters[0].laps], [0, 0], 'counter reset to 0');
q('#undo-btn').click(); await wait(20);
ok(current().counters[0].laps === 13, 'undo brings the counter back (13 repeats done)');
q('.counter .info').click(); await wait(30);
window.confirm = () => true;
q('#delete-counter-btn').click(); await wait(30);
eq(current().counters.map((x) => x.name), ['Sleeves done'], 'counter deleted');

// Goal and progress
current().target = 10; changed(current());
eq(text('#row-target'), 'of 10', 'row goal shown');
eq(q('#progress').getAttribute('aria-valuenow'), String(current().rows), 'progress bar reports the row');

// Notes save
q('#notes').value = 'Needles 5 mm';
q('#notes').dispatchEvent(new Event('input', { bubbles: true }));
flushNotes();
eq(current().notes, 'Needles 5 mm', 'notes saved');

// Back to the list
q('#back-btn').click(); await wait(80);
ok(!q('#projects-view').hidden, 'back to the project list');
eq(text('.project-card .meta'), `Row ${state.projects[0].rows} of 10`, 'list shows the row and goal');
