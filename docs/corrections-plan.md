# Plan: fixing mistakes in a pattern

Patterns have typos, and some of them the app can't work out on its own. This feature lets the
knitter correct them, so the right number is highlighted and used from then on.

> **The owner reviews this before it's finished.** When the steps are built and the tests pass,
> stop and ask the owner to go through `docs/review-checklist.md`
> (in this folder, not committed). Don't mark the feature done, merge it, or commit it until they've
> signed it off. Fix what they find, then ask them to look again.

## Before starting

- Work in the `pattern-corrections` branch, in the folder `../stitch-keeper-pattern-corrections`.
- **Merge `pattern-fixes` first** (or start this branch again from it). That branch changes
  `sizes.js` a lot (grouped lists, letter sizes, up to 20 sizes), and this feature builds on it.
  Copy `Patterns/` into this folder too, so `07-real-patterns` runs.
- Follow `CLAUDE.md`: tests for every step, `node tests/run.mjs` before saying a step is done, no
  regex lookbehind, bump `CACHE_VERSION` in `sw.js` when app files change, and bump
  `SCHEMA_VERSION` with a `migrate()` / `normalizeProject()` step when the saved data changes.
- One step at a time. Each step must work on its own before the next one starts. After each step,
  write what's done and what's next at the bottom of this file.
- Test text must be made up (patterns are copyrighted). Use the made-up lines in this plan, or
  write new ones in the same style.

## The three kinds of mistake

| Kind | Example (from Elizabeth's report) | What the app knows | What the knitter does |
| --- | --- | --- | --- |
| **A. A list is the wrong length** | Haze's yoke depth: 10 numbers for 11 sizes | Something's off: it's a "check" mark | Fills in the list: one box per size |
| **B. One number is wrong** | La Rentrée size 3: "51" breaks a steady +3 run | Nothing; it looks fine | Taps their number and types the right one |
| **C. A mistake that isn't a number** | Nova and Haze swap WYIB and WYIF in the key | Nothing | Pins a note to that spot on the page |

## How fixes are saved (shared with the scanned-pattern plan)

Fixes live on the pattern, in `p.pattern.fixes`, so they're saved with the project, go into backups,
and travel with "send to device". `docs/ocr-plan.md` step 5 (the "check the numbers" screen for
scans) must use this same list, not a second one.

```js
p.pattern.fixes = [
  // B: one number replaced
  { id, kind: 'number', page: 3, start: 1204, end: 1206, was: '51', text: '48', note: 'errata 2023', at: '2026-12-02' },
  // A: a whole list given one value per size (`from` = which number in the text each came from, or -1 if typed in)
  { id, kind: 'list', page: 4, start: 880, end: 931, was: '(20.5) 21 (21.5) 23, (25) …', entries: ['20', '20.5', …], from: [-1, 0, 1, …], note: '' },
  // A: "this isn't a size list" (stops the check mark)
  { id, kind: 'ignore', page: 4, start: 880, end: 931, was: '…' },
  // C: a note pinned to a spot (x, y as fractions of the page, from the top-left, like marks)
  { id, kind: 'pin', page: 8, x: 0.12, y: 0.4, text: 'WYIB and WYIF are swapped in this key' },
];
```

- `page` counts from 1. `start` and `end` are character positions in that page's text, as built
  by `pageText()`. `was` is the text that was there, so a fix can be checked before it's used.
- **Finding a fix again:** use it only if the page text at `start..end` still equals `was`. If not
  (say `pageText()` changes in an update), look for `was` within 300 characters either side and
  move the fix there. If it can't be found, keep it, but don't apply it. Show it in the fixes list
  as "couldn't find this on the page any more", so nothing is lost without the knitter knowing.
- Re-reading the same PDF (an `ANALYSIS_VERSION` bump) keeps the fixes. Attaching a different PDF
  clears them, after the confirm the app already shows.
- `normalizePattern()` in `app.js` checks every fix and drops anything malformed: a known `kind`, whole
  numbers in range, strings no longer than 200 characters (`note`, `text`) or 2,000 (`was`), at most
  20 entries, and at most 500 fixes per pattern. A project file from someone else can hold anything.
- Bump `SCHEMA_VERSION` (3 → 4). Older saves have no `fixes` and need nothing else. Make sure an old
  version of the app refuses the new backup the way it already does ("made by a newer version").

## How fixes are used

- In `applySizeMarks()`, after `findSizeHits()`, apply the page's fixes to the hits. Keep this logic
  in a DOM-free function in `sizes.js`, e.g. `applyFixes(hits, fixes, str, size)`, so it gets unit tests.
  - **number:** the hit on that range keeps its place, but its `text` becomes the fixed value and it
    gets `fixed: true`. `explainNumber()` then uses the fixed value, so counters and row goals are right.
  - **list:** the "check" hit on that range becomes a `mine` hit (or `skip` for a dash), with
    `fixed: true`. If your entry came from a number in the text, the mark goes on that number. If you
    typed it in, the mark goes on the whole list, and the value is shown in a small label next to it.
  - **ignore:** the "check" hit on that range is dropped.
- A fixed number is drawn with the usual "yours" colour plus a small dot in the corner, and the title
  "Your size, as you corrected it. Tap to use or change it." (see the review checklist).
- The fixed value is used wherever the number is: the number dialog, counters, row goals, the
  gauge calculator, and "Copy to notes", which adds "(corrected from 51)".

## Step 1: Saving fixes, and "This number is wrong"

The smallest useful piece: kind B, end to end.

1. **Data:** `p.pattern.fixes`, `normalizePattern()`, `SCHEMA_VERSION` 4, and `migrate()`, as above.
2. **`applyFixes()`** in `sizes.js`, for `number` fixes only, with the "find it again" rule.
3. **Number dialog** (`openNumberDialog` in `pattern.js`): add a last, plain button, "This number is
   wrong". It opens a small form: "The pattern says 51. What should it be?", a number field (it accepts
   fractions like 12½, and decimal commas), and an optional "Why? (e.g. errata)" note. Save and Cancel.
