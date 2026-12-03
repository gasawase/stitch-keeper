# Stitch Keeper: notes for Claude

A personal knitting PWA (row counter + PDF pattern viewer). Vanilla JS with no build step; scripts load in order `sizes.js` → `pattern.js` → `app.js` and share globals. See README.md for features and layout.

## Every change
- Add or update tests in `tests/` for every new feature or fix (see tests/README.md). Pure logic goes in a DOM-free file like `sizes.js` with unit tests; UI gets a browser test.
- Run `node tests/run.mjs` before saying a change is done, and before any commit. All checks must pass.
- If part of a change can only be checked on a real iPad or Android phone (share sheets, file pickers, older Safari, touch), add it to `docs/device-checks.md` and tell the user.
- When a real pattern is handled wrongly, copy the problem line into a fixture (`tests/fixtures/make-fixtures.mjs`) or a unit test, so it stays fixed.

## Personal testing checklist (per feature)
- For each new feature, keep a running list of things for the user to check during their own testing and review, in `docs/review-checklist.md` inside that feature's branch and worktree folder.
- Add to it as you go (what changed, where to look, what should happen, and edge cases worth poking at), and tell the user when you add items.
- Never commit it: `docs/review-checklist.md` is in `.gitignore`. Since ignored files aren't copied into a new worktree, start a fresh one for each feature.
- When the feature is merged into `main` (and before removing its worktree), copy its checklist into a new `##` section of the combined checklist, `review-checklist.md` at the root of the main folder. Keep each section's unticked items; the user ticks them there.
- Never commit the combined checklist either. It's ignored through `.git/info/exclude` (on this computer only), not `.gitignore`, so it never shows up in git at all.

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
- Reading sizes in more real patterns, round 2 (the yellow flags and Elizabeth's 29 patterns): `docs/round-2-plan.md`. It's a plan only, and its "Decisions waiting for you" need answers before anything is built. Round 1 and Elizabeth's reports are in `docs/pattern-fixes-progress.md`.
