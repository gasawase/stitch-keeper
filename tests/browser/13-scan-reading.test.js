// Reading a scanned pattern in the app: the notice, its button, progress, Stop, and what's saved.
// The real reader takes too long for this, so a stand-in "reads" the pages (12-ocr-engine tests the real one).

let release = null; // finishes a slow page
const terminated = [];

// One line of words, like Tesseract.js gives, in the picture's pixels.
function tesseractLine(texts, confs, y) {
  let x = 100;
  return { words: texts.map((text, i) => { const w = { text, confidence: confs[i] ?? 95, bbox: { x0: x, y0: y, x1: x + 60, y1: y + 30 } }; x += 80; return w; }) };
}

let recognized = 0; // pages the stand-in has read
function useFakeReader({ slow = false, slowFrom = 0 } = {}) {
  startOcrWorker = async (onProgress) => {
    onProgress({ status: 'loading tesseract core', progress: 1 });
    const worker = {
      async recognize(canvas) {
        ok(canvas.width > 1000, `the page is drawn big enough to read (${canvas.width} px wide)`);
        onProgress({ status: 'recognizing text', progress: 0.5 });
        recognized++;
        if (slow || (slowFrom && recognized >= slowFrom)) await new Promise((resolve, reject) => { release = resolve; worker.fail = reject; });
        const filler = Array.from({ length: 20 }, (_, i) => `knit${i}`);
        return { data: { blocks: [{ paragraphs: [
          { lines: [tesseractLine(['Cast', 'on', '12', '(14)', '15', '{16)', '17', 'sts'], [96, 96, 96, 96, 60, 70, 96, 96], 200)] },
          { lines: [tesseractLine(filler, [], 400)] },
          { lines: [tesseractLine('Work 40 (42) 44 (46) 48 rows'.split(' '), [], 600)] },
          { lines: [tesseractLine('Knit 88 (88) 92 (96) 104 sts'.split(' '), [], 700)] },
          { lines: [tesseractLine('Purl 4 (5) 6 (7) 8 sts'.split(' '), [], 800)] },
        ] }] } };
      },
      terminate() {
        terminated.push(worker);
        if (worker.fail) worker.fail(new Error('terminated'));
        return Promise.resolve();
      },
    };
    return worker;
  };
}

await newProject('Scanned socks');
await attach(await fixture('scanned.pdf'));
const id = current().id;
ok(!q('#scan-notice').hidden && /scanned pattern/.test(text('#scan-notice')), 'a scanned pattern shows a notice');
const readButton = () => [...qa('#scan-notice button')].find((b) => b.textContent === 'Read this scan');
ok(readButton() && !readButton().disabled, 'with a Read this scan button');

openSizeDialog();
ok(/scanned picture/.test(text('#size-detected')) && !q('#size-read-scan').hidden, 'the size dialog offers to read the scan too');
$('#size-dialog').close();

// Stop part-way: nothing is saved
useFakeReader({ slow: true });
readButton().click();
await waitFor(() => q('#scan-notice.reading') && /Reading page 1 of 1/.test(text('#scan-notice')), 5000);
ok(q('#scan-notice progress').value === 0.5, 'progress shows how far the page is');
[...qa('#scan-notice button')].find((b) => b.textContent === 'Stop').click();
await wait(100);
ok(terminated.length === 1, 'Stop ends the reader');
ok(readButton() && !current().pattern.ocr, 'after Stop, the button is back and nothing is saved');
eq(await getScanReading(id), undefined, 'no reading is stored');

// Read the whole scan
useFakeReader();
readButton().click();
await waitFor(() => current().pattern.ocr, 10000);
await waitFor(() => terminated.length === 2, 2000);
const summary = current().pattern.ocr;
ok(summary.avgConf > 90 && summary.avgConf < 96 && summary.unsure === 1, `the project keeps a short summary (${JSON.stringify(summary)})`);
ok(/^Read 1 page\. Check your numbers/.test(text('#toast')) && text('#toast .toast-action') === 'Check now', `it says it's done, and offers the check screen ("${text('#toast')}")`);
ok(q('#scan-notice.quiet') && /check your numbers against the page\. Blue boxes/.test(text('#scan-notice')), 'the notice turns into a quiet reminder to check the numbers');
const reading = await getScanReading(id);
ok(reading && reading.version === 1 && reading.tool === 'stitch-keeper' && /tesseract\.js/.test(reading.engine), 'the reading is stored next to the PDF');
eq(reading.pages.map((p) => [p.page, p.source, p.words, p.all_words.length]), [[1, 'ocr', 49, 49]], 'with every word');
eq(reading.pages[0].unsure.map((a) => a.text), ['15 {16)'], 'and the places it may have misread');
const box = reading.pages[0].unsure[0];
ok([box.x, box.y, box.w, box.h].every((v) => v > 0 && v < 1), 'places are fractions of the page');

