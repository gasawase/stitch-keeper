'use strict';

// Report anything the Content-Security-Policy (index.html) blocks, so the tests catch a policy that's too strict.
document.addEventListener('securitypolicyviolation', (e) => console.error(`Blocked by the security policy: ${e.violatedDirective} ${e.blockedURI}`));

/* ---------- Storage ---------- */

const STORAGE_KEY = 'stitch-keeper:v1';
const HISTORY_LIMIT = 50;

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Version history: 1 = first release; 2 = undo steps stored as objects;
// 3 = projects are split into sections (Yoke, Body, Sleeve 1, ...);
// 4 = a read scan's numbers can be checked and fixed (pattern.checks).
const SCHEMA_VERSION = 4;

const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const posIntOrNull = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : null);

function normalizeCounter(c) {
  return {
    ...c,
    id: typeof c.id === 'string' ? c.id : newId(),
    name: typeof c.name === 'string' ? c.name : 'Counter',
    value: Math.max(0, num(c.value)),
    laps: Math.max(0, num(c.laps)),
    max: posIntOrNull(c.max),
    follow: !!c.follow,
    times: posIntOrNull(c.times),
    alertRounds: Array.isArray(c.alertRounds) ? c.alertRounds.filter((n) => Number.isInteger(n) && n > 0) : [],
    alertText: typeof c.alertText === 'string' ? c.alertText : '',
  };
}

function normalizeGauge(g) {
  if (!g || typeof g !== 'object') return null;
  const rows = num(g.rows), per = num(g.per);
  if (!(rows > 0 && per > 0)) return null;
  return { rows, per, unit: g.unit === 'cm' ? 'cm' : 'in' };
}

function normalizeSize(size) {
  if (!size || typeof size !== 'object') return null;
  const count = Math.floor(num(size.count));
  const index = Math.floor(num(size.index, -1));
  if (count < 2 || count > 15 || index < 0 || index >= count) return null;
  const others = ['show', 'fade', 'hide'].includes(size.others) ? size.others : 'show';
  return { count, index, highlight: size.highlight !== false, others };
}

// What analyzePattern() stored about the PDF. Only known fields, each checked, since a project file
// from someone else can hold anything (e.g. sizes: "abc" would break the size dialog).
function normalizePattern(pat) {
  if (!pat || typeof pat !== 'object' || Array.isArray(pat)) return null;
  const count = Math.floor(num(pat.sizeCount));
  const sizes = Array.isArray(pat.sizes) && pat.sizes.length >= 2 && pat.sizes.length <= 15 && pat.sizes.every((x) => typeof x === 'string' && x.length <= 30)
    ? pat.sizes : null;
  const gauge = normalizeGauge(pat.gauge);
  const pages = Math.max(1, Math.floor(num(pat.pages, 1)));
  return {
    name: typeof pat.name === 'string' && pat.name ? pat.name.slice(0, 200) : 'Pattern',
    pages,
    analyzed: num(pat.analyzed),
    noText: !!pat.noText,
    sizes,
    sizeCount: count >= 2 && count <= 15 ? count : null,
    gauge: gauge && Number.isFinite(pat.gauge.sts) ? { ...gauge, sts: pat.gauge.sts } : gauge,
    ocr: normalizeScanSummary(pat.ocr),
    checks: normalizeScanChecks(pat.checks).filter((c) => c.page <= pages), // none past the last page
    // which PDF its details came from (size:start of SHA-256), to notice a different one
    fingerprint: typeof pat.fingerprint === 'string' && /^\d{1,12}:[0-9a-f]{24}$/.test(pat.fingerprint) ? pat.fingerprint : '',
  };
}

// Places in a read scan you've checked against the page ("check the numbers"): where (the page,
// counted from 1, and a box in fractions of it), what was read there (at: its place in the page's
// text), and what it should say instead, or null if it was right. added: a list you typed in.
const MAX_SCAN_CHECKS = 1000;
function normalizeScanChecks(checks) {
  if (!Array.isArray(checks)) return [];
  const frac = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
  const out = [];
  for (const c of checks.slice(0, MAX_SCAN_CHECKS)) {
    if (!c || typeof c !== 'object' || typeof c.read !== 'string' || ![c.x, c.y, c.w, c.h].every(frac)) continue;
    if (c.added === true) {
      // a size list the reader missed, typed in and placed on the page by you
      const typed = typeof c.fixed === 'string' ? c.fixed.trim().slice(0, 200) : '';
      if (typed) out.push({ page: Math.max(1, Math.floor(num(c.page, 1))), x: c.x, y: c.y, w: Math.min(c.w, 1 - c.x), h: Math.min(c.h, 1 - c.y), at: 0, read: '', fixed: typed, added: true });
      continue;
    }
    if (!c.read) continue;
    out.push({
      page: Math.max(1, Math.floor(num(c.page, 1))),
      x: c.x, y: c.y, w: Math.min(c.w, 1 - c.x), h: Math.min(c.h, 1 - c.y),
      at: Math.max(0, Math.floor(num(c.at))),
      read: c.read.slice(0, 200),
      fixed: typeof c.fixed === 'string' && c.fixed.trim() ? c.fixed.trim().slice(0, 200) : null,
      // which reading it was made against, and what's around it, so a changed reading is noticed
      ...(typeof c.basis === 'string' && c.basis ? { basis: c.basis.slice(0, 140) } : {}),
      ...(c.look === true ? { look: true } : {}),
      ...(c.later === true ? { later: true } : {}),
      ...(c.ignore === true ? { ignore: true } : {}),
      ...(typeof c.before === 'string' && typeof c.after === 'string' ? { before: c.before.slice(0, 20), after: c.after.slice(0, 20) } : {}),
    });
  }
  return out;
}

// A short summary of the scan reading (the reading itself is stored next to the PDF), or null.
function normalizeScanSummary(ocr) {
  if (!ocr || typeof ocr !== 'object' || Array.isArray(ocr)) return null;
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const avg = num(ocr.avgConf, NaN);
  return {
    engine: text(ocr.engine, 100),
    created: text(ocr.created, 30),
    avgConf: avg >= 0 && avg <= 100 ? avg : null,
    unsure: Math.max(0, Math.floor(num(ocr.unsure))),
    seen: ocr.seen === true, // the "check the numbers" notice was closed
    fromFile: ocr.fromFile === true, // the reading came with a project file
  };
}