4. On save: add the fix, save the project, redraw the marks on that page (clear `pg.marksKey`), and
   show "Corrected on page 3. Tap the number to change it back."
5. Opening the dialog on a fixed number shows "You corrected this from 51" with **Change** and
   **Put back the pattern's number** (removes the fix).

**Tests**
- Unit (`sizes.test.mjs`): `applyFixes` changes a hit's text and sets `fixed`; it moves a fix whose
  text shifted by a few characters; it leaves a fix alone when `was` can't be found; `explainNumber`
  on a fixed hit gives the fixed value (made-up line: `Repeat Rows 1-2, 8 (9) 51 (12) 15 more times`
  with 51 fixed to 10 → a counter with 11 repeats).
- Browser (new `11-corrections.test.js`, using `fixtures/sweater.pdf`): choose a size, tap a number,
  correct it, and check the mark gets the "fixed" class and the dialog shows the new value. Then
  `// ---- reload ----` and check the fix is still there. Then put the number back, and check it's gone.
- Browser (`02-data-safety`): a malformed `fixes` list (wrong kinds, huge strings, 10,000 items) is
  cleaned up on load, and an older save with no `fixes` loads fine.
- Browser (`09-send-project`): a project with a fix survives send and receive, and crafted junk in
  `fixes` is dropped.

## Step 2: Fixing a whole list (kind A)