// Where it wasn't sure is marked on the page, even before a size is chosen
await waitFor(() => qa('.size-mark.ocr-unsure:not(.ocr-fixed)').length, 5000);
const blue = qa('.size-mark.ocr-unsure:not(.ocr-fixed)');
eq(blue.length, 1, 'the unsure place is marked on the page');
const bx = (prop) => parseFloat(blue[0].style[prop]);
ok(Math.abs(bx('left') - box.x * 100) < 1 && Math.abs(bx('top') - box.y * 100) < 1 && bx('width') >= box.w * 100,
  `over the words it wasn't sure of (${blue[0].style.left}, ${blue[0].style.top}; the area is at ${box.x * 100}%, ${box.y * 100}%)`);
blue[0].click();
await wait(50);
ok(/read “15 \{16\)” here, but wasn’t sure \(hard to read; a \{ or \} where a bracket should be\)/.test(text('#toast')), 'tapping it says what was read: ' + text('#toast'));
openSizeDialog();
ok(q('#size-read-scan').hidden && /Read from a scan/.test(text('#size-detected')), 'the size dialog says the sizes come from a scan');
$('#size-dialog').close();

// Highlighting works on the read scan, like on a text PDF
eq(current().pattern.sizeCount, 5, 'the number of sizes is found in what was read');
await chooseSize(2);
await waitFor(() => qa('.size-mark.mine').length >= 3, 5000);
const hits = viewer.pages[0].sizeHits;
eq(mine(hits), ['15', '44', '92', '6'], 'your numbers are found in what was read ("15 {16)" fixed to "15 (16)")');
ok(qa('.size-mark.mine').length === qa('.size-mark.mine.unverified').length, 'each of them has a dot: read from a scan, not checked yet');
ok(/Read from a scan/.test(qa('.size-mark.mine')[0].title), 'and says so when you hover it');
const row = reading.pages[0].all_words.find((r) => r[0] === '92');
const mark = qa('.size-mark.mine')[hits.filter((h) => h.kind === 'mine').findIndex((h) => h.text === '92')];
const at = (prop) => parseFloat(mark.style[prop]);
ok(Math.abs(at('left') - row[2] * 100) < 1 && Math.abs(at('top') - row[3] * 100) < 1 && at('width') > row[4] * 90 && at('width') < row[4] * 130,
  `the mark sits on the word's place (${mark.style.left}, ${mark.style.top}; the word is at ${row[2] * 100}%, ${row[3] * 100}%)`);
eq(current().pattern.noText, true, 'it is still known to be a scan');
[...qa('#scan-notice button')].find((b) => b.textContent === 'Later').click();
await wait(50);
ok(q('#scan-notice').hidden && current().pattern.ocr.seen === true, 'Later closes the reminder, for this project');

eq(qa('.size-mark.ocr-unsure:not(.ocr-fixed)').length, 1, 'the unsure mark stays when your size is highlighted');


// Someone else's backup can't break it
const migrated = migrate({ version: 3, projects: [{ id: 'ocr:' + id, name: 'Crafted', pattern: { name: 'x', pages: 1, ocr: { avgConf: 500, engine: 7, unsure: 'lots', extra: 'x'.repeat(9999) } } }] }).projects[0];
ok(migrated.id !== 'ocr:' + id, 'an id that would share the reading’s storage key is replaced');
eq(migrated.pattern.ocr, { engine: '', created: '', avgConf: null, unsure: 0, seen: false, fromFile: false }, 'a bad summary is cleaned up');