function normalizeSection(s) {
  const bar = s.bar && typeof s.bar === 'object' && Number.isFinite(s.bar.y) && Number.isFinite(s.bar.h)
    ? { page: Math.max(0, Math.floor(num(s.bar.page))), y: s.bar.y, h: s.bar.h }
    : { ...DEFAULT_BAR };
  return {
    id: typeof s.id === 'string' && s.id ? s.id : newId(),
    name: typeof s.name === 'string' && s.name.trim() ? s.name : 'Main',
    rows: Math.max(0, num(s.rows)),
    target: posIntOrNull(s.target),
    counters: (Array.isArray(s.counters) ? s.counters : []).filter((c) => c && typeof c === 'object').map(normalizeCounter),
    bar,
  };
}

// Fills in every field a project needs. Older projects (one row count, no sections) become
// a project with a single "Main" section.
function normalizeProject(raw, id) {
  const now = Date.now();
  let sections = (Array.isArray(raw.sections) ? raw.sections : []).filter((s) => s && typeof s === 'object').map(normalizeSection);
  if (!sections.length) sections = [normalizeSection({ name: 'Main', rows: raw.rows, target: raw.target, counters: raw.counters, bar: raw.bar })];
  const ids = new Set();
  for (const s of sections) { if (ids.has(s.id)) s.id = newId(); ids.add(s.id); }
  const active = sections.find((s) => s.id === raw.activeSection) || sections[0];
  const p = {
    ...raw,
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'Untitled project',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    created: num(raw.created, now),
    updated: num(raw.updated, now),
    pattern: normalizePattern(raw.pattern),
    sections,
    activeSection: active.id,
    size: normalizeSize(raw.size),
    gauge: normalizeGauge(raw.gauge),
    // Version 1 stored undo steps as JSON strings; later versions store plain objects.
    history: (Array.isArray(raw.history) ? raw.history : []).map((h) => {
      try { return typeof h === 'string' ? JSON.parse(h) : h; } catch (err) { return null; }
    }).filter((h) => h && typeof h === 'object').slice(-HISTORY_LIMIT),
  };
  loadSection(p, active);
  ensurePatternDefaults(p);
  return p;
}

/*
 * Sections: p.sections holds every section's progress. The active section's progress is
 * also kept directly on the project (p.rows, p.target, p.counters, p.bar), which is what the
 * rest of the app reads and changes. storeSection() copies it back before saving or switching.
 */
function activeSectionOf(p) {
  return p.sections.find((s) => s.id === p.activeSection) || p.sections[0];
}

function loadSection(p, s) {
  p.activeSection = s.id;
  p.rows = s.rows;
  p.target = s.target;
  p.counters = s.counters;
  p.bar = s.bar;
}

function storeSection(p) {
  if (!p.sections) return;
  const s = activeSectionOf(p);
  s.rows = p.rows;
  s.target = p.target;
  s.counters = p.counters;
  s.bar = p.bar;
}

// Brings saved data (or a backup file) up to the current shape and fills in any
// missing fields, so the rest of the app can rely on them. Throws on data it can't use.
function migrate(data) {
  if (!data || !Array.isArray(data.projects)) throw new Error('Not Stitch Keeper data');
  if (num(data.version, 1) > SCHEMA_VERSION) {
    throw new Error('This backup was made by a newer version of Stitch Keeper.');
  }
  const seen = new Set();
  const projects = [];
  for (const raw of data.projects) {
    if (!raw || typeof raw !== 'object') continue;
    // An id like "ocr:…" would share a storage key with another project's scan reading (pattern.js).
    let id = typeof raw.id === 'string' && raw.id && !raw.id.startsWith(SCAN_KEY_PREFIX) ? raw.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    projects.push(normalizeProject(raw, id));
  }
  return { ...data, version: SCHEMA_VERSION, projects };
}

let loadProblem = null;

function loadState() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (err) {
    console.warn('Could not load saved data', err);
    // Keep the unreadable copy so it isn't overwritten by the next save.
    if (raw) {
      try { localStorage.setItem(`stitch-keeper:unreadable-${Date.now()}`, raw); } catch (e) { /* ignore */ }
      loadProblem = "Your saved projects couldn't be read. A copy was kept; restore a backup file to get them back.";
    }
  }
  return { version: SCHEMA_VERSION, projects: [] };
}

let state = loadState();

function save() {
  let ok = true;
  state.projects.forEach(storeSection);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save', err);
    ok = false;
  }
  // Stays visible for as long as saving keeps failing.
  const banner = document.getElementById('save-warning');
  if (banner) banner.hidden = ok;
  return ok;
}

// Ask the browser not to clear our data when space runs low.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

// Another open copy of the app (a browser tab and the home-screen app) saved: pick up its changes.
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY || !e.newValue) return;
  try {
    state = migrate(JSON.parse(e.newValue));
    if (document.activeElement && document.activeElement.id === 'notes') document.activeElement.blur();
    route();
  } catch (err) { /* ignore a bad write from elsewhere */ }
});

/* ---------- Helpers ---------- */

const $ = (sel) => document.querySelector(sel);

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of children) node.append(child);
  return node;
}

function parsePositiveInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

