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
const p = await newProject('Cabled hat');
await addCounter({ name: 'Cable repeat', max: '8', follow: true });
await attach(await fixture('sweater.pdf'));
await chooseSize(2);
await plusRow(3, '#pattern-plus');
current().notes = 'Use the 4 mm needles';
changed(current());
const id = p.id, bar = { ...current().bar };

// The send button is in the project's top bar
goToList();
openProject(id);
await wait(50);
ok(q('#send-btn') && q('#send-btn').offsetParent && /Send this project/.test(q('#send-btn').getAttribute('aria-label')), 'a labelled send button is in the project top bar');
ok(/send button/.test(text('#menu-dialog .hint')), 'the menu points to the send button');

// Tapping it saves a file (caught here instead of downloading)
let sent = null, partsCount = 0, busyToast = null, btnBusy = false;
const realShare = shareOrDownload, realMake = sendFile.make;
sendFile.make = (bundle, proj) => { partsCount = bundleParts(bundle).length; return realMake(bundle, proj); };
shareOrDownload = async (file) => {
  busyToast = text('#toast');
  btnBusy = q('#send-btn').getAttribute('aria-busy') === 'true' && q('#send-btn').disabled;
  sent = { json: await file.text(), name: file.name };
  return 'downloaded';
};
q('#send-btn').click();
await waitFor(() => sent);
await wait(50);
ok(sent, 'send makes a file');
ok(/^Packing the pattern \(\d+ MB\)…$/.test(busyToast), 'a toast says it is packing the pattern, with its size: ' + busyToast);
ok(btnBusy && !q('#send-btn').hasAttribute('aria-busy') && !q('#send-btn').disabled, 'the button is busy while packing, and free again after');
ok(/^Saved as “Cabled hat - Stitch Keeper\.json” \(look in Downloads\)\. On the other device/.test(text('#toast')), 'on a PC the toast says where the file went: ' + text('#toast'));
eq(sent.name, 'Cabled hat - Stitch Keeper.json', 'file is named after the project');
const doc = JSON.parse(sent.json);
ok(isBundle(doc) && doc.pdf && doc.pdf.name === 'sweater.pdf', 'the file holds the project and its PDF');
eq(partsCount, 3, 'the file is built from pieces, not one big string');
const origBytes = new Uint8Array(await (await fixture('sweater.pdf')).arrayBuffer());
eq(base64ToBytes(doc.pdf.data).length, origBytes.length, 'the PDF in the file is the same size as the original');
ok(base64ToBytes(doc.pdf.data).every((b, i) => b === origBytes[i]), 'the PDF in the file is byte-for-byte the original');
eq(doc.project.history, [], 'undo steps are left out');

// Shared through the share sheet: "Sent."
shareOrDownload = async () => 'shared';
await sendProject(projectById(id));
ok(/^Sent\. On the other device/.test(text('#toast')), 'after sharing the toast says Sent: ' + text('#toast'));

// The share sheet closed without sending: no message left behind
shareOrDownload = async () => { throw new DOMException('closed', 'AbortError'); };
await sendProject(projectById(id));
ok(!q('#toast').classList.contains('show'), 'closing the share sheet leaves no message');

// Packing took too long and the browser refused to share: a second tap (Share) does it
let tries = 0;
shareOrDownload = async (file, title, share) => {
  tries++;
  if (tries === 1) throw new DOMException('no user activation', 'NotAllowedError');
  return share ? 'shared' : 'downloaded';
};
await sendProject(projectById(id));
ok(/The file is ready/.test(text('#toast')) && q('#toast .toast-action') && text('#toast .toast-action') === 'Share', 'when sharing is refused, the toast offers Share');
q('#toast .toast-action').click();
await wait(30);
ok(tries === 2 && /^Sent\./.test(text('#toast')), 'tapping Share sends it');

// Still refused on the second tap: the file is saved instead
tries = 0;
shareOrDownload = async (file, title, share) => {
  tries++;
  if (share) throw new DOMException('no', 'NotAllowedError');
  return 'downloaded';
};
await sendProject(projectById(id));
q('#toast .toast-action').click();
await wait(30);
ok(/^Saved as/.test(text('#toast')), 'if sharing is still refused, the file is saved instead');
shareOrDownload = realShare;
sendFile.make = realMake;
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
ok(!/Opening the file/.test(text('#toast')), 'the "Opening the file…" message is replaced by the result');
const got = current();
ok(got && got.id === id, 'the project is added and opened');
eq(state.projects.length, 1, 'one project on this device');
eq([got.name, got.rows, got.notes], ['Cabled hat', 3, 'Use the 4 mm needles'], 'name, rows and notes came across');
eq(got.size && got.size.index, 2, 'the size choice came across');
eq(got.counters.map((c) => c.name), ['Cable repeat'], 'counters came across');
ok(Math.abs(got.bar.y - bar.y) < 1e-9 && got.bar.page === bar.page, 'the highlight bar position came across');
ok(got.pattern && got.pattern.pages === 3, 'pattern details came across');
const stored = await getPatternFile(id);
ok(stored && new Uint8Array(stored.data).every((b, i) => b === origBytes[i]) && stored.data.byteLength === origBytes.length, 'the PDF stored on this device is byte-for-byte the original');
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

