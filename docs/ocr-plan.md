# Plan: scanned patterns (OCR)

Instructions for a Claude session picking up this work. Read `CLAUDE.md` and `tests/README.md` first.

## Background

Stitch Keeper reads a pattern PDF's text with pdf.js (`pageText()` in `pattern.js`). It uses that text to:
- find size lists like `12 (14) 15 (16) 17`
- highlight your size and fade or hide the others
- let you tap a number to set up counters
- read the gauge

A **scanned** PDF has no text, just pictures of pages, so none of that works. `analyzePattern()` sets `pattern.noText = true` for these. One of the user's five patterns, `Patterns/SOS_Basic_Sock.pdf`, is scanned.

**Decision (updated with the user on 2026-12-02, replacing the earlier "PC only" decision):**
- **Everything lives in the app.** Users won't trust or want to run a separate tool, so the app reads scans itself, on the device, with Tesseract.js (the same Tesseract engine, built for browsers). It must work offline: vendor it in `lib/` like pdf.js, and cache it in the service worker.
- **The PC tool stays as an optional extra** (`tools/ocr_pattern.py`, done in step 1). It gives a slightly cleaner read (pages straightened, and cleaned if unpaper is installed) and writes the text into the PDF itself. Nobody has to use it.
- Both write the **same OCR data** (the `stitch-keeper-ocr.json` shape below), so the flags, banner, and check screen in steps 3–5 work the same whichever one read the scan.
- **Keep every word's confidence**, not just the unsure ones. The user wants to average them later and accept or reject changes based on confidence (see "Later" at the end).

**The main risk is wrong numbers that look right.** Tesseract misreads:
- ½ as `1/2`, `%`, `4`, or `Y2`
- brackets as `{`, `[`, `|`, `l`, or `1`
- `1`/`7`/`l` and `5`/`S` as each other

So everything OCR'd must be easy to check and fix. Places where the OCR was unsure must be **flagged on the page**.

## Ground rules

- Work in the numbered steps below, in order. Each step must leave the app working, with `node tests/run.mjs` passing. After each step, tell the user what's done and what's next.
- Add tests for each step: unit tests in `tests/unit/` for pure logic, browser tests in `tests/browser/` for UI. Add any new fixture PDFs through `tests/fixtures/make-fixtures.mjs` (made-up text only).
- Pattern PDFs are copyrighted:
  - Never commit them, or any OCR output made from them.
  - The OCR script writes into `Patterns/` (ignored by git) by default.
  - Fixtures and tests must use made-up lines, never text copied from a real pattern.
- No regex lookbehind in app JS (it breaks older iPad Safari).
- If you change app files, bump `CACHE_VERSION` in `sw.js`, and add any new app file to `APP_FILES`.
- If you change what `analyzePattern()` stores, bump `ANALYSIS_VERSION` in `pattern.js`.
- Commit only when the user asks. At the time of writing, the "Fade / Hide other sizes" work on branch `pattern-viewer` was finished, tested, and **not yet committed**. Check `git status` and ask before committing anything.

---

## Step 1: The PC OCR tool (done)

**Built on branch `ocr`, with these changes from the plan below:**
- Confidences come from **OCRmyPDF's own hOCR files** (`-k --pdf-renderer hocr`), not a second Tesseract pass. A second pass could read a word differently from the text layer (it read `75/25` as `75125`), so its flags didn't always match the text the app sees.
- `--clean` is used only when `unpaper` is installed (it has no Windows installer; Chocolatey has it: `choco install unpaper`). The tool also looks in Chocolatey's folder, since a terminal opened before installing doesn't have it on PATH.
- The JSON also keeps every word: each page has `"source"` (`"ocr"`, or `"text"` for a page that already had text and was kept), `"avg_conf"`, and `"all_words": [[text, conf, x, y, w, h], ...]`; the top level has `"avg_conf"` for the whole pattern. It's stored compactly (about 150 KB for a 12-page pattern).
- On the scanned sock pattern: average confidence 93.8, 4 sizes found, all 17 size lists with the right number of entries, 20 places flagged.

Create `tools/ocr_pattern.py` and `tools/ocr-pattern.bat`, in the same style as `tools/web_to_pdf.py` and `tools/web-to-pdf.bat`: a module docstring with usage, and a .bat you can double-click or drop a PDF onto.

