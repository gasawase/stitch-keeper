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
    const doc = await pdfjs.getDocument({ data: new Uint8Array(file.data), isEvalSupported: false }).promise;
    if (viewer.token !== token) { doc.destroy(); return; }
    viewer.doc = doc;
    await buildPages(token);
    if (viewer.token !== token) return;
    placeBar(true);
    if (p.pattern && p.pattern.analyzed !== ANALYSIS_VERSION) { // attached by an older version
      const before = { count: sizeCountOf(p), label: sizeLabel(p) };
      const info = await analyzePattern(doc);
      // Couldn't read it all (for example, the pattern was closed halfway): keep what was saved,
      // and try again next time it's opened.
      if (!info) return;
      Object.assign(p.pattern, info);
      // Your size is kept by its place in the lists, so check it still fits what was read now.
      let note = null;
      if (p.size && p.size.count !== sizeCountOf(p)) {
        p.size = null;
        note = sizeCountOf(p)
          ? `This pattern was read again and has ${sizeCountOf(p)} sizes, so choose your size again.`
          : 'This pattern was read again, so choose your size again.';
      } else if (p.size && sizeLabel(p) !== before.label) {
        note = `This pattern's size names were updated: you're on ${sizeLabel(p)}. Check that's your size.`;
      }
      save();
      if (viewer.token !== token) return;
      renderPatternSection(p);
      refreshSizeMarks();
      if (note) toast(note);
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
  // Drawing the page loads its fonts. The first time, place the size marks again, measured in them.
  if (!pg.marksInOwnFonts) {
    pg.marksInOwnFonts = true;
    pg.marksKey = null;
    applySizeMarks(pg);
  }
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
  if (barDrag) return; // a second finger while dragging
  barDrag = {
    mode: e.target.closest('.bar-handle') ? 'resize' : 'move',
    pointerId: e.pointerId,
    startY: e.clientY,
    clientY: e.clientY,
    grab: e.clientY - barEl.getBoundingClientRect().top, // where on the bar the finger is
    y: p.bar.y,
    h: p.bar.h,
    height: barEl.parentNode.clientHeight,
    moved: false,
    scrolling: 0,
  };
  capturePointer();
  barEl.classList.add('dragging');
  // Listened for on the window, not the bar: the bar moves to another page while it's dragged,
  // and moving it in the page lets go of the pointer capture.
  window.addEventListener('pointermove', moveBarDrag);
  window.addEventListener('pointerup', endBarDrag);
  window.addEventListener('pointercancel', endBarDrag);
}

function capturePointer() {
  try { barEl.setPointerCapture(barDrag.pointerId); } catch (err) { /* the finger already lifted */ }
}

function moveBarDrag(e) {
  const p = current();
  if (!barDrag || !p || e.pointerId !== barDrag.pointerId) return;
  barDrag.clientY = e.clientY;
  if (!barDrag.moved) {
    if (Math.abs(e.clientY - barDrag.startY) < 3) return;
    barDrag.moved = true;
    remember(p); // so Undo can put the bar back
  }
  if (barDrag.mode === 'move') {
    dragBarTo(e.clientY);
    autoScroll();
  } else {
    const dy = (e.clientY - barDrag.startY) / barDrag.height;
    p.bar.h = clamp(barDrag.h + dy, MIN_BAR, 1 - p.bar.y);
    placeBar(false);
  }
}

// Puts the bar where the finger is, on whichever page is under it (so it can go past the cover page).
function dragBarTo(clientY) {
  const p = current();
  const top = clientY - barDrag.grab; // where the bar's top edge goes, on screen
  // The page under the middle of the bar, or the nearest one when it's in the gap between pages.
  let best = null;
  for (const pg of viewer.pages) {
    const r = pg.wrap.getBoundingClientRect();
    const middle = top + p.bar.h * r.height / 2;
    const off = middle < r.top ? r.top - middle : middle > r.bottom ? middle - r.bottom : 0;
    if (!best || off < best.off) best = { off, r, index: Number(pg.wrap.dataset.index) };
  }
  if (!best) return;
  const before = barEl.parentNode;
  p.bar.page = best.index;
  p.bar.y = clamp((top - best.r.top) / best.r.height, 0, 1 - p.bar.h);
  placeBar(false);
  if (barEl.parentNode !== before) capturePointer();
}

