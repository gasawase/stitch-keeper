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
  (e.g. "Repeat Rounds 1–4, 12 (14) **15** (16) … more times"). If a pattern has no size line, enter how many sizes it lists and which position is yours.
  - **Other sizes' numbers** can be shown, faded (the default), or hidden, so only your numbers stand out.
  - Size lists in all the usual styles: `12 (14) 15 (16)`, `48(52)56`, `8,6 (9,4) 10,2`, `30 (34, 38, 42)`, `58[64:74:84]`, and lists with uneven brackets.
  - "Sizes – (–) M (L) XL ONLY" or "sizes XS,S,M:" sections: inside them your number is found in the shorter lists, and a section that isn't for you is greyed out, even when it carries on onto the next page.
  - A list that doesn't have one number per size (a typo in the pattern) gets a dashed orange box so you can check it yourself.
  - **Tap your number** to use it: "15 more times" sets up a counter with 16 repeats, "every 6th round" a counter with a reminder, a row count becomes the section's goal, a length goes into the gauge calculator, or save the line to your notes.
  - The gauge is read from the pattern too.
  - **Scanned patterns** (pictures of pages, with no text) can be read on the device, so your numbers are highlighted there too. See [Scanned patterns](#scanned-patterns).
- Pinch or button zoom. Counter chips and the row counter stay on screen, in a side panel on iPad.

**Data**
- Everything stays on the device. Backup and restore use a file from the ⋯ menu. Pattern PDFs aren't included in backups.
- **Send a project to another device**, PDF and all: set a pattern up on the PC (size, sections, counters, bar), then the send button (top right of the project) saves one file
  (`<name> - Stitch Keeper.json`). Get it to the phone with Quick Share, Google Drive, email, or a cable, and open it there with ⋯ → *Add a project from a file*.
  If the phone already has the project, it shows both copies side by side ("Row 42 · last changed today" and "Row 12 · sent Nov 28"), warns if you've counted
  on the phone since the file was made, and lets you **Replace**, **Keep both**, or **Cancel**. A replaced copy comes back with **Undo**.
  Phones and tablets send through the share sheet; a PC saves the file. If an older iPad takes too long packing a big pattern and refuses the
  share sheet, the message offers a **Share** button to tap. Knit on one device at a time and send the project back when you switch.
  The file holds the copyrighted PDF, so keep it to your own devices. Project files and backups are in `.gitignore`.
- **Safety:** project files can come from other people, so a Content-Security-Policy in `index.html` lets only the app's own scripts run,
  and pdf.js opens every PDF with `isEvalSupported: false`. Imported fields are checked (zoom, bar, pattern details), sizes are re-read
  from the PDF itself, and files over 60 MB are refused without being read.
- Saved data is versioned (`SCHEMA_VERSION` and `migrate()` in `app.js`), so older saves and backups upgrade automatically.

## Running it
- **Locally:** run `python -m http.server 8000` in this folder, then open http://localhost:8000. Offline mode and pdf.js need a web address, so opening the file directly won't work.
- **On a phone:** host it, for example with GitHub Pages. Open the address in Chrome (Android) or Safari (iPhone/iPad), then choose *Add to Home screen*.
- When you change files, bump `CACHE_VERSION` in `sw.js` so installed copies update.
- Pattern PDFs are copyrighted, and `*.pdf` is in `.gitignore`, so keep them out of the repo.

## Tests
Run `node tests/run.mjs` (needs Node 18+ and Edge or Chrome). It runs the unit tests and then drives the real app in a headless browser.
Add tests for each new feature, and run them before committing. See [tests/README.md](tests/README.md).

## Scanned patterns
A scanned pattern is just pictures of pages, so there's nothing to highlight until its text has been read. Everything this can do is listed in [docs/scanned-patterns.md](docs/scanned-patterns.md). There are two ways:

- **In the app:** open the pattern and tap **Read this scan**. The scan reader (Tesseract.js) is downloaded once (about 7 MB), then works offline. It takes about a minute for a 12-page pattern on a PC, longer on a tablet, and you can keep counting meanwhile. The reading is stored on the device next to the PDF and travels with it when you send the project.
- **On the PC (optional):** drop the PDF onto `tools/ocr-pattern.bat` (needs Python, OCRmyPDF, Tesseract, and Ghostscript; the top of `tools/ocr_pattern.py` says how to install them). It saves a new PDF with text, in the `Patterns` folder, with its reading attached (it never replaces a PDF that's already there: a second run is saved as "(OCR 2)"). Keep Ghostscript updated, since it reads the PDFs you give it. Attach that PDF instead: the app recognizes it and needs no reading of its own. Its report lists the places worth checking.

A scan reader can misread, so a read scan is marked as one:
- A quiet note says to check your numbers against the page. Your highlighted numbers have a small **blue dot** until checked.
- **Blue boxes** mark places the reader wasn't sure of (low confidence, or a `{`, `|`, `%`, or `Y2` among digits). Photos are left out, so their noise isn't flagged.
- **Common slips are fixed automatically** and underlined in blue: `15 {16)` → `15 (16)`, `[sl 1, k1}` → `[sl 1, k1]`, `1l2` → `112`, `1O` → `10`, `2 1/2` → `2 ½`, and `42%` or `42Y2` → `42½` inside a size list. Tap one to see what was read.
- **Check the numbers** opens from **Check now** (offered after reading and in the note), the viewer's settings, or from **Check** on a blue box's message. It lists every size list, fix, and doubtful place, each with a picture of that part of the page above what was read. Tap **Looks right**, or type what the page says and **Save fix**: the page's marks follow at once, and checks are saved with the project. A list the reader missed entirely can be typed in and placed with a tap; your number from it is shown there.

## Saving a web pattern as a PDF
Some free patterns only exist as blog posts. `tools/web_to_pdf.py` saves one as a clean PDF that you can attach to a project.
It keeps the title, text, photos, and charts, and drops menus, ads, pop-ups, and share buttons.

- **Windows:** double-click `tools/web-to-pdf.bat`, paste the address, and press Enter. When the PDF is done, it asks whether you want to convert another website.
- **Command line:** `python tools/web_to_pdf.py URL [-o file.pdf] [--open]`. Add `--full` to print the whole page as the site shows it, if the clean version misses something.

If the cleaned-up version comes out nearly empty (under 300 characters of text), the tool warns you and saves the whole page instead, so you never get a blank PDF.

It needs Python and Microsoft Edge or Google Chrome. PDFs go in the `Patterns` folder by default.

## Code layout
- `index.html`: every screen and dialog
- `app.js`: projects, sections, counters, undo, storage, backup
- `sizes.js`: reading size lists, "Sizes … only" sections, the gauge, and what a number means (no DOM, so it's unit tested in Node)
- `ocr.js`: reading scanned patterns: what the scan reader may have misread, photos, fixing common slips, and the saved reading's shape (no DOM, unit tested in Node; the same rules as `tools/ocr_pattern.py`)
- `pattern.js`: the PDF viewer, highlight bar, size marks, PDF storage, the scan reader, and the "check the numbers" screen
- `transfer.js`: the project file for sending one project and its PDF to another device (no DOM, unit tested in Node)
- `tests/`: automated tests (see [tests/README.md](tests/README.md))
- `sw.js`: the offline cache
- `lib/pdfjs`: pdf.js 3.11.174, chosen so older iPads are supported
- `lib/tesseract`: Tesseract.js 7.0.0 and its English data, the scan reader (downloaded the first time a scan is read; see its README)

## Roadmap
1. ~~Row counter~~ ✅
2. ~~Pattern viewer~~ ✅
3. ~~Tailored to a real pattern (sections, repeat totals, reminders, size highlighting, gauge)~~ ✅
4. Ravelry: load projects and patterns from your Ravelry account

Planned features and ideas live in [docs/todo.md](docs/todo.md).
