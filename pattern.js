'use strict';

/*
 * Pattern viewer: shows a project's PDF with a highlight bar that follows the row counter.
 * The PDF itself is kept in IndexedDB (it's too big for localStorage); the project only
 * stores the pattern's name, page count and the bar position.
 *
 * Loaded before app.js. Everything here runs inside functions, so it can use helpers
 * from app.js ($, el, toast, save, current, changed, remember, bumpRow, undo, ...) once the page has loaded.
 */

// Every getDocument() call passes isEvalSupported: false, so a crafted PDF (e.g. from someone else's
// project file) can't run code through pdf.js's font compiler (CVE-2024-4367 in pdf.js before 4.2.67).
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

/* ---------- Tesseract.js, the scan reader (loaded only when a scan is read) ---------- */

// Everything is in lib/tesseract (no CDN), so it works offline once it has been downloaded.
// The device downloads one of the three cores (about 4 MB; the fastest its browser supports)
// and the English data (3 MB) the first time it reads a scan; sw.js keeps them in their own cache.
let ocrScriptPromise = null;

function loadOcrScript() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!ocrScriptPromise) {
    ocrScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'lib/tesseract/tesseract.min.js';
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => { ocrScriptPromise = null; script.remove(); reject(new Error('the scan reader did not load')); };
      document.head.append(script);
    });
  }
  return ocrScriptPromise;
}

// Starts a Tesseract worker that reads English. onProgress gets Tesseract's
// { status, progress } messages. Call worker.terminate() when done.
const SCAN_READER_PATHS = { worker: 'lib/tesseract/worker.min.js', core: 'lib/tesseract/core', lang: 'lib/tesseract/lang' };

async function startOcrWorker(onProgress) {
  const Tesseract = await loadOcrScript();
  const url = (path) => new URL(path, location.href).href;
  // Tesseract.js waits forever if the English data can't be fetched (offline, the first time),
  // so fetch it first: this fails quickly instead, or fills the cache it then reads from.
  const data = await fetch(url(`${SCAN_READER_PATHS.lang}/eng.traineddata.gz`));
  if (!data.ok) throw new Error('the scan reader did not load');
  if (data.body) data.body.cancel().catch(() => {});
  return Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    workerPath: url(SCAN_READER_PATHS.worker),
    corePath: url(SCAN_READER_PATHS.core),
    langPath: url(SCAN_READER_PATHS.lang),
    // A worker started from its own file doesn't get the page's security policy, which blocks
    // WebAssembly; a "blob" worker would, so it couldn't start.
    workerBlobURL: false,
    // The service worker caches the data file already; Tesseract's own copy would double the space.
    cacheMethod: 'none',
    logger: onProgress || (() => {}),
    errorHandler: (err) => console.warn('Scan reader error', err),
  });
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

// What the scan reader read from a scanned PDF (ocr.js's JSON, about 150 KB for 12 pages) is kept
// next to the PDF under its own key, not in the project: localStorage has room for only about 5 MB.
const SCAN_KEY_PREFIX = 'ocr:';
const scanKey = (projectId) => SCAN_KEY_PREFIX + projectId;

const getPatternFile = (projectId) => patternDb('readonly', (s) => s.get(projectId));
const getScanReading = (projectId) => patternDb('readonly', (s) => s.get(scanKey(projectId)));
const putScanReading = (projectId, reading) => patternDb('readwrite', (s) => s.put(reading, scanKey(projectId)));
const deleteScanReading = (projectId) => patternDb('readwrite', (s) => s.delete(scanKey(projectId))).catch(() => {});
// The pages read so far by a read that was stopped or cut off (the iPad sleeping, the app closed),
// so the next read carries on from there: { fingerprint, engine, pages: [{ width, height, words }] }.
const PART_KEY_PREFIX = 'ocr-part:';
const partKey = (projectId) => PART_KEY_PREFIX + projectId;
const getPartReading = (projectId) => patternDb('readonly', (s) => s.get(partKey(projectId))).catch(() => null);
const putPartReading = (projectId, part) => patternDb('readwrite', (s) => s.put(part, partKey(projectId)));

// Stores a PDF with its reading (or none: a new PDF drops the old one's reading), in one
// transaction, so a failure never leaves a PDF with another PDF's reading.
function putPatternFile(projectId, file, reading = null) {
  return patternDb('readwrite', (s) => {
    if (reading) s.put(reading, scanKey(projectId));
    else s.delete(scanKey(projectId));
    s.delete(partKey(projectId));
    return s.put(file, projectId);
  });
}

function deletePatternFile(projectId) {
  return patternDb('readwrite', (s) => { s.delete(scanKey(projectId)); s.delete(partKey(projectId)); return s.delete(projectId); }).catch(() => {});
}

// Removes stored PDFs (and readings) whose project no longer exists (after deletes or a restore).
// Not when the saved projects couldn't be read (they may come back from the kept copy), and never
// those of the projects kept from before a restore (in case the wrong backup was picked).
async function reconcilePatterns() {
  if (typeof loadProblem !== 'undefined' && loadProblem) return;
  try {
    const kept = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('stitch-keeper:unreadable-')) return; // a copy that couldn't be read
    }
    try {
      const before = JSON.parse(localStorage.getItem('stitch-keeper:before-restore') || 'null');
      if (before && Array.isArray(before.projects)) before.projects.forEach((p) => p && kept.push(p.id));
    } catch (err) { /* nothing kept */ }
    const keys = await patternDb('readonly', (s) => s.getAllKeys());
    const ids = new Set(state.projects.map((p) => p.id).concat(kept));
    const owner = (key) => {
      for (const prefix of [SCAN_KEY_PREFIX, PART_KEY_PREFIX]) if (String(key).startsWith(prefix)) return String(key).slice(prefix.length);
      return key;
    };
    for (const key of keys) if (!ids.has(owner(key))) await patternDb('readwrite', (s) => s.delete(key));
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
  scan: null, // the scan reading (ocr.js's JSON), for a scanned pattern that has been read
};

let barEl, pagesEl, barDrag = null, longPress = null, pinch = null;
const touches = new Map(); // pointers currently down on the pages, for pinch zoom

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function ensurePatternDefaults(p) {
  if (!p.bar) p.bar = { ...DEFAULT_BAR };
  p.barFollows = p.barFollows !== false;
  if (p.barDir !== 'up') p.barDir = 'down';
  // A huge zoom (e.g. from a crafted project file) would make a canvas too big to draw.
  p.zoom = Number.isFinite(p.zoom) ? clamp(p.zoom, 0.5, 4) : 1;
}

function patternViewOpen() {
  return !$('#pattern-view').hidden;
}

/* ---------- Opening and rendering ---------- */

