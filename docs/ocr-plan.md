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
- The JSON also keeps every word: each page has `"source"` (`"ocr"`, or `"text"` for a page that already had text and was kept), `"avg_conf"`, `"all_words": [[text, conf, x, y, w, h], ...]`, and `"picture_words"` (the indices in `all_words` of words found in photos, left out of size lists, flags, and averages); the top level has `"avg_conf"` for the whole pattern. It's stored compactly (about 150 KB for a 12-page pattern).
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

## Progress on Step 2

1. **Done: Tesseract.js in `lib/tesseract`** (v7.0.0, its three LSTM cores, and English `4.0.0_best_int`; see its README). `startOcrWorker()` in `pattern.js` loads it. It's **not** in `APP_FILES`: it's downloaded the first time a scan is read (about 7 MB: one core plus the English data) and kept in its own cache (`OCR_CACHE` in `sw.js`), which app updates don't clear. It runs as a worker from its own file (`workerBlobURL: false`), because a blob worker would get the page's security policy, which blocks WebAssembly. Test: `12-ocr-engine`. In that test, Georgia's "(72)" was read as "(772)", a real slip for the flags to catch.
2. **Done: the flagging rules in `ocr.js`** (DOM-free, loaded after `sizes.js`), ported from `tools/ocr_pattern.py` with the same cases in `tests/unit/ocr.test.mjs`, plus `wordsFromTesseract()` (Tesseract.js's result → the same word shape) and `ocrBuildJson()` (`tool: "stitch-keeper"`). Its names start with `OCR_` / `ocr` so they can't clash with `sizes.js`. Change a rule in both files.
3. and 4. **Done: the notice, Read this scan, and the reading** (`readScan()` in `pattern.js`).
   - A scanned pattern shows a notice above its pages (`#scan-notice`; on iPad, its own row of the grid) with **Read this scan**. The size dialog says the same, with the same button.
   - While reading: "Reading page 3 of 12…", a progress bar, and **Stop**. One reading at a time. It carries on if you go back to the project, but not if the app is closed (then you start again).
   - Pages are drawn at 300 DPI, or at most 5 million pixels on iOS (about 230 DPI), one at a time.
   - The reading (`ocrBuildJson`, `tool: "stitch-keeper"`) is stored in IndexedDB under `ocr:<project id>`, next to the PDF. A new PDF, removing the PDF, or deleting the project removes it (`putPatternFile`, `deletePatternFile`, `reconcilePatterns`). `migrate()` replaces project ids starting with `ocr:`.
   - The project keeps only `pattern.ocr = { engine, created, avgConf, unsure }` (the number of unsure areas), checked by `normalizeScanSummary()` in `app.js`. It's a new optional field that older saves simply don't have, so `SCHEMA_VERSION` stays 3 (a bump would make older app versions refuse new backups).
   - Not yet: highlighting from the reading (piece 5), and undoing a "Replace" in a received project doesn't bring the old reading back (piece 6).
   - Test: `13-scan-reading`, with a stand-in reader. `12-ocr-engine` checks that a missing reader file fails quickly: Tesseract.js waits forever for missing language data, so `startOcrWorker()` fetches it first.
   - **First real run (2026-12-02), `SOS_Basic_Sock.pdf` on the PC in Edge:** 12 pages in 50 s. The text matches the PC tool's (page 4 even reads "I use" where the PC read "| use"), but:
     - **The app's confidences run lower**: average 78.8 against the PC tool's 93.8. On a plain text page, 90 against 94.3 for the same text. Gray and contrast tweaks barely change it (90.5), and nor does page mode 6. So **confidences from different engines aren't comparable**: the "accept or reject by confidence" thresholds need setting per engine (each reading records its `engine`).
     - **Photos turn into noise words**: the cover page has 268 words at 26 average and 23 flags; the PC tool, which cleans pages with unpaper first, has 18 words and 1 flag. The other photo pages get extra flags too. **Handled in piece 7 below.** Ideas: treat a line whose words are mostly low confidence and mostly not letters or digits as a picture (one "picture or unreadable" area, left out of the averages), or use Tesseract's own picture detection (block types).
4b. **Device checks** (move into `docs/device-checks.md` when this branch is merged; that file isn't on this branch):
   - On the iPad: read a scan once online, then turn on airplane mode and read another: it should work offline.
   - On the iPad: time the sock pattern (50 s on the PC) and check the app stays usable meanwhile.
   - On an older iPad without WebAssembly SIMD (Safari before 16.4), the reader still starts (it picks the plain core).
   - On the phone: the notice and its button fit, and Stop works.
   - On the iPad and the phone: highlighting on the read sock pattern lines up with the numbers when you zoom in and out.
   - Send a read scan from the PC to the iPad (share sheet or AirDrop) and to the phone (Quick Share or Drive): it opens with highlighting straight away, with no "Read this scan" notice.
   - On the iPad and the phone: the check screen's pictures are sharp enough to read, it scrolls smoothly with 30+ rows, and typing a fix doesn't hide the field behind the keyboard.
   - On the iPad (older Safari): the check screen opens for the sock pattern without running out of memory (each page is drawn once, at most 1400 px wide, then freed).
   - On the phone: "Place on the page" then a tap puts the label where you tapped, even zoomed in; pinching while placing doesn't place it.
   - On the phone: the quiet note with its two buttons (Check now, Later) fits without crowding.
   - On the iPad (16.4 or later): the screen stays on while a long scan is read. Lock it partway, unlock, and tap Read this scan again: it should carry on from the next page ("Carrying on: reading page N…").
   - On the iPad: tapping a field in the check screen doesn't zoom the page, the keyboard's return key says Done, and the field stays above the keyboard.
   - On the phone: the check screen's pictures are big enough to read, the ½ ¼ ¾ buttons are easy to hit, and the header (count, + Missed list, Done) wraps tidily.
5. **Done: highlighting from the reading.** `showPattern()` loads the reading with the PDF (`viewer.scan`). For a page that was read, `pageText()` builds the text from its saved words (`ocrPageText()` in `ocr.js`: words joined by spaces), and `rangeRects()` places marks from each word's box, taking its characters as equally wide. After a reading, the sizes and gauge are worked out from its text (`analyzeTexts()`), and `noText` stays true (it's still a scan). The size dialog then starts with "Read from a scan, so check your numbers against the page." Tests: `13-scan-reading` (sizes found, marks on the right words, after a reload too) and `ocr.test.mjs`. **Real run, sock pattern:** sizes S, M, L, and XL found; choosing M marks 16 numbers, and the box sits right on the M number in the cast-on line.
6. **Done: project files carry the reading.** `makeBundle()`/`readBundle()` carry `ocr` just before `pdf` (the PDF stays last for `bundleParts()`), and only with its PDF. `projectBundle()` sends it; `importProjectFile()` checks it with `ocrCleanReading()` (known fields only, places clamped, text cut short), works out the summary again from it rather than trusting the file's, and stores it with the PDF (`storePdf(id, pdf, reading)`). Undo after a Replace brings the old reading back. A reading that comes with a PDF that has its own text is dropped and deleted when the pattern opens. Backups hold no PDFs, so they hold no readings either: when a project's summary has no reading on the device, `loadScanReading()` forgets the summary and the notice offers to read the scan again. Tests: `13-scan-reading` (send, receive with a crafted reading, text PDF, replace and Undo, missing reading), `ocr.test.mjs`, and `transfer.test.mjs`.

7. **Done: photos.** `ocrPictureWords(words, pageW)` in `ocr.js` finds words in photos: a word below 85% sure is in a picture when, of the words within 4% of the page's width across and 1.5 line heights up or down (itself included, at least 3), half or more are below 50%. Then words close beside real text on the same line (at most 0.75 of a word's height apart) are brought back, and words beside those; only words with two letters or digits count as text here, since a photo can give a sure lone "A". Photo words stay in `all_words` with their confidences; the page lists them in `picture_words` (indices), and size lists, flags, averages, and the highlighting text (`ocrTextRows()`) leave them out. `ocrCleanReading()` keeps the list, renumbered. **Sock pattern (app reading, 2026-12-02):** page 1 keeps 35 of 268 words (17 still under 50%, against 234); page 6's average goes from 72.9 to 91.2; no real number is dropped (a stitch count in a size list beside a photo stays, and so does the size line on page 2). Fresh reading in the app: flags go from 100 to 41 across the pattern (cover page 23 to 5), the pattern's average from 78.8 to 90, and the same 16 numbers are highlighted for size M. `tools/ocr_pattern.py` has the same rules (`picture_words()`, `text_rows()`) and the same tests (`Photos` in `test_ocr_pattern.py`); on the sock reading both pick the same 768 words. Tests: `ocr.test.mjs` (two photo tests).