// A read that's cut off carries on where it stopped
await newProject('Two-page scan');
await attach(await fixture('scanned-two.pdf'));
const twoId = current().id;
await waitFor(() => readButton(), 5000);
recognized = 0;
useFakeReader({ slowFrom: 2 });
readButton().click();
await waitFor(() => /Reading page 2 of 2/.test(text('#scan-notice')), 8000);
const part = await getPartReading(twoId);
ok(part && part.pages.length === 1 && part.fingerprint === current().pattern.fingerprint, 'each finished page is kept as it goes');
[...qa('#scan-notice button')].find((b) => b.textContent === 'Stop').click();
await wait(100);
ok((await getPartReading(twoId)) && !current().pattern.ocr, 'after Stop, the pages read so far are still kept');
recognized = 0;
useFakeReader();
readButton().click();
ok(await waitFor(() => /Carrying on: reading page 2 of 2/.test(text('#scan-notice')) || current().pattern.ocr, 8000), 'the next read carries on');
await waitFor(() => current().pattern.ocr, 10000);
eq(recognized, 1, 'reading only the page that was left');
const twoReading = await getScanReading(twoId);
ok(twoReading && twoReading.pages.length === 2 && twoReading.pages.every((pg) => pg.source === 'ocr'), 'and the reading has both pages');
eq(await getPartReading(twoId), undefined, 'the kept pages are dropped once it is done');
// kept pages of another PDF aren't used
await putPartReading(twoId, { fingerprint: '1:' + '0'.repeat(24), engine: SCAN_ENGINE, pages: [{ width: 1, height: 1, words: [] }] });
await putPartReading('gone-project', { fingerprint: 'x', engine: SCAN_ENGINE, pages: [] });
await reconcilePatterns();
ok((await getPartReading(twoId)) && (await getPartReading('gone-project')) === undefined, 'kept pages of a deleted project are tidied away, a project’s own stay');
await attach(await fixture('scanned-two.pdf'));
eq(await getPartReading(twoId), undefined, 'a new PDF drops them');
// A page with very little text (a chart or a picture): one quiet note, no frame
const chartProject = current();
const chartReading = { version: 1, tool: 'stitch-keeper', engine: SCAN_ENGINE, created: '2026-12-03T00:00:00Z', avg_conf: 50, pages: [
  { page: 1, source: 'ocr', words: 2, avg_conf: 50, picture_words: [], all_words: [['Chart', 50, 0.1, 0.1, 0.1, 0.02], ['key', 50, 0.3, 0.1, 0.06, 0.02]],
    unsure: [{ x: 0, y: 0, w: 1, h: 1, text: '', conf: -1, reason: 'very little text read on this page (2 words)' }] },
  { page: 2, source: 'ocr', words: 0, avg_conf: null, picture_words: [], all_words: [], unsure: [] },
] };
await putScanReading(chartProject.id, chartReading);
chartProject.pattern.ocr = scanSummary(chartReading);
changed(chartProject);
closePatternDoc();
openPattern(chartProject.id);
ok(await waitFor(() => viewer.pages[0] && viewer.pages[0].markLayer && viewer.pages[0].markLayer.querySelector('.page-note'), 8000), 'a chart page gets a quiet note');
ok(/chart or picture/.test(text('.page-note')) && !viewer.pages[0].markLayer.querySelector('.ocr-unsure'), 'and no frame: ' + text('.page-note'));
ok(!(viewer.pages[1].markLayer && viewer.pages[1].markLayer.querySelector('.page-note')), 'other pages don’t');

openPattern(id);
await waitFor(() => current().id === id, 5000);

// ---- reload ----

const p = current();
ok(p && p.pattern.ocr && p.pattern.ocr.unsure === 1, 'the summary survives a reload');
openPattern(p.id);
await waitFor(() => qa('.size-mark.mine').length >= 3, 15000);
eq(mine(viewer.pages[0].sizeHits), ['15', '44', '92', '6'], 'after a reload, the reading is loaded with the PDF and highlighting still works');
ok((await getScanReading(p.id)).pages.length === 1, 'and so does the reading');

// ---- Sending it to another device: the reading goes along ----
let sent = null;
const realShare = shareOrDownload;
shareOrDownload = async (file) => { sent = JSON.parse(await file.text()); return 'downloaded'; };
await sendProject(current());
shareOrDownload = realShare;
ok(sent && sent.pdf && sent.ocr, 'the project file holds the PDF and its reading');
eq(sent.ocr, await getScanReading(p.id), 'the reading is sent as it is stored');
eq(Object.keys(sent).slice(-2), ['ocr', 'pdf'], 'with the PDF last');

const importChoosing = async (d, choice) => {
  const done = importProjectFile(JSON.parse(JSON.stringify(d)));
  ok(await waitFor(() => q('#replace-dialog').open), 'asks before replacing');
  q(`#replace-dialog [data-choice="${choice}"]`).click();
  await done;
  await wait(50);
};
const dropCopy = async () => {
  const copy = state.projects.find((x) => x.name === 'Scanned socks (copy)');
  state.projects = state.projects.filter((x) => x !== copy);
  await deletePatternFile(copy.id);
  save();
  return copy;
};

