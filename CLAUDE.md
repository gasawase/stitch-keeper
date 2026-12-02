# Stitch Keeper: notes for Claude

A personal knitting PWA (row counter + PDF pattern viewer). Vanilla JS with no build step; scripts load in order `sizes.js` → `pattern.js` → `app.js` and share globals. See README.md for features and layout.

## Every change
- Add or update tests in `tests/` for every new feature or fix (see tests/README.md). Pure logic goes in a DOM-free file like `sizes.js` with unit tests; UI gets a browser test.
- Run `node tests/run.mjs` before saying a change is done, and before any commit. All checks must pass.
- When a real pattern is handled wrongly, copy the problem line into a fixture (`tests/fixtures/make-fixtures.mjs`) or a unit test, so it stays fixed.

## Things that break easily
- **No regex lookbehind** (`(?<=` / `(?<!`) anywhere: it's a syntax error on iPad Safari before 16.4 and would break the whole file.
- Bump `CACHE_VERSION` in `sw.js` whenever app files change, and add new files to `APP_FILES`.
- Bump `ANALYSIS_VERSION` in `pattern.js` when what `analyzePattern` stores changes (size names, size count, gauge), so saved patterns are re-read.
- Bump `SCHEMA_VERSION` in `app.js` and handle it in `migrate()` / `normalizeProject()` when the saved data shape changes.
- Form fields must not be named after form properties (`length`, `name`, `action`, …).

## Privacy
- Pattern PDFs are copyrighted: never commit them (`*.pdf` is ignored, except `tests/fixtures/*.pdf`, which are made up).
- Commit or push only when the user asks.

## Planned work
- Scanned patterns (OCR on the PC, flags, and a "check the numbers" screen): follow `docs/ocr-plan.md` step by step.
- Fixing mistakes in a pattern (correct a number or a list, pin notes): follow `docs/corrections-plan.md`. The owner reviews it with its checklist before it counts as done.
