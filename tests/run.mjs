#!/usr/bin/env node
/*
 * Runs every Stitch Keeper test. No installs needed: just Node 22+ and Edge or Chrome.
 *
 *   node tests/run.mjs              all tests
 *   node tests/run.mjs sections     only test files whose name contains "sections"
 *   node tests/run.mjs --shots      also save a screenshot per browser test in tests/output/
 *   node tests/run.mjs --verbose    print every check, not just failures
 *
 * Unit tests (tests/unit/*.test.mjs) run with Node's built-in test runner.
 * Python tests for the PC tools (tools/test_*.py) run too, if Python 3.10+ is installed.
 * Browser tests (tests/browser/*.test.js) run inside the real app in headless Edge/Chrome,
 * each file in a fresh, empty browser profile. See tests/README.md for how to write them.
 * Set BROWSER=/path/to/chrome to choose the browser.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(TESTS, '..');
const args = process.argv.slice(2);
const filter = args.find((a) => !a.startsWith('--')) || '';
const SHOTS = args.includes('--shots');
const VERBOSE = args.includes('--verbose');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const color = (code, text) => (process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text);
const green = (t) => color(32, t), red = (t) => color(31, t), dim = (t) => color(2, t), yellow = (t) => color(33, t);

let passed = 0, failed = 0, skipped = 0;
const failures = [];

/* ---------- Unit tests ---------- */

const unitFiles = readdirSync(join(TESTS, 'unit')).filter((f) => f.endsWith('.test.mjs') && f.includes(filter));
if (unitFiles.length) {
  console.log('Unit tests');
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...unitFiles.map((f) => join(TESTS, 'unit', f))], { encoding: 'utf8' });
  for (const line of res.stdout.split('\n')) {
    const m = line.match(/^\s*(not ok|ok) \d+ - (.*?)(\s+# SKIP.*)?$/);
    if (!m || line.startsWith('    ')) continue; // nested subtests are summed in their parent
    if (m[3]) { skipped++; console.log(yellow('  - ') + m[2] + dim(' (skipped)')); }
    else if (m[1] === 'ok') { passed++; if (VERBOSE) console.log(green('  ✓ ') + m[2]); }
    else { failed++; failures.push(`unit: ${m[2]}`); console.log(red('  ✗ ') + m[2]); }
  }
  if (res.status !== 0 && !failures.some((f) => f.startsWith('unit'))) {
    failed++; failures.push('unit: runner error'); console.log(res.stdout + res.stderr);
  }
  if (!VERBOSE) console.log(dim(`  ${passed} passed`));
}

/* ---------- Python tests (tools/test_*.py), only if Python 3.10+ is installed ---------- */

const pyFiles = readdirSync(join(ROOT, 'tools')).filter((f) => /^test_.*\.py$/.test(f) && (f.includes(filter) || 'python'.includes(filter)));
if (pyFiles.length) {
  console.log('Python tests (tools)');
  const python = ['python', 'python3', 'py'].find((exe) =>
    spawnSync(exe, ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)']).status === 0);
  if (!python) {
    skipped++;
    console.log(yellow('  - ') + 'Python 3.10+ not found, so the OCR tool tests were not run' + dim(' (skipped)'));
  } else {
    let good = 0;
    for (const f of pyFiles) {
      const res = spawnSync(python, ['-m', 'unittest', '-v', f.replace(/\.py$/, '')], { cwd: join(ROOT, 'tools'), encoding: 'utf8' });
      const out = (res.stdout || '') + (res.stderr || '');
      let seen = 0;
      for (const line of out.split(/\r?\n/)) {
        // "test_name (test_file.Class) ... ok"  (Python 3.11+ adds ".test_name" inside the brackets)
        const m = line.match(/^(\w+) \(([\w.]+)\) \.\.\. (ok|FAIL|ERROR|skipped.*)$/);
        if (!m) continue;
        seen++;
        const name = `${m[2].split('.').filter((p) => p !== m[1]).pop()}.${m[1]}`;
        if (m[3] === 'ok') { passed++; good++; if (VERBOSE) console.log(green('  ✓ ') + name); }
        else if (m[3].startsWith('skipped')) { skipped++; console.log(yellow('  - ') + name + dim(' (skipped)')); }
        else { failed++; failures.push(`python: ${name}`); console.log(red('  ✗ ') + name); }
      }
      if (res.status !== 0) {
        if (!seen) { failed++; failures.push(`python: ${f} did not run`); }
        console.log(dim(out.split(/\r?\n/).filter((l) => !/ \.\.\. ok$/.test(l)).join('\n')));
      }
    }
    if (!VERBOSE) console.log(dim(`  ${good} passed`));
  }
}

/* ---------- A small static web server for the app ---------- */

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.txt': 'text/plain',
};
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT + sep) && file !== ROOT) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}/index.html`;

/* ---------- Browser tests ---------- */

function findBrowser() {
  const candidates = [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ];
  return candidates.find((p) => p && existsSync(p));
}

// Helpers every browser test can use (see tests/README.md).
const PRELUDE = readFileSync(join(TESTS, 'browser', '_helpers.js'), 'utf8');

class Page {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.errors = []; this.logs = []; }
  async open() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((r, j) => { this.ws.onopen = r; this.ws.onerror = j; });
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && this.pending.has(d.id)) { this.pending.get(d.id)(d); this.pending.delete(d.id); }
      if (d.method === 'Runtime.exceptionThrown') {
        const ex = d.params.exceptionDetails;
        this.errors.push((ex.exception && ex.exception.description) || ex.text);
      }
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
        this.logs.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
      }
    };
  }
  send(method, params = {}) {
    return new Promise((r) => { const i = ++this.id; this.pending.set(i, r); this.ws.send(JSON.stringify({ id: i, method, params })); });
  }
  async waitForApp() {
    for (let i = 0; i < 100; i++) {
      const r = await this.send('Runtime.evaluate', { expression: 'document.readyState === "complete" && typeof state !== "undefined"', returnByValue: true });
      if (r.result && r.result.result && r.result.result.value) return;
      await sleep(100);
    }
    throw new Error('App did not load');
  }
  close() { try { this.ws.close(); } catch { /* already closed */ } }
}

const browserFiles = readdirSync(join(TESTS, 'browser')).filter((f) => f.endsWith('.test.js') && f.includes(filter)).sort();
let browserProc, browserPort, profile;

async function startBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error('No Edge or Chrome found. Set BROWSER=/path/to/browser.');
  profile = mkdtempSync(join(tmpdir(), 'stitch-keeper-tests-'));
  browserPort = 9300 + Math.floor(Math.random() * 600);
  browserProc = spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${browserPort}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { const v = await (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); return v.webSocketDebuggerUrl; } catch { await sleep(150); }
  }
  throw new Error('Browser did not start');
}

async function runBrowserTest(browser, file) {
  const source = readFileSync(join(TESTS, 'browser', file), 'utf8');
  const viewport = (source.match(/@viewport\s+(\d+)x(\d+)/) || [0, 390, 844]).slice(1).map(Number);
  // A fresh browser context per file: its own storage, IndexedDB and service worker.
  const { result: { browserContextId } } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { result: { targetId } } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const page = new Page(`ws://127.0.0.1:${browserPort}/devtools/page/${targetId}`);
  await page.open();
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: viewport[0], height: viewport[1], deviceScaleFactor: 2, mobile: viewport[0] < 700 });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.send('Page.navigate', { url: APP });
  await page.waitForApp();

  const results = [];
  // "// ---- reload ----" splits a test into parts with a page reload in between.
  const parts = source.split(/^\/\/ -{2,} reload -{2,}.*$/m);
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) { await page.send('Page.reload'); await sleep(300); await page.waitForApp(); }
    const expression = `(async () => {\n${PRELUDE}\ntry {\n${parts[i]}\n} catch (err) { ok(false, 'test threw: ' + (err && err.stack || err)); }\nreturn __results;\n})()`;
    const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 180000 });
    const value = r.result && r.result.result && r.result.result.value;
    if (!Array.isArray(value)) results.push([false, 'test did not finish: ' + JSON.stringify(r.result && (r.result.exceptionDetails || r.result)).slice(0, 300)]);
    else results.push(...value);
  }
  for (const e of page.errors) results.push([false, 'uncaught error in the app: ' + e.split('\n').slice(0, 3).join(' | ')]);
  if (SHOTS) {
    mkdirSync(join(TESTS, 'output'), { recursive: true });
    const s = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(TESTS, 'output', file.replace(/\.test\.js$/, '.png')), Buffer.from(s.result.data, 'base64'));
  }
  page.close();
  await browser.send('Target.closeTarget', { targetId });
  await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  return results;
}