async function showPattern(p) {
  ensurePatternDefaults(p);
  renderPatternFooter();
  renderScanNotice();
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
    const [pdfjs, file, scan] = await Promise.all([loadPdfJs(), getPatternFile(p.id), loadScanReading(p)]);
    if (!file) throw new Error('PDF not stored on this device');
    // A different PDF from the one the pattern's details came from (a backup restored after the PDF
    // was replaced): read its details again. Checks from another reading already stop counting.
    const print = await pdfFingerprint(file.data);
    if (viewer.token !== token) return;
    if (p.pattern && print && p.pattern.fingerprint !== print) {
      if (p.pattern.fingerprint) p.pattern.analyzed = 0;
      p.pattern.fingerprint = print;
      save();
    }
    const doc = await pdfjs.getDocument({ data: new Uint8Array(file.data), isEvalSupported: false }).promise;
    if (viewer.token !== token) { doc.destroy(); return; }
    viewer.doc = doc;
    // a reading with more pages than the PDF (from a file): only the PDF's pages count
    if (scan && scan.pages.length > doc.numPages) scan.pages = scan.pages.slice(0, doc.numPages);
    viewer.scan = scan;
    await buildPages(token);
    if (viewer.token !== token) return;
    placeBar(true);
    // the reading of a PDF the PC tool made went missing (storing it failed once): take it again
    if (!scan && p.pattern && p.pattern.ocr && !p.pattern.noText && p.pattern.analyzed === ANALYSIS_VERSION) {
      await useOwnScanReading(p, doc);
      if (viewer.token !== token) return;
      save();
      refreshSizeMarks();
    }
    if (p.pattern && p.pattern.analyzed !== ANALYSIS_VERSION) { // attached by an older version
      Object.assign(p.pattern, await analyzePattern(doc, scan));
      // A PDF with text of its own: its reading, if any, comes from the PDF itself (the PC tool
      // attaches one), never from whatever came with it (a file could pair a reading with any PDF).
      if (!p.pattern.noText) await useOwnScanReading(p, doc);
      save();
      renderPatternSection(p);
      refreshSizeMarks();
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
    pages.push({ index: i, page: i === 0 ? first : null, wrap, canvas, vw: vp.width, vh: vp.height, renderedWidth: 0, task: null, visible: false,
      scanRows: scanGivesText() ? scanRowsOf(viewer.scan, i) : null, fromScan: scanPageRead(viewer.scan, i) });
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
  if (viewer.placing) stopPlacing();
  checkPictures.clear();
  viewer.token = null;
  if (viewer.observer) viewer.observer.disconnect();
  viewer.pages.forEach(releasePage);
  if (viewer.doc) viewer.doc.destroy();
  viewer.observer = null;
  viewer.doc = null;
  viewer.scan = null;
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
  if (!wrap || viewer.placing) return; // while placing a list, a press is the tap that places it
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
    viewer.pinchEnded = Date.now();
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
  viewer.lastLongPress = Date.now(); // so letting go doesn't also count as a tap on a number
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

// Which PDF this is: its size and the start of its SHA-256 ("" where the browser can't hash).
async function pdfFingerprint(data) {
  try {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return `${data.byteLength}:${[...hash.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  } catch (err) {
    return '';
  }
}

async function attachPattern(file) {
  const p = current();
  if (!p || !file) return;
  toast('Loading pattern…');
  try {
    const pdfjs = await loadPdfJs();
    const data = await file.arrayBuffer();
    // Check it really is a PDF and count its pages (pass a copy; pdf.js takes ownership).
    const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
    const pageCount = doc.numPages;
    const info = await analyzePattern(doc);
    // A scan the PC tool (or OCRmyPDF) has already read carries its own reading.
    const reading = info.noText ? null : await scanReadingInPdf(doc);
    doc.destroy();
    await putPatternFile(p.id, { name: file.name, data }, reading);
    const fingerprint = await pdfFingerprint(data);

    if (viewer.projectId === p.id) closePatternDoc();
    remember(p);
    p.pattern = { name: file.name.replace(/\.pdf$/i, ''), pages: pageCount, ...info, ocr: reading ? scanSummary(reading) : null, checks: [], fingerprint };
    if (p.size && p.size.count !== sizeCountOf(p)) p.size = null;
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

/* ---------- Reading a scanned pattern (Tesseract.js; the rules are in ocr.js) ---------- */

// Pages are read at 300 DPI, one at a time. iPhones and iPads can't hold a canvas that big
// (a Letter page at 300 DPI is 8.4 million pixels), so they read at about 230 DPI.
const SCAN_DPI = 300;
const SCAN_MAX_PIXELS = IS_IOS_DEVICE ? 5e6 : 9e6;
const SCAN_ENGINE = 'tesseract.js 7.0.0 (eng 4.0.0_best_int)';

// The reading in progress (one at a time; it carries on if you leave the pattern), or null.
let scanJob = null;

async function renderPageForScan(page) {
  const base = page.getViewport({ scale: 1 });
  let scale = SCAN_DPI / 72;
  if (base.width * base.height * scale * scale > SCAN_MAX_PIXELS) scale = Math.sqrt(SCAN_MAX_PIXELS / (base.width * base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return canvas;
}

// What the project keeps about the reading (the rest is stored next to the PDF).
function scanSummary(reading) {
  return {
    engine: reading.engine,
    created: reading.created,
    avgConf: reading.avg_conf,
    unsure: reading.pages.reduce((n, pg) => n + pg.unsure.length, 0),
  };
}

function scanProgress(job, m) {
  if (!m || typeof m.status !== 'string') return;
  if (m.status === 'recognizing text') {
    job.progress = Number.isFinite(m.progress) ? m.progress : 0;
  } else if (!job.page) {
    job.status = 'Getting the scan reader ready…';
  }
  renderScanNotice();
}

async function readScan(projectId) {
  const p = projectById(projectId);
  if (scanJob || !p || !p.pattern) return;
  const pattern = p.pattern;
  const job = (scanJob = { projectId, page: 0, pages: pattern.pages, progress: 0, status: 'Getting the scan reader ready…', worker: null, stopped: false });
  renderScanNotice();
  let doc = null;
  try {
    const [pdfjs, file] = await Promise.all([loadPdfJs(), getPatternFile(projectId)]);
    if (!file) throw new Error('PDF not stored on this device');
    const print = await pdfFingerprint(file.data);
    doc = await pdfjs.getDocument({ data: new Uint8Array(file.data), isEvalSupported: false }).promise;
    job.pages = doc.numPages;
    // pages read before, by a read that didn't finish, of this same PDF
    const part = await getPartReading(projectId);
    const pages = part && print && part.fingerprint === print && part.engine === SCAN_ENGINE && Array.isArray(part.pages)
      && part.pages.length < doc.numPages ? part.pages : [];
    try {
      job.worker = await startOcrWorker((m) => scanProgress(job, m));
    } catch (err) {
      err.reader = true; // the reader didn't download or start
      throw err;
    }
    if (job.stopped) return;
    holdScreenOn(job);
    const before = pages.length;
    for (let i = before + 1; i <= doc.numPages; i++) {
      job.page = i;
      job.progress = 0;
      job.status = before && i === before + 1 ? `Carrying on: reading page ${i} of ${doc.numPages}…` : `Reading page ${i} of ${doc.numPages}…`;
      renderScanNotice();
      const page = await doc.getPage(i);
      const canvas = await renderPageForScan(page);
      const { data } = await job.worker.recognize(canvas, {}, { blocks: true, text: false });
      if (job.stopped) return;
      pages.push({ width: canvas.width, height: canvas.height, words: wordsFromTesseract(data) });
      freeCanvas(canvas);
      page.cleanup();
      // kept after each page, so a read that's cut off can carry on later
      if (i < doc.numPages && print) await putPartReading(projectId, { fingerprint: print, engine: SCAN_ENGINE, pages }).catch(() => {});
    }
    // Only if it's still the same PDF (it may have been replaced or removed meanwhile).
    const target = projectById(projectId);
    if (!target || target.pattern !== pattern) return;
    const reading = ocrBuildJson(ocrAnalyzePages(pages).entries, SCAN_ENGINE);
    await patternDb('readwrite', (s) => { s.delete(partKey(projectId)); return s.put(reading, scanKey(projectId)); });
    pattern.ocr = scanSummary(reading);
    Object.assign(pattern, analyzeTexts(scanTexts(reading)));
    if (target.size && target.size.count !== sizeCountOf(target)) target.size = null;
    changed(target);
    if (viewer.projectId === projectId && viewer.doc) useScanReading(reading);
    const words = reading.pages.reduce((n, pg) => n + pg.words, 0);
    const read = reading.pages.filter((pg) => pg.source === 'ocr').length;
    if (words) {
      toast(`Read ${read} ${read === 1 ? 'page' : 'pages'}. Check your numbers against the page before you knit them.`,
        { action: 'Check now', run: () => { if (viewer.projectId === projectId) openScanCheck(); } });
    } else toast("The scan was read, but no words were found in it.");
  } catch (err) {
    if (job.stopped) return;
    console.warn('Could not read the scan', err);
    toast(err && err.name === 'QuotaExceededError'
      ? 'Not enough storage space on this device to keep the reading.'
      : err && err.reader
        ? "The scan reader couldn't start. The first time, it needs an internet connection to download (about 7 MB)."
        : "The scan couldn't be read. Try again, or reload the app.");
  } finally {
    if (job.wake) job.wake.release().catch(() => {});
    job.wake = null;
    endScanWorker(job);
    if (doc) doc.destroy();
    if (scanJob === job) scanJob = null;
    renderScanNotice();
  }
}

// Keeps the screen on while a scan is read (a sleeping iPad stops the reader). Asked for again
// when the app comes back to the front, since the system lets go of it when it's hidden.
async function holdScreenOn(job) {
  try {
    if (!navigator.wakeLock || document.visibilityState !== 'visible' || scanJob !== job) return;
    const lock = await navigator.wakeLock.request('screen');
    if (scanJob === job) job.wake = lock;
    else lock.release().catch(() => {});
  } catch (err) { /* not offered here: the read just goes on while the screen stays on */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && scanJob && (!scanJob.wake || scanJob.wake.released)) holdScreenOn(scanJob);
});

function endScanWorker(job) {
  const worker = job.worker;
  job.worker = null;
  if (worker) Promise.resolve().then(() => worker.terminate()).catch(() => {});
}

function stopScan() {
  if (!scanJob) return;
  scanJob.stopped = true;
  endScanWorker(scanJob); // ends the page being read
  scanJob = null;
  renderScanNotice();
  toast('Stopped reading the scan.');
}

// The notice above a scanned pattern's pages: a button to read it, or how far the reading is.
function renderScanNotice() {
  const box = $('#scan-notice');
  if (!box) return;
  const p = current();
  const pat = p && p.pattern;
  const mine = scanJob && p && scanJob.projectId === p.id;
  const read = pat && pat.ocr && !pat.ocr.seen && !mine;
  if (!pat || !(mine || read || (pat.noText && !pat.ocr))) { box.hidden = true; box.replaceChildren(); box.className = 'scan-notice'; return; }
  box.hidden = false;
  if (read) {
    // A scan that has been read: a quiet reminder, until it's closed.
    box.className = 'scan-notice quiet';
    box.replaceChildren(
      el('p', { text: (pat.ocr.unsure
        ? 'This pattern was read from a scan: check your numbers against the page. Blue boxes mark places the reader wasn’t sure of.'
        : 'This pattern was read from a scan: check your numbers against the page.')
        + (pat.ocr.fromFile ? ' The reading came with the project file, from another device.' : '') }),
      el('button', { class: 'btn small primary', text: 'Check now', onclick: () => openScanCheck() }),
      ...(pat.ocr.fromFile ? [el('button', { class: 'btn small', text: 'Read it again here', title: 'Read the scan on this device instead', onclick: () => readScan(p.id) })] : []),
      el('button', { class: 'btn small', text: 'Later', title: 'Hide this note (the check screen stays in the pattern settings)', onclick: () => {
        pat.ocr.seen = true;
        changed(p);
        renderScanNotice();
      } }),
    );
    return;
  }
  if (mine) {
    const done = scanJob.page ? (scanJob.page - 1 + scanJob.progress) / scanJob.pages : 0;
    let bar = box.querySelector('progress');
    if (!bar || !box.classList.contains('reading')) {
      bar = el('progress', { max: '1', 'aria-label': 'Reading the scan' });
      box.replaceChildren(
        el('p', { class: 'scan-status' }),
        bar,
        el('button', { class: 'btn small', text: 'Stop', onclick: stopScan }),
      );
      box.classList.remove('quiet');
      box.classList.add('reading');
    }
    box.querySelector('.scan-status').textContent = scanJob.status;
    bar.value = done;
    return;
  }
  box.classList.remove('reading', 'quiet');
  const button = el('button', { class: 'btn small primary', text: 'Read this scan', onclick: () => readScan(p.id) });
  button.disabled = !!scanJob;
  box.replaceChildren(
    el('p', { text: "This is a scanned pattern, so its numbers can't be highlighted yet." }),
    el('p', { class: 'hint', text: scanJob
      ? "Another pattern's scan is being read. Try again when it's done."
      : 'Reading it takes a minute or two, on this device. The first time, it downloads the reader (about 7 MB).' }),
    button,
  );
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
  $('#size-read-scan').addEventListener('click', () => {
    const p = current();
    $('#size-dialog').close();
    if (!p) return;
    if (!patternViewOpen()) openPattern(p.id);
    readScan(p.id);
  });
  pagesEl.addEventListener('click', (e) => {
    if (viewer.placing) { if (Date.now() - (viewer.pinchEnded || 0) > 800) placeAddedList(e); return; }
    if (Date.now() - (viewer.lastLongPress || 0) <= 800) return;
    const added = e.target.closest('.size-mark.added');
    if (added) { showAdded(added); return; }
    const mark = e.target.closest('.size-mark.mine');
    if (mark) { openNumberDialog(mark); return; }
    const fixed = e.target.closest('.size-mark.ocr-fixed');
    if (fixed) { showFix(fixed); return; }
    const unsure = e.target.closest('.size-mark.ocr-unsure');
    if (unsure) showUnsure(unsure);
  });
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
  $('#viewer-check-btn').addEventListener('click', () => {
    $('#pattern-settings-dialog').close();
    openScanCheck();
  });
  // (the close event comes a moment later: the screen may have been opened again by then)
  $('#check-dialog').addEventListener('close', () => { if (!$('#check-dialog').open) checkJob = null; });
  $('#check-add-form').addEventListener('submit', (e) => { e.preventDefault(); startPlacing(); });
  $('#check-add-btn').addEventListener('click', () => {
    const input = $('#check-add-text');
    input.scrollIntoView({ block: 'center' });
    input.focus({ preventScroll: true });
  });

  const settings = $('#pattern-settings-form');
  $('#pattern-settings-btn').addEventListener('click', () => {
    const p = current();
    if (!p) return;
    ensurePatternDefaults(p);
    settings.elements.follow.checked = p.barFollows;
    settings.elements.dir.value = p.barDir;
    $('#viewer-check-btn').hidden = !(viewer.scan && viewer.projectId === p.id);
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

/* ---------- Your size: highlight it in every size list (see sizes.js) ---------- */

// Bump when analyzePattern learns something new, so patterns attached earlier get re-read.
const ANALYSIS_VERSION = 4; // 3: PDFs already read from a scan (the PC tool's) are recognized; 4: vintage size lines ("To fit bust 32 (34) in")
const measureCtx = document.createElement('canvas').getContext('2d');

function sizeCountOf(p) {
  const pat = p.pattern;
  if (!pat) return null;
  return pat.sizeCount || (pat.sizes ? pat.sizes.length : null);
}

function sizeLabel(p) {
  if (!p.size) return '';
  const labels = p.pattern && p.pattern.sizes;
  return labels && labels.length === p.size.count ? labels[p.size.index] : `size ${p.size.index + 1} of ${p.size.count}`;
}

// A page's text as one string, plus where each character came from, so a match can be
// turned back into a position on the page. Pieces on the same line that touch are joined.
async function pageText(pg) {
  if (!pg.text && pg.scanRows) pg.text = ocrPageText(pg.scanRows); // a scanned page that has been read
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
  if (pg.fromScan && !pg.text.fixes) pg.text = fixScanText(pg.text, pg.checks || scanChecksOn(projectById(viewer.projectId), pg.index), scanBasis(viewer.scan));
  return pg.text;
}

// Your checks on page i (0-based) of a project's pattern.
function scanChecksOn(p, i) {
  const checks = p && p.pattern && Array.isArray(p.pattern.checks) ? p.pattern.checks : [];
  return Number.isInteger(i) ? checks.filter((c) => c.page === i + 1) : [];
}

const pctBox = (r) => ({ x: r.left / 100, y: r.top / 100, w: r.width / 100, h: r.height / 100 });

// Reads the whole pattern once: its sizes, gauge, and whether it has text at all
// (a scanned pattern is just pictures; its sizes and gauge come from its reading, if it has one).
async function analyzePattern(doc, scan = null) {
  const pages = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
      pages.push((await pageText({ page: await doc.getPage(i), fromScan: scanPageRead(scan, i - 1) })).str);
    }
  } catch (err) {
    console.warn('Could not read the pattern text', err);
  }
  const noText = pages.join(' ').replace(/\s/g, '').length <= 80;
  return { analyzed: ANALYSIS_VERSION, noText, ...analyzeTexts(noText && scan ? scanTexts(scan) : pages) };
}

// Sizes and gauge from the pages' text.
function analyzeTexts(pages) {
  const all = pages.join(' ');
  const info = all.replace(/\s/g, '').length > 80 ? detectSizeInfo(pages) : null;
  return { sizes: info ? info.labels : null, sizeCount: info ? info.count : null, gauge: parseGauge(all) };
}

/* ---------- A scanned pattern's reading, in the viewer ---------- */

// The saved word rows of page i (0-based) of a reading, or null if that page kept its own text.
function scanRowsOf(scan, i) {
  const entry = scan && Array.isArray(scan.pages) ? scan.pages[i] : null;
  return entry && entry.source === 'ocr' && Array.isArray(entry.all_words) ? ocrTextRows(entry) : null; // without photos
}

const scanTexts = (scan) => scan.pages.slice(0, 40).map((entry, i) => ocrFixSlips(ocrPageText(scanRowsOf(scan, i)).str).str);

async function loadScanReading(p) {
  if (!p.pattern || !p.pattern.ocr) return null;
  try {
    const scan = await getScanReading(p.id);
    if (scan && Array.isArray(scan.pages)) return scan;
    // A PDF with text of its own: its reading is taken from the PDF again once it's open.
    if (!p.pattern.noText) return null;
    // Not on this device (e.g. a backup restored here: backups don't hold PDFs or readings).
    // Forget the summary, so the notice offers to read the scan again.
    p.pattern.ocr = null;
    save();
    renderScanNotice();
    return null;
  } catch (err) {
    console.warn('Could not load the scan reading', err);
    return null;
  }
}

// Uses a reading in the open viewer straight away.
function useScanReading(scan) {
  viewer.scan = scan;
  const asText = scanGivesText();
  viewer.pages.forEach((pg, i) => { pg.scanRows = asText ? scanRowsOf(scan, i) : null; pg.fromScan = scanPageRead(scan, i); pg.text = null; });
  refreshSizeMarks();
}

// A read scan's words stand in for its pages' text. A PDF with text of its own (OCRmyPDF's, from
// the PC tool) keeps that; its reading only says where to check.
function scanGivesText() {
  const p = projectById(viewer.projectId);
  return !!(p && p.pattern && p.pattern.noText);
}

// Whether page i (0-based) of a reading was read from a scan.
function scanPageRead(scan, i) {
  const entry = scan && Array.isArray(scan.pages) ? scan.pages[i] : null;
  return !!entry && entry.source === 'ocr';
}

/* ---------- PDFs the PC tool (or OCRmyPDF) has already read ---------- */

const OCR_ATTACHMENT = 'stitch-keeper-ocr.json';
const OCR_ATTACHMENT_MAX_BYTES = 20e6;

// The reading in a PDF that already has text from a scan: the PC tool's attached JSON (checked
// like any file), or, for OCRmyPDF's output without it, a reading with no words that only says its
// pages came from a scan. null for an ordinary PDF.
async function scanReadingInPdf(doc) {
  try {
    const files = await doc.getAttachments();
    const file = files && Object.values(files).find((f) => f && f.filename === OCR_ATTACHMENT);
    if (file && file.content && file.content.byteLength <= OCR_ATTACHMENT_MAX_BYTES) {
      const reading = ocrCleanReading(JSON.parse(new TextDecoder().decode(file.content)));
      if (reading) {
        reading.pages = reading.pages.slice(0, doc.numPages);
        // the PC tool run on a PDF with text of its own reads nothing: then it's not a scan
        return reading.pages.some((pg) => pg.source === 'ocr') ? reading : null;
      }
    }
  } catch (err) {
    console.warn('Could not read the attached scan reading', err);
  }
  try {
    const { info } = await doc.getMetadata();
    const by = [info && info.Producer, info && info.Creator].find((v) => typeof v === 'string' && /ocrmypdf|tesseract/i.test(v));
    if (by) {
      return ocrCleanReading({ version: 1, tool: 'ocrmypdf', engine: by, created: '', avg_conf: null,
        pages: Array.from({ length: Math.min(doc.numPages, OCR_MAX_PAGES) }, () => ({ source: 'ocr' })) });
    }
  } catch (err) {
    console.warn('Could not read the PDF’s details', err);
  }
  return null;
}

// Stores (or drops) the reading a text PDF carries itself, and uses it in the open viewer.
async function useOwnScanReading(p, doc) {
  const own = await scanReadingInPdf(doc);
  try {
    if (own) await putScanReading(p.id, own);
    else await deleteScanReading(p.id);
  } catch (err) {
    console.warn('Could not store the scan reading', err);
  }
  p.pattern.ocr = own ? scanSummary(own) : null;
  if (viewer.projectId === p.id && viewer.doc) useScanReading(own);
  renderScanNotice();
}

// Boxes (as % of the page) covering characters a..b of the page text.
// pad: how far past the text the box reaches, in font sizes; a number, or [left, right].
function rangeRects(a, b, text, vp, pad = 0.15) {
  const [padL, padR] = Array.isArray(pad) ? pad : [pad, pad];
  const spans = [];
  for (let k = a; k < b; k++) {
    const m = text.map[k];
    if (!m) continue;
    const last = spans[spans.length - 1];
    const n = m[2] || 1; // a fixed character can stand for several ("½" for "1/2")
    if (last && last.item === m[0] && last.end === m[1]) last.end += n;
    else spans.push({ item: m[0], start: m[1], end: m[1] + n });
  }
  if (text.ocr) {
    // A read scan: boxes from the words' places (fractions of the page). The word's height
    // stands in for the font size.
    return spans.map(({ item, start, end }) => {
      const r = ocrCharBox(text.items[item], start, end);
      const size = (r.h * vp.height) / vp.width; // the height, as a fraction of the page's width
      const left = clamp(r.x - size * padL, 0, 1), right = clamp(r.x + r.w + size * padR, 0, 1);
      const top = clamp(r.y - r.h * 0.15, 0, 1), bottom = clamp(r.y + r.h * 1.15, 0, 1);
      return { left: left * 100, top: top * 100, width: (right - left) * 100, height: (bottom - top) * 100 };
    });
  }
  return spans.map(({ item, start, end }) => {
    const it = text.items[item];
    const [, , c, d, e, f] = it.transform;
    const size = Math.hypot(c, d) || 10;
    measureCtx.font = `${size}px Helvetica, Arial, sans-serif`;
    const scale = it.width / (measureCtx.measureText(it.str).width || 1);
    const x0 = e + measureCtx.measureText(it.str.slice(0, start)).width * scale;
    const x1 = e + measureCtx.measureText(it.str.slice(0, end)).width * scale;
    const [ax, ay] = vp.convertToViewportPoint(x0 - size * padL, f - size * 0.28);
    const [bx, by] = vp.convertToViewportPoint(x1 + size * padR, f + size * 0.92);
    return {
      left: (Math.min(ax, bx) / vp.width) * 100,
      top: (Math.min(ay, by) / vp.height) * 100,
      width: (Math.abs(bx - ax) / vp.width) * 100,
      height: (Math.abs(by - ay) / vp.height) * 100,
    };
  });
}

const MARK_TITLES = {
  mine: 'Your size. Tap to use this number.',
  label: 'Your size',
  skip: 'Not for your size',
  check: "This looks like a size list, but it doesn't have one number per size. Check it in the pattern.",
  unsure: "The scan reader wasn't sure what this says. Tap to see what it read.",
};

// The places on page i (0-based) where the scan reader wasn't sure, from the reading. A whole-page
// area ("very little text read") isn't drawn: it would just frame the page.
// Whether so little text was read on page i that it's probably a chart or a picture.
function scanLittleText(scan, i) {
  const entry = scan && Array.isArray(scan.pages) ? scan.pages[i] : null;
  return !!(entry && entry.source === 'ocr' && Array.isArray(entry.unsure) && entry.unsure.some((a) => a && a.w >= 0.99 && a.h >= 0.99));
}

function scanUnsureOf(scan, i) {
  const entry = scan && Array.isArray(scan.pages) ? scan.pages[i] : null;
  if (!entry || entry.source !== 'ocr' || !Array.isArray(entry.unsure)) return [];
  return entry.unsure.filter((a) => a && [a.x, a.y, a.w, a.h].every(Number.isFinite) && !(a.w >= 0.99 && a.h >= 0.99));
}

// The size names of a "Sizes … only" section still running at the end of page i (or null).
async function sectionCarriedFrom(i, size) {
  const prev = viewer.pages && viewer.pages[i];
  if (!prev || !viewer.doc) return null;
  try {
    if (!prev.text) await pageText({ page: prev.page || (await viewer.doc.getPage(i + 1)), scanRows: prev.scanRows, fromScan: prev.fromScan, index: i, get text() { return prev.text; }, set text(t) { prev.text = t; } });
    return lastSectionNames(prev.text.str, size);
  } catch (err) {
    return null;
  }
}

// Where the covering of a list ends: after its last number and closing bracket.
function otherEnd(list, str) {
  const end = list.entries[list.entries.length - 1].end;
  const m = /^\s*["”″]?\s*[)\]]/.exec(str.slice(end, end + 6));
  return m ? end + m[0].length : end;
}

async function applySizeMarks(pg) {
  const p = current();
  const others = p && p.size ? p.size.others || 'show' : 'show';
  const on = p && p.size && (p.size.highlight !== false || others !== 'show');
  const allChecks = scanChecksOn(p, pg.index);
  const key = (on ? `${p.size.count}:${p.size.index}:${p.size.highlight !== false}:${others}` : '') + (scanUnsureOf(viewer.scan, pg.index).length ? ':unsure' : '') + (scanLittleText(viewer.scan, pg.index) ? ':chart' : '')
    + (pg.fromScan ? ':fixes:' + allChecks.map((c) => `${c.at}/${c.fixed || ''}/${c.x}`).join(',') : '');
  if (pg.marksKey === key || !pg.page) return;
  pg.marksKey = key;
  if (!pg.markLayer) {
    pg.markLayer = el('div', { class: 'mark-layer', 'aria-hidden': 'true' });
    pg.wrap.append(pg.markLayer);
  }
  if (!key) { pg.markLayer.replaceChildren(); pg.sizeHits = []; return; }
  let text = null, hits = [];
  if (on || pg.fromScan) {
    try { text = await pageText(pg); } catch (err) { return; }
    if (pg.marksKey !== key) return;
  }
  // Only checks that still fit what was read hide marks: one from an older reading doesn't.
  const basis = scanBasis(viewer.scan);
  const checks = text && text.checked ? text.checked : allChecks.filter((c) => c.look && !c.later && (!c.basis || c.basis === basis));
  const unsure = scanUnsureOf(viewer.scan, pg.index).map((a, i) => ({ ...a, i })).filter((a) => !scanBoxChecked(checks, a));
  if (on) {
    const labels = p.pattern && p.pattern.sizes;
    const size = { count: p.size.count, index: p.size.index, labels };
    // A "Sizes … only" section that started on the previous page carries on onto this one.
    const carry = await sectionCarriedFrom(pg.index - 1, size);
    if (pg.marksKey !== key) return;
    hits = findSizeHits(text.str, { ...size, carry });
  }
  const vp = pg.page.getViewport({ scale: 1 });
  pg.sizeHits = hits;
  const marks = [];
  // Where a read scan may be wrong: under the other marks, so your numbers still take the tap.
  unsure.forEach((a) => {
    const padX = 0.004, padY = 0.002;
    const left = clamp(a.x - padX, 0, 1), top = clamp(a.y - padY, 0, 1);
    const right = clamp(a.x + a.w + padX, 0, 1), bottom = clamp(a.y + a.h + padY, 0, 1);
    const mark = el('div', { class: 'size-mark ocr-unsure', title: MARK_TITLES.unsure, 'data-unsure': String(a.i) });
    Object.assign(mark.style, { left: left * 100 + '%', top: top * 100 + '%', width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%' });
    marks.push(mark);
  });
  // What was fixed automatically in a read scan ("{16)" taken as "(16)"), to check like the rest.
  ((text && text.fixes) || []).forEach((fix, i) => {
    for (const r of rangeRects(fix.start, fix.end, text, vp, 0.05)) {
      if (scanBoxChecked(checks, pctBox(r))) continue;
      const mark = el('div', { class: 'size-mark ocr-unsure ocr-fixed', title: `Read as “${fix.from}”, taken as “${fix.to}”. Tap to see.`, 'data-fix': String(i) });
      Object.assign(mark.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' });
      marks.push(mark);
    }
  });
  const box = (cls, r) => {
    const mark = el('div', { class: cls });
    Object.assign(mark.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' });
    return mark;
  };
  // Fade or hide the rest of each list, so only your number stands out.
  if (on && others !== 'show') {
    for (const hit of hits) {
      if (!hit.list || (hit.kind !== 'mine' && !(hit.kind === 'skip' && hit.text))) continue;
      // a little extra on the outer edges, none on the side next to your number
      for (const [a, b, pad] of [[hit.list.start, hit.start, [0.12, 0]], [hit.end, otherEnd(hit.list, text.str), [0, 0.12]]]) {
        for (const r of rangeRects(a, b, text, vp, pad)) marks.push(box(`size-other ${others}`, r));
      }
    }
  }
  hits.forEach((hit, i) => {
    if (!on || p.size.highlight === false) return;
    for (const r of rangeRects(hit.start, hit.end, text, vp)) {
      // Read from a scan: a dot says the number hasn't been checked against the page yet.
      const unchecked = hit.kind === 'mine' && scanHitUnchecked(pg, text, hit) && !scanBoxChecked(checks, pctBox(r));
      const mark = el('div', { class: `size-mark ${hit.kind}${unchecked ? ' unverified' : ''}`,
        title: unchecked ? `${MARK_TITLES.mine} Read from a scan: check it against the page.` : MARK_TITLES[hit.kind], 'data-hit': String(i) });
      Object.assign(mark.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' });
      marks.push(mark);
    }
  });
  // Lists you added (the reader missed them): your number, where you put it.
  if (on && p.size.highlight !== false) {
    allChecks.forEach((c, i) => {
      if (!c.added) return;
      const mark = el('div', { class: 'size-mark added', text: addedNumber(c.fixed, p), title: `You added: ${c.fixed}`, 'data-added': String(i) });
      Object.assign(mark.style, { left: c.x * 100 + '%', top: (c.y + c.h / 2) * 100 + '%' });
      marks.push(mark);
    });
  }
  // a chart or picture page: one quiet line, nothing to check
  if (scanLittleText(viewer.scan, pg.index)) marks.push(el('div', { class: 'page-note', text: 'Looks like a chart or picture: little text to read here.' }));
  pg.markLayer.replaceChildren(...marks);
  pg.sizeMatches = hits.filter((h) => h.kind === 'mine').length + (on ? allChecks.filter((c) => c.added).length : 0);
}

function refreshSizeMarks() {
  for (const pg of viewer.pages) { pg.marksKey = null; applySizeMarks(pg); }
}

function openSizeDialog() {
  const p = current();
  if (!p) return;
  const form = $('#size-form');
  form.reset();
  const pat = p.pattern || {};
  const labels = pat.sizes;
  const count = sizeCountOf(p);
  const choices = $('#size-choices');
  choices.replaceChildren();
  $('#size-manual').hidden = !!labels;
  $('#size-read-scan').hidden = !(pat.noText && !pat.ocr);
  $('#size-detected').textContent = (pat.noText && pat.ocr ? 'Read from a scan, so check your numbers against the page. ' : '') + (pat.noText && !pat.ocr
    ? "This PDF is a scanned picture, so your numbers can't be highlighted yet. Read the scan first, or just note which size you're making."
    : labels
      ? `This pattern comes in ${labels.length} sizes. Pick yours: its numbers will be highlighted, and you can tap one to set up a counter or row goal.`
      : count
        ? `This pattern's lists have ${count} sizes, but their names weren't found. Which position is yours?`
        : "Couldn't find the sizes in this pattern. Tell me how many sizes it lists and which one is yours.");
  if (labels) {
    labels.forEach((label, i) => {
      choices.append(el('label', { class: 'size-choice' }, [
        el('input', { type: 'radio', name: 'choice', value: String(i), ...(p.size && p.size.index === i ? { checked: '' } : {}) }),
        el('span', { text: label }),
      ]));
    });
  } else {
    form.elements.count.value = (p.size && p.size.count) || count || '';
    if (p.size) form.elements.index.value = p.size.index + 1;
  }
  form.elements.highlight.checked = !p.size || p.size.highlight !== false;
  form.elements.others.value = p.size ? p.size.others || 'show' : 'fade';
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
  p.size = { count, index, highlight: form.elements.highlight.checked, others: form.elements.others.value || 'show' };
  $('#size-dialog').close();
  changed(p);
  refreshSizeMarks();
  if ($('#check-dialog').open) openScanCheck(); // chosen from the check screen: show your numbers there
  toast(p.size.highlight ? `Highlighting size ${sizeLabel(p)} in the pattern.` : `Size ${sizeLabel(p)} saved.`);
}

// Whether one of your numbers on a page was read from a scan (and so needs checking, unless it's
// in a place you've checked).
function scanHitUnchecked(pg, text, hit) {
  return !!(text && text.ocr) || scanPageRead(viewer.scan, pg.index);
}

// A mark's place on its page, in percent.
const markPct = (mark) => ({ left: parseFloat(mark.style.left), top: parseFloat(mark.style.top), width: parseFloat(mark.style.width), height: parseFloat(mark.style.height) });

// Tapping a slip that was fixed automatically: what was read, and what it was taken as.
function showFix(mark) {
  const pg = viewer.pages.find((x) => x.markLayer === mark.parentNode);
  const fix = pg && pg.text && pg.text.fixes && pg.text.fixes[Number(mark.dataset.fix)];
  if (!fix) return;
  toast(`The scan reader read “${fix.from}” here; it's taken as “${fix.to}”. Check it against the page.`,
    { action: 'Check', run: () => openScanCheck({ page: pg.index, box: pctBox(markPct(mark)) }) });
}

// Tapping a place the scan reader wasn't sure about: what it read there. (Fixing it comes with
// the "check the numbers" screen, Step 5 of docs/ocr-plan.md.)
function showUnsure(mark) {
  const pg = viewer.pages.find((x) => x.markLayer === mark.parentNode);
  const area = pg && scanUnsureOf(viewer.scan, pg.index)[Number(mark.dataset.unsure)];
  if (!area) return;
  toast(`The scan reader read “${area.text}” here, but wasn’t sure (${ocrPlainReason(area.reason) || 'it was hard to read'}). Check it against the page.`,
    { action: 'Check', run: () => openScanCheck({ page: pg.index, box: area }) });
}

/* ---------- Checking a read scan's numbers against the page ("check the numbers") ---------- */

let checkJob = null; // the open check screen: { items }


// The places worth checking on page i (0-based): its size lists, the slips fixed automatically,
// and the places the reader wasn't sure of. Each: { page, start, end, read, box, why: [] }
// (start is -1 for a place whose text can't be found in the page's text: it can only be looked at).
async function scanCheckItemsOn(i) {
  const pg = viewer.pages[i];
  const page = pg.page || (await viewer.doc.getPage(i + 1));
  const text = await pageText({ page, index: i, scanRows: pg.scanRows, fromScan: pg.fromScan,
    get text() { return pg.text; }, set text(t) { pg.text = t; } });
  const vp = page.getViewport({ scale: 1 });
  const str = text.str;
  const items = [];
  for (const [a, b] of ocrFindSizeLists(str)) items.push({ start: a, end: b, why: [] });
  // and any list your size's numbers come from that wasn't found above, so every dot can be cleared
  const p = current();
  const size = p && p.size ? { count: p.size.count, index: p.size.index, labels: p.pattern && p.pattern.sizes } : null;
  if (size) {
    try {
      for (const h of findSizeHits(str, size)) {
        const [a, b] = h.list ? [h.list.start, otherEnd(h.list, str)] : [h.start, h.end];
        if (h.kind === 'mine' && !items.some((x) => a < x.end && b > x.start)) items.push({ start: a, end: b, why: [] });
      }
    } catch (err) { /* only the lists found above */ }
  }
  // a fix, with the rest of its word
  const word = (a, b) => {
    while (a > 0 && !/\s/.test(str[a - 1])) a--;
    while (b < str.length && !/\s/.test(str[b])) b++;
    return [a, b];
  };
  for (const f of text.fixes || []) {
    const why = `read as “${f.from}”, taken as “${f.to}”`;
    const [a, b] = word(f.start, f.end);
    let it = items.find((x) => a < x.end && b > x.start);
    if (it) it.why.push(why);
    else items.push((it = { start: a, end: b, why: [why] }));
    // a guess that could be something else ("%" may be ½, ¼, or ¾): the row offers each
    if (f.choices) (it.choices = it.choices || []).push({ start: f.start, from: f.from, to: f.to, choices: f.choices });
  }
  for (const it of items) {
    it.box = unionBox(rangeRects(it.start, it.end, text, vp, 0.1).map(pctBox));
    const odd = ocrListOddity(str.slice(it.start, it.end));
    if (odd) it.why.push(`${odd} doesn’t fit the numbers around it`);
    const units = ocrUnitMismatch(str.slice(it.start, it.end), str.slice(it.end, it.end + 60));
    if (units) it.why.push(`${units} don’t match`);
  }
  for (const area of scanUnsureOf(viewer.scan, i)) {
    const why = ocrPlainReason(area.reason) || 'hard to read';
    const it = items.find((x) => x.box && boxesOverlap(x.box, area));
    if (it) { it.why.push(why); continue; }
    // the same text, inside the area
    let found = null;
    for (const t of new Set([area.text, ocrFixSlips(area.text).str])) {
      for (let k = t ? str.indexOf(t) : -1; k >= 0 && !found; k = str.indexOf(t, k + 1)) {
        const box = unionBox(rangeRects(k, k + t.length, text, vp, 0.1).map(pctBox));
        if (box && scanBoxChecked([area], box)) found = { start: k, end: k + t.length, box };
      }
    }
    items.push(found ? { ...found, why: [why] } : { start: -1, end: -1, read: area.text, box: { x: area.x, y: area.y, w: area.w, h: area.h }, why: [why] });
  }
  const auto = text.auto || str;
  return items.filter((it) => it.box).map((it) => {
    const read = it.start >= 0 ? str.slice(it.start, it.end) : it.read;
    const at = it.start >= 0 ? toAutoPos(text, it.start) : -1;
    const choices = (it.choices || []).map((c) => ({ ...c, at: c.start - it.start }));
    // your size's number in it, and where that is on the page
    let mine = null;
    if (size && it.start >= 0) {
      try {
        const h = findSizeHits(read, size).find((x) => x.kind === 'mine' && x.text);
        if (h) mine = { text: h.text, box: unionBox(rangeRects(it.start + h.start, it.start + h.end, text, vp, 0.05).map(pctBox)) };
      } catch (err) { /* no number for your size here */ }
    }
    return { ...it, page: i, read, at, auto, aspect: vp.height / vp.width, choices, mine };
  });
}

// Opens the check screen for the open pattern (a read scan).
// focus: { page, box }, a place to scroll to.
async function openScanCheck(focus = null) {
  const p = current();
  if (!p || !p.pattern || !viewer.doc || !viewer.scan || viewer.projectId !== p.id) return;
  const dialog = $('#check-dialog'), list = $('#check-list');
  const job = (checkJob = { items: [] });
  list.replaceChildren(el('li', { class: 'check-msg', text: 'Finding the numbers…' }));
  $('#check-count').textContent = '';
  if (!dialog.open) dialog.showModal();
  const items = [];
  for (let i = 0; i < viewer.pages.length; i++) {
    if (!scanPageRead(viewer.scan, i)) continue;
    try { items.push(...(await scanCheckItemsOn(i))); } catch (err) { console.warn('Could not read page ' + (i + 1), err); }
    if (checkJob !== job || !dialog.open) return;
  }
  // places with a reason to doubt them first, then in page order
  items.sort((a, b) => (b.why.length > 0) - (a.why.length > 0) || a.page - b.page || a.box.y - b.box.y || a.box.x - b.box.x);
  job.items = items;
  list.replaceChildren(...items.map((it) => (it.row = el('li', { class: 'check-row' }))));
  if (!items.length) list.replaceChildren(el('li', { class: 'check-msg', text: 'No size lists or doubtful places were found in this scan.' }));
  // with your size chosen, each row shows just your number: ask for it first
  if (!p.size && items.some((it) => it.start >= 0)) {
    list.prepend(el('li', { class: 'check-size' }, [
      el('p', { text: 'Choose your size first, and each row shows your number big, boxed in pink in the picture.' }),
      el('button', { type: 'button', class: 'btn small primary', text: 'Choose your size', onclick: openSizeDialog }),
    ]));
  }
  items.forEach((it) => fillCheckRow(p, it));
  updateCheckCount();
  fillAddedLists(p);
  const target = focus && items.find((it) => it.page === focus.page && boxesOverlap(it.box, focus.box));
  if (target) { target.row.scrollIntoView({ block: 'center' }); target.row.classList.add('focus'); }
  // pictures of the page, one page at a time (the place you came for first)
  const order = [...new Set(items.map((it) => it.page))].sort((a, b) => a - b);
  if (target) order.sort((a, b) => (b === target.page) - (a === target.page));
  for (const i of order) {
    if (checkJob !== job || !dialog.open) return;
    await drawCheckPictures(i, items.filter((it) => it.page === i), job);
  }
}

// Your number in a list you typed in ("14 (16, 18, 20)" → "16" for the second size), or the
// whole list if it can't be told.
function addedNumber(typed, p) {
  try {
    const size = { count: p.size.count, index: p.size.index, labels: p.pattern && p.pattern.sizes };
    const hit = findSizeHits(typed, size).find((h) => h.kind === 'mine');
    if (hit && hit.text) return hit.text;
  } catch (err) { /* fall through */ }
  return typed;
}

function showAdded(mark) {
  const p = current();
  const pg = viewer.pages.find((x) => x.markLayer === mark.parentNode);
  const c = p && pg && scanChecksOn(p, pg.index)[Number(mark.dataset.added)];
  if (!c) return;
  toast(`You added this list: ${c.fixed}`, { action: 'Remove', run: () => removeCheck(p, c) });
}

function removeCheck(p, c) {
  p.pattern.checks = (p.pattern.checks || []).filter((x) => x !== c);
  changed(p);
  redrawAdded(p, c);
  toast(`Removed “${c.fixed}”.`, { action: 'Undo', run: () => {
    p.pattern.checks = (p.pattern.checks || []).concat(c);
    changed(p);
    redrawAdded(p, c);
  } });
}

function redrawAdded(p, c) {
  const pg = viewer.pages[c.page - 1];
  if (pg && viewer.projectId === p.id) { pg.marksKey = null; applySizeMarks(pg); }
  fillAddedLists(p);
}

// The check screen's "a list the reader missed" part: the lists you added.
function fillAddedLists(p) {
  const added = ((p.pattern && p.pattern.checks) || []).filter((c) => c.added);
  $('#check-added').replaceChildren(...added.map((c) => el('li', {}, [
    el('span', { text: `Page ${c.page}: ${c.fixed}` }),
    el('button', { type: 'button', class: 'btn small', text: 'Remove', onclick: () => removeCheck(p, c) }),
  ])));
}

// After "Place on the page": the next tap on a page puts the list there, then the check screen
// comes back where it was.
function startPlacing() {
  const p = current();
  const typed = ocrTypedFractions($('#check-add-text').value.trim()).slice(0, 200);
  if (!p || !typed || !viewer.pages.length) { $('#check-add-text').focus(); return; }
  const dialog = $('#check-dialog');
  viewer.placing = { projectId: p.id, typed, scroll: dialog.scrollTop + $('#check-dialog .dialog-body').scrollTop };
  dialog.close();
  pagesEl.classList.add('placing');
  toast(`Tap where “${typed}” is on the pattern (scroll first if you need to).`, { action: 'Cancel', run: () => stopPlacing(true), busy: true });
}

// back: reopen the check screen where it was
function stopPlacing(back = false) {
  const job = viewer.placing;
  viewer.placing = null;
  pagesEl.classList.remove('placing');
  $('#toast').classList.remove('show');
  if (back && job && viewer.projectId === job.projectId) backToCheck(job.scroll);
}

async function backToCheck(scroll) {
  await openScanCheck();
  const dialog = $('#check-dialog');
  if (!dialog.open) return;
  dialog.scrollTop = scroll;
  $('#check-dialog .dialog-body').scrollTop = scroll;
}

function placeAddedList(e) {
  const job = viewer.placing;
  const p = projectById(job.projectId);
  const wrap = e.target.closest('.page');
  const i = viewer.pages.findIndex((x) => x.wrap === wrap);
  if (!p || viewer.projectId !== p.id) { stopPlacing(); return; }
  if (i < 0) { toast('Tap on the page, where the list is.', { action: 'Cancel', run: () => stopPlacing(true), busy: true }); return; }
  const pg = viewer.pages[i];
  const r = wrap.getBoundingClientRect();
  const x = clamp((e.clientX - r.left) / r.width, 0, 0.98), y = clamp((e.clientY - r.top) / r.height, 0, 0.98);
  const round = (v) => Math.round(v * 10000) / 10000;
  p.pattern.checks = (p.pattern.checks || []).concat({ page: i + 1, x: round(x), y: round(Math.max(0, y - 0.006)), w: 0.02, h: 0.012, at: 0, read: '', fixed: job.typed, added: true });
  changed(p);
  stopPlacing();
  pg.marksKey = null;
  applySizeMarks(pg);
  $('#check-add-text').value = '';
  toast(p.size ? `Added on page ${i + 1}. Your number from it is shown there.` : `Added on page ${i + 1}. Pick your size to see your number from it.`);
  backToCheck(job.scroll);
}

// Your check of a place, if it still fits what was read there (see matchScanCheck() in ocr.js).
const checkFits = (c, it) => (c.look ? !c.basis || c.basis === scanBasis(viewer.scan) : matchScanCheck(it.auto, c, scanBasis(viewer.scan)) >= 0);
const checksAt = (p, it) => scanChecksOn(p, it.page).filter((c) => scanBoxChecked([c], it.box));
const checkOf = (p, it) => checksAt(p, it).find((c) => checkFits(c, it)) || null;
// A check of this place that no longer fits: the reading changed, so it's asked about again.
const staleCheckOf = (p, it) => (checkOf(p, it) ? null : checksAt(p, it)[0] || null);

function fillCheckRow(p, it) {
  const row = it.row;
  const check = checkOf(p, it);
  row.className = 'check-row' + (it.why.length ? ' unsure' : '') + (check ? ' done' : '');
  const canvas = row.querySelector('canvas') || el('canvas', { 'aria-hidden': 'true' });
  if (!it.pictured) {
    // the picture's shape, kept free before it's drawn, so rows don't jump
    const c = checkCrop(it.box);
    canvas.width = 600;
    canvas.height = Math.max(1, Math.round((600 * (c.y1 - c.y0) * (it.aspect || 1.3)) / (c.x1 - c.x0)));
  }
  const where = `Page ${it.page + 1}`;
  const stale = check ? null : staleCheckOf(p, it);
  const reasons = it.why.concat(stale ? ['checked before, but the reading has changed since: check again'] : []);
  const whyId = `check-why-${job_id(it)}`;
  const why = el('p', { class: 'check-why', id: whyId, text: reasons.length ? `${where}: ${reasons.join('; ')}` : `${where}: a size list` });
  if (check) {
    const said = check.later ? `Left for later: “${check.read}”. Its blue marks stay, so you can check it at the needles.`
      : check.ignore ? `Not part of the pattern: “${check.read}”.`
        : check.fixed !== null ? `Fixed: “${check.fixed}” (read as “${check.read}”)` : `Looks right: “${check.read}”`;
    row.replaceChildren(canvas, el('p', { class: 'check-done' }, [
      el('span', { text: `✓ ${where}. ${said}` }),
      el('button', { type: 'button', class: 'btn small', text: 'Undo', 'aria-label': `Undo: ${where}, ${check.read}`, onclick: () => { saveCheck(p, it, undefined); } }),
    ]));
    return;
  }
  const ok = el('button', { type: 'button', class: 'btn small', text: 'Looks right', 'aria-describedby': whyId });
  ok.addEventListener('click', () => saveCheck(p, it, null));
  // for what can't be settled now: a pencil mark on the page, or too faded to tell
  const more = el('div', { class: 'check-more' }, [
    el('button', { type: 'button', class: 'btn small', text: 'Can’t tell', title: 'Keep its blue marks, to check at the needles', onclick: () => saveCheck(p, it, null, { later: true }) }),
    el('button', { type: 'button', class: 'btn small', text: 'Not part of the pattern', title: 'A pencil mark, a stain, or a picture: hide its blue marks', onclick: () => saveCheck(p, it, null, { ignore: true }) }),
  ]);
  if (it.start < 0) {
    // its text wasn't found among what was read: it can only be looked at
    row.replaceChildren(canvas, why, el('p', { class: 'check-look', text: `Read as “${it.read}”. This place can only be looked at: compare it with the page, then tap Looks right.` }),
      el('div', { class: 'check-edit' }, [ok]), more);
    return;
  }
  const inputId = `check-text-${job_id(it)}`;
  const input = el('input', { type: 'text', class: 'check-text', id: inputId, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off',
    spellcheck: 'false', enterkeyhint: 'done', 'aria-describedby': whyId });
  input.value = it.read;
  const fix = el('button', { type: 'button', class: 'btn small primary', text: 'Save fix' });
  fix.hidden = true;
  input.addEventListener('input', () => {
    const changedText = input.value.trim() && input.value.trim() !== it.read;
    fix.hidden = !changedText;
    ok.hidden = !!changedText;
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (fix.hidden ? ok : fix).click(); } });
  // keep the field above the on-screen keyboard
  input.addEventListener('focus', () => setTimeout(() => { if (document.activeElement === input) input.scrollIntoView({ block: 'center' }); }, 350));
  fix.addEventListener('click', () => saveCheck(p, it, ocrTypedFractions(input.value.trim())));
  // "%" could be ½, ¼, or ¾: one button each (they're all one character, so places don't shift)
  const choiceRows = (it.choices || []).map((c) => {
    let cur = c.to;
    const buttons = c.choices.map((ch) => el('button', { type: 'button', class: 'btn small choice', text: ch, 'aria-pressed': String(ch === cur),
      'aria-label': `${it.read.slice(Math.max(0, c.at - 3), c.at)}${ch}` }));
    buttons.forEach((b, k) => b.addEventListener('click', () => {
      const ch = c.choices[k], v = input.value;
      if (v.slice(c.at, c.at + cur.length) !== cur) return; // you've typed over it
      input.value = v.slice(0, c.at) + ch + v.slice(c.at + cur.length);
      cur = ch;
      buttons.forEach((x, n) => x.setAttribute('aria-pressed', String(c.choices[n] === ch)));
      input.dispatchEvent(new Event('input'));
    }));
    const before = it.read.slice(Math.max(0, c.at - 4), c.at).replace(/^\S*\s/, '');
    return el('div', { class: 'check-choices' }, [el('span', { text: `“${before}${c.from}” could be:` }), ...buttons]);
  });
  const mine = it.mine ? el('p', { class: 'check-mine' }, [`Your size (${sizeLabel(p)}): `, el('strong', { text: it.mine.text })]) : null;
  row.replaceChildren(...[canvas, why, mine, ...choiceRows, el('label', { class: 'check-label', for: inputId, text: 'What the page says' }),
    el('div', { class: 'check-edit' }, [input, ok, fix]), more].filter(Boolean));
}

// A row's number in the open check screen, for ids.
const job_id = (it) => (checkJob && checkJob.items ? checkJob.items.indexOf(it) : 0);

// Once a place is checked: on to the next one not checked yet, or say they're all done.
function checkNext(p, it) {
  const items = (checkJob && checkJob.items) || [];
  const start = items.indexOf(it);
  const next = items.slice(start + 1).concat(items.slice(0, start)).find((x) => !checkOf(p, x));
  if (!next) return;
  const field = next.row.querySelector('input') || next.row.querySelector('button');
  next.row.scrollIntoView({ block: 'center' });
  if (field) field.focus({ preventScroll: true });
}

// The piece of the page shown for a box: a little above and below, and at least half the page wide
// (a third on a phone, so the text is bigger there).
function checkCrop(b) {
  const my = Math.max(0.006, b.h * 0.6);
  const w = Math.min(1, Math.max(b.w + 0.06, window.innerWidth < 600 ? 0.34 : 0.5));
  const x0 = clamp(b.x + b.w / 2 - w / 2, 0, 1 - w);
  return { x0, x1: x0 + w, y0: clamp(b.y - my, 0, 1), y1: clamp(b.y + b.h + my, 0, 1) };
}

// Saves your check of a place: fixed is what it should say, null if it was right, undefined to
// forget the check. The page's marks follow straight away.
function saveCheck(p, it, fixed, how = {}) {
  const pat = p.pattern;
  if (!pat) return;
  const old = checkOf(p, it);
  const here = checksAt(p, it); // with any that no longer fit
  pat.checks = (pat.checks || []).filter((c) => !here.includes(c));
  if (fixed !== undefined) {
    // A place fixed before keeps what was first read there, so the fix can be found again. Where
    // it is, is kept in the text without your fixes, with a little of what's around it.
    let base;
    if (old && old.fixed !== null) base = { read: old.read, at: old.at, ...(old.look ? { look: true } : { before: old.before, after: old.after }) };
    else if (it.at < 0) base = { read: it.read, at: 0, look: true };
    else {
      const n = CHECK_CONTEXT, a = it.at, b = a + it.read.length;
      base = { read: it.read, at: a, before: it.auto.slice(Math.max(0, a - n), a), after: it.auto.slice(b, b + n) };
    }
    if (base.before === undefined) { delete base.before; delete base.after; }
    const r = (v) => Math.round(v * 10000) / 10000;
    pat.checks.push({ page: it.page + 1, x: r(it.box.x), y: r(it.box.y), w: r(it.box.w), h: r(it.box.h), ...base,
      basis: scanBasis(viewer.scan), fixed: fixed && fixed !== base.read ? fixed : null,
      ...(how.later ? { later: true } : {}), ...(how.ignore ? { ignore: true } : {}) });
  }
  // Forgetting a fix: the row goes back to what was read.
  if (fixed === undefined && old && old.fixed !== null) { it.read = old.read; if (!old.look) it.at = old.at; }
  changed(p);
  const pg = viewer.pages[it.page];
  if (pg && viewer.projectId === p.id) { pg.text = null; pg.marksKey = null; applySizeMarks(pg); }
  if (!it.row) return; // checked from the number dialog
  fillCheckRow(p, it);
  updateCheckCount();
  if (fixed !== undefined) checkNext(p, it);
}

function updateCheckCount() {
  const p = current();
  const items = (checkJob && checkJob.items) || [];
  const seen = items.map((it) => checkOf(p, it)).filter(Boolean);
  const later = seen.filter((c) => c.later).length, done = seen.length - later;
  $('#check-count').textContent = items.length ? `${done} of ${items.length} checked` : '';
  const note = $('#check-all-done');
  note.hidden = !items.length || seen.length < items.length;
  note.textContent = later
    ? `✓ All looked at. ${later === 1 ? 'The one' : `The ${later}`} you couldn’t tell ${later === 1 ? 'keeps its' : 'keep their'} blue marks.`
    : '✓ All checked. Your numbers no longer have blue dots.';
}

// Pictures already drawn for the open pattern, so the screen opens straight away next time:
// a small canvas per place, by page and box. Cleared when the pattern closes.
const checkPictures = new Map();
const MAX_CHECK_PICTURES = 300;
const pictureKey = (it) => `${it.page}:${it.box.x.toFixed(4)},${it.box.y.toFixed(4)},${it.box.w.toFixed(4)},${it.box.h.toFixed(4)},${it.mine ? it.mine.text : ''},${window.innerWidth < 600}`;

function showCheckPicture(it, from) {
  const canvas = it.row && it.row.querySelector('canvas');
  if (!canvas) return;
  canvas.width = from.width;
  canvas.height = from.height;
  canvas.getContext('2d').drawImage(from, 0, 0);
  it.pictured = true;
}

// Draws each place's piece of page i, from one picture of the page.
async function drawCheckPictures(i, items, job) {
  const todo = [];
  for (const it of items) {
    const kept = checkPictures.get(pictureKey(it));
    if (kept) showCheckPicture(it, kept);
    else todo.push(it);
  }
  if (!todo.length) return;
  items = todo;
  try {
    const page = viewer.pages[i].page || (await viewer.doc.getPage(i + 1));
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(2.5, 1400 / base.width) });
    const full = document.createElement('canvas');
    full.width = Math.ceil(vp.width);
    full.height = Math.ceil(vp.height);
    await page.render({ canvasContext: full.getContext('2d'), viewport: vp }).promise;
    for (const it of items) {
      if (checkJob !== job) break;
      const canvas = it.row && it.row.querySelector('canvas');
      if (!canvas) continue;
      // at least half the page's width, so every piece is shown at about the same size
      const b = it.box, { x0, x1, y0, y1 } = checkCrop(b);
      const sw = (x1 - x0) * full.width, sh = (y1 - y0) * full.height;
      canvas.width = Math.max(1, Math.round(sw));
      canvas.height = Math.max(1, Math.round(sh));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(full, x0 * full.width, y0 * full.height, sw, sh, 0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = 'rgba(25, 103, 210, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect((b.x - x0) * full.width, (b.y - y0) * full.height, b.w * full.width, b.h * full.height);
      if (it.mine && it.mine.box) {
        const m = it.mine.box;
        ctx.strokeStyle = 'rgba(194, 24, 91, 0.95)';
        ctx.lineWidth = 3;
        ctx.strokeRect((m.x - x0) * full.width - 2, (m.y - y0) * full.height - 2, m.w * full.width + 4, m.h * full.height + 4);
      }
      it.pictured = true;
      if (checkPictures.size < MAX_CHECK_PICTURES) {
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext('2d').drawImage(canvas, 0, 0);
        checkPictures.set(pictureKey(it), copy);
      }
      if (it.row.classList.contains('focus')) it.row.scrollIntoView({ block: 'center' }); // its picture took room
    }
    full.width = full.height = 0; // let go of the big picture straight away (iPad memory)
  } catch (err) {
    console.warn('Could not draw page ' + (i + 1), err);
  }
}

