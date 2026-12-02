# To do: things to add to Stitch Keeper

A running list of features and ideas, one section per feature. Add to it freely; when something is built, tick it off or delete it. Bigger features get their own plan in `docs/` (like [ocr-plan.md](ocr-plan.md)) when work starts.

**Features:**
1. [Pick my size from my measurements](#pick-my-size-from-my-measurements)
2. [Several of the same project at once](#several-of-the-same-project-at-once)
3. [Abbreviation cheat sheet and stitch guides](#abbreviation-cheat-sheet-and-stitch-guides)
4. ["Where was I?" card](#where-was-i-card)
5. [AT THE SAME TIME helper](#at-the-same-time-helper)
6. [Ravelry](#ravelry)
7. [Code clean-up (from the code reviews)](#code-clean-up-from-the-code-reviews)
8. [Fixes from Android testing](#fixes-from-android-testing)
9. [Setting up a project: size first, tutorial, and Start knitting](#setting-up-a-project-size-first-tutorial-and-start-knitting)
10. [The highlight bar and the row counter work together](#the-highlight-bar-and-the-row-counter-work-together)
11. [Find the sections on import](#find-the-sections-on-import)
12. [Gauge check](#gauge-check)

---

## Fixes from Android testing
From testing on an Android phone, 2 December 2026. The cause is noted where it's known.
- **The bar can't be dragged past its page.** Dragging it is limited to the page it's on, so it can't leave the cover page (only +1 row or press-and-hold moves it on). Cause: `moveBarDrag` in `pattern.js` keeps the bar inside its own page. Fix: let it move to the page under the finger, and scroll when it nears the edge.
- **"Fade other sizes" fades the K or P too**, as in `K21(21)23(23)25(27)31(31)33`. Only the other sizes' numbers should fade. Seen in the October Pullover (`Patterns/ENG_Ozetta_OctoberPullover.pdf`). Likely cause: the fade boxes are placed by measuring the text in Helvetica, not the PDF's own font, so they can spill onto the letter. Copy the line into a test fixture when fixing it.
- **Pinch to zoom jumps off-center** while pinching, then snaps back when you lift your fingers. Cause: the zoom preview scales the whole scrolling area and moves its center with every finger movement. Fix: keep the spot between your fingers still, both while pinching and after the pages redraw.
- **Adding a file that isn't a project seems to do nothing.** The app does say "That file isn't a Stitch Keeper project", but the message is hidden behind the ⋯ menu, which stays open. The same goes for any message shown while a dialog is open (Restore from backup, too). Fix: show the message on top of the open dialog.
- **The message after sending is a circle and cuts off its text** ("Saved as … (look in Downloads)"), and in "The file is ready. Share", the Share button isn't centered. Cause: the message is fully rounded (`border-radius: 999px`), which only suits one line of text. Fix: less rounding when it wraps, and center its text and button.

---

## Setting up a project: size first, tutorial, and Start knitting
- Ask for the size on the first page when setting up a project. If no size is set when a PDF is added, ask for it then, in a pop-up.
- A first-time tutorial: notes with dotted lines and arrows pointing at each part of the screen, especially when adding a PDF and setting up the first project. It has a "Skip tutorial" button, and a switch in settings turns the tutorials on or off.
- A **Start knitting** button on the project's main page (with Row, Counters, Pattern, Notes, and so on).

---

## The highlight bar and the row counter work together
- **Repeats:** when a repeat ends (like the 4-round repeat in the October Pullover's yoke), the bar should jump back to the first row of the repeat, not carry on down the page.
- **The bar sets the row:** after I move the bar to where I am in the pattern, work out which row that is and update the row counter, so the two always agree.
- Make it clear what "Row" counts. Right now it's the rows in the current section (each section has its own row count, counters, and bar); repeat counters show which row of the repeat I'm on.

---

## Find the sections on import
When a PDF is added, try to find its sections (Yoke, Body, Sleeves, and so on) and how many rows each has, and set them up. I can still edit, add, or remove sections afterwards. This builds on the pattern reading in `sizes.js` and the pattern audit.

---

## Gauge check
- Enter my gauge and compare it with the pattern's (the app already reads the pattern's gauge when it has one). Say how they differ and suggest what to do: change needle size, or knit a different size.
- Later: take a photo of my gauge swatch with a ruler or tape measure under it for scale, and have the app count the stitches and rows. Later still, a coin could stand in for the ruler, but it would need to know coins from many countries.

---

## Pick my size from my measurements
Enter my body measurements once, and when a pattern is opened, the app suggests the size that will fit best. Size names don't mean the same thing across patterns (one designer's Medium is another's Large), so it should go by the pattern's **finished measurements** and **ease**, never by the size name.

It should work for anything knitted and worn: hats, shirts, sweaters, cardigans, vests, cowls, scarves, shawls, gloves, mittens, socks, and so on.

### My measurements
Saved once, in inches or cm, editable any time:
- Head circumference (hats, headbands, cowls worn over the head)
- Neck circumference (cowls, collars, turtlenecks)
- Chest/bust, waist, and hip (sweaters, shirts, vests, cardigans)
- Upper arm, wrist, and sleeve length (anything with sleeves)
- Shoulder width, armhole depth, and body length (sweaters, shirts)
- Hand circumference, hand length, and finger lengths (gloves, mittens)
- Foot circumference, foot length, and leg/calf (socks)
- Only the ones relevant to the item need to be filled in.

### Measure a favorite garment
- Many knitters lay a sweater that fits well flat and measure that. A profile can also store these "finished measurements I like" for a kind of item (sweater, hat, socks, and so on).
- When a profile has them, the size picker matches the pattern's finished measurements to them directly, with no guessing about ease.

### Profiles (who I'm knitting for)
- Save a profile for each person (me, family, friends), each with its own name and measurements.
- When starting a project, choose who it's for. The size suggestion uses that person's measurements.
- I can change who a project is for later, and the suggestion updates.
- Each profile has a default fit (snug, standard, or relaxed), set when the profile is made. If I don't choose one, it's standard.
- Profiles live in settings.

### How it picks the size
- Each kind of item has a key measurement: head for hats, chest for sweaters, hand for gloves, foot for socks, and so on.
- Read the pattern's finished measurements for each size (for example "Finished chest: 34 (38, 42, 46)"), lined up with the size list `sizes.js` already reads.
- Read the recommended ease if the pattern gives one ("to be worn with 4" positive ease"). Otherwise use a sensible default per item: hats and socks usually have negative ease (about 10% smaller than the body), sweaters usually have positive ease, and scarves and most shawls aren't sized at all.
- Suggest the size whose finished measurement is closest to body + ease, and say why ("Size 3: 42" finished chest, your 38" + 4" ease"). If it falls between two sizes, show both and let me choose.
- Each project starts with the profile's default fit, and I can change it for that project (snug, standard, or relaxed). The fit nudges the ease down or up from the pattern's own number or the default.
- I always get the final say: the suggestion just pre-selects the size used for highlighting.
- If the pattern has no finished measurements the app can read, ask me to type them in (this ties in with the "check the numbers" screen in the OCR plan).

---

## Several of the same project at once
Knit the same pattern more than once at the same time, like a sweater for me and one for my partner.
- Start another copy from an existing project: it shares the same pattern PDF (stored once, not twice) but has its own counters, sections, size, and notes.
- A new copy starts from scratch, at row 0.
- Each copy gets a label so they're easy to tell apart. By default it's the name of who it's for ("Cabled Pullover · Me" and "Cabled Pullover · Sam"), and I can rename it.
- Each copy can be for a different profile, so each gets its own size suggestion and highlighting.
- In the project list, copies show as separate projects, kept next to each other.

---

## Abbreviation cheat sheet and stitch guides
A cheat sheet I can open while knitting that explains abbreviations. Tapping an abbreviation in it opens a page that walks me through how to work that stitch, step by step, with a picture for each step.

### The cheat sheet
- A button on the counter and pattern screens opens it as a panel, so I don't lose my place.
- Each line shows the abbreviation, what it stands for, and a short meaning: "ssk · slip, slip, knit · decrease 1, leans left".
- By default, show only the abbreviations this pattern actually uses, with a "show all" switch and a search box.
- Search finds the words as well as the letters: "slip slip knit" finds ssk.
- I can add my own abbreviations and notes, for stitches a designer made up.
- Later: tap an abbreviation right in the PDF to open its entry (the viewer already knows where each word sits on the page).

### "I know this one"
- Mark stitches I've learned. They move to a smaller "Stitches I know" part of the list, so the main list gets shorter as I learn.
- They stay visible and can still be tapped to open their entry and guide, in case I forget one.
- I can unmark a stitch at any time.

### Reading the pattern's own stitches
- The pattern's own meanings always win over the built-in list (one designer's "M1" may be another's "M1L"). Mark which entries came from the pattern.
- A pattern's own meanings stay with that pattern only: they never change the built-in list or any other pattern's cheat sheet.
- Look for them everywhere a pattern puts them, not just under "Abbreviations": also "Special Stitches", "Techniques", "Stitch Guide", and chart keys. Made-up stitches like cables ("C4B", "2/2 LC", "T3F") and bobbles ("MB") are usually there, and they're the ones I'll need most.
- Stitches with no built-in guide still show the pattern's own wording, with room for my photo or notes.
- When the meaning is elsewhere ("DS: see Techniques, p. 4"), say which page, so I can jump straight there.
- Count which abbreviations a pattern uses carefully: in "k to 2 sts before m, ssk, sm, k1, sm, k2tog", count ssk, sm, and k2tog, but not the "m" inside "sm".
- When a row combines two entries ("k2tog tbl"), offer both entries.

### Worked out once, then saved
- All the cheat sheet work (reading the pattern's stitches and counting which ones it uses) happens once, when the pattern is first added. The result is saved with the pattern, so opening the cheat sheet later is instant and nothing is worked out again.
- Copies of the same project share the pattern, so they share its cheat sheet too.
- If the reader gets better in a later version of the app (`ANALYSIS_VERSION` in `pattern.js`), saved cheat sheets are worked out again, but my own edits are kept.

### Fixing it by hand
In case the reader gets something wrong, I can edit the cheat sheet myself:
- Change an entry's meaning, or the page it points to.
- Add an entry the reader missed, or remove one that doesn't belong.
- Entries I've changed are marked, and each one has a "go back to the pattern's version" button.

### Built-in list
- The common abbreviations, including the ones that come up constantly: the markers (pm, sm, and rm), "sl1 wyif" and "sl1 wyib", "sk2p" and "s2kp", "inc" (could mean kfb or m1: check the pattern), and plain "M1" ("check your pattern: often means M1L").

### The stitch guide page
Opened by tapping an abbreviation in the cheat sheet.
- Numbered steps, one action each ("Slip the next stitch knitwise"), each with a picture.
- What the stitch does: how many stitches it adds or removes, and which way it leans.
- Common mistakes, and how it should look when it's done right. The "done right" picture shows a few stitches of finished fabric, so the lean is plain to see (people mix up "left as I hold it" and "left on the finished piece").
- Say when a step is different for flat or in-the-round knitting.
- Easy to follow with yarn in both hands: big steps, one step per screen if I want, moved along by the page-turner pedal or large next and back buttons.
- A back button straight to the cheat sheet. Closing the guide puts me back on the counter exactly where I was.
- Works offline like the rest of the app: guides and pictures are part of the app's own files.

### Knitting style
- Set my style in settings: English (throwing) or continental (picking). It decides which version of each guide I see.
- Each guide shows its style somewhere on the page, just in case.
- Combination and Eastern-style knitters wrap their purls the other way, so their stitches sit turned and k2tog and ssk behave differently. Add a note on guides where this matters ("If you purl the other way, your stitches may sit turned").

### Pictures: try both and keep whichever reads better
- **Generated:** made when the guide is written, for example simple drawings of the needles and yarn with arrows. They all look the same, stay small, and are easy to redo.
- **Provided:** my own photos or drawings, added for a stitch.
- Each step can have either kind. While making a guide, show both side by side so I can choose, and keep the one I picked.
- Write all the text and pictures ourselves: never copy them from patterns, books, or websites, which are copyrighted.

### First guides
- k, p, k2tog, ssk, m1l, m1r, and the German short-row double stitch (DS).
- The double stitch guide has four parts: make it on the right side, make it on the wrong side, work it as one on a knit row, and work it as one on a purl row. Working it as one later is where holes happen.
- yo can wait, but probably not long: the lace patterns in the folder will need it.
- Before building, go through the patterns in the `Patterns` folder to find which other stitches they use.

### Pattern lines to test with
Put these in the test fixtures so the reader keeps handling them:
- `C4B: sl 2 sts to cn, hold in back, k2, k2 from cn.` (a colon, not a dash or tab)
- `DS (double stitch): see Techniques, p. 4.` (the meaning is on another page)
- `M1 – make 1 (we use M1L throughout).` (the pattern's meaning beats the built-in "M1")
- `k2tog tbl` in a row, when "k2tog" and "tbl" are defined separately
- `RS: K to 2 sts before m, ssk, sm, k1, sm, k2tog, k to end.` (count ssk, sm, and k2tog, but not "m")

---

## "Where was I?" card
When I open a project I haven't touched in a while, show a card before anything else with:
- The section and row I'm on
- My last note
- What's coming next ("next decrease on row 18, repeat 3 of 6")

---

## AT THE SAME TIME helper
Patterns often say to do two things "at the same time", like neck decreases while shaping the armholes. It's the trap every knitter falls into.
- Two counters that run together, one for each instruction.
- A gentle warning when both have something on the same row ("neck decrease AND armhole bind-off this row").

---

## Ravelry
- Load projects and patterns from my Ravelry account.

---

## Code clean-up (from the code reviews)
- Switch to ES modules and add `node --test` unit tests for the pure logic (migrate, counters, size regex)
- Put every state change through one `commit()` entry point
- Optionally include pattern PDFs in backups
- Detect gauge from the pattern text to pre-fill the calculator

---

## Done
- Row counter
- Pattern viewer
- Tailored to a real pattern (sections, repeat totals, reminders, size highlighting, gauge)