**Step 3, piece 1 done (for scans read in the app): unsure places drawn on the page.** `scanUnsureOf()` and `applySizeMarks()` in `pattern.js` draw each unsure area of a read scan as a blue box (`.size-mark.ocr-unsure`), with or without a size chosen, under the pink marks so your numbers still take the tap. A whole-page "very little text" area isn't drawn. Tapping a box shows a toast with what was read and why it was flagged (fixing comes in Step 5). Test: `13-scan-reading`. **On the sock pattern:** the boxes sit right on their words (heel turn "Row 1–4" lines are flagged because "Row 1: sl 1, k" was read as "1:51 1,k"). **Done (2026-12-03): photo leftovers aren't flagged.** `ocrInText()` (Python: `words_in_text()`) decides which words are part of the text: a word of about the text's height (0.6 to 2 times the median) that is at least 60% sure with two letters or digits, or that has six or more letters or digits, plus words linked to those along their line (at most 1.5 word heights apart). Only those are flagged. Sock pattern: 41 flags → 21, all on real text (the heel-turn rows, the size line, a stitch count beside a photo, and a short measurement alone on its caption line); both tools give the same flags. Also the marks layer is `aria-hidden`, so a screen reader can't reach the unsure places yet (the same is true of size marks).
**Done (2026-12-03): the quiet reminder.** Once a scan is read, `#scan-notice` turns into a quiet one-line note (`.scan-notice.quiet`): "Text read from a scan: check your numbers against the page. Blue boxes mark places the reader wasn't sure of." with an **OK** button that sets `pattern.ocr.seen` (kept by `normalizeScanSummary()`); a new reading brings it back. Test: `13-scan-reading`.
**Done (2026-12-03): the "not checked yet" dot.** Your numbers on a page read from a scan get `.unverified` (a small blue dot in the corner, and a title saying so). `scanHitUnchecked()` in `pattern.js` decides; Step 5's confirmations will clear it. Text PDFs have no dot. Test: `13-scan-reading`.
**Done (2026-12-03): PDFs already read by the PC tool.** `scanReadingInPdf(doc)` in `pattern.js` takes the attached `stitch-keeper-ocr.json` (up to 20 MB, checked with `ocrCleanReading()`, pages cut to the PDF's), or, for OCRmyPDF's output without it (Producer or Creator mentions OCRmyPDF or Tesseract), a reading with no words whose pages are all marked as read. `attachPattern()` stores it next to the PDF and sets `pattern.ocr`. For a PDF with text, a reading only ever comes from the PDF itself: `useOwnScanReading()` replaces whatever was stored when the pattern is re-analysed (so a project file can't pair a reading with a text PDF). Such PDFs keep their own text for highlighting (`scanGivesText()`); the reading gives the reminder, the blue boxes, and the dots (`scanPageRead()`). `ANALYSIS_VERSION` is 3, so PDFs attached before are checked again when opened. Fixtures `ocrd.pdf` and `ocrd-plain.pdf` (`makePdf()` can now set a Producer and attach files). Test: `14-ocrd-pdf`. **Real run:** `SOS_Basic_Sock (OCR).pdf` from the PC tool is recognized: 20 unsure places (19 drawn; page 1's is "very little text"), 17 numbers highlighted for size M, all with dots.
**Step 3 is done.**

**Step 4 done (2026-12-03).** `ocrFixSlips(text)` in `ocr.js` (not `sizes.js`: it sits with the other OCR helpers, DOM-free, unit tested in `tests/unit/ocr.test.mjs`). Rules: a brace next to digits becomes the bracket it pairs with ("{16)" → "(16)", "[sl 1, k1}" → "[sl 1, k1]"); "[14)" / "(18]" → round; "l" / "I" between digits → 1; "O" by digits → 0; "2 1/2" → "2 ½"; "%" or "Y2" after a digit → "½" only where that makes a size list. It returns `{ str, keep, span, changes }`; `fixScanText()` in `pattern.js` rebuilds the character map (a "½" for "1/2" maps to all three characters, as `[item, start, 3]`, which `rangeRects()` reads). Applied in `pageText()` to pages with `pg.fromScan` (read in the app, or by the PC tool), and in `scanTexts()` for sizes. Every change is drawn as a blue underline (`.size-mark.ocr-fixed`); tapping it says what was read and what it was taken as (`showFix()`). On the real sock pattern only one fix happens ("k1}" → "k1]"), and it's right. Tests: unit (each rule, ordinary text left alone), `13-scan-reading` (the fixture's "15 {16)" now gives "15"), and `14-ocrd-pdf` (the underline and its toast). 