// Received (as a copy, so both are here): no need to read it again, and the summary is worked out here
const crafted = JSON.parse(JSON.stringify(sent));
crafted.project.pattern.ocr = { engine: 'x', created: '', avgConf: 3, unsure: 999 };
crafted.ocr.engine = 'e'.repeat(500);
crafted.ocr.pages[0].all_words.push(['evil', 'x', 5, -5, 1, 1]);
await importChoosing(crafted, 'copy');
let copy = state.projects.find((x) => x.name === 'Scanned socks (copy)');
const got = await getScanReading(copy.id);
ok(got && got.engine.length === 100 && got.pages[0].all_words.at(-1).join() === 'evil,-1,1,0,1,1', 'the received reading is checked and cleaned before it is stored');
eq(copy.pattern.ocr.unsure, 1, 'the summary is worked out from the reading, not taken from the file');
openPattern(copy.id);
await waitFor(() => viewer.projectId === copy.id && viewer.scan, 15000);
ok(!/Read this scan/.test(text('#scan-notice')) && q('#scan-notice.quiet'), 'the received scan needs no reading, just the reminder to check it');
ok(copy.pattern.ocr.fromFile && /came with the project file/.test(text('#scan-notice')), 'the reminder says the reading came with the file: ' + text('#scan-notice'));
ok([...qa('#scan-notice button')].some((b) => b.textContent === 'Read it again here'), 'and offers to read it again here');
ok(!p.pattern.ocr.fromFile, 'a reading made here isn’t marked');
await waitFor(() => qa('.size-mark.mine').length >= 3, 15000);
eq(mine(viewer.pages[0].sizeHits), ['15', '44', '92', '6'], 'and its numbers are highlighted straight away');
await dropCopy();

// A reading paired with a PDF that has its own text is not used
const textPdf = { ...sent, pdf: { name: 'sweater.pdf', data: bytesToBase64(new Uint8Array(await (await fixture('sweater.pdf')).arrayBuffer())) } };
await importChoosing(textPdf, 'copy');
copy = state.projects.find((x) => x.name === 'Scanned socks (copy)');
openPattern(copy.id);
await waitFor(() => viewer.projectId === copy.id && viewer.doc && copy.pattern.analyzed, 15000);
await wait(200);
ok(!copy.pattern.ocr && !viewer.scan && copy.pattern.noText === false, 'a reading sent with a text PDF is dropped ');
eq(await getScanReading(copy.id), undefined, 'and removed from the device');
await dropCopy();

// Replaced by a copy without the reading; Undo brings the reading back
await importChoosing({ ...sent, ocr: null }, 'replace');
ok(!current().pattern.ocr && (await getScanReading(p.id)) === undefined, 'a file without a reading replaces the reading too');
openPattern(p.id);
await waitFor(() => viewer.projectId === p.id && viewer.doc, 15000);
ok(!q('#scan-notice').hidden, 'so the scan can be read again');
q('#toast .toast-action').click();
ok(await waitFor(() => current() && current().pattern.ocr), 'Undo brings the summary back');
openPattern(p.id);
ok((await getScanReading(p.id)) && (await getScanReading(p.id)).pages.length === 1, 'and the reading');
await waitFor(() => qa('.size-mark.mine').length >= 3, 15000);
eq(mine(viewer.pages[0].sizeHits), ['15', '44', '92', '6'], 'and highlighting');

// A backup holds no PDFs or readings: a summary without its reading is forgotten, so it can be read again
await deleteScanReading(p.id);
closePatternDoc();
openPattern(p.id);
await waitFor(() => !q('#scan-notice').hidden, 15000);
ok(!current().pattern.ocr, 'a summary whose reading is missing is forgotten, and the notice offers to read it');
await putScanReading(p.id, sent.ocr);
current().pattern.ocr = scanSummary(sent.ocr);
changed(current());

// Readings of deleted projects are tidied away; a new PDF drops the old reading
await putScanReading('gone-project', { version: 1 });
await reconcilePatterns();
eq(await getScanReading('gone-project'), undefined, 'a reading whose project is gone is removed');
// …but not when the saved projects couldn't be read, nor for projects kept from before a restore
await putScanReading('gone-project', { version: 1 });
loadProblem = "Your saved projects couldn't be read.";
await reconcilePatterns();
ok(await getScanReading('gone-project'), 'nothing is tidied away when the saved projects couldn’t be read');
loadProblem = null;
localStorage.setItem('stitch-keeper:unreadable-1', '{bad');
await reconcilePatterns();
ok(await getScanReading('gone-project'), 'nor while an unreadable copy is kept');
localStorage.removeItem('stitch-keeper:unreadable-1');
localStorage.setItem('stitch-keeper:before-restore', JSON.stringify({ projects: [{ id: 'gone-project' }] }));
await reconcilePatterns();
ok(await getScanReading('gone-project'), 'nor for a project kept from before a restore');
localStorage.removeItem('stitch-keeper:before-restore');
await reconcilePatterns();
eq(await getScanReading('gone-project'), undefined, 'once that copy is gone, it is tidied away');
ok(await getScanReading(p.id), 'the project’s own reading stays');
await attach(await fixture('sweater.pdf'));
eq(await getScanReading(p.id), undefined, 'replacing the PDF removes the old reading');
ok(!current().pattern.ocr, 'and its summary');
ok(q('#scan-notice').hidden, 'a text PDF shows no scan notice');
await chooseSize(1);
await waitFor(() => qa('.size-mark.mine').length, 10000);
ok(qa('.size-mark.mine').length && !qa('.size-mark.unverified').length, 'numbers in a text PDF have no "not checked" dot');