/* ---------- Tapping one of your numbers: "15 more times" → a counter, "34 rounds" → a row goal ---------- */

let numberContext = null;

function openNumberDialog(mark) {
  const p = current();
  const pg = viewer.pages.find((x) => x.markLayer === mark.parentNode);
  const hit = pg && pg.sizeHits && pg.sizeHits[Number(mark.dataset.hit)];
  if (!p || !hit || !pg.text) return;
  const info = explainNumber(pg.text.str, hit, pg.sizeHits);
  numberContext = { info, page: Number(pg.wrap.dataset.index) + 1 };
  $('#number-value').textContent = hit.text;
  const [pre, rest] = info.quote.split('«');
  const [num, post] = (rest || '').split('»');
  $('#number-quote').replaceChildren(pre || '', el('mark', { text: num || hit.text }), post || '');
  const actions = info.suggestions.map((s) => {
    switch (s.type) {
      case 'repeat':
        return {
          text: s.max ? `Add counter: ${s.max} ${s.unit}s per repeat, ${s.times} repeats` : `Add counter: ${s.times} repeats`,
          note: s.more ? `“${s.times - 1} more times” means ${s.times} in all, counting the time you just worked.` : '',
          run: () => fillCounterDialog({ name: s.name, max: s.max, times: s.times }),
        };
      case 'every':
        return {
          text: `Add counter: ${s.name.toLowerCase()}${s.times ? `, ${s.times} times` : ''}`,
          note: `Reminds you on round ${s.max} of every ${s.max}. Change it if your pattern says to work the first one straight away.`,
          run: () => fillCounterDialog({ name: s.name, max: s.max, times: s.times, alertRounds: [s.max], alertText: s.name.split(' every')[0] + ' round' }),
        };
      case 'rows':
        return { text: `Use ${s.rows} as the row goal for ${activeSectionOf(p).name}`, run: () => fillSectionGoal({ target: s.rows }) };
      case 'length':
        return { text: `Work out rows for ${s.text} ${s.unit}`, run: () => fillSectionGoal({ length: s.text, unit: s.unit }) };
      case 'stitches':
        return { text: `Note the stitch count (${s.sts} sts)`, run: () => addPatternNote() };
      default:
        return null;
    }
  }).filter(Boolean);
  if (!info.suggestions.some((s) => s.type === 'rows')) actions.push({ text: `Use ${hit.text} as the row goal`, run: () => fillSectionGoal({ target: Math.round(info.value) || '' }), secondary: true });
  if (!info.suggestions.some((s) => s.type === 'stitches')) actions.push({ text: 'Copy to notes', run: () => addPatternNote(), secondary: true });
  $('#number-actions').replaceChildren(...actions.flatMap((a) => [
    el('button', { type: 'button', class: 'btn wide' + (a.secondary ? '' : ' primary'), text: a.text, onclick: () => { $('#number-dialog').close(); a.run(); } }),
    ...(a.note ? [el('p', { class: 'hint', text: a.note })] : []),
  ]));
  fillNumberScanCheck(p, pg, hit, mark);
  $('#number-dialog').showModal();
}

