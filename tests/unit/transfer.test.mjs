import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const T = createRequire(import.meta.url)('../../transfer.js');

const pdfBytes = () => {
  const head = new TextEncoder().encode('%PDF-1.4\n');
  const u8 = new Uint8Array(head.length + 70000); // bigger than one base64 chunk
  u8.set(head);
  for (let i = head.length; i < u8.length; i++) u8[i] = i % 256;
  return u8;
};

test('base64 round trip keeps every byte', () => {
  const u8 = pdfBytes();
  assert.deepEqual(T.base64ToBytes(T.bytesToBase64(u8)), u8);
  assert.deepEqual(T.base64ToBytes(T.bytesToBase64(u8.buffer)), u8);
});

test('a project and its PDF survive the trip', () => {
  const project = { id: 'p1', name: 'Hat', size: { count: 5, index: 2 }, history: [{ rows: 1 }] };
  const u8 = pdfBytes();
  const doc = JSON.parse(JSON.stringify(T.makeBundle(project, { name: 'Hat.pdf', data: u8.buffer }, 3, 123)));
  assert.equal(doc.format, 'stitch-keeper-project');
  assert.equal(doc.exported, 123);
  assert.deepEqual(doc.project.history, [], 'undo steps are left out');
  assert.equal(project.history.length, 1, 'the original project is not changed');
  const back = T.readBundle(doc);
  assert.equal(back.schema, 3);
  assert.equal(back.project.size.index, 2);
  assert.equal(back.pdf.name, 'Hat.pdf');
  assert.deepEqual(T.base64ToBytes(back.pdf.base64), u8);
});

test('the file built from parts is the same JSON', () => {
  const u8 = pdfBytes();
  const bundle = T.makeBundle({ id: 'p1', name: 'Hat "cabled"' }, { name: 'H"at.pdf', base64: T.bytesToBase64(u8) }, 3, 9);
  const joined = T.bundleParts(bundle).join('');
  assert.deepEqual(JSON.parse(joined), JSON.parse(JSON.stringify(bundle)));
  assert.deepEqual(T.base64ToBytes(T.readBundle(JSON.parse(joined)).pdf.base64), u8);
  const plain = T.makeBundle({ id: 'p2' }, null, 3, 9);
  assert.deepEqual(T.bundleParts(plain), [JSON.stringify(plain)]);
});

test('a project without a pattern', () => {
  const back = T.readBundle(T.makeBundle({ id: 'p', name: 'Socks' }, null, 3));
  assert.equal(back.pdf, null);
  assert.equal(back.project.name, 'Socks');
});

test('bad files are refused with a clear message', () => {
  assert.throws(() => T.readBundle({ version: 3, projects: [] }), /isn't a Stitch Keeper project/);
  assert.throws(() => T.readBundle(null), /isn't a Stitch Keeper project/);
  assert.throws(() => T.readBundle({ format: 'stitch-keeper-project', version: 2, project: {} }), /newer version/);
  assert.throws(() => T.readBundle({ format: 'stitch-keeper-project', version: 1 }), /damaged/);
  assert.throws(() => T.readBundle({ format: 'stitch-keeper-project', version: 1, project: {}, pdf: { data: '!!!!' } }), /can’t be read/);
  assert.throws(() => T.readBundle({ format: 'stitch-keeper-project', version: 1, project: {}, pdf: { data: 'JVBERi0' } }), /can’t be read/);
  const notPdf = T.bytesToBase64(new TextEncoder().encode('hello world'));
  assert.throws(() => T.readBundle({ format: 'stitch-keeper-project', version: 1, project: {}, pdf: { data: notPdf } }), /isn’t a PDF/);
});

test('file names are safe on every device', () => {
  assert.equal(T.bundleFileName('Cozy hat: cables?'), 'Cozy hat cables - Stitch Keeper.json');
  assert.equal(T.bundleFileName('  '), 'Project - Stitch Keeper.json');
  assert.equal(T.bundleFileName('a/b\\c'), 'a b c - Stitch Keeper.json');
});

test('summary of where a project is up to', () => {
  const sec = (id, name, rows) => ({ id, name, rows });
  assert.equal(T.projectSummary({ sections: [sec('a', 'Main', 12)], activeSection: 'a', rows: 12, target: null }), 'Row 12');
  assert.equal(T.projectSummary({ sections: [sec('a', 'Yoke', 0), sec('b', 'Body', 0)], activeSection: 'a', rows: 42, target: 60 }), 'Yoke, row 42 of 60');
  assert.equal(T.projectSummary({ sections: [sec('a', 'Yoke', 7)], activeSection: 'x' }), 'Yoke, row 7');
});

test('the file records when it was made', () => {
  assert.equal(T.readBundle(T.makeBundle({ id: 'p' }, null, 3, 555)).exported, 555);
  assert.equal(T.readBundle({ format: 'stitch-keeper-project', version: 1, project: {} }).exported, null);
});

test('a scanned PDF’s reading travels with it, and only with it', () => {
  const reading = { version: 1, tool: 'stitch-keeper', engine: 'e', created: 'c', avg_conf: 90, pages: [{ page: 1, source: 'ocr', words: 1, avg_conf: 90, unsure: [], all_words: [['k2', 90, 0.1, 0.1, 0.05, 0.02]] }] };
  const u8 = pdfBytes();
  const bundle = T.makeBundle({ id: 'p1' }, { name: 'S.pdf', base64: T.bytesToBase64(u8) }, 3, 9, reading);
  assert.deepEqual(Object.keys(bundle).slice(-2), ['ocr', 'pdf'], 'the PDF stays last');
  const joined = JSON.parse(T.bundleParts(bundle).join(''));
  assert.deepEqual(T.readBundle(joined).ocr, reading);
  assert.equal(T.makeBundle({ id: 'p1' }, null, 3, 9, reading).ocr, null, 'no reading without its PDF');
  assert.equal(T.readBundle({ ...joined, pdf: null }).ocr, null, 'a reading in a file without the PDF is ignored');
  assert.equal(T.readBundle({ ...joined, ocr: 'text' }).ocr, null);
  assert.equal(T.readBundle(T.makeBundle({ id: 'p1' }, { name: 'S.pdf', base64: T.bytesToBase64(u8) }, 3, 9)).ocr, null);
});

test('a bundled PDF’s name is kept a sane length', () => {
  const doc = JSON.parse(JSON.stringify(T.makeBundle({ id: 'p1', name: 'Hat' }, { name: 'x'.repeat(5000), data: pdfBytes().buffer }, 4, 1)));
  assert.equal(T.readBundle(doc).pdf.name.length, 200);
  doc.pdf.name = '   ';
  assert.equal(T.readBundle(doc).pdf.name, 'pattern.pdf', 'blank gets the default');
});