if (browserFiles.length) {
  console.log('Browser tests');
  try {
    const browser = new Page(await startBrowser());
    await browser.open();
    for (const file of browserFiles) {
      const name = file.replace(/\.test\.js$/, '');
      let results;
      try { results = await runBrowserTest(browser, file); } catch (err) { results = [[false, 'could not run: ' + err.message]]; }
      const bad = results.filter(([okay]) => okay === false);
      const skips = results.filter(([okay]) => okay === null);
      const good = results.length - bad.length - skips.length;
      passed += good; failed += bad.length; skipped += skips.length;
      console.log(`  ${bad.length ? red('✗') : green('✓')} ${name} ${dim(`(${good} passed${skips.length ? `, ${skips.length} skipped` : ''})`)}`);
      for (const [okay, msg] of results) {
        if (okay === false) { console.log(red('      ✗ ') + msg); failures.push(`${name}: ${msg}`); }
        else if (okay === null) console.log(yellow('      - ') + msg + dim(' (skipped)'));
        else if (VERBOSE) console.log(green('      ✓ ') + dim(msg));
      }
    }
    browser.close();
  } catch (err) {
    failed++; failures.push('browser: ' + err.message); console.log(red('  ✗ ') + err.message);
  }
}

/* ---------- Done ---------- */

if (browserProc) { browserProc.kill(); await sleep(500); try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ } }
server.close();
console.log(`\n${failed ? red(`${failed} failed`) : green('All passed')}: ${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(failed ? 1 : 0);
