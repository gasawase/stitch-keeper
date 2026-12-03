// The scan reader (lib/tesseract) loads from the app's own files, under its security policy,
// and reads a line of pattern text with a confidence for every word.

// A "scan": one line of pattern text drawn on a canvas (black on white, like a scanned page).
const canvas = document.createElement('canvas');
canvas.width = 1400;
canvas.height = 160;
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#fff';
ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.fillStyle = '#000';
ctx.font = '56px Arial, sans-serif';
ctx.fillText('Cast on 60 (72) stitches with the German', 40, 100);

const progress = [];
const worker = await startOcrWorker((m) => progress.push(m.status));
ok(worker && typeof worker.recognize === 'function', 'the scan reader starts from lib/tesseract');
ok(progress.some((s) => /core/.test(s)) && progress.some((s) => /language|traineddata/i.test(s)), 'it reports progress while it loads');

const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
await worker.terminate();

const words = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
const text = words.map((w) => w.text).join(' ');
ok(/Cast on 60 \(72\) stitches/.test(text), `it reads the line ("${text}")`);
ok(words.length >= 6 && words.every((w) => typeof w.confidence === 'number' && w.confidence >= 0 && w.confidence <= 100), 'every word has a confidence from 0 to 100');
ok(words.every((w) => w.bbox && w.bbox.x1 > w.bbox.x0 && w.bbox.y1 > w.bbox.y0), 'every word has a box');

// It isn't downloaded with the app: only when a scan is read.
const sw = await (await fetch('/sw.js')).text();
ok(!/lib\/tesseract/.test(sw.match(/APP_FILES = \[[^\]]*\]/)[0]), 'the reader is not in the files every install downloads');

// If its files can't be downloaded (offline, the first time), it says so instead of waiting forever.
for (const part of ['lang', 'core', 'worker']) {
  const real = SCAN_READER_PATHS[part];
  SCAN_READER_PATHS[part] = 'lib/tesseract/missing';
  const result = await Promise.race([
    startOcrWorker().then((w) => { w.terminate(); return 'started'; }, () => 'failed'),
    wait(10000).then(() => 'still waiting'),
  ]);
  SCAN_READER_PATHS[part] = real;
  eq(result, 'failed', `a missing ${part} file makes it fail, not hang`);
}

// Two requests at once for a reader file (as on first use): both answered, and it's kept offline.
if (navigator.serviceWorker.controller) {
  const url = new URL('lib/tesseract/README.md?twice', location.href).href;
  await caches.delete('stitch-keeper-ocr-tesseract-7.0.0').catch(() => {});
  const [a, b] = await Promise.all([fetch(url), fetch(url)]);
  ok(a.ok && b.ok && (await a.text()) === (await b.text()), 'two requests at once both get the file');
  let stored = false;
  for (let i = 0; i < 30 && !stored; i++) { stored = !!(await caches.match(url)); if (!stored) await wait(100); }
  ok(stored, 'and it is stored for offline use');
} else {
  skip('no service worker controlling the page');
}