1. Tapping a **check** mark opens "Fix this list" instead of only showing its title:
   - A **picture of that part of the page**: render the page with pdf.js to an offscreen canvas and
     crop to the list's area, with a little margin. (The same code is needed by the scanned-pattern plan.)
   - "This list has 10 numbers, but the pattern has 11 sizes."
   - **One small box per size**, labelled with the size names (or 1, 2, 3 … if there are none), filled
     with the numbers that were read, in order. The empty or extra boxes are highlighted.
   - Each box has a small "←" / "→" control to slide the numbers along from that point, since the
     usual mistake is one missing or doubled number. Any box can be typed in. A dash (–) means "not in
     this size".
   - Buttons: **Save**, **This isn't a size list** (saves an `ignore` fix), and **Cancel**.
2. `applyFixes()` handles `list` and `ignore` fixes.
3. Fixed lists also work in "Sizes … only" sections (the list's length is that section's size count).

**Tests**
- Unit: a `list` fix turns a check hit into a `mine` hit with the right entry for each size, and a
  `skip` for a dash. A typed-in entry (`from: -1`) gives a hit on the whole list, with the value in
  `text`. An `ignore` fix removes the check hit. Made-up line:
  `Yoke depth: (20.5) 21 (21.5) 23, (25) 25 (26.5) 28.5 (31) 33 cm` with 11 sizes.
- Browser: tap a check mark, slide the numbers along, type the missing one, save, and check your number
  is marked. Reload. "This isn't a size list" removes the mark.

## Step 3: Notes pinned to the page (kind C)

1. In the pattern viewer, a **long press on the page** (away from a mark), and an "Add a note here" item
   in the viewer's ⋯ menu (which then asks you to tap the spot), add a `pin` fix.
2. Pins show as a small note marker, always visible, even when no size is chosen. Tapping one shows the
   note with **Edit** and **Delete**.
3. Pins also appear in the project notes as "p.8: WYIB and WYIF are swapped in this key", so they're
   seen without opening the PDF.
4. The long press mustn't clash with the existing press-and-hold on the highlight bar or with
   scrolling and pinch zoom. If it does, use only the ⋯ menu item.

**Tests**
- Browser: add a pin through the ⋯ menu, check the marker and the project notes line, reload, edit
  it, and delete it. The marker stays in the same place at another zoom level.

## Step 4: "Your fixes" list

1. In the viewer's ⋯ menu: **Your fixes (3)**. It lists every fix: page, what the pattern said → what
   you made it, the note, and any "couldn't find this on the page any more" warning.
2. Tapping one jumps to that page and flashes the mark. Each has **Delete**.

**Tests**
- Browser: the list shows each kind of fix, jumping works, and deleting a fix removes its mark.

## Step 5 (optional, ask the owner first): "Looks out of step" hints

Gently point out a number that breaks an otherwise steady run, as in La Rentrée's +3, +3, +5, +3.
- Only for lists of 5 or more numbers where every other step is the same; never for lists that zig-zag.
- Drawn as a faint dotted underline on that number (whatever size you've chosen), with the title
  "This number breaks the pattern of the others. It may be a typo; check the errata." Tapping it opens
  the step 1 form for that number.
- Never changes anything by itself. Can be turned off in the size dialog.
- Unit-test the rule on made-up lists, including ones that must *not* be flagged (zig-zags, repeats
  like 4 (4) 5 (5), and lists with dashes).

## When all steps are done

- Update `README.md` (a short "Fixing a mistake in a pattern" part) and `tests/README.md` (the new test file).
- Add the touch parts to `docs/device-checks.md` (on `main`; it's in the main folder): the long press,
  the slide controls, and the number field's keyboard on iPad and Android.
- Tick this feature off in `docs/todo.md`.
- **Then stop and ask the owner to review**, using `docs/review-checklist.md`.

---

## Review checklist (for the owner)

The checklist is in `docs/review-checklist.md` in this folder. It is personal and not committed
(see CLAUDE.md), so it only exists in this worktree. Add to it while building each step: what changed,
where to look, what should happen, and edge cases worth poking at, and tell the owner when you do.

---

## Progress

(Write what's done and what's next here after each step.)

- Plan written. Waiting for `pattern-fixes` to be merged before step 1.