let toastTimer, toastId = 0;
// The toast stays in the page (just invisible) so screen readers reliably announce it.
// toast('Done', { action: 'Undo', run: fn }) adds a button and stays up longer.
// toast('Working…', { busy: true }) stays up until the next toast or hideToast(id). Returns an id.
// Longer messages stay up longer, so there's time to read them.
function toast(message, { action, run, busy } = {}) {
  const t = $('#toast');
  t.textContent = message;
  if (action) {
    t.append(' ', el('button', { type: 'button', class: 'toast-action', text: action, onclick: () => { t.classList.remove('show'); run(); } }));
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  if (!busy) {
    const ms = action ? 8000 : Math.min(7000, Math.max(2600, message.length * 60));
    toastTimer = setTimeout(() => { t.classList.remove('show'); }, ms);
  }
  return ++toastId;
}

// Hides the toast, if it's still the one with this id (a newer message stays).
function hideToast(id) {
  if (id === toastId) $('#toast').classList.remove('show');
}

// Lets the browser draw (e.g. a "working…" toast) before a long piece of work blocks the page.
const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

// Is this counter on one of its "remind me" rows right now?
function counterDue(c) {
  return !!(c.alertRounds && c.alertRounds.length && c.value > 0 && c.alertRounds.includes(c.value));
}

// How a counter reads at a glance: "3/8", "repeat 2 of 13", and its reminder when due.
function counterText(c) {
  let sub = '';
  if (c.max) sub = c.times ? `repeat ${c.laps + 1} of ${c.times}` : `repeat ${c.laps + 1}`;
  const due = counterDue(c) ? (c.alertText || 'Check your pattern') : '';
  return { value: c.max ? `${c.value}/${c.max}` : String(c.value), sub, due };
}

// After counting forward: reminders and "last repeat" notices for counters that just changed.
function counterNotices(counters) {
  const messages = [];
  for (const c of counters) {
    if (counterDue(c)) messages.push(`${c.name}: ${c.alertText || 'check your pattern'}`);
    if (c.max && c.times && c.laps + 1 === c.times && c.value === c.max) {
      messages.push(`${c.name}: last row of the last repeat!`);
    } else if (c.max && c.times && c.laps >= c.times && c.value === 1) {
      messages.push(`${c.name}: all ${c.times} repeats are done.`);
    }
  }
  return messages;
}

// A short tap for every count; a double pulse you can feel without looking when a repeat
// rolls over or you reach your row goal. (Android only; iPhones don't allow vibration.)
function buzz(special) {
  if (navigator.vibrate) navigator.vibrate(special ? [20, 80, 20] : 15);
}

function projectById(id) {
  return state.projects.find((p) => p.id === id) || null;
}

/* ---------- Counter logic ---------- */

// Returns true when the counter rolls over into its next repeat.
function stepUp(counter) {
  counter.value += 1;
  if (counter.max && counter.value > counter.max) {
    counter.value = 1;
    counter.laps += 1;
    return true;
  }
  return false;
}

function stepDown(counter) {
  if (counter.max && counter.value <= 1 && counter.laps > 0) {
    counter.value = counter.max;
    counter.laps -= 1;
  } else if (counter.value > 0) {
    counter.value -= 1;
  }
}

// Save a copy of the counts before each change so Undo can restore it.
function remember(project) {
  project.history.push(JSON.parse(JSON.stringify({
    sectionId: project.activeSection, rows: project.rows, counters: project.counters, bar: project.bar,
  })));
  if (project.history.length > HISTORY_LIMIT) project.history.shift();
}

function changed(project) {
  project.updated = Date.now();
  save();
  renderProject();
  patternChanged();
}

/* ---------- Routing ---------- */

let currentId = null;
let openedFromList = false;
let openedPatternInApp = false;

// Screens: "#" = project list, "#/p/<id>" = project, "#/p/<id>/pattern" = pattern viewer.
function route() {
  const match = location.hash.match(/^#\/p\/([^/]+)(\/pattern)?$/);
  const project = match ? projectById(decodeURIComponent(match[1])) : null;
  const onPattern = !!(project && match[2] && project.pattern);
  currentId = project ? project.id : null;
  if (!project) openedFromList = false;
  if (!onPattern) openedPatternInApp = false;
  $('#projects-view').hidden = !!project;
  $('#project-view').hidden = !project || onPattern;
  $('#pattern-view').hidden = !onPattern;
  document.body.classList.toggle('no-scroll', onPattern);
  if (onPattern) showPattern(project);
  else if (project) renderProject();
  else {
    closePatternDoc(); // free the PDF's memory when back on the project list
    renderList();
  }
  updateWakeLock();
  if (!onPattern) window.scrollTo(0, 0);
}

// Bluetooth page turners and keyboards: → ↓ Space PageDown count a row; ← ↑ PageUp take one back.
document.addEventListener('keydown', (e) => {
  if (!currentId || e.altKey || e.ctrlKey || e.metaKey) return;
  if (document.querySelector('dialog[open]') || e.target.closest('input, textarea, select, button')) return;
  const forward = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'];
  const back = ['ArrowLeft', 'ArrowUp', 'PageUp'];
  if (forward.includes(e.key)) { e.preventDefault(); if (!e.repeat) bumpRow(1); }
  else if (back.includes(e.key)) { e.preventDefault(); if (!e.repeat) bumpRow(-1); }
});

function openPattern(id) {
  openedPatternInApp = true;
  history.pushState(null, '', '#/p/' + encodeURIComponent(id) + '/pattern');
  route();
}

function goBackFromPattern() {
  if (openedPatternInApp) {
    history.back();
  } else {
    history.replaceState(null, '', '#/p/' + encodeURIComponent(currentId));
    route();
  }
}

function openProject(id) {
  openedFromList = true;
  history.pushState(null, '', '#/p/' + encodeURIComponent(id));
  route();
}

function goToList() {
  if (openedFromList) {
    history.back(); // keeps the phone's back button in sync
  } else {
    history.replaceState(null, '', location.pathname + location.search);
    route();
  }
}

window.addEventListener('popstate', route);

/* ---------- Project list ---------- */

function renderList() {
  const list = $('#project-list');
  list.replaceChildren();
  const projects = [...state.projects].sort((a, b) => b.updated - a.updated);
  $('#empty-projects').hidden = projects.length > 0;
  for (const p of projects) {
    const rowText = p.target ? `Row ${p.rows} of ${p.target}` : `Row ${p.rows}`;
    const meta = p.sections.length > 1 ? `${activeSectionOf(p).name} · ${rowText}` : rowText;
    list.append(el('li', {}, [
      el('button', { class: 'project-card', onclick: () => openProject(p.id) }, [
        el('span', { class: 'name', text: p.name }),
        el('span', { class: 'meta', text: meta }),
      ]),
    ]));
  }
}

/* ---------- Single project ---------- */

function current() {
  return projectById(currentId);
}

function renderProject() {
  const p = current();
  if (!p) return;
  $('#project-title').textContent = p.name;
  renderSectionTabs(p);
  $('#row-number').textContent = p.rows;

  if (p.target) {
    $('#row-target').textContent = `of ${p.target}`;
    $('#progress').hidden = false;
    $('#progress-bar').style.width = Math.min(100, (p.rows / p.target) * 100) + '%';
    $('#progress').setAttribute('aria-valuemax', String(p.target));
    $('#progress').setAttribute('aria-valuenow', String(Math.min(p.rows, p.target)));
  } else {
    $('#row-target').textContent = '';
    $('#progress').hidden = true;
  }

  $('#undo-btn').disabled = p.history.length === 0;

  const list = $('#counter-list');
  list.replaceChildren();
  $('#empty-counters').hidden = p.counters.length > 0;
  for (const c of p.counters) {
    const text = counterText(c);
    list.append(el('li', { class: 'counter' + (c.follow ? ' linked' : '') + (text.due ? ' due' : '') }, [
      el('button', { class: 'info', 'aria-label': `Edit ${c.name}`, onclick: () => openCounterDialog(c.id) }, [
        el('div', { class: 'name' }, [c.name, ...(c.follow ? [' ', el('span', { class: 'tag', text: 'auto' })] : [])]),
        el('div', { class: 'sub', text: text.sub }),
        ...(text.due ? [el('div', { class: 'due-note', text: '⚑ ' + text.due })] : []),
      ]),
      el('button', { class: 'btn', 'aria-label': `${c.name} minus one`, text: '−', onclick: () => bumpCounter(c.id, -1) }),
      el('span', { class: 'value', 'aria-live': 'polite', text: text.value }),
      el('button', { class: 'btn', 'aria-label': `${c.name} plus one`, text: '+', onclick: () => bumpCounter(c.id, 1) }),
    ]));
  }

  renderPatternSection(p);

  const notes = $('#notes');
  if (document.activeElement !== notes) notes.value = p.notes || '';
}

const DOUBLE_TAP_MS = 300;
let lastRowPlus = 0;

function bumpRow(delta) {
  const p = current();
  if (!p) return;
  if (delta < 0 && p.rows === 0) return;
  if (delta > 0) {
    // A shaky double tap shouldn't count two rows.
    const now = Date.now();
    if (now - lastRowPlus < DOUBLE_TAP_MS) return;
    lastRowPlus = now;
  }
  remember(p);
  p.rows += delta;
  let rolledOver = false;
  for (const c of p.counters) {
    if (!c.follow) continue;
    if (delta > 0) rolledOver = stepUp(c) || rolledOver;
    else stepDown(c);
  }
  moveBarForRows(p, delta);
  const reachedGoal = delta > 0 && p.target && p.rows === p.target;
  const messages = delta > 0 ? counterNotices(p.counters.filter((c) => c.follow)) : [];
  if (reachedGoal) messages.push(`You reached row ${p.target}!`);
  buzz(rolledOver || messages.length > 0);
  changed(p);
  if (messages.length) toast(messages.join(' · '));
}

function bumpCounter(counterId, delta) {
  const p = current();
  const c = p && p.counters.find((x) => x.id === counterId);
  if (!c) return;
  remember(p);
  const rolledOver = delta > 0 ? stepUp(c) : (stepDown(c), false);
  const messages = delta > 0 ? counterNotices([c]) : [];
  buzz(rolledOver || messages.length > 0);
  changed(p);
  if (messages.length) toast(messages.join(' · '));
}

function undo() {
  const p = current();
  if (!p || p.history.length === 0) return;
  const snapshot = p.history.pop();
  const section = snapshot.sectionId && p.sections.find((s) => s.id === snapshot.sectionId);
  if (section && section.id !== p.activeSection) {
    storeSection(p);
    loadSection(p, section);
  }
  p.rows = snapshot.rows;
  p.counters = snapshot.counters;
  if (snapshot.bar) {
    p.bar = snapshot.bar;
    viewer.pendingScroll = true;
  }
  changed(p);
  toast('Undone');
}

$('#row-plus').addEventListener('click', () => bumpRow(1));
$('#row-minus').addEventListener('click', () => bumpRow(-1));
$('#undo-btn').addEventListener('click', undo);
$('#back-btn').addEventListener('click', goToList);

let notesTimer = null;
let notesProject = null;

// Saves typed notes right away (also used when the app is hidden, since phones may close it).
function flushNotes() {
  if (!notesTimer) return;
  clearTimeout(notesTimer);
  notesTimer = null;
  if (notesProject) notesProject.updated = Date.now();
  if (save()) {
    const saved = $('#notes-saved');
    saved.hidden = false;
    setTimeout(() => { saved.hidden = true; }, 1200);
  }
}

$('#notes').addEventListener('input', (e) => {
  const p = current();
  if (!p) return;
  p.notes = e.target.value;
  notesProject = p;
  clearTimeout(notesTimer);
  notesTimer = setTimeout(flushNotes, 400);
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNotes(); });
window.addEventListener('pagehide', flushNotes);

/* ---------- Dialogs ---------- */

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => btn.closest('dialog').close());
});