// A number read from a scan and not checked yet: its piece of the page, to check it right here.
function fillNumberScanCheck(p, pg, hit, mark) {
  const box = $('#number-scan');
  box.replaceChildren();
  box.hidden = !mark.classList.contains('unverified') || !pg.page;
  if (box.hidden) return;
  const text = pg.text, str = text.str;
  const [a, b] = hit.list ? [hit.list.start, otherEnd(hit.list, str)] : [hit.start, hit.end];
  const vp = pg.page.getViewport({ scale: 1 });
  const place = unionBox(rangeRects(a, b, text, vp, 0.1).map(pctBox));
  if (!place) { box.hidden = true; return; }
  const it = { page: pg.index, start: a, end: b, read: str.slice(a, b), at: toAutoPos(text, a), auto: text.auto || str, box: place, why: [],
    aspect: vp.height / vp.width, mine: { text: hit.text, box: unionBox(rangeRects(hit.start, hit.end, text, vp, 0.05).map(pctBox)) } };
  it.row = null;
  const holder = el('div', { class: 'number-scan-picture' }, [el('canvas', { 'aria-hidden': 'true' })]);
  const c = checkCrop(place);
  holder.firstChild.width = 600;
  holder.firstChild.height = Math.max(1, Math.round((600 * (c.y1 - c.y0) * it.aspect) / (c.x1 - c.x0)));
  box.append(
    el('p', { text: `Read from a scan. Does ${hit.text} match the page?` }),
    holder,
    el('div', { class: 'number-scan-actions' }, [
      el('button', { type: 'button', class: 'btn small primary', text: 'Looks right', onclick: () => {
        saveCheck(p, it, null);
        $('#number-dialog').close();
        toast(`Checked: ${hit.text}.`);
      } }),
      el('button', { type: 'button', class: 'btn small', text: 'Fix it…', onclick: () => {
        $('#number-dialog').close();
        openScanCheck({ page: pg.index, box: place });
      } }),
    ]),
  );
  drawCheckPictures(pg.index, [{ ...it, row: holder }], checkJob);
}

