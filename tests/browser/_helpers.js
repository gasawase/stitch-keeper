// Helpers available in every browser test. run.mjs puts this file in front of each test.
// The app's own functions and variables (current(), state, bumpRow, viewer, ...) are available too.
const __results = [];
// Record a check. ok(condition, 'what should be true')
const ok = (condition, message) => __results.push([!!condition, String(message)]);
// Record a check that two values are equal (compared as JSON), showing both if not.
const eq = (actual, expected, message) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  __results.push([a === e, a === e ? message : `${message}: got ${a}, expected ${e}`]);
};
// Record a skipped check (e.g. a real pattern that isn't on this computer).
const skip = (message) => __results.push([null, String(message)]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (sel) => document.querySelector(sel);
const qa = (sel) => [...document.querySelectorAll(sel)];
const text = (sel) => (q(sel) ? q(sel).textContent.trim() : null);
// Wait until fn() returns something truthy (or time out and return null).
const waitFor = async (fn, ms = 10000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const v = fn(); if (v) return v; } catch (err) { /* not ready yet */ }
    await wait(50);
  }
  return null;
};
// Tap "+1 row" n times (skipping the double-tap guard between taps).
const plusRow = async (n = 1, sel = '#row-plus') => {
  for (let i = 0; i < n; i++) { lastRowPlus = 0; q(sel).click(); }
  await wait(20);
};
const newProject = async (name = 'Test project') => {
  q('#new-project-btn').click();
  const f = q('#project-form');
  f.elements.name.value = name;
  f.requestSubmit();
  await wait(80);
  return current();
};
const addCounter = async (fields) => {
  q('#add-counter-btn').click();
  const f = q('#counter-form').elements;
  for (const [k, v] of Object.entries(fields)) {
    if (f[k].type === 'checkbox') f[k].checked = !!v; else f[k].value = v;
  }
  q('#counter-form').requestSubmit();
  await wait(40);
  return current().counters[current().counters.length - 1];
};
// Fire 'input' so live-updating forms recalculate.
const typeInto = (input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
// A sample PDF from tests/fixtures as a File.
const fixture = async (name) => {
  const res = await fetch('/tests/fixtures/' + name);
  if (!res.ok) throw new Error('missing fixture ' + name);
  return new File([await res.arrayBuffer()], name, { type: 'application/pdf' });
};
// One of your own patterns from Patterns/ (not in git), or null if it isn't on this computer.
const realPattern = async (name) => {
  const res = await fetch('/Patterns/' + encodeURIComponent(name));
  return res.ok ? new File([await res.arrayBuffer()], name, { type: 'application/pdf' }) : null;
};
// Attach a PDF to the current project and wait for the viewer to draw page 1.
const attach = async (file) => {
  await attachPattern(file);
  await waitFor(() => q('.page canvas') && q('.page canvas').width > 0, 15000);
  await wait(200);
};
// Pick a size by its position (0 = first) through the size dialog.
const chooseSize = async (index) => {
  openSizeDialog();
  const choices = qa('.size-choice input');
  if (choices.length) choices[index].checked = true;
  else { q('#size-form').elements.index.value = index + 1; }
  q('#size-form').requestSubmit();
  await wait(50);
};
// Scroll to page n (0-based), make sure its highlights are drawn, and return them
// ([{ kind: 'mine' | 'label' | 'skip', text, ... }]).
const marksOnPage = async (n) => {
  const pg = viewer.pages[n];
  pg.wrap.scrollIntoView();
  await waitFor(() => pg.page, 8000);
  pg.marksKey = null;
  await applySizeMarks(pg);
  return pg.sizeHits || [];
};
const mine = (hits) => hits.filter((h) => h.kind === 'mine').map((h) => h.text);
const pointer = (type, x, y, id = 1) => new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: id === 1 });