// Project dialog
let editingProjectId = null;

function openProjectDialog(id) {
  const p = id ? projectById(id) : null;
  editingProjectId = p ? p.id : null;
  const form = $('#project-form');
  form.reset();
  $('#project-dialog-title').textContent = p ? 'Edit project' : 'New project';
  $('#delete-project-btn').hidden = !p;
  form.elements.name.value = p ? p.name : '';
  $('#project-dialog').showModal();
}

$('#new-project-btn').addEventListener('click', () => openProjectDialog(null));
$('#edit-project-btn').addEventListener('click', () => openProjectDialog(currentId));

$('#project-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const name = form.elements.name.value.trim();
  if (!name) return;
  $('#project-dialog').close();

  if (editingProjectId) {
    const p = projectById(editingProjectId);
    p.name = name;
    changed(p);
  } else {
    const p = normalizeProject({ name }, newId());
    state.projects.push(p);
    save();
    openProject(p.id);
  }
});

/* ---------- Sections (Yoke, Body, Sleeve 1, ...) ---------- */

let editingSectionId = null; // null = adding a new section

function switchSection(p, sectionId) {
  const s = p.sections.find((x) => x.id === sectionId);
  if (!s || s.id === p.activeSection) return;
  storeSection(p);
  loadSection(p, s);
  viewer.pendingScroll = true; // each section remembers its own place in the pattern
  changed(p);
}