function fillCounterDialog({ name, max, times, alertRounds, alertText }) {
  openCounterDialog(null);
  const f = $('#counter-form').elements;
  f.name.value = name || '';
  f.max.value = max || '';
  f.times.value = times || '';
  f.alertRounds.value = alertRounds ? alertRounds.join(', ') : '';
  f.alertText.value = alertText || '';
  f.follow.checked = true;
}

function fillSectionGoal({ target, length, unit }) {
  const p = current();
  openSectionDialog(p.activeSection);
  const f = $('#section-form').elements;
  if (target) f.target.value = target;
  if (length) {
    $('#gauge-box').open = true;
    // The gauge and the length must use the same unit; convert the length if they differ.
    const g = p.gauge || (p.pattern && p.pattern.gauge);
    if (g && g.unit !== unit && sizeValue(length) !== null) {
      const v = sizeValue(length) * (unit === 'cm' ? 1 / 2.54 : 2.54);
      length = String(Math.round(v * 10) / 10);
      unit = g.unit;
    }
    f.workLength.value = length;
    f.unit.value = unit || 'in';
    updateGauge();
  }
}

function addPatternNote() {
  const p = current();
  if (!p || !numberContext) return;
  const line = `p.${numberContext.page}: ${numberContext.info.quote.replace(/[«»]/g, '')}`;
  p.notes = p.notes ? `${p.notes.replace(/\s+$/, '')}\n${line}` : line;
  $('#notes').value = p.notes;
  changed(p);
  toast('Added to the project notes.');
}
