// Sending one project, with its PDF and setup, to another device as a file, and adding it there.

// Pick a file in one of the menu's file inputs.
const pickFile = async (sel, name, content) => {
  const dt = new DataTransfer();
  dt.items.add(new File([content], name, { type: 'application/json' }));
  const input = q(sel);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(300);
};

// ---- Set a project up "on the PC" ----
const p = await newProject('Hat draft');
await addCounter({ name: 'Cable repeat', max: '8', follow: true });
await attach(await fixture('sweater.pdf'));
await chooseSize(2);
await plusRow(3, '#pattern-plus');
current().notes = 'Use the 4 mm needles';
changed(current());
const id = p.id, bar = { ...current().bar };

// The send button is in the edit dialog, not the new-project dialog
q('#new-project-btn').click();
ok(q('#send-project-box').hidden, 'no send button for a new project');
q('#project-dialog').close();
openProjectDialog(id);
ok(!q('#send-project-box').hidden, 'send button shown when editing a project');
q('#project-dialog').close();

// Tapping it saves a file (caught here instead of downloading), keeping a name typed just before
let sent = null;
const realDeliver = deliverFile;
deliverFile = async (json, name) => { sent = { json, name }; };
openProjectDialog(id);
q('#project-form').elements.name.value = 'Cabled hat ';
q('#send-project-btn').click();
await waitFor(() => sent);
deliverFile = realDeliver;
ok(sent, 'send makes a file');
eq(projectById(id).name, 'Cabled hat', 'a new name typed before tapping Send is kept');
eq(sent.name, 'Cabled hat - Stitch Keeper.json', 'file is named after the project');
const doc = JSON.parse(sent.json);
ok(isBundle(doc) && doc.pdf && doc.pdf.name === 'sweater.pdf', 'the file holds the project and its PDF');
eq(doc.project.history, [], 'undo steps are left out');
ok(/Add a project from a file/.test(text('#toast')), 'toast says how to open it on the other device');

// ---- "On the phone": a device without the project ----
closePatternDoc();
await deletePatternFile(id);
state.projects = [];
save();
goToList();
await wait(50);

await pickFile('#project-file-input', sent.name, sent.json);
ok(!q('#replace-dialog').open, 'no question when the project is new');
const got = current();
ok(got && got.id === id, 'the project is added and opened');
eq(state.projects.length, 1, 'one project on this device');
eq([got.name, got.rows, got.notes], ['Cabled hat', 3, 'Use the 4 mm needles'], 'name, rows and notes came across');
eq(got.size && got.size.index, 2, 'the size choice came across');
eq(got.counters.map((c) => c.name), ['Cable repeat'], 'counters came across');
ok(Math.abs(got.bar.y - bar.y) < 1e-9 && got.bar.page === bar.page, 'the highlight bar position came across');
ok(got.pattern && got.pattern.pages === 3, 'pattern details came across');
const stored = await getPatternFile(id);
ok(stored && stored.data.byteLength > 1000, 'the PDF is stored on this device');
ok(/added/.test(text('#toast')), 'toast says it was added');

openPattern(id);
await waitFor(() => q('.page canvas') && q('.page canvas').width > 0, 15000);
ok(q('.page canvas').width > 0, 'the sent pattern opens in the viewer');
goToList();

// ---- Sending it again: replace, keep both, or cancel ----
// Import a file and answer the replace question with a button ('' = Cancel, 'copy', or 'replace').
const importChoosing = async (d, choice, look) => {
  const done = importProjectFile(JSON.parse(JSON.stringify(d)));
  ok(await waitFor(() => q('#replace-dialog').open), 'asks before replacing');
  if (look) look();
  q(`#replace-dialog [data-choice="${choice}"]`).click();
  await done;
  await wait(50);
};
const doc2 = JSON.parse(sent.json);
doc2.project.notes = 'Changed on the PC';

await importChoosing(doc2, '', () => {
  ok(/Replace “Cabled hat”/.test(text('#replace-title')), 'the question names the project');
  ok(q('#replace-warning').hidden, 'no warning when nothing was counted here since the file was made');
});
ok(!q('#replace-dialog').open, 'Cancel closes the question');
eq([state.projects.length, projectById(id).notes], [1, 'Use the 4 mm needles'], 'Cancel keeps this device’s copy');