**Usage:** `python tools/ocr_pattern.py INPUT.pdf [-o OUTPUT.pdf] [--open]`
- The default output is `Patterns/<name> (OCR).pdf`.
- Never overwrite the input.

**What it does:**
1. **Check the requirements first**, and if any are missing, print clear Windows install steps, then exit:
   - Python 3.10+
   - `pip install ocrmypdf` (this also installs `pikepdf`)
   - Tesseract: the UB Mannheim Windows installer, on PATH, with English data
   - Ghostscript: the official installer, on PATH
   Keep these steps in the docstring too.
2. **Run OCRmyPDF:**
   ```
   ocrmypdf --deskew --clean --rotate-pages --oversample 300 -l eng --output-type pdf INPUT OUTPUT
   ```
   - Use `--skip-text` so pages that already have text pass through unchanged.
   - If the PDF already has a bad text layer, retry with `--redo-ocr` and say so.
   - Don't use `--clean-final` (it alters the visible image).
3. **Find where it struggled** (see "Unsure areas" below), and write the results into the output PDF as an embedded file attachment named `stitch-keeper-ocr.json`, using `pikepdf`. Keeping it inside the PDF means there's still only one file to copy to the phone.
4. **Print a report:**
   - pages processed
   - each line that looks like a size list, by page
   - each unsure area: page, the text read, and why it was flagged
   The user checks this on the PC.
5. With `--open`, open the output PDF when done.

### Unsure areas

Get per-word confidence by running Tesseract on page images of the **output** PDF. The output is already deskewed, so its coordinates match the text layer.
- Render each page at 300 DPI (Ghostscript is already installed: `gswin64c -sDEVICE=png16m -r300`).
- Run `tesseract page.png - -l eng tsv`.
- Use the TSV rows with level 5 (words).

Flag a word or line when:
- its `conf` is below 75 and it contains a digit, a bracket, or `½¼¾`
- it contains a likely misread next to digits: `%`, `{`, `}`, `|`, `Y2`, `1/2`, `l` or `I` between digits, `O` among digits
- it's part of a size-list-like run whose number of entries differs from the pattern's size count (as in `findSizeHits` 'check')
- a page has very little text (fewer than 20 words), which means the page may be mostly unreadable

Merge flagged words on the same line into one area. The JSON looks like this (coordinates are fractions of the page, 0–1, measured from the **top-left**, the same way the app positions marks):

```json
{
  "version": 1,
  "tool": "ocr_pattern.py",
  "engine": "tesseract 5.x / ocrmypdf 16.x",
  "created": "2026-12-01T12:00:00Z",
  "pages": [
    { "page": 1, "words": 312, "unsure": [
      { "x": 0.12, "y": 0.41, "w": 0.30, "h": 0.02, "text": "12 (14) 15 {16) 17", "conf": 61, "reason": "low confidence; '{' next to digits" }
    ] }
  ]
}
```

**Tests:**
- A Python unit test file `tools/test_ocr_pattern.py`, run with `python -m unittest`. It tests the flagging rules and the JSON building on made-up TSV rows. It needs no Tesseract or Ghostscript.
- Add the Python test run to `tests/run.mjs` only if Python is available; otherwise skip it with a note.

**Before moving on:** run the tool on `Patterns/SOS_Basic_Sock.pdf` and show the user the report. Ask how well it read the pattern before building the rest. Don't commit the output.

---

## Step 2: Read scans in the app