function renderSectionTabs(p) {
  const strip = $('#section-tabs');
  strip.replaceChildren(
    ...p.sections.map((s) => {
      const active = s.id === p.activeSection;
      return el('button', {
        class: 'section-tab' + (active ? ' active' : ''),
        'aria-pressed': String(active),
        title: active ? 'Tap again to rename or change this section' : `Switch to ${s.name}`,
        onclick: () => (active ? openSectionDialog(s.id) : switchSection(p, s.id)),
      }, [s.name, ...(active ? [el('span', { class: 'edit-hint', 'aria-hidden': 'true', text: ' ✎' })] : [])]);
    }),
    el('button', { class: 'section-tab add', text: '+ Section', onclick: () => openSectionDialog(null) }),
  );
}

function openSectionDialog(id) {
  const p = current();
  if (!p) return;
  const s = id ? p.sections.find((x) => x.id === id) : null;
  editingSectionId = s ? s.id : null;
  const form = $('#section-form');
  form.reset();
  $('#section-dialog-title').textContent = s ? 'Edit section' : 'New section';
  form.elements.name.value = s ? s.name : '';
  form.elements.target.value = s ? ((s.id === p.activeSection ? p.target : s.target) || '') : '';
  $('#copy-counters-row').hidden = !!s || p.counters.length === 0;
  $('#copy-counters-name').textContent = activeSectionOf(p).name;
  $('#reset-rows-btn').hidden = !s;
  $('#delete-section-btn').hidden = !s || p.sections.length < 2;
  const g = p.gauge || (p.pattern && p.pattern.gauge) || null;
  $('#gauge-source').hidden = !!p.gauge || !g;
  form.elements.gaugeRows.value = g ? g.rows : '';
  form.elements.gaugePer.value = g ? g.per : '';
  form.elements.unit.value = g ? g.unit : 'in';
  $('#gauge-box').open = false;
  updateGauge();
  $('#section-dialog').showModal();
}

// "8½", "8 1/2", "8.5" or "20,5" → a number.
function parseLength(text) {
  const t = String(text).trim().replace(',', '.');
  const fr = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
  let m = t.match(/^(\d+(?:\.\d+)?)?\s*([½¼¾⅓⅔⅛⅜⅝⅞])?$/);
  if (m && (m[1] || m[2])) return num(parseFloat(m[1] || '0')) + (m[2] ? fr[m[2]] : 0);
  m = t.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/);
  if (m && +m[3]) return (m[1] ? +m[1] : 0) + m[2] / m[3];
  return NaN;
}

function gaugeRows() {
  const f = $('#section-form').elements;
  const rows = parseFloat(f.gaugeRows.value), per = parseFloat(f.gaugePer.value), len = parseLength(f.workLength.value);
  if (!(rows > 0 && per > 0 && len > 0)) return null;
  return Math.round((len * rows) / per);
}

function updateGauge() {
  const f = $('#section-form').elements;
  const n = gaugeRows();
  $('#gauge-result').textContent = n
    ? `${f.workLength.value.trim()} ${f.unit.value} ≈ ${n} rows at your gauge.`
    : 'Enter your gauge and the length to work.';
  $('#gauge-use').hidden = !n;
}

$('#section-form').addEventListener('input', updateGauge);
$('#gauge-use').addEventListener('click', () => {
  const n = gaugeRows();
  if (!n) return;
  $('#section-form').elements.target.value = n;
  toast(`Row goal set to ${n}. Measure to be sure; row gauge can drift.`);
});

$('#section-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const p = current();
  const form = e.target;
  const name = form.elements.name.value.trim();
  if (!p || !name) return;
  const target = parsePositiveInt(form.elements.target.value);
  $('#section-dialog').close();
  const gRows = parseFloat(form.elements.gaugeRows.value), gPer = parseFloat(form.elements.gaugePer.value);
  if (gRows > 0 && gPer > 0) p.gauge = { rows: gRows, per: gPer, unit: form.elements.unit.value };

  if (editingSectionId) {
    const s = p.sections.find((x) => x.id === editingSectionId);
    s.name = name;
    if (s.id === p.activeSection) p.target = target;
    else s.target = target;
    changed(p);
  } else {
    // "Copy counters" sets up Sleeve 2 like Sleeve 1, with every count back at 0.
    const copy = form.elements.copy.checked;
    const counters = copy ? p.counters.map((c) => ({ ...c, id: newId(), value: 0, laps: 0 })) : [];
    const s = normalizeSection({ name, target, counters, bar: { ...p.bar } });
    storeSection(p);
    p.sections.push(s);
    loadSection(p, s);
    changed(p);
    toast(`Now counting ${name}.`);
  }
});

$('#reset-rows-btn').addEventListener('click', () => {
  const p = current();
  if (!p) return;
  if (editingSectionId !== p.activeSection) switchSection(p, editingSectionId);
  remember(p);
  p.rows = 0;
  $('#section-dialog').close();
  changed(p);
  toast('Rows reset to 0. Tap ↶ to undo.');
});

$('#delete-section-btn').addEventListener('click', () => {
  const p = current();
  const s = p && p.sections.find((x) => x.id === editingSectionId);
  if (!s || p.sections.length < 2) return;
  if (!confirm(`Delete the section “${s.name}” and its counts? This can't be undone.`)) return;
  storeSection(p);
  p.sections = p.sections.filter((x) => x.id !== s.id);
  p.history = p.history.filter((h) => h.sectionId !== s.id);
  if (p.activeSection === s.id) loadSection(p, p.sections[0]);
  $('#section-dialog').close();
  changed(p);
});

$('#delete-project-btn').addEventListener('click', () => {
  const p = projectById(editingProjectId);
  if (!p) return;
  if (!confirm(`Delete “${p.name}”? This can't be undone.`)) return;
  state.projects = state.projects.filter((x) => x.id !== p.id);
  save();
  if (viewer.projectId === p.id) closePatternDoc();
  deletePatternFile(p.id);
  $('#project-dialog').close();
  goToList();
});

// Counter dialog
let editingCounterId = null;