// Knit two rows "on the phone", then the old file comes back
openProject(id);
await plusRow(2);
goToList();
await importChoosing(doc2, 'replace', () => {
  ok(/^Row 5 · last changed/.test(text('#replace-here')), 'shows where this device is up to: ' + text('#replace-here'));
  ok(/^Row 3 · sent/.test(text('#replace-file')), 'shows where the file is up to: ' + text('#replace-file'));
  ok(!q('#replace-warning').hidden, 'warns that rows counted here would be lost');
});
eq(state.projects.length, 1, 'replacing does not add a second copy');
eq([projectById(id).notes, projectById(id).rows], ['Changed on the PC', 3], 'Replace uses the file’s copy');
ok(/replaced/.test(text('#toast')) && q('#toast .toast-action'), 'toast says it was replaced, with Undo');
ok(localStorage.getItem('stitch-keeper:before-import'), 'the replaced copy is kept in storage too');

q('#toast .toast-action').click();
ok(await waitFor(() => projectById(id).notes === 'Use the 4 mm needles'), 'Undo brings the old copy back');
eq(projectById(id).rows, 5, 'Undo brings back the rows counted here');
ok(await getPatternFile(id), 'the PDF is still there after Undo');

await importChoosing(doc2, 'copy');
eq(state.projects.map((x) => x.name).sort(), ['Cabled hat', 'Cabled hat (copy)'], 'Keep both adds the file’s copy beside this one');
const copy = state.projects.find((x) => x.name === 'Cabled hat (copy)');
ok(copy.id !== id && (await getPatternFile(copy.id)), 'the copy has its own id and its own PDF');
eq(projectById(id).rows, 5, 'Keep both leaves this device’s copy alone');
state.projects = state.projects.filter((x) => x !== copy);
await deletePatternFile(copy.id);
save();
goToList();

// If saving fails (device full), nothing changes: not the project, not its PDF
const realSave = save;
const pdfBefore = (await getPatternFile(id)).data.byteLength;
save = () => false;
await importChoosing({ ...doc2, pdf: null }, 'replace');
save = realSave;
eq([state.projects.length, projectById(id).notes, projectById(id).rows], [1, 'Use the 4 mm needles', 5], 'a failed save puts the old copy back');
eq((await getPatternFile(id) || { data: {} }).data.byteLength, pdfBefore, 'a failed save puts the old PDF back');

// ---- A project without a pattern clears an old stored PDF ----
const noPdf = makeBundle({ ...doc2.project, pattern: null }, null, SCHEMA_VERSION);
await importChoosing(noPdf, 'replace');
ok(projectById(id).pattern === null, 'project without a pattern has none');
ok(!(await getPatternFile(id)), 'the old PDF is removed');

// The file picker doesn't grey out files that arrive unlabelled (Quick Share, Gmail, Drive)
ok(['#project-file-input', '#import-input'].every((sel) => /application\/octet-stream/.test(q(sel).accept) && /text\/plain/.test(q(sel).accept)), 'file pickers accept unlabelled files');

// ---- Wrong files ----
const before = JSON.stringify(state.projects);
await pickFile('#project-file-input', 'junk.json', 'not json at all');
ok(/isn't a Stitch Keeper project/.test(text('#toast')), 'a junk file is refused');
await pickFile('#project-file-input', 'backup.json', JSON.stringify({ version: SCHEMA_VERSION, projects: [] }));
ok(/backup file/.test(text('#toast')), 'a backup file points to Restore');
await pickFile('#project-file-input', 'new.json', JSON.stringify({ ...doc, version: 99 }));
ok(/newer version/.test(text('#toast')), 'a file from a newer version is refused');
eq(JSON.stringify(state.projects), before, 'refused files change nothing');

// A project file picked in "Restore from backup…" is added, not restored over everything
const other = makeBundle({ id: 'other1', name: 'Socks' }, null, SCHEMA_VERSION);
await pickFile('#import-input', 'socks.json', JSON.stringify(other));
eq(state.projects.map((x) => x.name).sort(), ['Cabled hat', 'Socks'], 'a project file in Restore adds the project');

// ---- reload ----

eq(state.projects.map((x) => x.name).sort(), ['Cabled hat', 'Socks'], 'added projects survive a reload');