**Step 5, piece 1 done (2026-12-03): the check screen.** `#check-dialog` (index.html), code under "Checking a read scan's numbers" in `pattern.js`:
- `scanCheckItemsOn(i)` lists a page's size lists (`ocrFindSizeLists` on the fixed text), automatic fixes not inside a list (with the rest of their word), and unsure areas (merged into a list they overlap; else matched to their text in the page; else look-only, `start: -1`). Doubtful rows first, then page order.
- Each row: a picture of that part of the page (`drawCheckPictures()`: one render per page, at most 1400 px wide, freed straight away; the crop is at least half the page wide so the zoom is about the same everywhere), the reasons, the text in a field, **Looks right** / **Save fix** (Enter does either), and once done a ✓ line with **Undo**. Header: "N of M checked", **Done**.
- Saved in `pattern.checks = [{ page (1-based), x, y, w, h, at, read, fixed|null }]` (`normalizeScanChecks()` in `app.js`, at most 1000; `SCHEMA_VERSION` 4). A new PDF starts with `checks: []`; re-analysis and re-reading keep them.
- Using them: `fixScanText(text, checks)` applies your fixes after the automatic ones (only the characters that differ, so the rest keeps its place; `ocrApplyEdits()` maps same-length changes character for character); `findReadAt()` finds the text again (its place, else the nearest copy within 300 characters). In `applySizeMarks()`, blue boxes, underlines, and dots inside a checked place (`scanBoxChecked()`) aren't drawn.
- Ways in: it opens by itself (`checkSoon()`) after a scan is read in the app or a PC-tool PDF is attached; the reminder's **Check** button; "Check the scanned numbers…" in the viewer's settings (only for a read scan); and **Check** on the toast for a blue box or underline, which scrolls to that row (`.check-row.focus`).
- Test: `15-check-numbers` (37 checks). Real run on a fresh PC-tool PDF of the sock pattern: 31 rows (17 doubtful), list in about 1 s, pictures in about 3 s, no boxes on photos.
- Not done from the plan: "Not a size list" (Looks right does the same job), and editable per-size number fields (one text field instead). 

**Step 5, piece 2 done (2026-12-03): a list the reader missed.** Under the rows, "A list the reader missed?": pick the page, type the list, **Place on the page**, then tap where it is (`startPlacing()` / `placeAddedList()`; the toast's **Cancel** or closing the pattern stops it). It's saved as a check with `added: true`, `read: ''`, and the typed list in `fixed` (kept by `normalizeScanChecks()`; `fixScanText()` and `scanBoxChecked()` skip it). With a size chosen, the page shows your number from it as a pink label at that spot (`.size-mark.added`, `addedNumber()` uses `findSizeHits()`); tapping it shows the list with **Remove**. The screen lists your added lists with **Remove** too. These labels aren't tappable for counters (there's no text behind them). Test: `15-check-numbers` (48 checks).

**README:** "Scanned patterns" section added (in-app reading, the PC tool, the marks, fixes, and the check screen).

**All five steps are done.** Left for the user: review (docs/review-checklist.md), the device checks below (4b, plus the new ones), and deciding whether to commit. Then "Later" items (accept or reject by confidence; refining the download).

**On merge:** `CACHE_VERSION` is v12 on this branch because `main` reached v11 meanwhile; check it's still above `main`'s. Move the device checks (4b) into `docs/device-checks.md`.

**Cozy Autumn Socks (checked 2026-12-02):** not a scan. It's a 5-page Word export with very large photos (that's the 25 MB), and pdf.js reads its text fine. It finds 2 sizes and all 11 size lists, but no size names ("Women's Medium (Large)") and no gauge ("9 stitches to 1”"). Both are already in `docs/round-2-plan.md` (Y5, and the size-name item), so nothing changes here. Its charts are pictures, so they can't be highlighted.

---

## Persona review (2026-12-03)

Six reviewers looked at the finished feature (database engineer, mobile app developer, William for security, software architect, UI designer, web designer); Elizabeth (knitter) goes last, once their notes and fixes are here. Each item: the concern, then the proposed fix. Nothing below is done yet unless it says so.