// The message isn't hidden behind the ⋯ menu, which stays open when a file is refused
q('#menu-btn').click();
await wait(50);
await pickFile('#project-file-input', 'pattern.pdf', '%PDF-1.4 not a project');
ok(q('#menu-dialog').open, 'the menu is still open');
ok(q('#menu-dialog').contains(q('#toast')), 'the message is shown inside the open menu');
{
  const r = q('#toast').getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  ok(hit && q('#toast').contains(hit), 'the message is on top, where it can be seen');
}
q('#menu-dialog').close();
await wait(30); // the close event comes just after
ok(q('#toast').parentNode === document.body, 'closing the menu moves the message back to the page');

// A long message is a wide, rounded box with centered text, not a squeezed circle
toast('Saved as “1st Sweater - Stitch Keeper.json” (look in Downloads). On the other device: ⋯ → Add a project from a file.');
{
  const r = q('#toast').getBoundingClientRect();
  ok(r.width > innerWidth * 0.8, `the long message uses most of the screen width (${Math.round(r.width)} of ${innerWidth})`);
  ok(Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2, 'it is centered');
  eq(getComputedStyle(q('#toast')).textAlign, 'center', 'its text is centered');
}
toast('Done');
ok(q('#toast').getBoundingClientRect().width < innerWidth / 2, 'a short message stays small');

// A project file picked in "Restore from backup…" is added, not restored over everything
const other = makeBundle({ id: 'other1', name: 'Socks' }, null, SCHEMA_VERSION);
await pickFile('#import-input', 'socks.json', JSON.stringify(other));
eq(state.projects.map((x) => x.name).sort(), ['Cabled hat', 'Socks'], 'a project file in Restore adds the project');

// ---- Crafted files: fields are checked, so a project from someone else can't break the app ----
const crafted = makeBundle({
  id: 'crafted1', name: 'Crafted', zoom: 1e5, barDir: 'sideways', barFollows: 'yes',
  pattern: { name: 42, pages: -3, sizes: 'abc', sizeCount: 99, analyzed: ANALYSIS_VERSION, gauge: { rows: 'x' }, evil: true },
  history: [{ rows: 'lots', counters: 'nope' }],
}, { name: 'f.pdf', data: (await (await fixture('socks.pdf')).arrayBuffer()) }, SCHEMA_VERSION);
await importProjectFile(JSON.parse(JSON.stringify(crafted)));
const c = projectById('crafted1');
eq([c.zoom, c.barDir, c.barFollows], [4, 'down', true], 'zoom is clamped, bar settings whitelisted');
eq([c.pattern.name, c.pattern.pages, c.pattern.sizes, c.pattern.sizeCount, c.pattern.gauge, 'evil' in c.pattern], ['Pattern', 1, null, null, null, false], 'pattern details are checked and unknown keys dropped');
eq(c.pattern.analyzed, 0, 'sizes are re-read from the real PDF, not trusted from the file');
eq(c.history, [], 'undo steps from a file are dropped');
openPattern('crafted1');
await waitFor(() => q('.page canvas') && q('.page canvas').width > 0, 15000);
ok(q('.page canvas').width > 0 && q('.page canvas').width < 8000, 'the crafted project opens with a sane canvas size');
ok(await waitFor(() => projectById('crafted1').pattern.analyzed === ANALYSIS_VERSION), 'the real PDF is analysed on opening');
goToList();

const huge = makeBundle({ id: 'huge1', name: 'Huge', notes: 'x'.repeat(600000) }, null, SCHEMA_VERSION);
await importProjectFile(JSON.parse(JSON.stringify(huge)));
ok(!projectById('huge1') && /too big/.test(text('#toast')), 'a project with enormous notes is refused');

// A file far too big to be ours isn't read at all
const bigFile = new File(['x'], 'big.json');
Object.defineProperty(bigFile, 'size', { value: 70e6 });
let readIt = false;
bigFile.text = async () => { readIt = true; return '{}'; };
eq(await readJsonFile(bigFile), null, 'a 70 MB file is refused');
ok(!readIt && /too big/.test(text('#toast')), 'without being read');

// ---- reload ----

eq(state.projects.map((x) => x.name).sort(), ['Cabled hat', 'Crafted', 'Socks'], 'added projects survive a reload');
