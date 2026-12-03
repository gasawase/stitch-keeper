'use strict';

/*
 * Project files: one project (sections, counters, size choice, bar positions, gauge, notes)
 * and its pattern PDF in a single JSON file, for moving it from one device to another
 * (e.g. set it up on the PC, then open it on the phone). No DOM here, so it's unit tested in Node.
 *
 * {
 *   "format": "stitch-keeper-project", "version": 1,
 *   "schema": 4,                 // SCHEMA_VERSION of the app that made it (migrate() upgrades the project)
 *   "exported": 1764547200000,
 *   "project": { ... },          // as saved in localStorage, without undo steps
 *   "ocr": { ... } or null,      // a scanned PDF's reading (ocr.js's JSON); only with a pdf. Checked with ocrCleanReading()
 *   "pdf": { "name": "Hat.pdf", "data": "<base64>" } or null   (always last: see bundleParts)
 * }
 */

const BUNDLE_FORMAT = 'stitch-keeper-project';
const BUNDLE_VERSION = 1;

// btoa/atob work on "binary strings"; go in chunks so big PDFs don't overflow the call stack.
function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < u8.length; i += CHUNK) bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

// project: the saved project (its active section already stored).
// pdf: { name, base64 } (the app encodes it natively, see app.js), { name, data: ArrayBuffer }, or null.
// ocr: the PDF's scan reading, or null.
function makeBundle(project, pdf, schema, now = Date.now(), ocr = null) {
  let pdfPart = null;
  if (pdf && (pdf.base64 || pdf.data)) {
    pdfPart = { name: String(pdf.name || 'pattern.pdf'), data: pdf.base64 || bytesToBase64(pdf.data) };
  }
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    schema,
    exported: now,
    project: { ...project, history: [] }, // undo steps aren't needed and only make the file bigger
    ocr: pdfPart && ocr ? ocr : null,
    pdf: pdfPart,
  };
}

// The bundle's JSON as pieces for new Blob(parts), so the big base64 string is never copied into one
// even bigger string by JSON.stringify (that matters on 2 GB iPads). Joined, the parts are valid JSON.
function bundleParts(bundle) {
  if (!bundle.pdf) return [JSON.stringify(bundle)];
  const head = JSON.stringify({ ...bundle, pdf: null }); // pdf is the last key: ends with "pdf":null}
  if (!head.endsWith('"pdf":null}')) throw new Error('unexpected bundle shape');
  return [`${head.slice(0, -5)}{"name":${JSON.stringify(bundle.pdf.name)},"data":"`, bundle.pdf.data, '"}}'];
}

function isBundle(doc) {
  return !!doc && typeof doc === 'object' && doc.format === BUNDLE_FORMAT;
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

// Checks a parsed project file. Returns { schema, exported, project, ocr, pdf: { name, base64 } | null }; the app
// decodes the base64 itself (natively, which is much lighter than base64ToBytes on a phone).
// Throws an Error whose message can be shown to the user.
function readBundle(doc) {
  if (!isBundle(doc)) throw new Error("That file isn't a Stitch Keeper project.");
  if (!(Number(doc.version) <= BUNDLE_VERSION)) {
    throw new Error('This project file was made by a newer version of Stitch Keeper. Update the app and try again.');
  }
  if (!doc.project || typeof doc.project !== 'object' || Array.isArray(doc.project)) {
    throw new Error('This project file is damaged (no project in it).');
  }
  let pdf = null;
  if (doc.pdf) {
    const b64 = doc.pdf.data;
    if (typeof b64 !== 'string' || !b64) throw new Error('This project file is damaged (its pattern is missing).');
    if (b64.length % 4 !== 0 || !BASE64_RE.test(b64)) throw new Error('This project file is damaged (its pattern can’t be read).');
    // Every PDF starts with "%PDF-", which is "JVBERi" in base64.
    if (!b64.startsWith('JVBERi')) throw new Error('This project file is damaged (its pattern isn’t a PDF).');
    // the name is only shown, but keep it a sane length (a crafted file could send megabytes)
    const name = typeof doc.pdf.name === 'string' ? doc.pdf.name.trim().slice(0, 200) : '';
    pdf = { name: name || 'pattern.pdf', base64: b64 };
  }
  // The reading isn't checked here (ocr.js's ocrCleanReading does that); it only counts with its PDF.
  const ocr = pdf && doc.ocr && typeof doc.ocr === 'object' ? doc.ocr : null;
  return { schema: Number.isFinite(doc.schema) ? doc.schema : 1, exported: Number.isFinite(doc.exported) ? doc.exported : null, project: doc.project, ocr, pdf };
}

// Where a project is up to, for comparing two copies: "Yoke, row 42 of 60" (or "Row 12" with one "Main" section).
function projectSummary(p) {
  const sections = Array.isArray(p.sections) ? p.sections : [];
  const s = sections.find((x) => x.id === p.activeSection) || sections[0];
  const rows = Number.isFinite(p.rows) ? p.rows : (s && s.rows) || 0;
  const target = Number.isFinite(p.target) && p.target > 0 ? p.target : null;
  const row = `row ${rows}${target ? ` of ${target}` : ''}`;
  const named = s && s.name && !(sections.length === 1 && s.name === 'Main');
  return named ? `${s.name}, ${row}` : row.charAt(0).toUpperCase() + row.slice(1);
}

// "Cozy hat: cables?" -> "Cozy hat cables - Stitch Keeper.json" (safe on Windows, iOS, and Android).
function bundleFileName(projectName) {
  const clean = String(projectName || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return `${clean || 'Project'} - Stitch Keeper.json`;
}

// Lets the test runner (Node) load this file too; in the browser these are plain globals.
if (typeof module !== 'undefined') {
  module.exports = { BUNDLE_FORMAT, BUNDLE_VERSION, bytesToBase64, base64ToBytes, makeBundle, bundleParts, isBundle, readBundle, bundleFileName, projectSummary };
}
