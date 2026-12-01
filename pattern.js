'use strict';

/*
 * Pattern viewer: shows a project's PDF with a highlight bar that follows the row counter.
 * The PDF itself is kept in IndexedDB (it's too big for localStorage); the project only
 * stores the pattern's name, page count and the bar position.
 *
 * Loaded before app.js. Everything here runs inside functions, so it can use helpers
 * from app.js ($, el, toast, save, current, changed, remember, bumpRow, undo, ...) once the page has loaded.
 */

const PATTERN_DB = 'stitch-keeper';
const PATTERN_STORE = 'patterns';
const DEFAULT_BAR = { page: 0, y: 0.1, h: 0.04 };
const MIN_BAR = 0.006;
const IS_IOS_DEVICE = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// iPhones and iPads have a hard limit on total canvas memory, so draw pages with fewer pixels there.
const MAX_CANVAS_PIXELS = IS_IOS_DEVICE ? 5e6 : 8e6;
const LONG_PRESS_MS = 500;

/* ---------- pdf.js (loaded only when a pattern is opened) ---------- */

let pdfJsPromise = null;

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfJsPromise) {
    pdfJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'lib/pdfjs/pdf.min.js';
      script.onload = () => {
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdfjs/pdf.worker.min.js';
        resolve(pdfjsLib);
      };
      script.onerror = () => { pdfJsPromise = null; reject(new Error('pdf.js did not load')); };
      document.head.append(script);
    });
  }
  return pdfJsPromise;
}

/* ---------- PDF storage (IndexedDB) ---------- */

let patternDbPromise = null;

function openPatternDb() {
  if (!patternDbPromise) {
    patternDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(PATTERN_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(PATTERN_STORE);
      req.onsuccess = () => {
        const db = req.result;
        // Let a newer version of the app (open in another tab) upgrade the database.
        db.onversionchange = () => { db.close(); patternDbPromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => toast('Close other Stitch Keeper tabs to finish updating.');
    });
    patternDbPromise.catch(() => { patternDbPromise = null; });
  }
  return patternDbPromise;
}

async function patternDb(mode, action) {
  const db = await openPatternDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PATTERN_STORE, mode);
    const req = action(tx.objectStore(PATTERN_STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const getPatternFile = (projectId) => patternDb('readonly', (s) => s.get(projectId));
const putPatternFile = (projectId, file) => patternDb('readwrite', (s) => s.put(file, projectId));

function deletePatternFile(projectId) {
  return patternDb('readwrite', (s) => s.delete(projectId)).catch(() => {});
}

// Removes stored PDFs whose project no longer exists (after deletes or a restore).
async function reconcilePatterns() {
  try {
    const keys = await patternDb('readonly', (s) => s.getAllKeys());
    const ids = new Set(state.projects.map((p) => p.id));
    for (const key of keys) if (!ids.has(key)) await deletePatternFile(key);
  } catch (err) {
    console.warn('Could not tidy stored patterns', err);
  }
}

/* ---------- Viewer state ---------- */

const viewer = {
  projectId: null, // whose PDF is loaded
  doc: null,
  pages: [], // { index, page, wrap, canvas, vw, vh, renderedWidth, task, visible }
  observer: null,
  token: null, // detects a load that finished after the user moved on
  pendingScroll: false,
};

let barEl, pagesEl, barDrag = null, longPress = null, pinch = null;
const touches = new Map(); // pointers currently down on the pages, for pinch zoom

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function ensurePatternDefaults(p) {
  if (!p.bar) p.bar = { ...DEFAULT_BAR };
  if (p.barFollows === undefined) p.barFollows = true;
  if (!p.barDir) p.barDir = 'down';
  if (!p.zoom) p.zoom = 1;
}

function patternViewOpen() {
  return !$('#pattern-view').hidden;
}

/* ---------- Opening and rendering ---------- */

async function showPattern(p) {
  ensurePatternDefaults(p);
  renderPatternFooter();
  if (viewer.projectId === p.id && viewer.doc) {
    layoutPages();
    placeBar(true);
    return;
  }

  closePatternDoc();
  viewer.projectId = p.id;
  const token = (viewer.token = {});
  pagesEl.replaceChildren(el('p', { class: 'pattern-msg', text: 'Opening pattern…' }));

  try {
    const [pdfjs, file] = await Promise.all([loadPdfJs(), getPatternFile(p.id)]);
    if (!file) throw new Error('PDF not stored on this device');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(file.data) }).promise;
    if (viewer.token !== token) { doc.destroy(); return; }
    viewer.doc = doc;
    await buildPages(token);
    if (viewer.token !== token) return;
    placeBar(true);
    if (p.pattern && p.pattern.sizes === undefined) { // patterns attached before size support
      p.pattern.sizes = await detectSizes(doc).catch(() => null);
      save();
      renderPatternSection(p);
    }
  } catch (err) {
    if (viewer.token !== token) return;
    console.warn('Could not open pattern', err);
    viewer.projectId = null;
    pagesEl.replaceChildren(el('p', {
      class: 'pattern-msg',
      text: "This pattern's PDF isn't on this device. Go back and use “Replace” to attach it again.",
    }));
  }
}

// Lays out every page straight away using page 1's size; each page is loaded when it's drawn.
async function buildPages(token) {
  const doc = viewer.doc;
  const first = await doc.getPage(1);
  if (viewer.token !== token) return;
  const vp = first.getViewport({ scale: 1 });
  const pages = [];
  for (let i = 0; i < doc.numPages; i++) {
    const canvas = document.createElement('canvas');
    const wrap = el('div', { class: 'page', 'data-index': String(i) }, [canvas]);
    wrap.style.aspectRatio = `${vp.width} / ${vp.height}`;
    pages.push({ index: i, page: i === 0 ? first : null, wrap, canvas, vw: vp.width, vh: vp.height, renderedWidth: 0, task: null, visible: false });
  }
  viewer.pages = pages;
  pagesEl.replaceChildren(...pages.map((pg) => pg.wrap));
  layoutPages();

  // Only draw pages near the screen; let go of the rest to save memory.
  viewer.observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const pg = pages[Number(entry.target.dataset.index)];
      pg.visible = entry.isIntersecting;
      if (pg.visible) renderPage(pg);
      else releasePage(pg);
    }
  }, { root: pagesEl, rootMargin: '50% 0px' });
  pages.forEach((pg) => viewer.observer.observe(pg.wrap));
}