### UI designer
1. **High: the check screen opens by itself** a minute into a read, over the pattern and over the "Scan read" toast. **Fix:** don't auto-open; the reminder becomes "Scan read. N places to check against the page. [Check now] [Later]".
2. **High: pictures load late and rows jump** (canvas starts 300×150, then shrinks; the scroll to a focused row happens before). **Fix:** size each canvas to its box's aspect ratio before drawing (grey placeholder); scroll to the focused row again once its page is drawn.
3. **High: nothing moves on after Looks right / Save fix** (focus drops to the top). **Fix:** focus the next unchecked row's field and centre it; show "All checked. Your numbers no longer have blue dots." when done.
4. **Medium: adding a missed list closes the screen for good; the page dropdown is unneeded** (the tap says the page; PDF vs printed page numbers differ). **Fix:** drop the dropdown and accept a tap on any read page; reopen the screen where it was; a "+ Add a missed list" button in the sticky header.
5. **Medium: reasons read like debug output** ("low confidence", "'{' or '}' next to digits", "92% sure on average"). **Fix:** map reasons to plain words ("hard to read", "a { where a bracket should be", "may be ½"); toast "Read 12 pages."
6. **Medium: the dot and underline are never explained on screen**; the dot is colour only. **Fix:** one line in the check screen hint ("Blue means the scan reader: box = not sure, underline = fixed for you, dot = not checked yet"); better, the number dialog of a dotted number gets "Read from a scan. Does it match the page? [Looks right]".
7. **Medium: look-only rows have a field that can't be typed in**, explained only in a tooltip. **Fix:** visible hint text instead of the field.
8. **Medium: Remove (added list) has no Undo.** **Fix:** toast "Removed. [Undo]".
9. **Medium: blue reason text on dark mode is ~2.9:1**; the white 11px text on the pink label is borderline. **Fix:** a dark-mode blue variable (e.g. #8ab4f8); 12px and a darker pink (#b01e69).
10. **Low: screen readers**: count isn't a live region; 30 identical "Looks right" buttons; OK's hidden name doesn't contain "OK". **Fix:** `aria-live="polite"` on the count, `aria-describedby` to each row's reason, rename OK to Hide without a hidden name.
11. **Low: Done is a small plain button at the top**, unlike other dialogs. **Fix:** keep it in the sticky header, make it primary.
12. **Low: wording**: friendlier reminder ("This pattern was read from a scan. Check your numbers against the page."); shorter toasts ("Read as “k1}”, taken as “k1]”. [Check]"); a fix underline under a pink number can't be tapped (fine once item 6 exists).
- Ideas: a one-at-a-time mode ("12 left"); checking from the number dialog while knitting, with the big screen as an optional sweep; the word "check" is used for both the orange dashed "check it in the pattern" mark and the blue screen — maybe show odd-length lists on a read scan as check-screen rows instead.

### Database engineer
1. **High: unreadable saved data, or a restore, deletes PDFs and readings.** If loading fails, `loadState()` returns an empty state and `reconcilePatterns()` then deletes every stored PDF and reading with no project. A restore does the same to projects not in the backup, though `before-restore` keeps their data. This was already a problem on `main`, but now readings go too. **Fix:** skip the tidy-up when `loadProblem` is set. After a restore, tidy only once `before-restore` is cleared, or only keys older than N days.
2. **High: a check outlives the text it was made against.** `scanBoxChecked()` matches by box only.
   - After a re-read, a restore and re-read, or a rule change, a different number in a "Looks right" box shows as verified.
   - A fix whose `read` can't be found is dropped silently, but its box still hides the warnings.
   - **Fix:** store what the check was made against (e.g. `basis`: the reading's `created` and engine, or a hash of the page text). A check counts only if its `read` is found where its box is; otherwise it's stale and goes back to the top of the check screen.
3. **Medium: `at` mixes two versions of the text.** Rows get offsets from the text with your fixes; `fixScanText` applies them to the text without. After a fix that changes length, later offsets drift, and the "nearest copy within 300" fallback can pick the wrong "44". **Fix:** convert offsets back to the text without your fixes before saving, and store about 8 characters before and after for an exact match.
4. **Medium-High: the PDF and its reading aren't stored in one transaction.** This affects `storePdf()` and `attachPattern()`. If the reading fails, a Replace leaves the new PDF with the old pattern data and no reading. **Fix:** one IndexedDB transaction that puts the PDF and puts or deletes the reading.
5. **Medium: nothing ties the project's pattern data to its PDF.** Back up, change the PDF, then restore, and the old sizes and checks sit on the new PDF. **Fix:** a fingerprint (byte length plus SHA-256) in `pattern.file`, the PDF record, and the reading. On a mismatch, re-analyse and mark checks stale.
6. **Medium: a PC-tool reading is lost for good if storing it fails once.** The summary is set anyway, then cleared on the next open, and `useOwnScanReading` never runs again. **Fix:** when the reading is missing and the PDF has text, call `useOwnScanReading()` instead of clearing.
7. **Low: `readScan` race.** The PDF can be replaced between the check and `putScanReading`, leaving the old PDF's reading on the new PDF. A failed localStorage save leaves an orphan reading. **Fix:** a token in the PDF record, checked in the same transaction.
8. **Low: one check can hide unrelated marks inside its wide box** (an unsure area on the same line). **Fix:** link checks to items by (page, at, read), and use the box only as a tiebreak.
9. **Low: limits.** 1000 checks × 2 × 200 characters is about 450 KB, near the 500 KB project-file limit. Imported readings aren't cut to the PDF's page count. **Fix:** cap checks lower, or shorten their strings to about 60 characters; trim imported readings to `numPages` on open.
10. **Low: an older cached app refuses version 4 backups and project files.** That's safer than dropping `checks`, but needs a device check: update both devices before sending. The `transfer.js:10` comment still says `"schema": 3`.
- **Ideas:**
  - An optional "backup with readings" (about 150 KB each).
  - Check `navigator.storage.estimate()` before reading, and warn under about 20 MB free.
  - An `OCR_RULES_VERSION` on readings and checks, bumped when the fix, text, or photo rules change, so old checks get re-confirmed.

### Software architect
1. **High: an unmatched check still hides warnings** (same as database engineer #2). **Fix:** have `fixScanText()` return the checks it matched or applied, and let only those count in `scanBoxChecked()`. Unmatched checks show as "check again" on the screen.
2. **High: the check screen and the highlighting find size lists differently.**
   - The screen uses `ocrFindSizeLists`: 3 or more entries and 2 or more brackets.
   - Highlighting uses `findSizeHits`: 2-entry lists, "Sizes … only" sections, and loose lists.
   - So some dotted numbers have no row and their dot can never be cleared.
   - **Fix:** a "Looks right" in the number dialog for dotted numbers (smallest); better, when a size is chosen, add a row for every `findSizeHits` list.
3. **Medium: fragile pure logic sits untested in `pattern.js`** (`fixScanText`, `remapText`, `findReadAt`, `scanBoxChecked`, `unionBox`, and `boxesOverlap`). **Fix:** move them to `ocr.js` and unit test:
   - map entries are null or point inside their item
   - a fix that changes length
   - a fix inside an automatic fix
   - two copies of a list within 300 characters
4. **Medium: no shared fixture keeps the JS and Python rules in step.** Python's `\d` and `\b` match Unicode digits and letters, JS's only ASCII. **Fix:** `re.ASCII` in Python, plus `tests/fixtures/ocr-cases.json` (made-up words and their expected flags, photos, and lists) loaded by both test suites. The third copy of the list rule, in `sizes.js`, isn't covered by either.
5. **Medium: `pattern.js` is 1738 lines.** **Fix:** move reading, the notice, and storage to `scan.js`, and the check screen and placing to `check.js`. Load order: … pattern → scan → check → app. Add both to `APP_FILES` and bump `CACHE_VERSION`. Do it as a step that only moves code.
6. **Medium: hidden inputs and fake page objects.**
   - `pageText` reads `viewer.projectId`, and `pg.checks` is never set.
   - `sectionCarriedFrom` and `scanCheckItemsOn` build fake page objects.
   - **Fix:** pass `checks` explicitly, add `ensurePage(pg)`, and declare `placing` and `lastLongPress` in `viewer`.
7. **Low: marks point to items by array index**, which changes when the text is rebuilt. **Fix:** store the start position (or the check) on the mark.
- **Fine for now:**
  - Readings could move to their own IndexedDB store at the next database version.
  - Add a test for "replace or remove the PDF during a read".
  - `checkSoon` polls, but within limits.
  - `ocrInText`'s all-pairs loop is fine at today's sizes.
- **Ideas:**
  - Put the reading's `created` time on each check, so a check from another reading shows as "check again".
  - One list finder: `ocrFindSizeLists` built on `sizes.js`'s rule.

### William (security)
No XSS, prototype pollution, CSP gap, or secrets found. The realistic attacker is someone handing over a booby-trapped PDF or project file.
1. **Medium: a crafted reading can hang the app, on every launch.**
   - Up to 20,000 words × 200 characters per page are allowed. `ocrFixSlips`' overlap check (`add()` with `edits.some`) and `ocrApplyEdits` are quadratic.
   - The reading is stored, and the app reopens the pattern on launch, so the hang repeats.
   - **Fix:** tighten `ocrCleanReading` (about 300 pages, 3,000 words per page, 40 characters per word, a total character budget). Make edit merging linear, since matches come in order. Cap the text per page fed to the regexes (about 50 KB). Add a unit test where a crafted 20,000-word page must finish in under 1 s.
   - Idea: a "safe start" that opens the project list if the pattern view didn't finish loading last time.
2. **Medium: `docs/review-checklist.md` isn't in this branch's `.gitignore`.** *Checked:* it is ignored on this computer through `.git/info/exclude`, which worktrees share, and main's `.gitignore` has it, so the merge brings it. **Fix anyway:** add the line here, plus `*.hocr` and `stitch-keeper-ocr*.json` as insurance.
3. **Low-Medium: the PC tool.**
   - `python -m ocrmypdf` can load a planted `ocrmypdf.py` from the current folder.
   - A file name starting with `-` or `@` is read as an option.
   - **Fix:** `cwd=work`, `PYTHONSAFEPATH=1`, resolved paths, and `--` before them.
4. **Low: Ghostscript parses untrusted PDFs** (bypasses of `-dSAFER` have existed). **Fix:** say "keep Ghostscript updated" in the docstring, and check it's at least version 10.03.1.
5. **Low: `-o` can overwrite an existing PDF** silently. **Fix:** refuse unless `--force`, or add a number to the name.
6. **Low: nothing checks the vendored Tesseract.js files.** **Fix:** SHA-256 of each file in `lib/tesseract/README.md`, and a test that checks them.
7. **Low: a crafted reading in a project file can show plausible wrong numbers.** The dots and boxes already help. **Fix:** the reminder says the reading came with the file, and offers "Read this scan again here".
8. **Low: small validation gaps.** Cap a check's `page` to `pattern.pages`. Cap `pdf.name` length from a bundle. pdf.js decompresses attachments before the 20 MB check (accept that).
9. **Low: lines quoted from the real sock pattern in this file** (a cast-on line, a stitch count, and the heel-turn row). **Fix:** paraphrase them before committing if the repo is public. **Done:** replaced with made-up numbers and wording.

### Web designer
1. **High: `CACHE_VERSION` is v12 on both `main` and this branch** (*checked: true*). Installed copies wouldn't update after the merge. **Fix:** bump to v13 now, and check again at merge.
2. **Medium: the first read downloads the English data twice, and the cache write can be lost.**
   - The pre-check fetch is cancelled, but the service worker keeps downloading. `cache.put` isn't inside `event.waitUntil`, so iOS can stop the worker before the files are stored.
   - **Fix:** in `sw.js`, de-duplicate requests already in flight, and wrap the put in `waitUntil`. Confirm offline reading on the iPad.
3. **Medium: blue text in dark mode is about 3:1** (as UI #9). **Fix:** a `--scan` token (`#1967d2` light, `#8ab4f8` dark) for `.check-why` and `.check-row.unsure`. Marks on the page keep the fixed blue.
4. **Medium: focus is lost after every check, and rows jump** (as UI #2 and #3). **Fix:** focus the next row's field; reserve each canvas's size from `it.box` before drawing; scroll again after the focused page is drawn.
5. **Medium: every open re-renders every page.** **Fix:** keep the items and pictures while `viewer.scan` is unchanged, and draw the focused page first.
6. **Medium: the missed-list form has no visible labels.** **Fix:** real `<label>`s.
7. **Low: the progress live region is chatty.** `role="status"` covers the whole notice, and the text is rewritten on every progress message. **Fix:** write the text only when it changes, and move `role="status"` to `.scan-status`.
8. **Low: `100dvh` needs Safari 15.4 or later.** **Fix:** add a `100vh` fallback line before it. When a field gets focus, scroll it to the centre, since the iOS keyboard can cover it.
9. **Low: content shows beside the sticky header.** **Fix:** negative side margins and a bottom border on `.check-head`.
10. **Low: the new inputs override the shared input style, and `var(--bg, #fff)` does nothing.** **Fix:** drop the overrides, and add `select:focus-visible`.
11. **Low: tappable marks are hidden from assistive tech.** That's acceptable as long as the check screen lists every one; keep it that way.
- Ideas: on the iPad, the check screen as a side panel beside the pattern; cache the cropped pictures as WebP in IndexedDB.

### Mobile app developer
1. **High: a fix typed as "42 1/2" doesn't count.** Phone keyboards have no ½ key, and `sizes.js` only understands "½". The same goes for added lists. **Fix:** run typed fixes and lists through the "1/2 → ½" rule before saving, or put a "½" button beside the field.
2. **High: a long read on the iPad is lost if the screen locks or the app is left.**
   - The wake lock only follows the "Keep screen on" toggle, and iPadOS 15 has no wake lock at all. Without SIMD, a read can take minutes.
   - **Fix:** hold a wake lock during `readScan` regardless of the toggle; say "Keep this screen open" in the notice; save each finished page (e.g. `ocr-partial:<id>`) so a restart carries on.
3. **Medium: a press and hold while placing a list moves the bar.** It also replaces the "Tap where…" message, losing its Cancel, and may place the list too. **Fix:** skip the long press in `pagesPointerDown` while placing; ignore clicks shortly after a pinch.
4. **Medium: the pictures are too small on a phone.** Half the page at about 290 px wide makes 10 pt text about 9 to 10 px, and the 30vh cap shrinks them further. **Fix:** on narrow screens, use about 0.3 of the page, rendered at a higher scale (a viewport with an offset); tap a picture to see it full screen.
5. **Medium: rows jump while pictures load** (same as UI #2 and web #4).
6. **Medium: the keyboard covers the fields**, especially the add-list field at the bottom. **Fix:** `interactive-widget=resizes-content` in the viewport meta tag (this affects the whole app); on `focusin`, wait about 300 ms, then scroll the field to the centre.
7. **Medium: buttons are about 34 px tall.** `.btn.small` is used in the check screen and the notice. **Fix:** a 44 px minimum height there; a bigger invisible tap area for the pink added label.
8. **Low: typing settings on the fields.** **Fix:** `autocorrect="off"` (iOS ignores `spellcheck`) and `enterkeyhint="done"`. Keep the text keyboard, since number pads have no brackets.
9. **Low: the reader's cache write isn't in `waitUntil`** (same as web #2).
10. **Low: canvases aren't freed on Stop or errors**, nor the row pictures when the screen closes. **Fix:** `try/finally`, and free them on the dialog's `close`.
- **Device-only checks:**
  - Offline reading on iPadOS 15 with the plain core: are the worker's `importScripts` requests cached?
  - Memory during a read, with the viewer's canvases, the page being read, and Tesseract together on a 2 GB iPad.
  - `<dialog>` needs iPadOS 15.4 or later: confirm the iPad's version.

### Summary: what to fix first (my proposal)
Many reviewers found the same things. In order:
1. **Quick and important:**
   - Bump `CACHE_VERSION` to v13 (web #1).
   - The `.gitignore` lines (William #2).
   - Typed "1/2" → "½" in fixes and added lists (mobile #1).
   - No long press while placing (mobile #3).
   - Tighter reading limits and linear edit merging, to prevent a hang (William #1).
   - The service worker's cache write and de-duplication (web #2, mobile #9).
2. **Checks that can't go stale** (database #2, #3, #8; architect #1, #7):
   - Each check stores what it was made against (the reading's `created` time, plus the text around it). Offsets are kept in the text without your fixes.
   - Only checks that match hide marks. Stale ones return to the top of the screen as "check again".
   - Move the pure helpers to `ocr.js` with unit tests (architect #3).
3. **The check screen's flow** (UI #1-#8, web #3-#6 and #9-#10, mobile #4-#8):
   - No auto-open: a "Check now / Later" note instead.
   - Reserve each picture's size; focus the next row after each check; "All checked".
   - Plain-word reasons; a hint explaining the three blue marks; visible labels; 44 px buttons.
   - Dark-mode blue; adding a missed list from the header without a page dropdown, returning to the screen.
   - Keep the pictures between opens; bigger pictures on phones.
4. **Every dot can be cleared:** "Looks right" in the number dialog for a dotted number, and rows for every list `findSizeHits` finds (architect #2, UI #6).
5. **Storage safety:**
   - No tidy-up after a failed load (database #1, an older bug, already on main).
   - Store the PDF and its reading in one transaction (database #4).
   - Pull the PC tool's reading out of the PDF again if it's missing (database #6).
   - A PDF fingerprint (database #5).
6. **Long reads on the iPad:** a wake lock, plus saving each finished page so a read can resume (mobile #2).
7. **PC tool hardening:** William #3-#5.
8. **Later or ideas:**
   - Split `pattern.js` (architect #5).
   - A shared JS/Python fixture (architect #4).
   - Tesseract file hashes (William #6).
   - A side panel on the iPad.
   - A one-at-a-time mode.
   - Backups with readings.

### Elizabeth (knitter)
She likes the picture above what was read, and that the marks are honest about guesses. She reviewed from the code and docs; the page images didn't render for her.
1. **Big: "%" isn't always ½.** Faded ¼ and ¾ also look like "%" ("34¼ (36¾)" → "34% (36%)"), and "1l2" may be "1/2" rather than "112". **Fix:** don't guess silently. In the check row, offer big **½ / ¼ / ¾** buttons, and ask "112 or 1/2?".
2. **Big: she checks every size but knits only one.** **Fix:** choose the size first. Each row shows "Size M: **63**" big, with that number boxed in the picture: one tap if it matches, one small field if not. This is the plan's per-size fields, done the knitter's way.
3. **Big: numbers outside size lists go unwatched and become counters.** "every 4th row" or "rep 6 times" read sure but wrong slip through, and tap-to-use turns them into counters. **Fix:** on a read scan, the number dialog shows the little page picture with **Looks right** (ties in with UI #6 and architect #2).
4. **Worth fixing: sense-check lists.** Counts usually climb with size: flag a dip like "48 (54, 12, 66)" or a tenfold jump like "20.5 (205, 23)". Also check inches against centimetres (cm ≈ 2.54 × in). Don't flag a steady descent ("every 6th (5th, 4th)").
5. **Worth fixing: chart and picture pages.** The "very little text" area flags the whole page, and it adds an unanswerable row. **Fix:** one quiet line ("Looks like a chart or picture; nothing to read here."), with no frame and no row.
6. **Worth fixing: her own pencil marks** (a circled size, crossed-out numbers). **Fix:** the plan's **Not a size list / Ignore** button.
7. **Worth fixing: vintage size lines** ("To fit bust 32 (34, 36, 38) in", "Directions are for size 12; changes for sizes 14 and 16 are in parentheses"). **Fix:** take size names from those (in `sizes.js`), so she can pick "36 bust", not "third".
8. **Small: no "Can't tell".** **Fix:** a button that keeps the dot, for checking at the needles later.
- **Cases to test** (made up; add to the fixtures):
  - `34% (36%, 39%)` for `34¼ (36¾, 39¼)`: ask about each, don't make them all ½.
  - `1/2 (3/4, 1, 1 1/4)`: a fraction with no digit and space before it should still become ½ inside a list, giving 4 entries.
  - `2 (O, 2)`: an "O" alone between a bracket and a comma should become 0.
  - `38 (395, 40.5)` against inches: flag it.
  - "Directions are for size 12. Changes for sizes 14 and 16 are in parentheses." then "Cast on 88 (96, 104) sts.": sizes 12, 14, and 16.
- **Wish list:**
  - Check as you knit: when the bar reaches a line with a dotted number, a gentle "glance at this one against the page".
  - For a missed list, tap the printed number and type just your number.
  - A "just my numbers" card: every number for your size, in page order, in big type.
  - Your own deliberate changes in a different colour from scan fixes.

**How this changes the fix order:** Elizabeth #2 and #3 reshape item 3 of the summary: make the check screen size-first, with a picture in the number dialog. #1 (no silent ½) and the `O` and fraction cases join the quick fixes in item 1.

## Fixing what the review found (2026-12-03)

**1. Quick fixes: done.**
- `CACHE_VERSION` v13.
- `.gitignore`: `docs/review-checklist.md`, `*.hocr`, and `stitch-keeper-ocr*.json`.
- `sw.js` `fromNetwork(request, cacheName, event)`: fetches a file already in flight once, and holds `event.waitUntil` until it's cached (test in `12-ocr-engine`).
- Hang protection:
  - `ocrCleanReading` limits are now 500 pages, 5000 words per page, 60 characters per word, and 3 million characters in all.
  - Edit overlaps use `ocrEditMarker()` (linear time); the "½ in a list" pass is linear.
  - Unit test: crafted pages full of slips and almost-lists finish in under 1.5 s each.
- Fractions you type: `ocrTypedFractions()` turns "42 1/2", "42-1/2", and "1/2" into ½, in fixes and added lists.
- An O alone in a list ("2 (O, 2)") becomes 0.
- Fixes record `choices`: % → ½, ¼, or ¾; l → 1 or /. The check screen will offer them.
- No long press (bar move) while placing, and no placing right after a pinch.

**2. Checks that can't go stale: done.**
- Each check now keeps `basis` (the reading's engine and created time), `before`/`after` (8 characters on each side), and `at` in the text with the automatic fixes but *without* your fixes (`text.auto`). A place that could only be looked at gets `look: true`.
- `matchScanCheck()` in ocr.js finds a check again, or returns -1 when it came from another reading, or when what was read there (or around it) changed. Checks from before this change (no context) use the old nearest-copy search.
- Only matching checks (`text.checked`) hide dots, fix underlines, and unsure boxes. A stale one shows in the check screen as "checked before, but the reading has changed since: check again", and is replaced when you check it again.
- Moved to ocr.js, with unit tests: `fixScanText`, `remapText`, `findReadAt`, `scanBoxChecked`, `unionBox`, `boxesOverlap`, `scanBasis`, `matchScanCheck`, and `toAutoPos`.
- The normalizer in app.js keeps `basis` (≤140), `look`, and `before`/`after` (≤20, only as a pair). No schema bump: the fields are optional.

**Also from item 1:** a bare fraction as an entry ("1/2 (3/4, 1, 1 1/4)") becomes ½ when it makes a size list. `OCR_BRACKET_LIST` now accepts a list that starts with a fraction.

**3. The check screen redesign, in pieces:**
- **3a, done:** no auto-open (`checkSoon` removed). The toast after a read says "Read N pages. Check your numbers against the page before you knit them. [Check now]". The reminder above the pages has **Check now** and **Later** (Later is the old OK).
- **3b, done:**
  - Reasons are in plain words (`ocrPlainReason()` in ocr.js, for this app's and the PC tool's reasons): "hard to read", "a { or } where a bracket should be", "read as “{”, taken as “(”".
  - Each picture's room is kept before it's drawn (`checkCrop()` and the page's shape). The place you came for is drawn first and scrolled to again.
  - After Looks right or Save fix, the next unchecked row gets the focus. "✓ All checked…" shows when none are left.
  - Visible "What the page says" labels; `autocorrect="off"`, `enterkeyhint="done"`, and `aria-describedby` to the reason; 16 px text in fields (no iPad zoom); 44 px buttons.
  - Look-only rows have a sentence instead of a read-only field.
  - A hint explains the box, the underline, and the dot. The count is `aria-live`. Done is primary.
  - `--scan-blue` is lighter in dark mode, with a `vh` fallback before `dvh`.
- **3c, done:**
  - With no size chosen, the screen starts with "Choose your size first" (choosing one reopens the screen's rows). With a size, each list row shows "Your size (M): **63**" big, and that number is boxed in pink in the picture.
  - A fix that could be something else shows buttons: "“34%” could be: ½ ¼ ¾", or 1 and / for "1l2". Tapping one changes the line; Save fix keeps it.
  - **Can't tell** saves `later: true`: the row says "Left for later", the blue marks stay, and it isn't counted as checked. **Not part of the pattern** saves `ignore: true` and hides the marks. The end note says how many were left for later.
  - New made-up fixture `ocrd-guess.pdf` ("34% (36%)" and "1l2").
- **3d, done:** "+ Missed list" in the header goes to the field. No page dropdown: the tap on any page says where. After placing (or Cancel), the check screen comes back where it was (`backToCheck`). Remove has Undo.
- **3e, done:** pictures are kept per open pattern (`checkPictures`, at most 300, cleared in `closePatternDoc`), so the screen opens straight away the second time. On a phone (under 600 px wide) a piece is at least a third of the page wide instead of half, so the text is bigger. Also fixed: the dialog's late `close` event no longer clears a screen that was just reopened.

**4. Every dot can be cleared: done.**
- Tapping a dotted number: the number dialog has "Read from a scan. Does 44 match the page?" with the piece of the page (your number boxed in pink), **Looks right**, and **Fix it…** (opens the check screen at that place). `fillNumberScanCheck()`; `saveCheck` works without a row.
- With a size chosen, the check screen also gets a row for any list your numbers come from that `ocrFindSizeLists` missed (from `findSizeHits`). No browser test for this yet: I couldn't make a short line that one finds and the other doesn't.

**5. Storage safety: done.**
- `reconcilePatterns()` tidies nothing when the saved projects couldn't be read (`loadProblem`) or while a `stitch-keeper:unreadable-…` copy is kept, and never removes the PDFs and readings of projects in `stitch-keeper:before-restore`. **This bug is on `main` too** (it's older than OCR), and this branch fixes it there on merge. One trade-off: while an unreadable copy is kept, stray PDFs aren't tidied.
- `putPatternFile(id, file, reading)` stores the PDF with its reading (or drops the old one) in one transaction. `attachPattern` and `storePdf` use it.
- A PC-tool PDF whose reading went missing gets it back: `loadScanReading` keeps the summary for PDFs with text, and `showPattern` calls `useOwnScanReading`.
- `pattern.fingerprint` (byte size plus the first 12 bytes of SHA-256, from `pdfFingerprint()`): set on attach and on first open. On a mismatch (a backup restored after the PDF was replaced), the details are read again.
- Readings are cut to the PDF's page count on open; checks past the last page are dropped by `normalizePattern`.
- Not done (low): the `readScan` race (database #7), and shorter strings in checks (database #9; 1000 checks still fit).

**6. Long reads on the iPad: done.**
- After each page (but the last), the pages read so far are stored under `ocr-part:<id>` with the PDF's fingerprint and the engine. The next read of the same PDF carries on ("Carrying on: reading page 4 of 12…"), and Stop keeps them too. They're dropped when the read finishes (in the same transaction that stores the reading), on a new PDF, on delete, and by `reconcilePatterns` for deleted projects.
- `holdScreenOn()` asks for a screen wake lock while reading (iPadOS 16.4+), asks again when the app comes back to the front, and lets go at the end.
- New made-up fixture `scanned-two.pdf`.

**7. PC tool hardening: done.**
- `ocrmypdf_command()` puts `--` and full paths before the two files. OCRmyPDF runs with `cwd` set to the work folder and `PYTHONSAFEPATH=1`. Ghostscript gets the full path and runs in the work folder.
- `output_path()`: `-o` refuses an existing file unless `--force`; the default name gets a number ("(OCR 2)") if it's taken.
- `warn_old_ghostscript()` warns below 10.03.1; the docstring and README say to keep it updated.
- 4 new Python tests (`Hardening`). A real run on `scanned.pdf` worked, and a second run refused to overwrite.

**8. Smaller items: mostly done.**
- Chart and picture pages: `scanLittleText()` adds one quiet note on the page ("Looks like a chart or picture…"), with no frame and no row. Browser test in 13.
- Sense-checking lists (Elizabeth #4): `ocrListOddity()` flags a dip or a tenfold jump ("48 (54, 12, 66)", "20.5 (205, 23)", "38 (395, 40.5)") but not a steady fall. `ocrUnitMismatch()` flags inches and cm that don't agree (cm ≈ 2.54 × in, 8% leeway). Both add a reason to the list's check row. Unit tests.
- Vintage size lines (Elizabeth #7): `vintageSizeNames()` in sizes.js reads "To fit bust 32 (34, 36, 38) in" (names "32 bust" and so on) and "Directions are for size 12. Changes for sizes 14 and 16…". ANALYSIS_VERSION is now 4, so saved patterns are re-read. Unit tests.
- Elizabeth's cases: all five are unit tests now (½/¼/¾ choices, a lone fraction list, "2 (O, 2)", "38 (395, 40.5)", and the "Directions are for size 12" line).
- transfer.js: the format comment says schema 4, and a bundled PDF's name is cut to 200 characters (blank gets "pattern.pdf"). Unit test.

- William #7: a reading received in a project file is marked `fromFile` in its summary (normalizeScanSummary keeps it). The reminder adds "The reading came with the project file, from another device." and a **Read it again here** button. Reading it here clears the mark. Browser test in 13.

**Found in use (2026-12-03): the PC tool run on a PDF that isn't a scan.** The October Pullover already has text, so OCRmyPDF skipped every page, and the report said "Couldn't tell how many sizes this pattern has". Its copy, attached in the app, was also called "read from a scan".
- The tool now stops when every page already has text (`pages_without_text()`), says the PDF isn't a scan and should be attached as it is, and makes no new PDF (`--redo-ocr` still forces a read). When only some pages were read, the report says sizes aren't worked out here instead of "Couldn't tell".
- `scanReadingInPdf()` ignores an attached reading with no page read (`source: 'ocr'`), so such a PDF is an ordinary one.
- Tests: `NotAScan` (Python), and the made-up fixture `ocrd-text.pdf` in browser test 14. A real run on the October PDF gave the new message.

**Fix order done (items 1 to 8).** Left for later, not started: split pattern.js, a shared JS/Python fixture, SHA-256 hashes of the Tesseract files (William #6), the readScan race, and shorter strings in checks.