// While the bar is held near the top or bottom of the screen, scroll the pages so it can go further.
const EDGE = 56;
function autoScroll() {
  if (!barDrag || barDrag.scrolling) return;
  const step = () => {
    if (!barDrag) return;
    const box = pagesEl.getBoundingClientRect();
    const y = barDrag.clientY;
    const speed = y > box.bottom - EDGE ? (y - (box.bottom - EDGE)) / 3 : y < box.top + EDGE ? -((box.top + EDGE) - y) / 3 : 0;
    const before = pagesEl.scrollTop;
    if (speed) pagesEl.scrollTop += clamp(speed, -20, 20);
    if (!speed || pagesEl.scrollTop === before) { barDrag.scrolling = 0; return; }
    dragBarTo(barDrag.clientY);
    barDrag.scrolling = requestAnimationFrame(step);
  };
  barDrag.scrolling = requestAnimationFrame(step);
}

function endBarDrag(e) {
  if (!barDrag || (e && e.pointerId !== barDrag.pointerId)) return;
  const moved = barDrag.moved;
  cancelAnimationFrame(barDrag.scrolling);
  barDrag = null;
  window.removeEventListener('pointermove', moveBarDrag);
  window.removeEventListener('pointerup', endBarDrag);
  window.removeEventListener('pointercancel', endBarDrag);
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
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    pinch = {
      start: distance(a, b), ratio: 1,
      mid0: mid, mid,
      scroll0: { left: pagesEl.scrollLeft, top: pagesEl.scrollTop },
      // Each page is scaled around the same spot on screen (the point between the fingers when
      // they went down), so together they zoom like one picture and the spot stays put.
      origins: viewer.pages.map((pg) => {
        const r = pg.wrap.getBoundingClientRect();
        return `${mid.x - r.left}px ${mid.y - r.top}px`;
      }),
    };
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
    pinch.mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // Quick preview, redrawn sharply when the fingers lift. The pages follow the fingers if they
    // slide, and make up for any scrolling, so the spot between them stays under them.
    const tx = pinch.mid.x - pinch.mid0.x + (pagesEl.scrollLeft - pinch.scroll0.left);
    const ty = pinch.mid.y - pinch.mid0.y + (pagesEl.scrollTop - pinch.scroll0.top);
    viewer.pages.forEach((pg, i) => {
      pg.wrap.style.transformOrigin = pinch.origins[i];
      pg.wrap.style.transform = `translate(${tx}px, ${ty}px) scale(${pinch.ratio})`;
    });
  }
}

function pagesPointerUp(e) {
  touches.delete(e.pointerId);
  cancelLongPress();
  if (pinch && touches.size < 2) {
    const { ratio, mid0, mid, scroll0 } = pinch;
    pinch = null;
    for (const pg of viewer.pages) { pg.wrap.style.transform = ''; pg.wrap.style.transformOrigin = ''; }
    if (Math.abs(ratio - 1) > 0.05) {
      // the spot that was under the fingers at the start (moved if the pages scrolled since)
      const at = pagePoint(mid0.x - (pagesEl.scrollLeft - scroll0.left), mid0.y - (pagesEl.scrollTop - scroll0.top));
      zoomPattern(ratio, at, mid);
    }
  }
}

// Which page is at this spot on screen (or the nearest one), and where on it, as fractions of its size.
function pagePoint(x, y) {
  let best = null;
  for (const pg of viewer.pages) {
    const r = pg.wrap.getBoundingClientRect();
    const off = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (!best || off < best.off) {
      best = { off, wrap: pg.wrap, fx: (x - r.left) / r.width, fy: clamp((y - r.top) / r.height, 0, 1) };
    }
  }
  return best;
}