When `pattern.noText` is true:
- Show a short notice in the viewer: "This is a scanned pattern, so its numbers can't be highlighted yet." with a **Read this scan** button. Don't mention the PC tool here; it can go in the README for people who want it.
- Change the size dialog text (`openSizeDialog`) to say the same, briefly, with the same button.
- **Read this scan** runs Tesseract.js on each page (render with pdf.js at about 300 DPI to a canvas, then recognize). **iPhone and iPad canvas limit:** `MAX_CANVAS_PIXELS` in `pattern.js` is 5 million pixels on iOS, and a Letter page at 300 DPI is about 8.4 million. On iOS, render at a lower DPI (about 230) or in strips, and check what that does to the confidence scores. Show progress ("Reading page 3 of 12…"), let the user leave and come back, and keep the app usable meanwhile (run it in a worker).
- Save what it read with the pattern, in the same shape as the PC tool's JSON (`source: "ocr"`, `avg_conf`, `all_words`, `unsure`), and use the same flagging rules. Port them from `tools/ocr_pattern.py` into a DOM-free file (like `sizes.js`) so they get unit tests. No regex lookbehind there.
- Make `pageText()` use the saved words for OCR'd pages, in reading order, so size lists, highlighting, and gauge work as they do for text PDFs.
- **Decided with the user (2026-12-02):**
  - **Where the reading lives:** in IndexedDB, next to the PDF (`pattern.js`, `PATTERN_DB`), **not** in the project object. The project object lives in localStorage (about 5 MB for everything) and `MAX_PROJECT_CHARS` (500 KB) rejects a project file whose project data is bigger, and a reading is about 150 KB for a 12-page pattern. Keep only a small summary on the project (`pattern.ocr`: tool, engine, average confidence, unsure areas). The app has no 20 MB limit: the only file limit is `MAX_FILE_BYTES` (60 MB) for project files, and a reading adds little next to the PDF.
  - **Backups and "send to device" include the reading,** carried next to the PDF in the bundle (like `bundle.pdf`), so the other device doesn't have to read the scan again. Validate it on import like any other file data (types, 0–1 coordinates, sizes). The user will test this on their devices: add it to `docs/device-checks.md` when built.
  - **Download:** Tesseract.js plus English data, downloaded once and cached for offline use, is fine. Flag it for refinement later (see "Later").

**Tests:** extend `06-sizes` or add a new browser test using `fixtures/scanned.pdf`. Tesseract.js may be too slow for the test runner: test the flagging rules as unit tests, and test the notice, progress, and saving with a stubbed recognizer.

---

## Step 3: Recognize OCR'd patterns, and flag unsure areas in the viewer

1. **Detect an OCR'd PDF in `analyzePattern()`:**
   - `doc.getMetadata()`: OCRmyPDF sets the producer and creator, so check whether they contain `ocrmypdf` or `Tesseract`.
   - `doc.getAttachments()`: look for `stitch-keeper-ocr.json`, and validate it defensively. It's a file, so treat it as untrusted: check types and clamp numbers to 0–1.
   - Store `pattern.ocr = { tool, engine, unsure: { [pageIndex]: [{ x, y, w, h, text, reason }] } }`. Keep it small.
   - Bump `ANALYSIS_VERSION`.
2. **Show a quiet banner** in the viewer for OCR'd patterns: "Text from a scan: check numbers against the page." Make it dismissible per project.
3. **Draw unsure areas as marks** on the mark layer, with a new class `size-mark ocr-unsure`. Style it in `styles.css` like the existing `check` mark, but in a distinct colour, and give it a title that explains it. Tapping one opens the fix dialog from step 5 (until step 5 exists, show a toast with the text read and the reason).
4. **Mark every 'mine' hit on an OCR'd page as unverified** until it's confirmed in step 5, for example with a small dot in the corner of the pink box.

**Tests:**
- Add a fixture to `make-fixtures.mjs`: a text PDF with producer `ocrmypdf` and an embedded `stitch-keeper-ocr.json`. If embedding a file is too awkward in the hand-built PDF writer, test the parsing with a unit test on a JSON object, and test the drawing by setting `current().pattern.ocr` directly in a browser test.
- Check that the banner appears, that unsure marks are drawn in the right places, and that bad JSON is ignored without errors.

---

## Step 4: Fix common OCR slips automatically

In `sizes.js`, add `normalizeOcrText(str)`. It returns `{ str, changes }`, keeping the string the **same length** wherever possible so positions (`pageText().map`) still line up. Where the length must change, keep a position map.
- Within a size-list-like run of digits: `{` or `[` before a digit → `(`; `}` or `]` after a digit → `)`; `l` or `I` between digits → `1`; `O` between digits → `0`.
- `1/2`, `1/4`, `3/4` right after a digit or space → `½`, `¼`, `¾`. This changes the length, so it needs the map.
- `%` or `Y2` directly after a digit, as in `42%` → `42½`. Only in size-list context, and always flag the area as unsure.

Apply it only to OCR'd patterns (`pattern.ocr` set), in `pageText()` or just before `findSizeHits`. Every automatic change also becomes an unsure area, so the user still sees and confirms it.

**Tests:** one unit test per rule, plus tests that ordinary text such as `K2tog`, `M1L`, `Round 1/2 of the yoke`, and `100%` wool is left alone.