function layoutPages() {
  const p = current();
  if (!p || !viewer.pages.length) return;
  const width = Math.max(200, Math.round((pagesEl.clientWidth - 24) * p.zoom));
  for (const pg of viewer.pages) pg.wrap.style.width = width + 'px';
  for (const pg of viewer.pages) if (pg.visible) renderPage(pg);
}

function freeCanvas(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

async function renderPage(pg) {
  const doc = viewer.doc;
  if (!pg.page) {
    pg.page = await doc.getPage(pg.index + 1);
    if (viewer.doc !== doc) return;
    const vp = pg.page.getViewport({ scale: 1 });
    if (vp.width !== pg.vw || vp.height !== pg.vh) {
      pg.vw = vp.width;
      pg.vh = vp.height;
      pg.wrap.style.aspectRatio = `${vp.width} / ${vp.height}`;
    }
  }
  applySizeMarks(pg);
  const cssWidth = pg.wrap.clientWidth;
  if (!cssWidth || pg.renderedWidth === cssWidth || !pg.visible) return;
  if (pg.task) pg.task.cancel();

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let scale = (cssWidth * dpr) / pg.vw;
  if (pg.vw * pg.vh * scale * scale > MAX_CANVAS_PIXELS) {
    scale = Math.sqrt(MAX_CANVAS_PIXELS / (pg.vw * pg.vh));
  }
  const viewport = pg.page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  pg.renderedWidth = cssWidth;

  const task = (pg.task = pg.page.render({ canvasContext: canvas.getContext('2d'), viewport }));
  try {
    await task.promise;
  } catch (err) {
    freeCanvas(canvas); // cancelled by a zoom or scroll; a newer render takes over
    return;
  }
  if (pg.task !== task) { freeCanvas(canvas); return; }
  pg.task = null;
  // Swap the finished drawing in, so the page never flashes blank while redrawing,
  // then free the old one's memory straight away (iOS is slow to do it by itself).
  const old = pg.canvas;
  old.replaceWith(canvas);
  pg.canvas = canvas;
  freeCanvas(old);
}

function releasePage(pg) {
  if (pg.task) { pg.task.cancel(); pg.task = null; }
  freeCanvas(pg.canvas);
  pg.renderedWidth = 0;
}

function closePatternDoc() {
  viewer.token = null;
  if (viewer.observer) viewer.observer.disconnect();
  viewer.pages.forEach(releasePage);
  if (viewer.doc) viewer.doc.destroy();
  viewer.observer = null;
  viewer.doc = null;
  viewer.pages = [];
  viewer.projectId = null;
  if (barEl) barEl.remove();
}

/* ---------- Highlight bar ---------- */

function placeBar(scrollToIt) {
  const p = current();
  if (!p || !p.bar || !viewer.pages.length || viewer.projectId !== p.id) return;
  p.bar.page = clamp(p.bar.page, 0, viewer.pages.length - 1);
  const wrap = viewer.pages[p.bar.page].wrap;
  if (barEl.parentNode !== wrap) wrap.append(barEl);
  barEl.style.top = p.bar.y * 100 + '%';
  barEl.style.height = p.bar.h * 100 + '%';
  if (scrollToIt) scrollBarIntoView();
}

function scrollBarIntoView() {
  const box = pagesEl.getBoundingClientRect();
  const bar = barEl.getBoundingClientRect();
  if (bar.top < box.top + 40 || bar.bottom > box.bottom - 40) {
    pagesEl.scrollBy({ top: bar.top - box.top - box.height * 0.35, behavior: 'smooth' });
  }
}

// Called by app.js when the row count changes: move the bar one row's height.
function moveBarForRows(p, delta) {
  if (!p.pattern || p.barFollows === false) return;
  ensurePatternDefaults(p);
  const b = p.bar;
  const pageCount = p.pattern.pages || 1;
  const dir = p.barDir === 'up' ? -1 : 1; // charts are read from the bottom up
  b.y += delta * dir * b.h;
  if (b.y + b.h > 1.0001) {
    if (dir === 1 && delta > 0 && b.page < pageCount - 1) { b.page += 1; b.y = 0; }
    else b.y = 1 - b.h;
  } else if (b.y < -0.0001) {
    if (dir === 1 && delta < 0 && b.page > 0) { b.page -= 1; b.y = 1 - b.h; }
    else b.y = 0;
  }
  viewer.pendingScroll = true;
}

// Called by app.js after any change to the current project.
function patternChanged() {
  if (!patternViewOpen()) return;
  renderPatternFooter();
  placeBar(viewer.pendingScroll);
  viewer.pendingScroll = false;
}

function renderPatternFooter() {
  const p = current();
  if (!p) return;
  $('#pattern-title').textContent = p.sections.length > 1 ? `${p.name} · ${activeSectionOf(p).name}` : p.name;
  $('#pattern-row').textContent = p.rows;
  $('#pattern-row-target').textContent = p.target ? `of ${p.target}` : '';
  $('#pattern-undo').disabled = p.history.length === 0;

  // Counters as compact chips, so a repeat count is visible without leaving the pattern.
  // Counters that move with rows are display-only; manual ones count up when tapped.
  const strip = $('#pattern-counters');
  strip.replaceChildren(...p.counters.map((c) => {
    const text = counterText(c);
    const label = `${c.name} ${text.value}${text.sub ? ' · ' + text.sub : ''}${text.due ? ' · ⚑ ' + text.due : ''}`;
    const cls = 'chip' + (c.follow ? ' linked' : '') + (text.due ? ' due' : '');
    return c.follow
      ? el('span', { class: cls, text: label })
      : el('button', { class: cls, text: label, 'aria-label': `${label}. Tap to add one.`, onclick: () => bumpCounter(c.id, 1) });
  }));
  strip.hidden = p.counters.length === 0;
}

function startBarDrag(e) {
  const p = current();
  if (!p || !barEl.parentNode) return;
  e.preventDefault();
  e.stopPropagation(); // not a long press or pinch on the page underneath
  barDrag = {
    mode: e.target.closest('.bar-handle') ? 'resize' : 'move',
    startY: e.clientY,
    y: p.bar.y,
    h: p.bar.h,
    height: barEl.parentNode.clientHeight,
    moved: false,
  };
  barEl.setPointerCapture(e.pointerId);
  barEl.classList.add('dragging');
}

function moveBarDrag(e) {
  const p = current();
  if (!barDrag || !p) return;
  if (!barDrag.moved) {
    if (Math.abs(e.clientY - barDrag.startY) < 3) return;
    barDrag.moved = true;
    remember(p); // so Undo can put the bar back
  }
  const dy = (e.clientY - barDrag.startY) / barDrag.height;
  if (barDrag.mode === 'move') {
    p.bar.y = clamp(barDrag.y + dy, 0, 1 - p.bar.h);
  } else {
    p.bar.h = clamp(barDrag.h + dy, MIN_BAR, 1 - p.bar.y);
  }
  placeBar(false);
}

function endBarDrag() {
  if (!barDrag) return;
  const moved = barDrag.moved;
  barDrag = null;
  barEl.classList.remove('dragging');
  if (moved) changed(current());
}

/* ---------- Touches on the page: press-and-hold moves the bar, two fingers zoom ---------- */

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function cancelLongPress() {
  if (longPress) clearTimeout(longPress.timer);
  longPress = null;
}

function pagesPointerDown(e) {
  if (e.target.closest('.bar')) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2) {
    cancelLongPress();
    const [a, b] = [...touches.values()];
    pinch = { start: distance(a, b), ratio: 1 };
    return;
  }
  if (touches.size > 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const wrap = e.target.closest('.page');
  if (!wrap) return;
  const x = e.clientX, y = e.clientY;
  longPress = { x, y, timer: setTimeout(() => { longPress = null; moveBarTo(wrap, y); }, LONG_PRESS_MS) };
}

function pagesPointerMove(e) {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (longPress && Math.hypot(e.clientX - longPress.x, e.clientY - longPress.y) > 10) cancelLongPress();
  if (pinch && touches.size === 2) {
    const [a, b] = [...touches.values()];
    const p = current();
    const zoom = (p && p.zoom) || 1;
    pinch.ratio = clamp(distance(a, b) / pinch.start, 0.5 / zoom, 4 / zoom);
    const rect = pagesEl.getBoundingClientRect();
    pagesEl.style.transformOrigin = `${(a.x + b.x) / 2 - rect.left}px ${(a.y + b.y) / 2 - rect.top}px`;
    pagesEl.style.transform = `scale(${pinch.ratio})`; // quick preview; redrawn sharply when fingers lift
  }
}

function pagesPointerUp(e) {
  touches.delete(e.pointerId);
  cancelLongPress();
  if (pinch && touches.size < 2) {
    const ratio = pinch.ratio;
    pinch = null;
    pagesEl.style.transform = '';
    if (Math.abs(ratio - 1) > 0.05) zoomPattern(ratio);
  }
}

function moveBarTo(wrap, clientY) {
  const p = current();
  if (!p || !wrap.isConnected) return;
  const rect = wrap.getBoundingClientRect();
  remember(p);
  p.bar.page = Number(wrap.dataset.index);
  p.bar.y = clamp((clientY - rect.top) / rect.height - p.bar.h / 2, 0, 1 - p.bar.h);
  if (navigator.vibrate) navigator.vibrate(25);
  changed(p);
  toast('Bar moved. Tap ↶ to undo.');
}

function zoomPattern(factor) {
  const p = current();
  if (!p) return;
  p.zoom = clamp((p.zoom || 1) * factor, 0.5, 4);
  save();
  layoutPages();
  placeBar(true);
  toast(`Zoom ${Math.round(p.zoom * 100)}%`);
}

/* ---------- Attaching a PDF (project screen) ---------- */

function renderPatternSection(p) {
  const box = $('#pattern-section');
  box.replaceChildren();
  if (p.pattern) {
    const pages = `${p.pattern.pages} page${p.pattern.pages === 1 ? '' : 's'}`;
    box.append(
      el('button', { class: 'btn primary wide', text: 'Open pattern', onclick: () => openPattern(p.id) }),
      el('div', { class: 'pattern-file' }, [
        el('span', { class: 'file-name', text: `${p.pattern.name} · ${pages}` }),
        el('button', { class: 'btn small', text: 'Replace', onclick: pickPatternFile }),
        el('button', { class: 'btn small danger', text: 'Remove', onclick: () => removePattern(p.id) }),
      ]),
      el('button', { class: 'btn wide size-btn', text: p.size ? `Your size: ${sizeLabel(p)}` : 'Choose your size', onclick: openSizeDialog }),
    );
  } else {
    box.append(
      el('button', { class: 'btn wide', text: 'Attach pattern PDF', onclick: pickPatternFile }),
      el('p', { class: 'hint pattern-hint', text: 'Download the PDF from Ravelry (or anywhere) first, then pick it here. It stays on this device.' }),
    );
  }
}

function pickPatternFile() {
  $('#pattern-input').click();
}

async function attachPattern(file) {
  const p = current();
  if (!p || !file) return;
  toast('Loading pattern…');
  try {
    const pdfjs = await loadPdfJs();
    const data = await file.arrayBuffer();
    // Check it really is a PDF and count its pages (pass a copy; pdf.js takes ownership).
    const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
    const pageCount = doc.numPages;
    const sizes = await detectSizes(doc).catch(() => null);
    doc.destroy();
    await putPatternFile(p.id, { name: file.name, data });

    if (viewer.projectId === p.id) closePatternDoc();
    remember(p);
    p.pattern = { name: file.name.replace(/\.pdf$/i, ''), pages: pageCount, sizes };
    if (p.size && sizes && p.size.count !== sizes.length) p.size = null;
    p.bar = { ...DEFAULT_BAR };
    changed(p);
    openPattern(p.id);
    toast("Drag the yellow bar onto the row you're on.");
  } catch (err) {
    console.warn('Could not attach pattern', err);
    toast(err && err.name === 'QuotaExceededError'
      ? 'Not enough storage space on this device for that PDF.'
      : /did not load/.test(err && err.message)
        ? "The PDF viewer didn't load. Reload the app and try again."
        : "That file couldn't be opened as a PDF.");
  }
}

async function removePattern(projectId) {
  const p = projectById(projectId);
  if (!p || !p.pattern) return;
  if (!confirm(`Remove the pattern “${p.pattern.name}” from this project? Your row counts stay.`)) return;
  await deletePatternFile(p.id);
  if (viewer.projectId === p.id) closePatternDoc();
  p.pattern = null;
  changed(p);
}

/* ---------- Setup (called by app.js once everything has loaded) ---------- */

function initPatternViewer() {
  pagesEl = $('#pages');
  barEl = el('div', { class: 'bar' }, [
    el('div', { class: 'bar-handle', title: 'Drag to fit one row' }, [el('span', { class: 'grip' })]),
  ]);
  barEl.addEventListener('pointerdown', startBarDrag);
  barEl.addEventListener('pointermove', moveBarDrag);
  barEl.addEventListener('pointerup', endBarDrag);
  barEl.addEventListener('pointercancel', endBarDrag);

  pagesEl.addEventListener('pointerdown', pagesPointerDown);
  pagesEl.addEventListener('pointermove', pagesPointerMove);
  pagesEl.addEventListener('pointerup', pagesPointerUp);
  pagesEl.addEventListener('pointercancel', pagesPointerUp);
  pagesEl.addEventListener('scroll', cancelLongPress, { passive: true });
  pagesEl.addEventListener('contextmenu', (e) => e.preventDefault()); // long press shouldn't open a menu

  $('#pattern-back').addEventListener('click', goBackFromPattern);
  $('#zoom-in').addEventListener('click', () => zoomPattern(1.25));
  $('#zoom-out').addEventListener('click', () => zoomPattern(0.8));
  $('#pattern-plus').addEventListener('click', () => bumpRow(1));
  $('#pattern-minus').addEventListener('click', () => bumpRow(-1));
  $('#pattern-undo').addEventListener('click', undo);

  $('#pattern-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    attachPattern(file);
  });

  $('#size-form').addEventListener('submit', saveSizeDialog);
  $('#size-clear').addEventListener('click', () => {
    const p = current();
    if (!p) return;
    p.size = null;
    $('#size-dialog').close();
    changed(p);
    refreshSizeMarks();
  });
  $('#viewer-size-btn').addEventListener('click', () => {
    $('#pattern-settings-dialog').close();
    openSizeDialog();
  });

  const settings = $('#pattern-settings-form');
  $('#pattern-settings-btn').addEventListener('click', () => {
    const p = current();
    if (!p) return;
    ensurePatternDefaults(p);
    settings.elements.follow.checked = p.barFollows;
    settings.elements.dir.value = p.barDir;
    $('#pattern-settings-dialog').showModal();
  });
  settings.addEventListener('change', () => {
    const p = current();
    if (!p) return;
    p.barFollows = settings.elements.follow.checked;
    p.barDir = settings.elements.dir.value;
    save();
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // After rotating, page heights change; bring the bar back into view so you don't lose your place.
      if (patternViewOpen()) { layoutPages(); placeBar(true); }
    }, 200);
  });
}

