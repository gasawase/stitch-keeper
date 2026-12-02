// The PDF viewer: attaching, the highlight bar, long press, pinch zoom, undo, counter chips,
// storage and the offline cache.

await newProject('Viewer test');
await addCounter({ name: 'Raglan repeat', max: '4', follow: true });
await addCounter({ name: 'Sleeves done', max: '', follow: false });
await plusRow(1);

await attach(await fixture('sweater.pdf'));
ok(!!window.pdfjsLib, 'pdf.js loads when a pattern is attached');
ok(!q('#pattern-view').hidden, 'the viewer opens');
eq(qa('.page').length, 3, 'all 3 pages are laid out');
ok(q('.page canvas').width > 0, 'page 1 is drawn');
eq(text('#pattern-title'), 'Viewer test', 'title is the project name');
ok(q('.bar') && q('.bar').parentNode.dataset.index === '0', 'highlight bar starts on page 1');
eq(current().pattern.pages, 3, 'page count saved');

// Counter chips: follow counters are display-only, manual ones can be tapped
const chips = qa('#pattern-counters .chip').map((c) => c.textContent);
eq(chips.length, 2, 'both counters shown as chips');
ok(/^Raglan repeat 1\/4/.test(chips[0]), 'chip shows the counter value: ' + chips[0]);
q('#pattern-counters button.chip').click(); await wait(30);
eq(current().counters[1].value, 1, 'tapping a manual chip counts it');

// +1 moves the bar one row; undo moves it back
const y0 = current().bar.y;
await plusRow(1, '#pattern-plus');
ok(Math.abs(current().bar.y - (y0 + current().bar.h)) < 1e-9 && text('#pattern-row') === '2', 'bar moves one row down with +1');
q('#pattern-undo').click(); await wait(50);
ok(Math.abs(current().bar.y - y0) < 1e-9, 'undo moves the bar back');

// The bar flows onto the next page
for (let i = 0; i < 80 && current().bar.page === 0; i++) await plusRow(1, '#pattern-plus');
eq(current().bar.page, 1, 'bar flows onto page 2');
await wait(300);
ok(q('.bar').parentNode.dataset.index === '1', 'bar element moved to page 2');
// Charts: the bar moves up instead
current().barDir = 'up'; current().bar.y = 0.5; const yUp = current().bar.y;
await plusRow(1, '#pattern-plus');
ok(current().bar.y < yUp, 'in chart mode the bar moves up');
current().barDir = 'down';

// Long press moves the bar; a short tap doesn't
viewer.pages[0].wrap.scrollIntoView(); await wait(200);
const page = qa('.page')[0], r = page.getBoundingClientRect();
const before = JSON.stringify(current().bar);
const yTarget = r.top + Math.min(r.height * 0.3, 400);
page.dispatchEvent(pointer('pointerdown', r.left + 50, yTarget)); await wait(200); page.dispatchEvent(pointer('pointerup', r.left + 50, yTarget)); await wait(50);
eq(JSON.stringify(current().bar), before, 'a short tap does not move the bar');
page.dispatchEvent(pointer('pointerdown', r.left + 50, yTarget)); await wait(650); page.dispatchEvent(pointer('pointerup', r.left + 50, yTarget)); await wait(50);
const b = current().bar;
ok(b.page === 0 && Math.abs((b.y + b.h / 2) - (yTarget - r.top) / r.height) < 0.02, 'press and hold moves the bar there');
q('#pattern-undo').click(); await wait(50);
eq(JSON.stringify(current().bar), before, 'undo puts the bar back');

// Dragging the bar is undoable
q('.bar').scrollIntoView({ block: 'center' }); await wait(200);
const bar = q('.bar'), br = bar.getBoundingClientRect(), y1 = current().bar.y;
bar.dispatchEvent(pointer('pointerdown', br.left + 20, br.top + 3));
bar.dispatchEvent(pointer('pointermove', br.left + 20, br.top + 60));
bar.dispatchEvent(pointer('pointerup', br.left + 20, br.top + 60)); await wait(50);
ok(current().bar.y > y1, 'bar dragged down');
q('#pattern-undo').click(); await wait(50);
ok(Math.abs(current().bar.y - y1) < 1e-9, 'undo after a drag');

// The bar can be dragged off the first page (often the cover) onto the next one
{
  current().bar.page = 0; current().bar.y = 0.5; placeBar(false);
  const saved = JSON.stringify(current().bar);
  q('.bar').scrollIntoView({ block: 'start' }); await wait(200);
  const r0 = q('.bar').getBoundingClientRect();
  const p2 = qa('.page')[1].getBoundingClientRect();
  const x = r0.left + 20, target = Math.min(p2.top + 30, innerHeight - 100);
  ok(target > qa('.page')[0].getBoundingClientRect().bottom, 'page 2 is on screen to drag onto');
  q('.bar').dispatchEvent(pointer('pointerdown', x, r0.top + 3));
  q('.bar').dispatchEvent(pointer('pointermove', x, (r0.top + target) / 2));
  q('.bar').dispatchEvent(pointer('pointermove', x, target));
  eq(q('.bar').parentNode.dataset.index, '1', 'while dragging, the bar moves onto page 2');
  window.dispatchEvent(pointer('pointerup', x, target)); await wait(50);
  eq(current().bar.page, 1, 'dropped on page 2');
  const pr = qa('.page')[1].getBoundingClientRect();
  ok(Math.abs(current().bar.y - (target - 3 - pr.top) / pr.height) < 0.01, 'at the spot where the finger let go');
  q('#pattern-undo').click(); await wait(50);
  eq(JSON.stringify(current().bar), saved, 'undo puts it back on page 1');
  ok(!barDrag, 'the drag is over');
}