// Two fingers on the pages zoom them; don't let the browser scroll the pages with them at the same time.
function stopTwoFingerScroll(e) {
  if (e.touches.length > 1 && pinch) e.preventDefault();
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

// After a pinch: `focus` is the spot on a page that was between the fingers (from pagePoint), and
// `to` is where the fingers ended up on screen. That spot is kept under them, instead of jumping to the bar.
function zoomPattern(factor, focus, to) {
  const p = current();
  if (!p) return;
  p.zoom = clamp((p.zoom || 1) * factor, 0.5, 4);
  save();
  layoutPages();
  if (focus && focus.wrap.isConnected) {
    const r = focus.wrap.getBoundingClientRect();
    pagesEl.scrollLeft += r.left + focus.fx * r.width - to.x;
    pagesEl.scrollTop += r.top + focus.fy * r.height - to.y;
    placeBar(false);
  } else {
    placeBar(true);
  }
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
    const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
    const pageCount = doc.numPages;
    const info = await analyzePattern(doc);
    doc.destroy();
    await putPatternFile(p.id, { name: file.name, data });

    if (viewer.projectId === p.id) closePatternDoc();
    remember(p);
    p.pattern = { name: file.name.replace(/\.pdf$/i, ''), pages: pageCount, ...info };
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

/* ---------- Setup (called by app.js once everything has loaded) ---------- */

function initPatternViewer() {
  pagesEl = $('#pages');
  barEl = el('div', { class: 'bar' }, [
    el('div', { class: 'bar-handle', title: 'Drag to fit one row' }, [el('span', { class: 'grip' })]),
  ]);
  barEl.addEventListener('pointerdown', startBarDrag); // the move and up listeners are added while dragging

  pagesEl.addEventListener('pointerdown', pagesPointerDown);
  pagesEl.addEventListener('pointermove', pagesPointerMove);
  pagesEl.addEventListener('pointerup', pagesPointerUp);
  pagesEl.addEventListener('pointercancel', pagesPointerUp);
  pagesEl.addEventListener('touchmove', stopTwoFingerScroll, { passive: false });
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
  pagesEl.addEventListener('click', (e) => {
    const mark = e.target.closest('.size-mark.mine');
    if (mark && Date.now() - (viewer.lastLongPress || 0) > 800) openNumberDialog(mark);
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

/* ---------- Your size: highlight it in every size list (see sizes.js) ---------- */

// Bump when analyzePattern learns something new, so patterns attached earlier get re-read.
const ANALYSIS_VERSION = 3;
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

// Reads the whole pattern once: its sizes, gauge, and whether it has text at all
// (a scanned pattern is just pictures, so nothing in it can be found or highlighted).
async function analyzePattern(doc) {
  const pages = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) pages.push((await pageText({ page: await doc.getPage(i) })).str);
  } catch (err) {
    // Don't save a half-read pattern as "no text" (it would never be read again): null means
    // "not read yet", so it's read again the next time it's opened.
    console.warn('Could not read the pattern text', err);
    return null;
  }
  const all = pages.join(' ');
  const readable = hasPatternText(pages);
  const info = readable ? detectSizeInfo(pages) : null;
  return {
    analyzed: ANALYSIS_VERSION,
    noText: !readable,
    sizes: info ? info.labels : null,
    sizeCount: info ? info.count : null,
    gauge: parseGauge(all),
  };
}

// Boxes (as % of the page) covering characters a..b of the page text.
// pad: how far past the text the box reaches, in font sizes; a number, or [left, right].
// The PDF's own fonts, once pdf.js has loaded them to draw a page (by the names the page text uses).
const pdfFonts = new Set();
function refreshPdfFonts() {
  if (!document.fonts) return;
  for (const f of document.fonts) if (f.status === 'loaded') pdfFonts.add(f.family.replace(/^["']|["']$/g, ''));
}

// Measure text in the pattern's own font when it's loaded, so boxes land on the right letters.
// A stand-in font has different letter widths, and on a long line (as on Android, which has no
// Helvetica or Arial) the boxes drift onto the letters next to them, like the K in "K21 (21) 23".
function measureFontFor(item) {
  const own = item.fontName && pdfFonts.has(item.fontName) ? `"${item.fontName}", ` : '';
  return `${own}Helvetica, Arial, sans-serif`;
}

// How far into a text item character k starts, in PDF units.
// The item's true width is known; measuring gives each letter's share of it. Justified text is wider
// than its letters because the PDF stretches the spaces, so when the letters are measured in the
// pattern's own font (exact widths), the extra goes into the spaces. Spreading it over every letter
// instead put the boxes a little to the left by mid-line, onto the K of "K21 (21) 23".
// With a stand-in font the letter widths aren't exact, so the difference is spread over everything.
function textX(it, size, k) {
  measureCtx.font = `${size}px ${measureFontFor(it)}`;
  const natural = measureCtx.measureText(it.str).width || 1;
  const before = measureCtx.measureText(it.str.slice(0, k)).width;
  const spaces = it.str.split(' ').length - 1;
  const extra = it.width - natural;
  if (pdfFonts.has(it.fontName) && spaces && extra > 0 && extra / natural < 0.25) {
    return before + extra * (it.str.slice(0, k).split(' ').length - 1) / spaces;
  }
  return before * (it.width / natural);
}

function rangeRects(a, b, text, vp, pad = 0.15) {
  const [padL, padR] = Array.isArray(pad) ? pad : [pad, pad];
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
    const [x0, x1] = [start, end].map((k) => e + textX(it, size, k));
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
};

// The size names of a "Sizes … only" section still running at the end of page i (or null).
async function sectionCarriedFrom(i, size) {
  const prev = viewer.pages && viewer.pages[i];
  if (!prev || !viewer.doc) return null;
  try {
    if (!prev.text) await pageText({ page: prev.page || (await viewer.doc.getPage(i + 1)), get text() { return prev.text; }, set text(t) { prev.text = t; } });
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
  const key = on ? `${p.size.count}:${p.size.index}:${p.size.highlight !== false}:${others}` : '';
  if (pg.marksKey === key || !pg.page) return;
  pg.marksKey = key;
  refreshPdfFonts();
  if (!pg.markLayer) {
    pg.markLayer = el('div', { class: 'mark-layer', 'aria-hidden': 'true' });
    pg.wrap.append(pg.markLayer);
  }
  if (!key) { pg.markLayer.replaceChildren(); pg.sizeHits = []; return; }
  let text;
  try { text = await pageText(pg); } catch (err) { return; }
  // The size as it was when this started (it can be cleared while the page text is read).
  const [count, index] = key.split(':').map(Number);
  const highlight = key.split(':')[2] === 'true';
  const labels = p.pattern && p.pattern.sizes;
  const size = { count, index, labels };
  // A "Sizes … only" section that started on the previous page carries on onto this one.
  const carry = await sectionCarriedFrom(pg.index - 1, size);
  if (pg.marksKey !== key) return;
  const vp = pg.page.getViewport({ scale: 1 });
  const hits = findSizeHits(text.str, { ...size, carry });
  pg.sizeHits = hits;
  const marks = [];
  const box = (cls, r) => {
    const mark = el('div', { class: cls });
    Object.assign(mark.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' });
    return mark;
  };
  // Fade or hide the rest of each list, so only your number stands out.
  if (others !== 'show') {
    for (const hit of hits) {
      if (!hit.list || (hit.kind !== 'mine' && !(hit.kind === 'skip' && hit.text))) continue;
      // A little extra on the outer edges, none on the side next to your number, and none next to a
      // letter stuck to the list (the K of "K21 (21) 23"), so the letter isn't faded too.
      const end = otherEnd(hit.list, text.str);
      const outer = (ch) => (ch && /[A-Za-z]/.test(ch) ? 0 : 0.12);
      for (const [a, b, pad] of [[hit.list.start, hit.start, [outer(text.str[hit.list.start - 1]), 0]], [hit.end, end, [0, outer(text.str[end])]]]) {
        for (const r of rangeRects(a, b, text, vp, pad)) marks.push(box(`size-other ${others}`, r));
      }
    }
  }
  hits.forEach((hit, i) => {
    if (!highlight) return;
    for (const r of rangeRects(hit.start, hit.end, text, vp)) {
      const mark = el('div', { class: `size-mark ${hit.kind}`, title: MARK_TITLES[hit.kind], 'data-hit': String(i) });
      Object.assign(mark.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' });
      marks.push(mark);
    }
  });
  pg.markLayer.replaceChildren(...marks);
  pg.sizeMatches = hits.filter((h) => h.kind === 'mine').length;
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
  $('#size-detected').textContent = pat.noText
    ? "This PDF has no pattern text to read (it's a scanned picture, or a web page that saved blank), so your numbers can't be highlighted. You can still note which size you're making."
    : labels
      ? `This pattern comes in ${labels.length} sizes. Pick yours: its numbers will be highlighted, and you can tap one to set up a counter or row goal.`
      : count
        ? `This pattern's lists have ${count} sizes, but their names weren't found. Which position is yours?`
        : "Couldn't find the sizes in this pattern. Tell me how many sizes it lists and which one is yours.";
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
    if (!(count >= 2 && count <= MAX_SIZES && index >= 0 && index < count)) { toast('Check the two numbers.'); return; }
  }
  p.size = { count, index, highlight: form.elements.highlight.checked, others: form.elements.others.value || 'show' };
  $('#size-dialog').close();
  changed(p);
  refreshSizeMarks();
  toast(p.size.highlight ? `Highlighting size ${sizeLabel(p)} in the pattern.` : `Size ${sizeLabel(p)} saved.`);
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
  $('#number-dialog').showModal();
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
