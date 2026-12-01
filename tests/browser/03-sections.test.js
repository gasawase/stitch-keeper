// Sections (Yoke, Body, Sleeve 1, ...): each with its own rows, goal and counters.

const tabs = () => qa('.section-tab').map((t) => t.textContent.replace(' ✎', '') + (t.classList.contains('active') ? '*' : ''));

await newProject('October Pullover');
eq(tabs(), ['Main*', '+ Section'], 'a new project has one "Main" section');

// Rename Main → Yoke with a goal, by tapping the active tab
q('.section-tab.active').click(); await wait(30);
let f = q('#section-form');
ok(q('#copy-counters-row').hidden && !q('#reset-rows-btn').hidden, 'edit dialog: no "copy counters", has reset');
ok(q('#delete-section-btn').hidden, 'the only section cannot be deleted');
f.elements.name.value = 'Yoke'; f.elements.target.value = '30'; f.requestSubmit(); await wait(30);
eq([tabs()[0], text('#row-target')], ['Yoke*', 'of 30'], 'renamed to Yoke with goal 30');
await plusRow(5);

// Sleeve 1 with a decrease counter
q('.section-tab.add').click(); await wait(30);
f = q('#section-form'); f.elements.name.value = 'Sleeve 1'; f.requestSubmit(); await wait(30);
eq([tabs()[1], text('#row-number'), text('#row-target')], ['Sleeve 1*', '0', ''], 'Sleeve 1 starts at 0 with no goal');
await addCounter({ name: 'Decreases', max: '6', alertRounds: '6', alertText: 'Decrease round', follow: true });
await plusRow(3);

// Sleeve 2 copies Sleeve 1's counters, reset to 0
q('.section-tab.add').click(); await wait(30);
f = q('#section-form');
ok(!q('#copy-counters-row').hidden && text('#copy-counters-name') === 'Sleeve 1', 'offers to copy counters from Sleeve 1');
f.elements.name.value = 'Sleeve 2'; f.elements.copy.checked = true; f.requestSubmit(); await wait(30);
const copied = current().counters[0];
ok(copied && copied.value === 0 && copied.alertText === 'Decrease round' && copied.max === 6, 'Sleeve 2 has a fresh copy of the counter');
eq(current().sections[1].counters[0].value, 3, "Sleeve 1's counter is untouched");
ok(copied.id !== current().sections[1].counters[0].id, 'the copy has its own id');
await plusRow(2);

// Switching keeps each section's place
qa('.section-tab')[0].click(); await wait(30);
eq([text('#row-number'), text('#row-target')], ['5', 'of 30'], 'Yoke is still at 5 of 30');

// Undo goes back to the section where the last change happened
q('#undo-btn').click(); await wait(30);
eq([tabs()[2], text('#row-number')], ['Sleeve 2*', '1'], 'undo switches back to Sleeve 2 and undoes a row there');

// Saved correctly
const saved = migrate(JSON.parse(localStorage.getItem('stitch-keeper:v1'))).projects[0];
eq(saved.sections.map((s) => `${s.name}:${s.rows}`), ['Yoke:5', 'Sleeve 1:3', 'Sleeve 2:1'], 'all sections saved');
eq(saved.activeSection, current().activeSection, 'the active section is saved');

// The project list shows the section
q('#back-btn').click(); await wait(80);
eq(text('.project-card .meta'), 'Sleeve 2 · Row 1', 'project list shows the section and row');
q('.project-card').click(); await wait(80);

// Reset rows in a section
q('.section-tab.active').click(); await wait(30);
q('#reset-rows-btn').click(); await wait(30);
eq(text('#row-number'), '0', 'reset rows to 0');
q('#undo-btn').click(); await wait(30);
eq(text('#row-number'), '1', 'undo the reset');

// Delete a section
q('.section-tab.active').click(); await wait(30);
window.confirm = () => true;
q('#delete-section-btn').click(); await wait(30);
eq(tabs(), ['Yoke*', 'Sleeve 1', '+ Section'], 'Sleeve 2 deleted, back on Yoke');
ok(current().history.every((h) => h.sectionId !== saved.sections[2].id), "the deleted section's undo steps are gone");
// ---- reload ----
eq(state.projects[0].sections.map((s) => s.name), ['Yoke', 'Sleeve 1'], 'sections are still there after a reload');
