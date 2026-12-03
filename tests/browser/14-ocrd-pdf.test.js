// PDFs the PC tool (or OCRmyPDF) has already read from a scan: they have text, so highlighting
// uses it, and the reading they carry (or just their Producer) says where to check the numbers.

// ---- The PC tool's output: text, and its reading attached ----
await newProject('Scanned hat');
await attach(await fixture('ocrd.pdf'));
const id = current().id;
await waitFor(() => viewer.projectId === id && viewer.doc && viewer.pages.length, 10000);
const pat = current().pattern;
ok(pat.noText === false, 'it has text of its own');
ok(pat.ocr && /tesseract 5\.4\.0/.test(pat.ocr.engine) && pat.ocr.unsure === 1, 'it is known to come from a scan, from its attached reading: ' + JSON.stringify(pat.ocr));
const stored = await getScanReading(id);
ok(stored && stored.tool === 'ocr_pattern.py' && stored.pages.length === 1, 'the attached reading is stored next to the PDF');
await waitFor(() => !q('#scan-notice').hidden, 5000);
ok(q('#scan-notice.quiet') && /check your numbers against the page/.test(text('#scan-notice')) && !/Read this scan/.test(text('#scan-notice')),
  'it shows the quiet reminder, not the offer to read it');

await waitFor(() => qa('.size-mark.ocr-unsure').length, 8000);
const blue = qa('.size-mark.ocr-unsure:not(.ocr-fixed)');
eq(blue.length, 1, 'the place the PC tool was unsure of is marked');
ok(Math.abs(parseFloat(blue[0].style.top) - 9.62) < 1, 'where the reading says (' + blue[0].style.top + ')');

eq(pat.sizeCount, 5, 'sizes are found in the PDF’s own text');
await chooseSize(2);
await waitFor(() => qa('.size-mark.mine').length >= 2, 8000);
ok(!viewer.pages[0].text.ocr, 'highlighting uses the PDF’s own text, not the reading’s words');
ok(mine(viewer.pages[0].sizeHits).includes('44') && mine(viewer.pages[0].sizeHits).includes('92'), 'your numbers are highlighted: ' + mine(viewer.pages[0].sizeHits).join(' '));
ok(qa('.size-mark.mine').every((m) => m.classList.contains('unverified')), 'with the "not checked yet" dot, since the text came from a scan');

