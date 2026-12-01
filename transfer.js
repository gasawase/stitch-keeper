'use strict';

/*
 * Project files: one project (sections, counters, size choice, bar positions, gauge, notes)
 * and its pattern PDF in a single JSON file, for moving it from one device to another
 * (e.g. set it up on the PC, then open it on the phone). No DOM here, so it's unit tested in Node.
 *
 * {
 *   "format": "stitch-keeper-project", "version": 1,
 *   "schema": 3,                 // SCHEMA_VERSION of the app that made it (migrate() upgrades the project)
 *   "exported": 1764547200000,
 *   "project": { ... },          // as saved in localStorage, without undo steps
 *   "pdf": { "name": "Hat.pdf", "data": "<base64>" } or null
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

// project: the saved project (its active section already stored); pdf: { name, data: ArrayBuffer } or null.
function makeBundle(project, pdf, schema, now = Date.now()) {
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    schema,
    exported: now,
    project: { ...project, history: [] }, // undo steps aren't needed and only make the file bigger
    pdf: pdf && pdf.data ? { name: String(pdf.name || 'pattern.pdf'), data: bytesToBase64(pdf.data) } : null,
  };
}

function isBundle(doc) {
  return !!doc && typeof doc === 'object' && doc.format === BUNDLE_FORMAT;
}

// Checks a parsed project file. Returns { schema, exported, project, pdf: { name, data: ArrayBuffer } | null }.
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
    if (typeof doc.pdf.data !== 'string') throw new Error('This project file is damaged (its pattern is missing).');
    let bytes;
    try { bytes = base64ToBytes(doc.pdf.data); } catch (err) { throw new Error('This project file is damaged (its pattern can’t be read).'); }
    if (!(bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-')) {
      throw new Error('This project file is damaged (its pattern isn’t a PDF).');
    }
    pdf = { name: typeof doc.pdf.name === 'string' && doc.pdf.name ? doc.pdf.name : 'pattern.pdf', data: bytes.buffer };
  }
  return { schema: Number.isFinite(doc.schema) ? doc.schema : 1, exported: Number.isFinite(doc.exported) ? doc.exported : null, project: doc.project, pdf };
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
  module.exports = { BUNDLE_FORMAT, BUNDLE_VERSION, bytesToBase64, base64ToBytes, makeBundle, isBundle, readBundle, bundleFileName, projectSummary };
}