function openCounterDialog(id) {
  const p = current();
  const c = id ? p.counters.find((x) => x.id === id) : null;
  editingCounterId = c ? c.id : null;
  const form = $('#counter-form');
  form.reset();
  $('#counter-dialog-title').textContent = c ? 'Edit counter' : 'New counter';
  $('#delete-counter-btn').hidden = !c;
  $('#reset-counter-btn').hidden = !c;
  form.elements.name.value = c ? c.name : '';
  form.elements.max.value = c && c.max ? c.max : '';
  form.elements.follow.checked = c ? c.follow : true;
  form.elements.times.value = c && c.times ? c.times : '';
  form.elements.alertRounds.value = c && c.alertRounds ? c.alertRounds.join(', ') : '';
  form.elements.alertText.value = c && c.alertText ? c.alertText : '';
  $('#counter-dialog').showModal();
}

$('#add-counter-btn').addEventListener('click', () => openCounterDialog(null));

$('#counter-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const p = current();
  const form = e.target;
  const name = form.elements.name.value.trim();
  if (!p || !name) return;
  const max = parsePositiveInt(form.elements.max.value);
  const follow = form.elements.follow.checked;
  const times = max ? parsePositiveInt(form.elements.times.value) : null;
  const alertRounds = parseRoundList(form.elements.alertRounds.value, max);
  const alertText = form.elements.alertText.value.trim();
  $('#counter-dialog').close();

  const c = editingCounterId && p.counters.find((x) => x.id === editingCounterId);
  const settings = { name, max, follow, times, alertRounds, alertText };
  if (c) {
    Object.assign(c, settings);
    if (max && c.value > max) c.value = max;
    if (!max) c.laps = 0;
  } else {
    p.counters.push({ id: newId(), ...settings, value: 0, laps: 0 });
  }
  changed(p);
});

// "1, 2" or "1-2" → [1, 2]; ignores anything outside 1..max.
function parseRoundList(text, max) {
  const rounds = new Set();
  for (const part of String(text).split(/[,\s]+/)) {
    const range = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    const [lo, hi] = range ? [Number(range[1]), Number(range[2])] : [Number(part), Number(part)];
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi - lo > 500) continue;
    for (let n = lo; n <= hi; n++) if (n >= 1 && (!max || n <= max)) rounds.add(n);
  }
  return [...rounds].sort((a, b) => a - b);
}

$('#reset-counter-btn').addEventListener('click', () => {
  const p = current();
  const c = p && p.counters.find((x) => x.id === editingCounterId);
  if (!c) return;
  remember(p);
  c.value = 0;
  c.laps = 0;
  $('#counter-dialog').close();
  changed(p);
  toast(`${c.name} reset. Tap ↶ to undo.`);
});

$('#delete-counter-btn').addEventListener('click', () => {
  const p = current();
  if (!p) return;
  remember(p);
  p.counters = p.counters.filter((x) => x.id !== editingCounterId);
  $('#counter-dialog').close();
  changed(p);
  toast('Counter deleted. Tap ↶ to undo.');
});

/* ---------- Backup ---------- */

