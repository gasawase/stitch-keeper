# Plan: fixes from the pattern audit

Instructions for a Claude session picking up this work. Read `CLAUDE.md`, `tests/README.md`, and
[`docs/pattern-audit.md`](pattern-audit.md) (the findings) first.

## Where things stand (2026-12-01)

- The audit is done. `docs/pattern-audit.md` has the summary table, the problems with files and
  pages, and the fix list. **No app code has been changed yet.**
- Work happens in the worktree `C:\Users\ThePa\Documents\GitHub\stitch-keeper-pattern-audit`
  (branch `pattern-audit`, made from `main` at `433dc48`). `Patterns/` there is a junction to the
  main folder's `Patterns/`, so `realPattern()` works in tests.
- Nothing is committed. Commit only when the user asks.
- The temporary scan test was deleted. To scan again, the scripts are described under
  **Re-running the audit** below.

## Questions for the user (answer these first)

1. **Which fixes, and in what order?** The suggested order is below (fix 1 first: it stops wrong
   numbers being shown as yours). The user may pick all, some, or a different order.
2. **Fix 1.2, the safety net:** when a list carries on past what was matched, should the matched part
   be flagged *check* (orange, "check it in the pattern"), or not marked at all?
3. **Fix 1.4, heading against lists:** when the heading names 10 sizes but every list has 9 (pippi),
   use 9 and drop the names (the dialog says "size 5 of 9"), or keep the heading's names and
   flag the mismatch in the size dialog?
4. **Fix 3, stitches-only gauges** (e.g. "21 sts to 10 cm", no rows): store them with rows unknown,
   or keep ignoring them? This depends on whether the gauge calculator can work without rows.
5. **Fix 5, nearly empty PDFs:** OK to treat a PDF with under ~200 characters in all, not counting a
   "Saved from …" line, as unreadable (like a scanned one)?
6. **The two blank web saves** (`Better Dorm Boots`, `Clover Tweed Dishcloth`): will the user
   re-save them with `tools/web_to_pdf.py` (or `--full`), or should Claude look at why the tool
   captured nothing?
7. **Add `freckle_sweater_pattern.pdf` to `docs/ocr-plan.md`** as a second scanned pattern next to
   `SOS_Basic_Sock.pdf`?

## The fixes, in suggested order

Each numbered item is one small step that leaves `node tests/run.mjs` passing.

### 1. Stop false and partial marks (most serious)

1. **Grouped lists as one list.** When a run of numbers carries on past a size list in groups,
   read it all as one list, and count all the entries when working out the size count:
   - `a (b) c (d), e (f) g (h), …` (Nova, Haze)
   - `a (b, c, d) (e, f, g, h)` (Hold the Line, La Rentrée yarn line)
   - `a (b, c, d) {e, f, g} [h, i, j]` (Summer Lace Cami)
   - `a (b, c, d) [e, f, g]` (Simple Summer Tweed)
   - `a, b (c, d, e, f){g, h, i, j}` (Summer Secret Crop)
   The size names come in the same shapes (`XS (S M L) [XL XXL XXXL]`), so `readLabels` needs the
   same groups. Haze and Nova also need single letters A–L as size names after "Size(s)" (see fix 2).
2. **Never mark part of a longer list.** If a matched list is straight away followed by another
   bracket group of numbers, flag it or don't mark it (question 2). Also make a "Sizes … only"
   section skip lists that are part of a longer one (the Hold the Line grey "not your size" marks).
3. **Numbered-step stitch counts.** Don't read `1: k10 (10) 2: …` (a bracketed number right before
   the next step number) as a size list, and don't let those lists set the size count (pocket chicken).
4. **Lists win over a disagreeing heading** (pippi; question 3).
5. **Raise `MAX_SIZES`** in `sizes.js` from 15 to about 20 (HARVEST has 19).

### 2. More size names

- Single letters A–L after "Size(s)" in a bracketed list; `SM`, `ML`; slash pairs like `S/M`,
  `L/1X`; words: Mini/Medium/Jumbo/Large, baby/child/teen/adult.
- One-line UI fix: `pattern.js` line 831 says "Highlighting size size 2 of 3" when the sizes have
  no names (`sizeLabel()` already starts with "size").

### 3. More gauge styles (`parseGauge` in `sizes.js`)

- A decimal (a needle size like `4.5 mm`) between the rows and the measurement (Haze, Nova)
- `+` between sts and rows, and "about 4 in." (Folklore)
- The measurement first: `10 x 10 cm = 15 sts x 21 rows` (Summer Lotus)
- Per inch, in separate sentences: `8.5 sts per inch … 12 rows per inch` (Decathlon)
- Stitches only, maybe (question 4): Cozy Autumn, Tip Top, Crème Brûlée (a range)

### 4. More list styles

- Slash lists `9 / 9 / 10 / 10`, only when the size names are written with slashes too (Decathlon)
- Plain comma lists with exactly one entry per size, e.g. 7 numbers for 7 sizes then "sts" (Lopi)
- "number (size name)" lists: `112 (baby), 120 (child), …` (Sockhead)
- Size tables (Lopi): harder, so leave them for later unless the user wants them

### 5. Nearly empty PDFs count as unreadable (question 5)

`analyzePattern()` in `pattern.js` sets `noText` when there are 80 characters or fewer in all.

### 6. Smaller fixes

- A list straight after a bracketed colour code, e.g. `(107) 3 (3, 3, 4, 4, 5)`: `TAIL_OF_LIST`
  wrongly treats it as the end of another list (Summer Lotus)
- `Small size: … | Large size: …` as two sizes (Dahlia)
- `Size 1: … Size 2: …` lines marked as yours or not yours (La Rentrée p4)

## Rules for every step (from CLAUDE.md)

- Add a unit test (`tests/unit/`) or fixture (`tests/fixtures/make-fixtures.mjs`) for each fix. Use
  **made-up lines that copy the shape** of the problem, never real pattern text.
- No regex lookbehind (`(?<=` / `(?<!`).
- Bump `CACHE_VERSION` in `sw.js` (now `stitch-keeper-v9`) when app files change, and
  `ANALYSIS_VERSION` in `pattern.js` (now `2`) when detection changes what `analyzePattern` stores.
- After the fixes, add these to `tests/browser/07-real-patterns.test.js`: `Nova_Sweater`,
  `Hold_the_Line`, `pocket_chicken` (one size, no marks), `pippi_pullover`, `Decathlon_Socks`,
  `freckle_sweater` (scanned), and `La_Rentree`.
- Keep a personal testing list in `docs/review-checklist.md` as fixes land, and tell the user when
  items are added. **Watch out:** the `.gitignore` rule for that file is only in the main folder's
  uncommitted changes, not on this branch yet. Until it is, make sure it never gets staged.
- After each step, tell the user what's done and what's next.

## Re-running the audit

The scan scripts were kept only in a temporary folder, so here is how they worked. This is enough
to rebuild them:

- A generated `tests/browser/zz-audit.test.js` with one part per PDF, split by
  `// ---- reload ----` so each PDF gets its own 180 s limit. Each part does
  `newProject` → `attach(realPattern(f))` → `chooseSize(middle)` → `marksOnPage(i)` for every
  page, and reports the results as `ok(true, 'AUDIT ' + JSON.stringify(...))`.
- Run it with `node tests/run.mjs zz-audit --verbose > out.txt`, and pull out the `AUDIT {...}` lines.
- Don't call `removePattern()` in the test: its `confirm()` box freezes the headless browser.
- Write regexes with `String.raw` in a file. Typed straight into the shell, the backslashes get lost.
- Delete the `zz-*` tests afterwards.