// Common slips are fixed automatically, and shown: "{16)" is taken as "(16)"
ok(/15 \(16\) 17/.test(viewer.pages[0].text.str), 'the slip "{16)" is read as "(16)"');
eq(viewer.pages[0].text.fixes.map((f) => f.from + '>' + f.to), ['{>('], 'and only that is changed');
ok(mine(viewer.pages[0].sizeHits).includes('15'), 'so that line’s number for your size is found too: ' + mine(viewer.pages[0].sizeHits).join(' '));
const fixMark = await waitFor(() => q('.size-mark.ocr-fixed'), 5000);
ok(fixMark && /Read as “\{”, taken as “\(”/.test(fixMark.title), 'the fixed character is underlined, with what it was');
fixMark.dispatchEvent(new MouseEvent('click', { bubbles: true }));
ok(await waitFor(() => /read “\{” here; it's taken as “\(”/.test(text('#toast') || ''), 3000), 'tapping it says what was read and what it was taken as');

// Opened again after an update (older analysis): the reading is found again in the PDF itself
current().pattern.analyzed = 2;
current().pattern.ocr = null;
await deleteScanReading(id);
changed(current());
closePatternDoc();
openPattern(id);
await waitFor(() => current().pattern.analyzed === ANALYSIS_VERSION && current().pattern.ocr, 10000);
ok(current().pattern.ocr && (await getScanReading(id)), 'a PDF attached by an older version is recognized when it is opened');

// ---- OCRmyPDF's output without the tool's reading: only its Producer says so ----
await newProject('Scanned scarf');
await attach(await fixture('ocrd-plain.pdf'));
const id2 = current().id;
await waitFor(() => viewer.projectId === id2 && viewer.doc && viewer.pages.length, 10000);
ok(current().pattern.ocr && /ocrmypdf/i.test(current().pattern.ocr.engine) && current().pattern.ocr.unsure === 0, 'OCRmyPDF’s Producer marks it as read from a scan: ' + JSON.stringify(current().pattern.ocr));
await waitFor(() => !q('#scan-notice').hidden, 5000);
ok(/check your numbers against the page\.$/.test(text('#scan-notice p')), 'the reminder doesn’t mention blue boxes when there are none: ' + text('#scan-notice p'));
await chooseSize(1);
await waitFor(() => qa('.size-mark.mine').length, 8000);
eq(mine(viewer.pages[0].sizeHits), ['40', '12', '3'], 'its numbers are highlighted');
ok(qa('.size-mark.mine').every((m) => m.classList.contains('unverified')) && !qa('.size-mark.ocr-unsure').length, 'with dots, no blue boxes, and nothing to fix');

// ---- A PC-tool PDF whose reading went missing gets it back from the PDF ----
openPattern(id);
await waitFor(() => viewer.projectId === id && viewer.doc && viewer.scan, 10000);
closePatternDoc();
await deleteScanReading(id);
openPattern(id);
let back = null;
for (let k = 0; k < 50 && !back; k++) { back = await getScanReading(id); if (!back) await wait(100); }
ok(back && back.pages && back.pages[0].unsure.length === 1, 'the reading is taken from the PDF again');
ok(current().pattern.ocr && viewer.scan, 'and used, with its summary kept');

// ---- Storing a PDF and its reading together ----
await putPatternFile('pair-test', { name: 'a.pdf', data: new ArrayBuffer(4) }, { version: 1, pages: [] });
ok(await getScanReading('pair-test'), 'a PDF can be stored with its reading');
await putPatternFile('pair-test', { name: 'b.pdf', data: new ArrayBuffer(4) });
eq(await getScanReading('pair-test'), undefined, 'a new PDF without one drops the old reading');
await deletePatternFile('pair-test');

// ---- An ordinary text PDF is not taken for a scan ----
await newProject('Plain');
await attach(await fixture('sweater.pdf'));
await waitFor(() => viewer.doc && viewer.pages.length, 10000);
ok(!viewer.pages[0].fromScan && !q('.size-mark.ocr-fixed'), 'an ordinary PDF’s text is never “fixed”');
ok(!current().pattern.ocr && q('#scan-notice').hidden && (await getScanReading(current().id)) === undefined, 'an ordinary PDF has no reading and no reminder');

// ---- The pattern's details belong to its PDF: a different PDF is read again ----
const plain = current();
ok(/^\d+:[0-9a-f]{24}$/.test(plain.pattern.fingerprint), 'the PDF’s fingerprint is kept: ' + plain.pattern.fingerprint);
const realPrint = plain.pattern.fingerprint;
// as if a backup from before the PDF was replaced had been restored
plain.pattern.fingerprint = '1:' + '0'.repeat(24);
plain.pattern.sizes = ['A', 'B'];
plain.pattern.sizeCount = 2;
save();
closePatternDoc();
openPattern(plain.id);
ok(await waitFor(() => current().pattern.fingerprint === realPrint && current().pattern.sizeCount === 5, 10000), 'a different PDF’s details are read again: ' + JSON.stringify([current().pattern.fingerprint, current().pattern.sizeCount]));
// an older project with no fingerprint just gets one, without reading again
plain.pattern.fingerprint = '';
plain.pattern.sizes = ['A', 'B'];
save();
closePatternDoc();
openPattern(plain.id);
ok(await waitFor(() => current().pattern.fingerprint === realPrint, 10000) && current().pattern.sizes.join() === 'A,B', 'one with no fingerprint yet just gets it');

// The PC tool run on a PDF that already had text (like the October Pullover): its reading says no
// page was read, so it's an ordinary PDF: sizes from its own text, and no "read from a scan" note
await newProject('Text PDF through the PC tool');
await attach(await fixture('ocrd-text.pdf'));
ok(await waitFor(() => current().pattern && current().pattern.analyzed === ANALYSIS_VERSION, 10000), 'it is attached');
eq(current().pattern.sizes, ['XS', 'S', 'M', 'L', 'XL'], 'its sizes are read from its own text');
ok(!current().pattern.ocr && !current().pattern.noText, 'it isn’t taken for a scan');
ok(!(await getScanReading(current().id)), 'and no reading is stored');
await wait(300);
ok(q('#scan-notice').hidden, 'no "read from a scan" note');