const LAST_BACKUP_KEY = 'stitch-keeper:last-backup';
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function showLastBackup() {
  let when = null;
  try { when = Number(localStorage.getItem(LAST_BACKUP_KEY)) || null; } catch (err) { /* ignore */ }
  $('#last-backup').textContent = when
    ? `Last backup: ${new Date(when).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
    : 'No backup saved yet.';
}

$('#menu-btn').addEventListener('click', () => {
  showLastBackup();
  $('#menu-dialog').showModal();
});

$('#export-btn').addEventListener('click', async () => {
  flushNotes();
  state.projects.forEach(storeSection);
  // Undo steps aren't needed in a backup and only make it bigger.
  const data = { ...state, exported: Date.now(), projects: state.projects.map((p) => ({ ...p, history: [] })) };
  const name = `stitch-keeper-backup-${new Date().toISOString().slice(0, 10)}.json`;
  try {
    await deliverFile([JSON.stringify(data, null, 2)], name, 'Stitch Keeper backup', isIOS);
    try { localStorage.setItem(LAST_BACKUP_KEY, String(Date.now())); } catch (err) { /* ignore */ }
    showLastBackup();
  } catch (err) {
    if (err && err.name !== 'AbortError') toast("Couldn't save the backup file.");
  }
});

// A JSON file from pieces of text (see bundleParts), without joining them into one big string.
const jsonFile = (parts, name) => new File(parts, name, { type: 'application/json' });

// Sends a file through the share sheet when `share` is true and the device can share it, otherwise
// downloads it. Returns 'shared' or 'downloaded'. Throws AbortError when the share sheet is closed, and
// NotAllowedError when the browser decides the tap was too long ago (slow packing on an old iPad).
async function shareOrDownload(file, title, share) {
  // Download links are unreliable in iPhone/iPad home-screen apps; the share sheet ("Save to Files") works.
  if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title });
    return 'shared';
  }
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

const deliverFile = (parts, name, title, share) => shareOrDownload(jsonFile(parts, name), title, share);

$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const doc = await readJsonFile(file);
  if (doc === null) return;
  let data;
  try {
    if (isBundle(doc)) { await importProjectFile(doc); return; } // a project file picked by mistake: add it
    data = migrate(doc);
  } catch (err) {
    toast(err && /newer version/.test(err.message) ? err.message : "That file doesn't look like a Stitch Keeper backup.");
    return;
  }
  const count = data.projects.length;
  if (!confirm(`Replace the projects on this device with the ${count} project(s) in this backup?`)) return;
  // Keep what was here before, in case the wrong file was picked.
  try { localStorage.setItem('stitch-keeper:before-restore', JSON.stringify(state)); } catch (err) { /* no room; carry on */ }
  closePatternDoc();
  state = data;
  if (!save()) return;
  $('#menu-dialog').close();
  history.replaceState(null, '', location.pathname + location.search);
  openedFromList = false;
  route();
  reconcilePatterns();
  toast(`Backup restored (${count} project${count === 1 ? '' : 's'})`);
});

/* ---------- Project files (send one project, with its PDF, to another device) ---------- */

// base64 <-> bytes using the browser's own (native) code: far less memory and time on a phone than
// building strings in JS (bytesToBase64 / base64ToBytes in transfer.js are the fallback).
function bufferToBase64(buffer) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([buffer]));
  });
}

async function base64ToBuffer(b64) {
  try {
    return await (await fetch(`data:application/octet-stream;base64,${b64}`)).arrayBuffer();
  } catch (err) {
    return base64ToBytes(b64).buffer;
  }
}

async function projectBundle(p) {
  if (p.id === currentId) flushNotes();
  storeSection(p);
  let pdf = null, reading = null;
  if (p.pattern) {
    try {
      const file = await getPatternFile(p.id);
      if (file && file.data) pdf = { name: file.name, base64: await bufferToBase64(file.data) };
    } catch (err) { console.warn('Could not read the pattern', err); }
    // A scanned pattern's reading goes too, so the other device doesn't have to read it again.
    if (pdf && p.pattern.ocr) {
      try { reading = (await getScanReading(p.id)) || null; } catch (err) { console.warn('Could not read the scan reading', err); }
    }
  }
  return makeBundle(p, pdf, SCHEMA_VERSION, Date.now(), reading);
}

// Packs a project (and its PDF) into a file, then shares or downloads it. btn shows that it's busy.
async function sendProject(p, btn) {
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  let busy = toast('Getting the file ready…', { busy: true });
  try {
    if (p.pattern) {
      try {
        const f = await getPatternFile(p.id);
        if (f && f.data) busy = toast(`Packing the pattern (${Math.max(1, Math.round(f.data.byteLength / 1e6))} MB)…`, { busy: true });
      } catch (err) { /* projectBundle reports it */ }
    }
    await nextPaint();
    const bundle = await projectBundle(p);
    const file = sendFile.make(bundle, p);
    // Phones and tablets get the share sheet (AirDrop, Quick Share, Drive, ...); a PC saves the file.
    const share = isIOS || matchMedia('(pointer: coarse)').matches;
    const missingPdf = !!p.pattern && !bundle.pdf;
    try {
      reportSent(await shareOrDownload(file, p.name, share), file, missingPdf);
    } catch (err) {
      if (!(err && err.name === 'NotAllowedError')) throw err;
      // Packing took too long for the browser to count it as part of the tap: a second tap shares it.
      toast('The file is ready.', { action: 'Share', run: () => shareAgain(file, p.name, missingPdf) });
    }
  } catch (err) {
    if (err && err.name === 'AbortError') hideToast(busy);
    else toast("Couldn't make the project file.");
  } finally {
    if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
}

// On an object so tests can see the file that would be sent.
const sendFile = { make: (bundle, p) => jsonFile(bundleParts(bundle), bundleFileName(p.name)) };

async function shareAgain(file, title, missingPdf) {
  try {
    reportSent(await shareOrDownload(file, title, true), file, missingPdf);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    reportSent(await shareOrDownload(file, title, false), file, missingPdf); // still refused: save it instead
  }
}

function reportSent(how, file, missingPdf) {
  const where = how === 'shared' ? 'Sent.' : `Saved as “${file.name}” (look in Downloads).`;
  toast(missingPdf
    ? `${where} The pattern PDF couldn't be read, so it isn't in the file.`
    : `${where} On the other device: ⋯ → Add a project from a file.`);
}

$('#send-btn').addEventListener('click', (e) => {
  const p = current();
  if (p) sendProject(p, e.currentTarget);
});

const MAX_FILE_BYTES = 60e6; // project files are the PDF plus about a third; patterns are rarely over 40 MB
const MAX_PROJECT_CHARS = 500e3;

// Reads a picked file as JSON. Returns null (after telling the user) if it's far too big; undefined if it isn't JSON.
async function readJsonFile(file) {
  if (file.size > MAX_FILE_BYTES) {
    toast('That file is too big to be a Stitch Keeper file.');
    return null;
  }
  try { return JSON.parse(await file.text()); } catch (err) { return undefined; }
}

// Asks what to do when this device already has the project in a file: 'replace', 'copy' (keep both), or null.
function askReplace(here, incoming, exported) {
  const when = (t) => {
    if (!t) return 'unknown';
    const d = new Date(t);
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString()
      ? `today, ${time}`
      : `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
  };
  $('#replace-title').textContent = `Replace “${here.name}”?`;
  $('#replace-here').textContent = `${projectSummary(here)} · last changed ${when(here.updated)}`;
  $('#replace-file').textContent = `${projectSummary(incoming)} · sent ${when(exported)}`;
  // Counted here after the file was made? Then replacing would lose those rows.
  $('#replace-warning').hidden = !(exported && here.updated > exported);
  const dialog = $('#replace-dialog');
  return new Promise((resolve) => {
    const done = (choice) => { dialog.removeEventListener('close', onClose); dialog.close(); resolve(choice); };
    const onClose = () => done(null); // Esc
    dialog.addEventListener('close', onClose);
    dialog.querySelectorAll('[data-choice]').forEach((btn) => { btn.onclick = () => done(btn.dataset.choice || null); });
    dialog.showModal();
  });
}

// Stores (or removes) a project's PDF, and its scan reading if it has one; returns false, after telling
// the user, if it couldn't.
async function storePdf(id, pdf, reading = null) {
  try {
    if (pdf) {
      await putPatternFile(id, { name: pdf.name, data: pdf.data }, reading);
    } else {
      await deletePatternFile(id);
    }
    return true;
  } catch (err) {
    toast(err && err.name === 'QuotaExceededError'
      ? 'Not enough storage space on this device for the pattern PDF.'
      : "The pattern PDF couldn't be stored on this device.");
    return false;
  }
}