---

## Step 5: The "check the numbers" screen (pops up after attaching a scanned pattern)

When an **OCR'd** pattern is attached (or re-analyzed and found to be OCR'd for the first time), open a full-screen dialog automatically: "Check the numbers in this scan". It can be reopened later from the viewer's ⋯ menu ("Check scanned numbers") and from a button on the step 3 banner.

**What it lists:** every size list found on every page, plus every unsure area. One row per item:
- **A picture of that part of the page.** Render the page with pdf.js to an offscreen canvas and crop to the area, with a little margin. This is what lets the user compare the scan with what was read.
- **The text the app read,** in an editable field. For a size list, show one small number field per size, labelled with the size names, so a wrong or missing entry is obvious.
- **Buttons:** "Looks right" and "Fix". Also "Not a size list", to ignore it.
- **Status:** unsure rows first and highlighted; confirmed rows collapse.
- **A way to add a missing list:** "Add a size list on this page". The user types the numbers, then taps the place on the page it belongs to. This is the manual fallback when OCR missed a list.

**Saving fixes:**
- Store them on the project, in `pattern.fixes = [{ page, start, end, text, confirmed: true }]` (character range in that page's text) or, for added lists, `{ page, x, y, w, h, entries: [...] }`.
- Fixes are small, so they live with the project in localStorage and are included in backups.
- Handle the new field in `normalizeProject()`. Patterns are currently stored as raw objects, so add a small normalizer for `pattern.fixes` and `pattern.ocr` that drops anything malformed.
- If this changes the saved data shape, bump `SCHEMA_VERSION` and add a `migrate()` step.

**Using fixes:**
- After `pageText()`, apply text fixes so `findSizeHits` sees the corrected numbers.
- Draw added lists as 'mine' marks at their saved positions.
- Confirmed items lose their "unverified" dot and their unsure mark.

**Also:**
- Tapping an `ocr-unsure` mark or an unverified number in the viewer opens this dialog, scrolled to that item.
- Re-attaching a different PDF clears `fixes`; re-analyzing the same PDF keeps them.

**Tests:**
- A browser test: the dialog pops up for an OCR'd fixture, lists the lists and unsure areas, fixes `{16)` to `16`, confirms, and survives a reload (use `// ---- reload ----`).
- Check that the fix changes which number is marked and offered when tapped, that an added list appears as a mark, and that the dialog doesn't pop up for normal text PDFs.

---

## When all steps are done

- Update `README.md`: a "Scanned patterns" section covering the PC tool, the flags, and the check screen. Update `tests/README.md` with any new test files.
- Run `node tests/run.mjs` (and the Python tests). All must pass.
- Tell the user what was done, how to use `tools\ocr-pattern.bat`, and the known limits, then ask whether to commit.

---

## Later: accept or reject by confidence

The user wants every word's confidence kept (done in step 1, and in step 2 for the app) so that later:
- the average confidence of a pattern, a page, or a size list can be shown
- changes (automatic fixes from step 4, or OCR'd numbers) can be accepted or rejected based on their confidence, for example auto-accepting very sure numbers and asking about unsure ones in the check screen

Work out the details with the user when steps 1–5 are done.

## Later: refine the in-app OCR download

The user is fine with Tesseract.js and its English data being downloaded once and kept offline, but wants it looked at again later. Ideas: download it only when the first scanned pattern is read (not with the app), offer "fast" vs "best" English data, and check how much space it takes on the iPad.

## Next session (left off 2026-12-02)

- Step 1 is done but not committed (branch `ocr`). All 347 tests pass.
- Start Step 2 in small pieces: (1) vendor Tesseract.js in `lib/` and cache it in `sw.js`, (2) port the flagging rules to a DOM-free JS file with unit tests, (3) the scanned-pattern notice and **Read this scan** button, (4) run the reading with progress and save it in IndexedDB, (5) use it for highlighting, and (6) carry it in backups and send-to-device.
- iPad: render pages at about 230 DPI or in strips to stay under `MAX_CANVAS_PIXELS`, and compare the confidence scores.
- Cozy Autumn Socks (too big for Claude's PDF reader in the audit): split it into page ranges with pikepdf, or render each page to a smaller PNG with Ghostscript, then read the pieces. Copy it into this worktree's `Patterns/` first; never commit it.
