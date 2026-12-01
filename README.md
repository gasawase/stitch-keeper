# Stitch Keeper

A knitting companion web app for phone and tablet: a row counter and a pattern viewer in one. It works offline and you can add it to your home screen.

## Features

**Counting**
- Projects split into **sections** (Yoke, Body, Sleeve 1, …), each with its own row count, optional row goal and progress bar.
  A new section can copy the current section's counters, with every count back at 0 (Sleeve 2 set up like Sleeve 1).
- Extra counters for repeats ("Repeat Rounds 1–4": 4 rows per repeat), which can advance with each row. They can have:
  - a total ("13 repeats"), shown as "repeat 2 of 13"
  - reminders on certain rows ("Increase round" on rows 1 and 2)
- Undo for the last 50 changes, even across sections. A double tap within 300 ms counts once.
  Bluetooth page turners and keyboards work too (→ / Space / PageDown = +1, ← / PageUp = −1).
- A **gauge calculator**: "work until 8½ in" at 28 rows per 4 in ≈ 60 rows, which can be used as the row goal.
- Notes, "Keep screen on", and a different vibration for repeat rollovers and reminders.

**Pattern viewer**
- Attach a PDF to a project (stored on the device in IndexedDB, never uploaded).
- A highlight bar that moves one row with each "+1 row": down for written instructions, up for charts.
  Drag it, resize it, or press and hold anywhere on the page to move it there. Each section remembers where its bar is.
- **Your size highlighted**: the size names are read from the pattern's "Sizes XS (S) M …" line. Pick yours, and its number is marked in every size list
  (e.g. "K13 (**13**) 15 (15) …"). If a pattern has no size line, enter how many sizes it lists and which position is yours.
- Pinch or button zoom. Counter chips and the row counter stay on screen, in a side panel on iPad.

**Data**
- Everything stays on the device. Backup and restore use a file from the ⋯ menu. Pattern PDFs aren't included in backups.
- Saved data is versioned (`SCHEMA_VERSION` and `migrate()` in `app.js`), so older saves and backups upgrade automatically.

## Running it
- **Locally:** run `python -m http.server 8000` in this folder, then open http://localhost:8000. Offline mode and pdf.js need a web address, so opening the file directly won't work.
- **On a phone:** host it, for example with GitHub Pages. Open the address in Chrome (Android) or Safari (iPhone/iPad), then choose *Add to Home screen*.
- When you change files, bump `CACHE_VERSION` in `sw.js` so installed copies update.
- Pattern PDFs are copyrighted, and `*.pdf` is in `.gitignore`, so keep them out of the repo.

## Code layout
- `index.html`: every screen and dialog
- `app.js`: projects, sections, counters, undo, storage, backup
- `pattern.js`: the PDF viewer, highlight bar, size highlighting, PDF storage
- `sw.js`: the offline cache
- `lib/pdfjs`: pdf.js 3.11.174, chosen so older iPads are supported

## Roadmap
1. ~~Row counter~~ ✅
2. ~~Pattern viewer~~ ✅
3. ~~Tailored to a real pattern (sections, repeat totals, reminders, size highlighting, gauge)~~ ✅
4. Ravelry: load projects and patterns from your Ravelry account

Ideas from the code reviews that haven't been done yet:
- Switch to ES modules and add `node --test` unit tests for the pure logic (migrate, counters, size regex)
- Put every state change through one `commit()` entry point
- Optionally include pattern PDFs in backups
- Detect gauge from the pattern text to pre-fill the calculator
