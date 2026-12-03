# Tests

Automated tests for Stitch Keeper. Run them after every change, and add tests for every new feature.

## Running

```
node tests/run.mjs              # everything
node tests/run.mjs sizes        # only test files with "sizes" in the name
node tests/run.mjs --shots      # also save a screenshot of each test to tests/output/
node tests/run.mjs --verbose    # list every check, not only failures
```

Needs Node 18 or newer and Microsoft Edge or Google Chrome. The runner finds the browser
itself; set `BROWSER=path\to\browser.exe` if it can't. It starts its own small web server,
so nothing else needs to be running.

## What's here

| Path | What it is |
| --- | --- |
| `run.mjs` | The runner: unit tests first, then the Python tool tests, then each browser test in a fresh, empty browser profile |
| `unit/*.test.mjs` | Fast Node tests (`node:test`) for code with no DOM, such as `sizes.js` |
| `../tools/test_*.py` | Python `unittest` tests for the PC tools, such as the OCR tool's flagging rules. Run only if Python 3.10+ is installed (otherwise skipped with a note). They need no Tesseract or Ghostscript |
| `browser/*.test.js` | Tests that drive the real app in a headless browser, in name order |
| `browser/_helpers.js` | Helpers loaded before every browser test |
| `fixtures/` | Small made-up pattern PDFs. Rebuild them with `node tests/fixtures/make-fixtures.mjs` |
| `output/` | Screenshots from `--shots` (not in git) |

### Browser test files

| File | Covers |
| --- | --- |
| `01-counting` | Projects, +1/−1, undo, linked counters, repeat totals, reminders |
| `02-data-safety` | Migrating old saves, refusing bad backups, failed saves, unreadable data |
| `03-sections` | Adding, editing, and deleting sections; copying counters to a new section |
| `04-gauge` | The gauge calculator |
| `05-pattern-viewer` | Attaching a PDF, the highlight bar (rows, charts, dragging, press and hold), zoom, removing the PDF |
| `06-sizes` | Size detection, marks, "only" sections, fading or hiding other sizes, tapping a number to make a counter, goal, or note, the gauge from the pattern |
| `07-real-patterns` | Your own patterns in `Patterns/` (skipped when they're not there, e.g. on another computer) |
| `08-ipad-layout` | The iPad layout at 1024×1366 |
| `09-send-project` | Sending a project with its PDF as a file, adding it on another device, the replace question (Replace, Keep both, Cancel, Undo), a failed save, the Share fallback, crafted and oversized files, refusing wrong files |
| `10-security` | The Content-Security-Policy and safe PDF opening |
| `12-ocr-engine` | The scan reader (Tesseract.js in `lib/tesseract`) starts under the security policy and reads a line of text, with a confidence and box for every word |
| `13-scan-reading` | Reading a scanned pattern: the notice and Read this scan button, progress, Stop, what's saved (the reading next to the PDF, a summary on the project), tidying it away, highlighting your size from what was read, blue boxes where it wasn't sure, and sending it to another device (checked on arrival, Undo after Replace), with a stand-in reader |
| `14-ocrd-pdf` | PDFs the PC tool (or OCRmyPDF) already read: the attached reading or the Producer is recognized, the PDF's own text is used for highlighting, with the reminder, blue boxes, and "not checked yet" dots; an ordinary PDF isn't taken for a scan |
| `15-check-numbers` | The "check the numbers" screen: opens by itself for a read scan, lists size lists, fixes, and unsure places with pictures; Looks right, Save fix, Undo; checks kept after a reload, cleared with a new PDF, cleaned when loaded from a file |

## Writing a browser test

A browser test is plain JavaScript that runs inside the app page, with top-level `await`.
The app's own globals (`current()`, `viewer`, `findSizeHits`, …) and the helpers are available.

```js
// @viewport 1024x1366          (optional: the screen size; the default is a phone)

await newProject('Socks');
await plusRow(3);
eq(text('#row-count'), '3', 'three rows counted');

// ---- reload ----             (reloads the app here; everything after runs on the fresh page)

eq(text('#row-count'), '3', 'the count survives a reload');
```

Any uncaught error in the app also counts as a failure.

### Helpers

**Checks**
- `ok(condition, message)`
- `eq(actual, expected, message)`: compares as JSON
- `skip(message)`: notes something that couldn't be checked

**Waiting and the page**
- `wait(ms)`
- `waitFor(fn, ms)`: waits until `fn()` is truthy
- `q(selector)` and `qa(selector)`
- `text(selector)`: trimmed text, or null if the element is missing
- `typeInto(input, value)`: sets a value and fires `input`
- `pointer(type, x, y, id)`: makes a touch PointerEvent to dispatch, for drags and long presses

**App actions**
- `newProject(name)`
- `plusRow(n, selector)`
- `addCounter(fields)`

**Patterns**
- `fixture(name)`: loads a test PDF from `fixtures/`
- `realPattern(name)`: loads one of your patterns from `Patterns/`, or returns null if it isn't there
- `attach(file)`: attaches a PDF to the current project
- `chooseSize(index)`: picks your size
- `marksOnPage(n)`: renders page n (0-based) and returns its size hits
- `mine(hits)`: the texts of the hits that are your numbers

## Writing a unit test

Put pure logic (anything that doesn't touch the page) in a file like `sizes.js` that ends with
a `module.exports` guard. Then test it in `unit/`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../../sizes.js');

test('reads my size', () => {
  const hits = S.findSizeHits('K12 (14) 15 (16) 17', { count: 5, index: 2 });
  assert.equal(hits[0].text, '15');
});
```

## Test patterns

Real patterns are copyrighted, so they stay out of git (`*.pdf` is ignored). The fixtures
in `fixtures/` are tiny made-up PDFs that copy the tricky parts of real patterns. When you
find a pattern the app gets wrong, add the troublesome line to `make-fixtures.mjs` (or to a
unit test), rebuild the fixtures, and write a test for it.