/* ---------- Your size: highlight it in every "84 (84) 88 (88) 92 ..." list ---------- */

const FRACTIONS = '½¼¾⅓⅔⅛⅜⅝⅞';
// One entry in a size list: 84, 40¾, 10.5, ½, or a dash for "not in this size".
const NUM_TOKEN = `(?:\\d+(?:[.,]\\d+)?(?:\\s?[${FRACTIONS}])?|[${FRACTIONS}]|[–—-])`;
const SIZE_LABEL = /^(?:\d{0,2}X{0,4}[SML]|\d{0,2}XL|\d{1,3}(?:"|”|in|cm|y|yrs?|mo)?|\d{1,2}[-–]\d{1,2}(?:y|yrs?|mo)?)$/i;
const measureCtx = document.createElement('canvas').getContext('2d');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function sizeLabel(p) {
  if (!p.size) return '';
  const labels = p.pattern && p.pattern.sizes;
  return labels && labels.length === p.size.count ? labels[p.size.index] : `size ${p.size.index + 1} of ${p.size.count}`;
}

// A page's text as one string, plus where each character came from, so a match can be
// turned back into a position on the page. Pieces on the same line that touch are joined.
async function pageText(pg) {
  if (!pg.text) {
    const content = await pg.page.getTextContent();
    const items = content.items.filter((it) => typeof it.str === 'string');
    let str = '';
    const map = [];
    items.forEach((it, i) => {
      for (let k = 0; k < it.str.length; k++) map.push([i, k]);
      str += it.str;
      const next = items[i + 1];
      if (!next) return;
      const size = Math.hypot(it.transform[2], it.transform[3]) || 10;
      const sameLine = Math.abs(next.transform[5] - it.transform[5]) < size * 0.5;
      const gap = next.transform[4] - (it.transform[4] + it.width);
      if (it.hasEOL || !sameLine || gap > size * 0.15) { str += ' '; map.push(null); }
    });
    pg.text = { str, map, items };
  }
  return pg.text;
}

// Finds the "Sizes XS (S) M (L) ..." line on the first pages and returns the size names.
async function detectSizes(doc) {
  for (let i = 1; i <= Math.min(doc.numPages, 4); i++) {
    const { str } = await pageText({ page: await doc.getPage(i) });
    for (const match of str.matchAll(/\bSizes?\b:?/gi)) {
      const labels = [];
      for (const tok of str.slice(match.index + match[0].length).trim().split(/\s+/)) {
        const inner = tok.replace(/^\(|\)$/g, '');
        if (!inner || !SIZE_LABEL.test(inner) || labels.length >= 15) break;
        labels.push(inner);
      }
      if (labels.length >= 2) return labels;
    }
  }
  return null;
}

// Matches a list in the pattern's "a (b) c (d) e" layout. Each entry is captured, so the
// one in your position can be picked out.
function sizeListRegex(count, labels) {
  const parts = [];
  for (let i = 0; i < count; i++) {
    const token = labels ? escapeRegex(labels[i]) : NUM_TOKEN;
    parts.push(i % 2 ? `\\(\\s*(${token})\\s*\\)` : `(${token})`);
  }
  return new RegExp(parts.join('\\s*["”]?\\s*'), 'gd');
}

// Boxes (as % of the page) covering characters a..b of the page text.
function rangeRects(a, b, text, vp) {
  const spans = [];
  for (let k = a; k < b; k++) {
    const m = text.map[k];
    if (!m) continue;
    const last = spans[spans.length - 1];
    if (last && last.item === m[0] && last.end === m[1]) last.end++;
    else spans.push({ item: m[0], start: m[1], end: m[1] + 1 });
  }
  return spans.map(({ item, start, end }) => {
    const it = text.items[item];
    const [, , c, d, e, f] = it.transform;
    const size = Math.hypot(c, d) || 10;
    measureCtx.font = `${size}px Helvetica, Arial, sans-serif`;
    const scale = it.width / (measureCtx.measureText(it.str).width || 1);
    const x0 = e + measureCtx.measureText(it.str.slice(0, start)).width * scale;
    const x1 = e + measureCtx.measureText(it.str.slice(0, end)).width * scale;
    const [ax, ay] = vp.convertToViewportPoint(x0 - size * 0.15, f - size * 0.28);
    const [bx, by] = vp.convertToViewportPoint(x1 + size * 0.15, f + size * 0.92);
    return {
      left: (Math.min(ax, bx) / vp.width) * 100,
      top: (Math.min(ay, by) / vp.height) * 100,
      width: (Math.abs(bx - ax) / vp.width) * 100,
      height: (Math.abs(by - ay) / vp.height) * 100,
    };
  });
}

async function applySizeMarks(pg) {
  const p = current();
  const key = p && p.size && p.size.highlight !== false ? `${p.size.count}:${p.size.index}` : '';
  if (pg.marksKey === key || !pg.page) return;
  pg.marksKey = key;
  if (!pg.markLayer) {
    pg.markLayer = el('div', { class: 'mark-layer', 'aria-hidden': 'true' });
    pg.wrap.append(pg.markLayer);
  }
  if (!key) { pg.markLayer.replaceChildren(); return; }
  let text;
  try { text = await pageText(pg); } catch (err) { return; }
  if (pg.marksKey !== key) return;
  const vp = pg.page.getViewport({ scale: 1 });
  const labels = p.pattern && p.pattern.sizes;
  const regexes = [sizeListRegex(p.size.count)];
  if (labels && labels.length === p.size.count) regexes.push(sizeListRegex(p.size.count, labels));
  const boxes = [];
  for (const re of regexes) {
    for (const m of text.str.matchAll(re)) {
      const [a, b] = m.indices[p.size.index + 1];
      boxes.push(...rangeRects(a, b, text, vp));
    }
  }
  pg.markLayer.replaceChildren(...boxes.map((r) => {
    const mark = el('div', { class: 'size-mark' });
    Object.assign(mark.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' });
    return mark;
  }));
  pg.sizeMatches = boxes.length;
}

function refreshSizeMarks() {
  for (const pg of viewer.pages) { pg.marksKey = null; applySizeMarks(pg); }
}

function openSizeDialog() {
  const p = current();
  if (!p) return;
  const form = $('#size-form');
  form.reset();
  const labels = p.pattern && p.pattern.sizes;
  const choices = $('#size-choices');
  choices.replaceChildren();
  $('#size-manual').hidden = !!labels;
  $('#size-detected').textContent = labels
    ? `This pattern comes in ${labels.length} sizes. Pick yours and its numbers will be highlighted in the pattern.`
    : "Couldn't find the size list in this pattern. Tell me how many sizes it lists and which one is yours.";
  if (labels) {
    labels.forEach((label, i) => {
      choices.append(el('label', { class: 'size-choice' }, [
        el('input', { type: 'radio', name: 'choice', value: String(i), ...(p.size && p.size.index === i ? { checked: '' } : {}) }),
        el('span', { text: label }),
      ]));
    });
  } else if (p.size) {
    form.elements.count.value = p.size.count;
    form.elements.index.value = p.size.index + 1;
  }
  form.elements.highlight.checked = !p.size || p.size.highlight !== false;
  $('#size-clear').hidden = !p.size;
  $('#size-dialog').showModal();
}

function saveSizeDialog(e) {
  e.preventDefault();
  const p = current();
  if (!p) return;
  const form = e.target;
  const labels = p.pattern && p.pattern.sizes;
  let count, index;
  if (labels) {
    const choice = form.querySelector('input[name="choice"]:checked');
    if (!choice) { toast('Pick a size first.'); return; }
    count = labels.length;
    index = Number(choice.value);
  } else {
    count = parseInt(form.elements.count.value, 10);
    index = parseInt(form.elements.index.value, 10) - 1;
    if (!(count >= 2 && count <= 15 && index >= 0 && index < count)) { toast('Check the two numbers.'); return; }
  }
  p.size = { count, index, highlight: form.elements.highlight.checked };
  $('#size-dialog').close();
  changed(p);
  refreshSizeMarks();
  toast(p.size.highlight ? `Highlighting size ${sizeLabel(p)} in the pattern.` : `Size ${sizeLabel(p)} saved.`);
}
