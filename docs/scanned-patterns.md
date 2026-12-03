# Scanned patterns: what it can do

A scanned pattern PDF is only pictures of pages, so Stitch Keeper has no text to highlight in it. This feature reads the text from the pictures (OCR), highlights your size's numbers, and helps you check that they were read right. This page lists everything it does, so it's easy to remember.

## Reading a scan

There are two ways. Pick either one.

### In the app (no setup)
- Open the pattern and tap **Read this scan**. You'll also find it in the size dialog.
- The scan reader (Tesseract.js) comes with the app, so it works offline.
- A 12-page pattern takes about a minute on a PC, and longer on a tablet. You can keep counting while it reads, and **Stop** cancels it.
- The screen stays on while it reads.
- **If it gets cut off** (you close the app, or the tablet sleeps), it carries on from the page it reached next time: "Carrying on: reading page N of M…".
- When it's done, a message offers **Check now**.

### On the PC (optional, a slightly cleaner read)
- Drop the PDF onto `tools/ocr-pattern.bat`, or run `python tools/ocr_pattern.py "pattern.pdf"`.
- It straightens the pages, cleans them too if unpaper is installed, and adds a hidden text layer. It also attaches its reading (`stitch-keeper-ocr.json`) inside the new PDF.
- The result goes in the `Patterns` folder as "<name> (OCR).pdf". Attach that one in the app: it's recognized and needs no reading of its own.
- It prints a report of the places worth checking.
- **Only for scans.** A PDF that already has its own text on every page (most patterns you download) doesn't need it: the tool says so and makes no new PDF. Attach the original in the app. If you do attach a copy the tool made of such a PDF, the app treats it as an ordinary PDF, not a scan.
- **It never overwrites anything.** Your original PDF is left alone. A second run is saved as "(OCR 2)". With `-o`, it refuses a file that's already there unless you add `--force`.
- Options: `-o OUTPUT.pdf` (where to save), `--force`, `--open` (open it when done), and `--redo-ocr` (replace a text layer the PDF already has; this happens by itself if that text looks garbled).
- What to install is listed at the top of `tools/ocr_pattern.py`: Python, OCRmyPDF, Tesseract, and Ghostscript. Keep Ghostscript at 10.03.1 or newer; the tool warns you if it's older.

## What you see on a read scan

- **Your size's numbers are highlighted**, just like on a normal PDF. Each one has a small **blue dot** until you've checked it.
- **Blue boxes** mark places the reader wasn't sure of: low confidence, or a `{`, `|`, `%`, or `Y2` among digits. Tap one to see why.
- **Common slips are fixed for you** and underlined in blue (tap to see what was read):
  - `15 {16)` → `15 (16)`, and `[sl 1, k1}` → `[sl 1, k1]`
  - `1O` → `10`, and an `O` alone in a list (`2 (O, 2)`) → `0`
  - `42%` or `42Y2` → `42½` inside a size list
  - typed fractions: `42 1/2`, `42-1/2`, and a list like `1/2 (3/4, 1, 1 1/4)` → ½, ¾, and 1¼
- **Photos are left out**, so their noise isn't flagged.
- **Chart and picture pages** get one small grey note ("Looks like a chart or picture…") instead of a box around the whole page.
- **A quiet reminder** above the pages says to check your numbers, with **Check now** and **Later**.

## Check the numbers

Opened from **Check now**, from the viewer's settings, or from **Check** on a blue box's message. It never opens by itself.

- **Size first:** if no size is chosen yet, it asks for one. Each row then shows "Your size (M): **63**" big, with a picture of that part of the page.
- It lists every size list, every automatic fix, and every doubtful place. A count at the top shows how many are left, and you get an "All checked" note at the end.
- For each row:
  - **Looks right**: one tap if the picture matches.
  - **What the page says**: type the right text and **Save fix**. The page's marks follow at once.
  - **Choice buttons** for guesses it can't settle by itself: "%" may be **½**, **¼**, or **¾**, and "1l2" may be **1** or **/**.
  - **Can't tell**: keeps the blue marks, so you can check at the needles later.
  - **Not part of the pattern**: for a pencil mark, a stain, or a picture. It hides the blue marks.
- **Lists that don't add up are flagged** on their row:
  - a number that dips or jumps tenfold ("48 (54, 12, 66)", "38 (395, 40.5)"); a list that steadily falls ("every 6th (5th, 4th)") is fine
  - inches and centimetres that don't agree ("36 in and 81 cm don't match")
- **A missed list:** tap **+ Missed list**, type it, then tap where it is on the page. Your number from it is shown there. **Remove** takes it away again, with **Undo**.
- **Check again:** if a scan is read again and the text at a checked place has changed, that check comes back to the top as "check again" rather than silently hiding a warning.
- Your checks are saved with the project.

## Tapping a number on a read scan
Tapping a number to use it (repeats, counters, or row goals) shows a picture of that spot first, with **Looks right** and **Fix it…**. That way a misread "every 4th row" doesn't quietly become a counter.

## Sizes from older patterns
Size names are also found in older patterns' wording:
- "To fit bust 32 (34, 36, 38) in" → sizes **32 bust**, **34 bust**, **36 bust**, and **38 bust**
- "Directions are for size 12. Changes for sizes 14 and 16 are in parentheses." → **12**, **14**, and **16**

## Sending a scanned pattern to another device
- The reading travels in the project file with the PDF, so the other device doesn't need to read it again.
- There, the reminder says "The reading came with the project file, from another device." and offers **Read it again here**, in case you'd rather trust a reading made on that device.

## Behind the scenes
- The reading is stored on the device next to the PDF, in one step, so they can't get out of step. A fingerprint of the PDF notices if it's swapped for another one.
- Old readings, and pages saved from a read that didn't finish, are tidied away when their project is gone. The tidy-up never runs while your saved projects couldn't be read, and never touches projects kept from before a restore.
- A reading that's too big, too long, or damaged is refused, so a bad file can't freeze the app.
- Pattern PDFs and OCR output are never committed to git (`*.pdf`, `*.hocr`, and `stitch-keeper-ocr*.json` are ignored). The test PDFs in `tests/fixtures/` are made up.

## Where things are (for changes later)
- `ocr.js`: the reading rules: slips, guesses, photos, odd lists, and matching checks (no DOM; unit tested in `tests/unit/ocr.test.mjs`)
- `pattern.js`: reading in the app, the marks on the page, and the check screen
- `sizes.js`: size names, including the older wording (`vintageSizeNames`)
- `tools/ocr_pattern.py`: the PC tool (Python tests in `tools/test_ocr_pattern.py`)
- `lib/tesseract/`: the bundled scan reader
- Browser tests: `tests/browser/12` to `15`
- The full history and design notes: `docs/ocr-plan.md`