// doc: a parsed project file. Adds the project, or (after asking) replaces the copy already here
// or keeps both. A replaced copy can be brought back with Undo.
async function importProjectFile(doc) {
  let bundle, p;
  try {
    bundle = readBundle(doc);
    p = migrate({ version: bundle.schema, projects: [bundle.project] }).projects[0];
    if (!p) throw new Error('This project file is damaged (no project in it).');
  } catch (err) {
    toast(/newer version/.test(err.message)
      ? 'This project file was made by a newer version of Stitch Keeper. Update the app and try again.'
      : err.message);
    return false;
  }
  p.history = []; // undo steps from a file aren't checked like the rest, and aren't needed
  // A project's own data is a few KB; a huge one (e.g. a crafted file) would fill the device's storage.
  if (JSON.stringify(p).length > MAX_PROJECT_CHARS) {
    toast('This project file is too big to add (its notes or names are far too long).');
    return false;
  }
  let pdf = null;
  if (bundle.pdf) {
    try { pdf = { name: bundle.pdf.name, data: await base64ToBuffer(bundle.pdf.base64) }; } catch (err) {
      toast('This project file is damaged (its pattern can’t be read).');
      return false;
    }
    bundle.pdf = null; // let the big base64 text go
  }
  // A scanned PDF's reading: checked, and its summary worked out again here, not taken from the file.
  const reading = pdf && p.pattern ? ocrCleanReading(bundle.ocr) : null;
  bundle.ocr = null;
  if (!pdf) p.pattern = null;
  else if (p.pattern) {
    p.pattern.analyzed = 0; // re-read sizes and gauge from the PDF itself (or its reading), not the file's word for it
    // fromFile: the reading was made on another device, so the reminder says so (a crafted file
    // could carry a plausible wrong reading)
    p.pattern.ocr = reading ? { ...scanSummary(reading), fromFile: true } : null;
  }

  let index = state.projects.findIndex((x) => x.id === p.id);
  let old = null, oldPdf = null, oldReading = null;
  if (index >= 0) {
    const here = state.projects[index];
    if (here.id === currentId) flushNotes();
    storeSection(here);
    const choice = await askReplace(here, p, bundle.exported);
    if (!choice) return false;
    if (choice === 'copy') {
      p.id = newId();
      p.name = `${p.name} (copy)`;
      index = -1;
    } else {
      old = here;
      try { oldPdf = (await getPatternFile(here.id)) || null; } catch (err) { oldPdf = null; }
      try { oldReading = (await getScanReading(here.id)) || null; } catch (err) { oldReading = null; }
      try { localStorage.setItem('stitch-keeper:before-import', JSON.stringify(here)); } catch (err) { /* no room; Undo still works */ }
    }
  }

  if (viewer.projectId === p.id) closePatternDoc();
  if (!(await storePdf(p.id, pdf, reading))) return false;
  // Dated when the file was made, so if it's sent again unchanged, the next replace question shows no warning,
  // and counting here afterwards shows as newer.
  p.updated = bundle.exported || Date.now();
  if (index >= 0) state.projects[index] = p; else state.projects.push(p);
  if (!save()) {
    // Put things back the way they were.
    if (index >= 0) state.projects[index] = old; else state.projects.pop();
    await storePdf(p.id, index >= 0 ? oldPdf : null, index >= 0 ? oldReading : null);
    return false;
  }
  if ($('#menu-dialog').open) $('#menu-dialog').close();
  openProject(p.id);
  if (old) {
    toast(`“${p.name}” replaced`, { action: 'Undo', run: () => undoImport(old, oldPdf, oldReading) });
  } else {
    toast(`“${p.name}” added`);
  }
  return true;
}

// Brings back the copy a project file replaced.
async function undoImport(old, oldPdf, oldReading = null) {
  const index = state.projects.findIndex((x) => x.id === old.id);
  if (index < 0) return;
  if (viewer.projectId === old.id) closePatternDoc();
  if (!(await storePdf(old.id, oldPdf, oldReading))) return;
  const replaced = state.projects[index];
  state.projects[index] = old;
  if (!save()) { state.projects[index] = replaced; return; }
  openProject(old.id);
  toast(`“${old.name}” is back as it was`);
}

$('#project-file-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const busy = toast('Opening the file…', { busy: true });
  await nextPaint();
  try {
    const doc = await readJsonFile(file);
    if (doc === null) return;
    if (doc && !isBundle(doc) && Array.isArray(doc.projects)) {
      toast('That’s a backup file. Use “Restore from backup…” for it.');
      return;
    }
    await importProjectFile(doc);
  } finally {
    hideToast(busy); // still up only if nothing else was said (e.g. Cancel in the replace question)
  }
});

/* ---------- Keep screen on ---------- */

let wakeLock = null;
let wakeRequesting = false;

async function updateWakeLock() {
  const want = $('#wake-toggle').checked && currentId && document.visibilityState === 'visible';
  if (want && !wakeLock && !wakeRequesting) {
    wakeRequesting = true; // stops two requests racing and leaving a lock stuck on
    try {
      const lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
      wakeLock = lock;
      if (!($('#wake-toggle').checked && currentId && document.visibilityState === 'visible')) updateWakeLock();
    } catch (err) {
      $('#wake-toggle').checked = false;
      try { localStorage.setItem('stitch-keeper:wake', '0'); } catch (e) { /* ignore */ }
      toast("This browser can't keep the screen on.");
    } finally {
      wakeRequesting = false;
    }
  } else if (!want && wakeLock) {
    const lock = wakeLock;
    wakeLock = null;
    lock.release().catch(() => {});
  }
}

try {
  $('#wake-toggle').checked = localStorage.getItem('stitch-keeper:wake') === '1';
} catch (err) { /* ignore */ }

// The same setting appears on the project screen and in the pattern viewer's ⋯ menu.
$('#wake-toggle-viewer').checked = $('#wake-toggle').checked;
for (const id of ['#wake-toggle', '#wake-toggle-viewer']) {
  $(id).addEventListener('change', (e) => {
    $('#wake-toggle').checked = $('#wake-toggle-viewer').checked = e.target.checked;
    try { localStorage.setItem('stitch-keeper:wake', e.target.checked ? '1' : '0'); } catch (err) { /* ignore */ }
    updateWakeLock();
  });
}
document.addEventListener('visibilitychange', updateWakeLock);

/* ---------- Offline support ---------- */

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable', err));
}

initPatternViewer();
route();
reconcilePatterns();
if (loadProblem) toast(loadProblem);

// On iPhone/iPad in a Safari tab, suggest the Home Screen (Safari tabs can lose data after 7 days).
(function installHint() {
  const standalone = navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
  let dismissed = false;
  try { dismissed = localStorage.getItem('stitch-keeper:install-hint') === '1'; } catch (err) { /* ignore */ }
  if (!isIOS || standalone || dismissed) return;
  $('#install-hint').hidden = false;
  $('#install-hint-close').addEventListener('click', () => {
    $('#install-hint').hidden = true;
    try { localStorage.setItem('stitch-keeper:install-hint', '1'); } catch (err) { /* ignore */ }
  });
})();