// Holding the bar near the bottom of the screen scrolls the pages
{
  q('.bar').scrollIntoView({ block: 'center' }); await wait(200);
  const r0 = q('.bar').getBoundingClientRect(), box = q('#pages').getBoundingClientRect();
  const top0 = q('#pages').scrollTop;
  q('.bar').dispatchEvent(pointer('pointerdown', r0.left + 20, r0.top + 3));
  q('.bar').dispatchEvent(pointer('pointermove', r0.left + 20, box.bottom - 5));
  await wait(400);
  ok(q('#pages').scrollTop > top0, 'the pages scroll while the bar is held at the bottom edge');
  window.dispatchEvent(pointer('pointerup', r0.left + 20, box.bottom - 5)); await wait(50);
  const s = q('#pages').scrollTop; await wait(200);
  eq(q('#pages').scrollTop, s, 'scrolling stops when the finger lifts');
  q('#pattern-undo').click(); await wait(50);
}

// Zoom: buttons and pinch
q('#zoom-in').click(); await wait(500);
eq(current().zoom, 1.25, 'zoom in button');
q('#zoom-out').click(); await wait(500);
eq(current().zoom, 1, 'zoom out button');
{
  // Pinch on page 2, so the gaps between pages are part of it too
  qa('.page')[1].scrollIntoView({ block: 'start' }); await wait(300);
  const page2 = qa('.page')[1], my = 300;
  const spot = pagePoint(150, my); // the spot between the fingers
  eq(spot.wrap, page2, 'the fingers are on page 2');
  page2.dispatchEvent(pointer('pointerdown', 100, my, 1)); page2.dispatchEvent(pointer('pointerdown', 200, my, 2));
  page2.dispatchEvent(pointer('pointermove', 75, my, 1)); page2.dispatchEvent(pointer('pointermove', 225, my, 2)); await wait(30);
  page2.dispatchEvent(pointer('pointermove', 50, my, 1)); page2.dispatchEvent(pointer('pointermove', 250, my, 2)); await wait(30);
  ok(/scale\(2\)/.test(page2.style.transform) && !q('#pages').style.transform, 'pinching shows a preview of the pages');
  {
    const r = page2.getBoundingClientRect();
    const x = r.left + spot.fx * r.width, y = r.top + spot.fy * r.height;
    ok(Math.abs(x - 150) < 2 && Math.abs(y - my) < 2, `while pinching, the spot stays between the fingers (at ${Math.round(x)}, ${Math.round(y)})`);
  }
  page2.dispatchEvent(pointer('pointerup', 50, my, 1)); page2.dispatchEvent(pointer('pointerup', 250, my, 2)); await wait(500);
  ok(Math.abs(current().zoom - 2) < 0.01 && !page2.style.transform, 'pinch zoomed to 200%');
  const r = page2.getBoundingClientRect();
  const x = r.left + spot.fx * r.width, y = r.top + spot.fy * r.height;
  ok(Math.abs(x - 150) < 3 && Math.abs(y - my) < 3, `after zooming, the same spot is still under the fingers (at ${Math.round(x)}, ${Math.round(y)})`);
}

// Settings: keep screen on is shared with the project screen
q('#wake-toggle-viewer').click();
ok(q('#wake-toggle').checked === true, '"Keep screen on" matches on both screens');
q('#wake-toggle-viewer').click();

// Stored on the device
const stored = await getPatternFile(current().id);
ok(stored && stored.data.byteLength > 1000, 'PDF stored in IndexedDB');

// Back to the project, reopen, then the list frees the PDF
q('#pattern-back').click(); await wait(300);
ok(!q('#project-view').hidden && q('#pattern-section .btn.primary'), 'back on the project screen with "Open pattern"');
q('#pattern-section .btn.primary').click(); await wait(600);
ok(!q('#pattern-view').hidden, 'pattern reopens');
q('#pattern-back').click(); await wait(200);
q('#back-btn').click(); await wait(300);
ok(viewer.doc === null && viewer.pages.length === 0, 'PDF memory freed on the project list');

// Removing the pattern
q('.project-card').click(); await wait(100);
window.confirm = () => true;
await removePattern(current().id); await wait(100);
ok(current().pattern === null && !(await getPatternFile(current().id)), 'pattern removed from the project and the device');

// Offline cache
const reg = await navigator.serviceWorker.getRegistration();
ok(!!reg, 'service worker registered');
await waitFor(async () => (await caches.keys()).length, 5000); await wait(1500);
const keys = await caches.keys();
ok(keys.some((k) => k.startsWith('stitch-keeper-v')) && !!(await caches.match('lib/pdfjs/pdf.worker.min.js')) && !!(await caches.match('sizes.js')),
  'offline cache has the app, sizes.js and pdf.js');
