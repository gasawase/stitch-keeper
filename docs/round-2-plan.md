# Round 2: the yellow flags, and Elizabeth's 29 patterns

**Status: plan only. Nothing here is built yet.** Elizabeth's second report (the 29 patterns) is in
`pattern-fixes-progress.md` under "Second report". The fixes it calls for are proposed in
[From Elizabeth's second report](#from-elizabeths-second-report-proposed-under-review) at the end, and
are being reviewed by the personas before anything is built. Round 1 (the red flags) is in
`pattern-fixes-progress.md`.

Research for this plan was done on the real pattern text (extracted the way `pageText()` does). The
snippets below are a few words each; tests must use made-up lines in the same shape.

## Decisions waiting for you

Tick one box per question (or write your own answer). Nothing gets built until these are answered.
Details for each are further down, under the item named.

**1. pippi: the size line names 10 sizes, but every list has 9** (item Y1)
- [ ] Use the lists' 9 sizes, unnamed, with a warning in the size dialog to check the first few numbers
- [ ] Leave it marked "check" for now, and fix it with the corrections feature later
- [ ] Wait for Elizabeth's pippi notes, then decide (my recommendation: we can't know which size
      the lists leave out without her)
- Your answer:

**2. Which items to build, and in what order**
- [ ] The suggested order (any new red flags from Elizabeth first, then):
  1. Y9, Y10, and Y11: quick and safe
  2. Y5: more gauge styles
  3. Y2: lists with only commas or slashes
  4. Y3 and Y4: "Sizes I-L only", "Child sizes:", and "Size 7:" sections
  5. Y7 and Y8: size names in words
  6. Y6: Dahlia's "Small size: … | Large size: …"
- [ ] Only some of them: list them here:
- [ ] A different order:
- Your answer:

**3. Where to build round 2**
- [ ] Review and merge round 1 first, then start a new folder for round 2 (my recommendation:
      each review stays smaller)
- [ ] Keep going in `pattern-fixes` and review both rounds together
- Your answer:

**4. Two-column pages (Songbird, Vintage Rabbit): the highlight bar only moves straight down**
- [ ] Add the "jump to the next column" idea to `docs/todo.md` (see "Belongs somewhere else")
- [ ] Not now
- Your answer:

## When Elizabeth's report arrives

1. Paste her whole report into `pattern-fixes-progress.md`, under her first report, as "Second report".
2. Sort every flag into one of these, and note it in the table in [The 29 patterns](#the-29-patterns):
   - **Already fixed in round 1:** check it really is (run the pattern through the report script, or
     `07-real-patterns`). If it isn't, it's a new red flag.
   - **Planned below:** add her example to that item.
   - **A mistake in the pattern itself:** goes to the corrections feature
     (`../stitch-keeper-pattern-corrections/docs/corrections-plan.md`) as a test case, and onto the list
     of pattern errors for the owner.
   - **New:** add it below as a new item, red or yellow.
3. Any new **red** flags (wrong numbers that look right, or counters set wrong) go first, before any
   yellow item.
4. Check the owner's answers in [Decisions waiting for you](#decisions-waiting-for-you), and ask about anything her
   report changes.

## The 29 patterns

Current results on this branch (after round 1), with a middle size chosen. "Marks" = yours / not
yours / check. The last column is what to compare with Elizabeth's notes.

| Pattern | Sizes found | Gauge | Marks | Look out for |
| --- | --- | --- | --- | --- |
| 0603_Project_Bag | 3, no names | 19/29 per 10 cm | 16/0/0 | names are only in prose ("Size 1 is …"); item Y7 |
| Dahlia_Hair_Tie_Bow | none | none given | – | 2 sizes as "Small size: … \| Large size: …"; item Y6 |
| AllYouNeed_Aran_DK | none (one size) | 22/32 per 10 cm | – | |
| AllYouNeed_Recipe | none (fill-in recipe) | 6/8 per 1 in | – | |
| Ariose_Socks | 2, no names | 32/44 per 10 cm | 38/0/0 | shoe-size names "36/37/38/39"; item Y7 |
| Color_Palette_Socks | none (one size) | 35/47 per 10 cm | – | |
| Crème Brûlée hat | none (one size) | missed (stitches only) | – | item Y5 |
| Decathlon_Socks | 4: S M L XL | missed | **0**/0/0 | slash lists "60 / 64 / 68 / 72"; items Y2 and Y5 |
| GrrlfriendMarketBag | none (one size) | none given | – | |
| HR_SantaBaby | 5: S…2XL | 20/28 per 10 cm | 30/6/0 | audit says fine; check the 6 "not yours" marks against her notes |
| Henry_s_Bunny | none (toy) | none given | – | |
| How to Knit a Bra Top | 6: XS…2XL | 19/27 per 4 in | 14/0/0 | |
| Koinobori_Pouch | none (one size) | 23/35 per 10 cm | – | charts drawn as pictures (p5–6) |
| LakeReed | none (one size) | 20/30 per 10 cm | – | |
| My_Cup_of_Tea | none (one size) | 17/22 per 2 in | – | |
| On_the_beach_revisited | 5: XS…XL | 18/26 per 10 cm | 35/0/0 | "Rep rows 3 and 4 16 times more" is plain text, not a size list |
| Onigiri_Pouch | none (one size) | 24/28 per 10 cm | – | |
| Rug_Ravelry_Release_2017 | none (one size) | 15/17 per 10 cm | – | chart drawn as a picture (p8) |
| Sampler_Scarf | none | none given | – | |
| So_Sporty_Socks | none (one size) | 44/66 per 10 cm | – | |
| Soho_Scrunchie | 3, no names | 24/32 per 4 in | 9/0/0 | names "Mini (Medium, Jumbo)"; item Y7 |
| Summer Lace Wavy Cami | 10: XXS…5XL | none given | 7/0/0 | fixed in round 1 (grouped lists) |
| Summer Lotus Blouse | 6: XS…2XL | missed | 33/0/0 | yarn line after "(107)" not marked (Y9); gauge "10 x 10 cm … = 15 sts x 21 rows" (Y5) |
| Summer_Secret_Crop | 10: XXS…5XL | 17/29 per 4 in | 22/0/0 | fixed in round 1; its "Sizes (S, M, L){1X} Only" sections aren't understood (Y3) |
| The_Scrap_Bag | 3: S M L | 25/35 per 10 cm | 5/0/0 | |
| Tiilda_Hat | none (one size) | 15/22 per 4 in | – | |
| Tip_Top_Tank | 8: XS, S, SM, M, ML, L, XL, XXL | missed (stitches only) | 31/0/0 | names fixed in round 1; gauge Y5 |
| freckle_sweater | scanned | – | – | goes to the OCR plan |
| pippi_pullover | 10: 1…10 | 18/27 per 10 cm | **0**/0/**64** | heading names 10 sizes, every list has 9; item Y1 |

## The plan, item by item

Each item says what's wrong, the approach, the safety rule (it must never mark a wrong number),
and the tests. **Effort**: S = an hour or so, M = a few hours, L = a day or more.

### Y1. Heading and lists disagree (pippi) · S · needs a decision

- **What:** "Sizes: 1 (2) 3 (4) 5 (6) 7 (8) 9 (10)", but every list has 9 numbers ("CO 106 (110) 116
  (120) 126 (130) 134 (138) 146 sts"). All 64 lists get a "check" mark and nothing is marked.
- **Why it's hard:** we can't know which size the lists leave out. It might be a pattern error.
- **Approach:** if at least 80% of a pattern's lists have the same length n, and the heading names a
  different number, use n sizes without names, and say so in the size dialog: "The size line names 10
  sizes, but the pattern's lists have 9. Pick your size by its place in the lists, and check the first
  few numbers against the pattern." Keep the heading's names out of it, since they may not line up.
- **Safety:** positions are only right if the lists drop the *last* size. That's why the dialog warns,
  and why this waits for Elizabeth's pippi notes. If the pattern is simply wrong, this is a job for
  the corrections feature instead.
- **Tests:** unit test with made-up lists (a 10-name heading and nine 9-entry lists → count 9, no
  names). Browser test of the dialog's wording.

### Y2. Comma-only and slash lists (Lopi, Decathlon) · M

- **What:** "Cast on 156, 168, 180, 192, 204, 216, 228 sts" (Lopi, 7 sizes shown by colour) and
  "cast on 60 / 64 / 68 / 72 sts" (Decathlon, "Size: S / M / L / XL"). No brackets, so nothing is marked.
- **Approach:** a new list style, used only when the pattern's size count is already known (from a
  heading or other lists): exactly `count` numbers separated by commas or slashes, all the same
  separator, and followed by a unit (sts, stitches, rows, rounds, rnds, times, cm, in, ", g, m, yds).
  Count must be at least 3.
- **Safety:** no list of a different length is ever marked. Never used to *work out* the size count.
  Not after "Rows" or "Rounds" ("Rows 1, 3, 5, 7" is a list of rows). Not when the numbers are
  dates or fractions like 1/2.
- **Tests:** made-up lines like `Cast on 40, 44, 48, 52, 56 sts` (5 sizes), `work 20 / 22 / 24 rows`
  (3 sizes), and must-not-match ones: `Rows 1, 3, 5, 7, 9: knit`, `Repeat 1/2 of the chart`, and a
  6-number list in a 5-size pattern.

### Y3. Section headings the app doesn't understand yet · M

- **What:** sections for some sizes written in ways round 1 doesn't read:
  - ranges: "Set up the yoke (Sizes I-L only)" (Nova), "for Sizes 1-4" (Hold the Line),
    "Child sizes and Adult XS to XXL" (HARVEST)
  - group words: "Child sizes:", "Adult sizes:" (HARVEST)
  - names without the word "size": "3XL (4XL, 5XL, 6XL):" at the start of a step (HARVEST)
  - brackets inside the heading: "Sizes (S, M, L){1X} Only" (Secret Crop: "1X" is its "1XL")
- **Approach:** in `sizeHeadings()`: expand "A-D", "1-4", and "XS to XXL" into the names between, using
  the pattern's own size names; treat "child sizes" / "adult sizes" as the age names / the letter names;
  accept a run of known size names that ends with ":" at the start of a step; match "1X" to "1XL".
- **Safety:** only names from the pattern's own size list are accepted, so a range can't invent sizes.
  If anything doesn't match, the heading is ignored, as now.
- **Tests:** made-up headings for each style, checking the section's lists are marked for a size in the
  range and greyed out for a size outside it.

### Y4. One-size lines: "Size 7: …" · S

- **What:** La Rentrée (increase rounds), Hold the Line (snug cuff), and Nova (yoke set-up) give
  separate instructions per size: "Size 1: *[K3, LL1]; rep … Size 2: …". Only one name, so it isn't
  read as a heading.
- **Approach:** when "Size N:" (one known name, then a colon) appears **two or more times close
  together**, treat each as a one-size section: your line's "Size N" is marked as yours, the others as
  not yours, up to the next "Size …:" (or 600 characters).
- **Safety:** needs at least two such lines near each other, so a lone "Size 2 shown" isn't affected.
- **Tests:** a made-up block of three "Size N:" lines, checked for size 2 (one "yours", two "not yours").

### Y5. More gauge styles · S–M

| Style | Example | Approach |
| --- | --- | --- |
| A needle size with a decimal in between | "20 sts x 24 rounds … on 4.5 mm [US 7] needles = 10 x 10 cm" (Nova, Haze) | let a full stop through when a digit follows it (4.5) |
| Measurement first | "10 x 10 cm / 4” x 4” = 15 sts x 21 rows" (Summer Lotus) | a second pattern: measurement, then = and sts and rows |
| Per inch, in two sentences | "8.5 Sts per inch … 12 rows per inch" (Decathlon) | a third pattern: "N sts per inch" and "N rows per inch" within 150 characters |
| Stitches only | "9 stitches to 1”" (Cozy), "21sts to 10cm" (Tip Top), "14-15 stitches = 4 inches" (Crème Brûlée) | **don't store**: the gauge calculator works out rows, so it needs a row gauge (`normalizeGauge` in `app.js` drops a gauge with no rows) |

- **Safety:** `parseGauge` takes the first match. Check that every gauge found today stays the same
  (all 33 are right), using `07-real-patterns` and the report script.
- **Tests:** one made-up line per style, plus all the current gauge tests.

### Y6. Named-size lines: "Small size: 14 cm | Large size: 22 cm" (Dahlia) · S

- **What:** two sizes, each on its own, with no list at all.
- **Approach:** if "Small size:" and "Large size:" (or any two size names followed by "size:") appear
  several times, detect 2 sizes named Small and Large, and treat each "X size: …" as a one-size section
  (as in Y4).
- **Tests:** a made-up schematic block; size dialog offers Small and Large.

### Y7. Size names in words · S

- **What:** the dialog offers "size 2 of 3" instead of a name for "Mini (Medium, Jumbo)" (Soho),
  "Women's Medium (Large)" (Cozy), "baby, child, teen, adult small, medium, large, extra-large"
  (Sockhead), and shoe sizes "36/37/38/39 (60 sts), 40/41/42/43 (68 sts)" (Ariose).
- **Approach:** in `labelKind`, a new "word" kind: Mini, Small, Medium, Large, Jumbo, Extra-large /
  X-large, Petite, Regular, Baby, Toddler, Child, Teen, Adult …, with "Women's" and "Men's" skipped like
  "Adult". Shoe sizes: a run of 3 or more numbers joined by slashes is one size, named "36–39".
- **Safety:** names only change what the dialog shows; they don't change which numbers are marked,
  except that sections can then use them.
- **Tests:** each made-up heading gives the right names.

### Y8. "Number (size name)" lists (Sockhead) · S · after Y7

- **What:** "CO 112 (baby), 120 (child), 128 (teen), 136 (adult small), …" Nothing is marked.
- **Approach:** once the size names are known (Y7), read "N (name), N (name), …" with exactly one entry
  per size, names in the pattern's order.
- **Tests:** a made-up line; also that a line with the names out of order isn't read.

### Y9. A list straight after a bracketed code (Summer Lotus) · S

- **What:** "col. Pale Matcha (107) 3 (3, 3, 4, 4, 5) skeins": the "(107) " before the list makes it look
  like the tail of a longer list (`TAIL_OF_LIST`), so it's skipped.
- **Approach:** only count "(n) " as the tail of a list when a number comes right before the bracket
  ("56 (60) " or "23, (25) "), not a word.
- **Tests:** the made-up yarn line is marked; `40 (44) 48 (52) 56` still isn't read as a list starting at 48.

### Y10. A stray comma: "(k2, p2) 6, (7, 7, 8) times" (Indoorsy) · S

- **Approach:** allow a comma between the first entry and the bracket in the "a (b, c, d)" style, but
  only when the bracket closes with exactly the right number of entries.
- **Tests:** the made-up line is marked; `Rows 1, (2, 3)` in a 4-size pattern is not.

### Y11. Small fixes · S each

- The toast says "Highlighting size **size** 2 of 3" when sizes have no names (`pattern.js`, the line
  with "Highlighting size"; `sizeLabel()` already starts with "size").
- Lengths with no inch mark after a list, such as "4.5 (5.5, … 17) from underarm", aren't offered as
  lengths. Accept "from underarm", "from cast-on", and "long" after the list as a length, in the pattern's
  unit. (HARVEST mostly has the ” mark already; check Elizabeth's example first.)

### Y12. The two blank web saves · S · tool, not the app

- `tools/web_to_pdf.py` already saves the whole page when the cleaned-up text is under 300 characters,
  so these two were probably saved before that existed, or the full page also came out blank.
- **Try first:** run the tool again on both pages with `--full`. If the PDF is still blank, the blog
  probably draws its posts with JavaScript (Blogspot "dynamic views"). Then try the plain mobile page:
  add `?m=1` to the address. If that works, the tool can do it automatically for blogspot.com addresses.
- **Then:** after saving, the tool could check the PDF itself (not just the cleaned HTML) and warn if
  it's nearly empty.

## Belongs somewhere else

- **Two-column pages** (Songbird, Vintage Rabbit): the highlight bar only moves straight down. That's a
  viewer feature, not size reading. Idea: when the bar reaches the bottom of a column, the next +1 jumps
  to the top of the next column, after the knitter sets the column split once. Add to `docs/todo.md`
  if the owner wants it.
- **"AT THE SAME TIME" shaping** (Folklore, Simple Summer Tweed): already in `docs/todo.md`
  ("AT THE SAME TIME helper").
- **Per-size blocks like "XS: every 2nd row 7 times, then every 4th row 7 times"** (Tweed): Y4 would mark
  your block; setting up a counter that changes partway is part of the AT THE SAME TIME helper.
- **Pattern errors** (Haze yoke depth, WYIB/WYIF swap, La Rentrée's 51, and maybe pippi): test cases for
  the corrections feature.
- **freckle_sweater** and **SOS_Basic_Sock** (scanned): `docs/ocr-plan.md`.
- **Cozy Autumn Socks** (20 MB): time attaching it on the iPad; add to `docs/device-checks.md`.

## Ready to go

- Text extraction, the report, and the hit dump scripts are in the session scratchpad (`extract.cjs`,
  `report.cjs`, `hits.cjs`, `grab.cjs`). They aren't in the repo. If they're gone, they're about 30 lines
  each: extract each page with pdf.js the way `pageText()` does, then run `sizes.js` on it.
- Every item has made-up test lines above, so tests can be written first.
- Follow `CLAUDE.md` as in round 1: bump `ANALYSIS_VERSION` and `CACHE_VERSION`, no lookbehind, update
  `docs/review-checklist.md` as items are built, and run the report on all 54 patterns after each item
  to check nothing else changed.

## From Elizabeth's second report (proposed, under review)

> **Reviewed** by Elizabeth, the software architect, the UI designer, the web designer, and the mobile
> app developer. Their changes are in [Review results](#review-results-what-changes) below, which
> **overrides** the items here where they differ.

Proposed fixes for the flags in her second report. Red items go first, as the triage rule says.
Each has a made-up test line from her report. **Effort**: S = an hour or so, M = a few hours.

### C1. Size names compared without regard to case (owner's request) · S

- **Today:** most comparisons already ignore case: `labelKind` (its regexes use `/i`),
  `sectionPositions`, and the "is this my size" check (both upper-case before comparing). The one
  case-sensitive spot is the fallback that scans the whole text for letter sizes (`sizes.js:166`).
- **Proposal:** one helper, `sameSize(a, b)`, used everywhere two size names are compared (including
  the new code in R1–R3 and Y3/Y4). It compares a normal form: upper case, spaces taken out ("2 XL" =
  "2XL"), and the spellings that mean the same size made equal: 1X = 1XL, 2X = XXL = 2XL, 3X = XXXL =
  3XL. Shown names stay as the pattern writes them ("Sm", not "SM").
- **Kept case-sensitive on purpose:** the fallback scan of the whole text. Lowercase "s", "m", and "l"
  are everywhere in patterns ("1 m", "k2, m1l", "s2kp"), so reading them as sizes would invent sizes
  from ordinary text. The size line and headings (which say "Sizes …") are read without regard to case.
- **Note:** "Sm" in Dorm Boots means Small, but "SM" in Tip Top and HARVEST is a size between S and M.
  One pattern never uses both, and names are only ever matched against the pattern's own size line,
  so treating them as equal is safe.
- **Tests:** a `sameSize` table (`sm`/`SM`/`Sm`, `1X`/`1XL`, `2X`/`XXL`/`2XL`, `2 XL`/`2XL`, and `S`/`SM`
  not equal); a heading in lower case ("sizes m and l only") greys out the right sections; the fallback
  still finds no sizes in `Knit 1 m, then k2, m1l, s2kp`.

### R1. "an additional N times" and "\*more\* times" · S · red

- **What:** Ariose's "Repeat rows 1 and 2 an additional 13(14) times" sets 13 repeats, not 14.
  Secret Crop's "1, 2 (3, 4…) \*more\* times" gets no counter at all.
- **Approach:** in `explainNumber`, treat "an additional" / "additional" before the number like
  "another" (+1). Allow `*` or `_` around "more" after the number.
- **Tests:** `Repeat Rnd 2 an additional 11 (13) times.` → 12 / 14; `Repeat from * to * 2, 3 (3, 4){5, 6}
  *more* times.` → +1; "a total of 6 times" still gets no +1.

### R2. "ALL SIZES EXCEPT XL" · S–M · red

- **What:** Tip Top's "ALL SIZES EXCEPT XL:" block. XL's "0 more times" becomes a 1-repeat counter,
  and the block isn't greyed out for XL.
- **Approach:** in `sizeHeadings`, read "(all) sizes except X (and Y)" as a section for every size
  in the pattern except those named. For an excluded size, the section is greyed out and its list
  entries are marked "skip", like any section that isn't yours.
- **Safety:** the named sizes must all be on the pattern's size line (`sameSize`); otherwise the
  heading is ignored, as now.
- **Tests:** `ALL SIZES EXCEPT L:` / `Repeat these two rows 6 (4, 0, 0) more times.` (S, M, L, XL):
  greyed out and "skip" for L; 1 repeat for XL; 7 for S.

### R3. Names with a measurement in brackets (Dorm Boots) · M · red

- **What:** "Wms Sizes: Sm (6-7.5), M/L (8-9), XL (9.5-10.5)" comes out as M, L, XL (names taken from
  the heading "Sizes M/L & XL ONLY", with M/L split in two). Picking "M" gives Sm's numbers.
- **Approach:**
  1. `readLabels`: after a name, skip a bracket that holds only a number or number range with an
     optional unit ("(6-7.5)", "(32")", "(81 cm)", "(US 6-7)"), then keep reading names.
  2. Keep paired names ("M/L", "S/M") whole in headings too, as round 1 does on the size line.
  3. When the size line gives names whose count matches the lists, use them, not names from a heading.
- **Safety:** a bracket holding *names* ("XS (S, M)") is still read as names, as now. If anything is
  unclear, show "size 2 of 3" rather than a name that might be wrong.
- **Tests:** `Wms Sizes: Sm (5-6.5), M/L (7-8), XL (8.5-9.5)` / `Cast on 41(44,46) sts.` → names Sm,
  M/L, XL; `Row 10: Sizes M/L & XL ONLY: …` greyed out for Sm, yours for M/L; Folklore's
  "S/M (L/1X, 2X/3X)" unchanged.

### Y13. One-size sections that say "only" · S (with Y4)

- **What:** "Size XS only" … "Size XL only" (On the beach, five in a row), "Only size M" (Santa Baby).
- **Approach:** a heading that names one size and says "only" starts a section for that size alone.
  Because it says "only", it doesn't need Y4's "two in a row" rule. Ends at the next heading, or at
  "All sizes".
- **Tests:** `Size S only` / `Rep rows 3 and 4 12 times more.` → greyed out for M; `Note for L & S
  only:` → S and L (order doesn't matter).

### Y14. Counter wording · S each

- **"16 (…) increase rounds"** (Summer Lotus): allow one word (increase, decrease, plain, more,
  pattern) between the number and "rounds"/"rows".
- **"every 12th (9th) 9th (9th) 9th round"** (Santa Baby): read ordinals (st, nd, rd, th) as list
  entries, but only straight after "every". Then the "Decrease every N rounds" suggestion works.
- **"Repeat Rnd 2-3 a total of 6 times"**: the range regex allows two words before the number; allow
  "a total of" so the counter knows it's 2 rounds per repeat.
- **A range that disagrees with the count** ("R16-29: repeat R1 another 13 times", pippi): don't pick
  one quietly. The suggestion shows both: "Rounds 16–29 is 14 rounds, but the pattern says 13 more
  times. Check before you start."
- **Tests:** her made-up lines for each.

### Y15. More from her report, added to items already planned

- **Y1 (pippi):** her notes say the lists are sizes 1–9 ("Sizes 4-8 only" gives size 9 the 9th entry),
  which supports the first option: use the lists' 9 sizes, with the warning.
- **Y3:** Secret Crop's "1X" against "1XL" is covered by `sameSize` (C1). Add pippi's "Sizes 4-8".
- **Y5:** add Dahlia's "24 stiches x 36 rows" (a common misspelling: accept "stiches") and the
  stitches-only gauges from Dorm Boots, Clover, Crème Brûlée, and the Cami ("rows not given").
- **Y7:** add "Women's XS (S, M…)" (Bra Top) and the shoe-size names "36/37/38/39 (60 sts),
  40/41/42/43 (68 sts)" (Ariose) → 2 sizes named "36–39" and "40–43", never 8.
- **Y10:** add the Bra Top's "64, (68, 74, 78, 82, 88) sts".

### F1. "Count from here" on a counter · M · a feature, for `docs/todo.md`

- **What:** "Continue until 10 rnds have been completed", right after 13 rounds of shaping (Onigiri,
  Koinobori), means 10 plain rounds *from here*, not from the cast-on. The Rug and Colour Palette
  start "Rnd 1" again in every section.
- **Idea:** a "Start counting from here" action on a counter. It keeps the total but shows the new
  count first: "10 since the shaping · 23 in all". Clearing it goes back to the plain total.
- **Questions for the reviewers:** where the action goes (counter menu or long press), how the two
  numbers read at arm's length, and whether a section's own "Rnd 1" restart should do this by itself.

### Not planned (her notes, but not worth it now)

0603's two-column size table (3 sizes found, no names), Soho's foot mark (6’ for Jumbo), Dorm
Boots' two-number lists for some sizes, to-fit ranges ("80-88 (88-94)"), and a second gauge for
another yarn weight. None of them marks anything wrong.

### Pattern errors (not the app's to fix)

Summer Lotus 2XL (172 against 168), 0603's 91, Ariose's gusset and "11 rows", and pippi's yoke
stripe, sleeve pick-up, "Sizes 4-8", and neckband: test cases for the corrections feature
(`../stitch-keeper-pattern-corrections/docs/corrections-plan.md`), and the owner's errata list.
(The architect points out the pippi neckband may be fine: "R1" once plus "another 13 times" is 14
rounds, which matches R16–29. Treat it as "check", not an error.)

## Review results: what changes

Five reviews (Elizabeth, software architect, UI designer, web designer, and mobile app developer).
Where they disagreed, the choice made is noted. This section overrides the items above.

**Owner's answers (December 2):**
- **Build order:** review and merge round 1 first, then round 2 in its own folder.
- **F1:** offer it in both places for now; the owner will ask to remove one if it's annoying in testing.
- **iPad:** a 2018 iPad that still gets updates (so iPadOS 15 or later is very likely). The owner will
  confirm the version once it's charged.
- **P1 and P2 are done in round 1** (see "Review before merging" in `pattern-fixes-progress.md`); P3
  and P4 stay here.

### P. Two bugs that exist today; fix them first · S each

Both are made worse by bumping `ANALYSIS_VERSION`, which re-reads every saved pattern when opened.
(Found by the mobile developer and web designer; confirmed by the architect for P2.)

- **P1. Closing a pattern while it's being re-read loses its sizes for good.** `pattern.js:149–153`
  doesn't check `viewer.token` after `await analyzePattern(doc)`. Leaving destroys the PDF
  (`closePatternDoc`, :263), `getPage` throws, `analyzePattern` catches it (:650), and saves `noText:
  true` stamped with the new version, so it's never re-read. **Fix:** if reading failed, return `null`
  and don't stamp a version; check the token before saving. Also: reuse `viewer.pages`' text instead of
  extracting twice, call `page.cleanup()` after each page, yield between pages, and show "Re-reading
  pattern…" while it runs.
- **P2. A saved size isn't checked after a re-read.** Only attaching a PDF resets `p.size` (:501). After
  a re-read, if the size count changed (pippi 10 → 9), clear the size and ask again; if only the names
  changed (Dorm Boots "M" → "Sm"), keep the position and show "This pattern's size names were updated.
  You're on Sm. Check it's right."
- **P3. Mixed versions offline: the service-worker change** (owner asked that this not be lost).
  `sw.js` fetches each file network-first with a 3 s timeout, *one file at a time*, so on a weak signal
  a new `pattern.js` can run with an old `sizes.js`. Seen already in round 1: new `pattern.js` calls
  `hasPatternText`, which an old `sizes.js` doesn't have, so attaching a PDF fails until the app reloads.
  Every round that adds a function to one file and calls it from another has the same risk.
  - **Fix in `sw.js`:** serve the app files (`APP_FILES`) from **one cache version as a set**, never
    mixing. `install` already downloads all of `APP_FILES` with `cache.addAll` (which fails if any file
    is missing), so keep that. What mixes them is the `fetch` handler: each app file is fetched
    network-first on its own, and `fromNetwork` writes whatever arrives into the *current* cache. Change
    it to cache-first from the current version's cache for everything in `APP_FILES`, with no writing
    from `fetch`, so only a new service worker's `install` brings new files, all at once. It then takes
    over on `activate` and deletes the old cache, as now. The page then offers "A new version is ready:
    reload" (or reloads itself when no pattern or dialog is open), so the new files only ever run
    together. PDF.js in `lib/` is part of the same set.
  - **Also:** move `ANALYSIS_VERSION` into `sizes.js` (next to the logic it describes), so a reading is
    only stamped by the code that made it.
  - **Tests:** a browser test that the service worker's cache holds every `APP_FILES` entry for one
    version; a unit check that `APP_FILES` lists every script `index.html` loads. Device check: update
    the app on the iPad with a weak signal (or turn Wi-Fi off halfway) and confirm it either stays on the
    old version or reloads into the new one, never a mix.
- **P4. Old iPads.** `sizes.js` already uses the regex `d` flag (`'gd'` and `m.indices`, in `main` too),
  which needs Safari/iPadOS 15. On iPadOS 14 or older the app doesn't load. **Ask the owner** which
  iPadOS the iPad runs; add the minimum to `docs/device-checks.md`. New code doesn't add more `d` (use
  `m.index + m[0].indexOf(m[1])`) and never uses the `u` flag or lookbehind.

### Changes to the size-reading items

- **C1 `sameSize`:**
  - Lives in `sizes.js` only (`app.js` never compares names; the saved size is by position).
    Replace the three `toUpperCase` comparisons (:295, :327, :372). Use `toUpperCase()`, not the locale
    version. Normalise each half of a paired name ("L/1X") on its own.
  - **Collision guard:** if two names on the pattern's own size line come out the same (plus-size
    grading "XL, 1X, 2X, XXL"), fall back to a plain case-insensitive compare for that pattern.
  - Drop the space rule: `readLabels` splits on spaces, so "2 XL" never arrives.
  - Ignore case only in size lines and size headings, never in instructions ("sm" = slip marker).
  - Tests add: `XL` ≠ `1X`; `Sizes: S (M, L, XL){1X, 2X}` keeps XL and 1X apart.
- **R1:** add "additional" only when "times" follows ("Work 6 additional rows" stays 6). Write it as
  `[*_]?more[*_]?`, testing a short slice before the number anchored with `$`. Also "rows 1 and 2".
  The +1 note under the button quotes the pattern's own words ("'an additional 13 times' means 14 in
  all"), not a fixed "N more times".
- **R2:** the real bug is a *full-length* list inside a section that isn't yours: it's marked "mine"
  and taken before the section can grey it out. Fix: in a section that isn't yours, turn "mine" hits
  into "skip". Backstop: never offer a repeat counter for "0 more times". Skip `except` headings when
  picking size names. Also read "All other sizes:", "Remaining sizes:", "All sizes but L", and "Except
  for size 2XL" (Elizabeth); leave "All but the largest size" alone. **Riskiest step: compare all 54
  patterns before and after.**
- **R3:**
  - Skip a bracket only after a *letter* name, and only when it holds a measurement: a number or range
    with cm, in, ", ', or no unit, optionally after US, UK, EU, "to fit", or "finished". Never after a
    number name ("1 (2) 3 (4)"), and never when it holds an age ("6-12 mo" is itself a name).
  - Limit the bracket regex's length (for example `\((?:US\s*)?[\d.,\s–-]{1,12}(?:cm|in|"|”)?\)`).
  - Let `readLabelPairs` (:117) mix tokens: "Sm" and "M/L" on one line; "A/B" stays whole when both
    halves are letters. In headings, match the whole token first, then its halves.
  - Simpler step 3: ignore "only"/"except" headings when picking the size line's names.
  - Plus P2's message for Dorm Boots users. A "names guessed" note in the size dialog whenever names came
    from a heading (architect's idea).
- **Y13 "only" sections:** one-size sections can't use list matching (`sizeListRegexes(1)` would match
  every number). For one size: grey out the range for other sizes, and mark the size name for yours.
  "Only" must be within a few words of the name. **Ends** at: the next size heading, "All sizes" /
  "All other sizes" / "Remaining sizes" / "Resume all sizes" / "(all sizes)", or a new part of the
  pattern (SLEEVES, Heel, Gusset). When in doubt, end it early: greying out rows that are yours is the
  worse mistake. "Note for L & S only:" goes to Y3 (known names + colon).
- **New step before R2 and Y13 (architect): give headings a mode.** `sizeHeadings` returns `{start, end,
  names, mode: 'only' | 'except' | 'skip' | 'all'}`, with "All sizes" as a boundary with no names, and
  `lastSectionNames` carries *positions* across pages, not names (otherwise "EXCEPT XL" carries onto the
  next page as a section *for* XL). Changes nothing visible: the report must come out identical.
- **Y14:**
  - **Drop** the "range disagrees with the count" warning: pippi's example actually agrees, so it would
    fire on a correct pattern.
  - "a total of": add `(?:a\s+total\s+of\s+)?`, don't widen `{0,2}`.
  - Ordinals after "every": blank out "th/st/nd/rd" with spaces of the same length before matching (the
    `mostCommonListLength` trick, :191), so `NUM_TOKEN` stays as it is.
  - Words between the number and "rounds": a fixed list (increase, decrease, plain, even, straight,
    more, pattern), not `\w+`.
- **Y1 (pippi dialog):** the warning gets its own paragraph in the amber ⚑ style reminders use, starts
  with "Check:", and is read by screen readers (`aria-describedby`): "⚑ Check: the size line names 10
  sizes, but each list gives only 9 numbers, so one size is missing. Pick which number in each list is
  yours (1 = the first), then check your cast-on against the pattern." Hide the "how many sizes" field
  when the count is known, and show position chips (1st … 9th). The toast after saving repeats the check.
- **Y7 chips:** longer names ("adult small", "36–39") need chips sized to their text (flex-wrap,
  min-width 64px, no wrapping inside a chip) instead of the `minmax(64px, 1fr)` grid.
- **Skip marks and greyed sections:** tooltips never show on touch. Make skip marks tappable, with a
  toast naming the heading ("Not for size L: this part is for all sizes except L."). Add a one-line key
  to the size dialog ("Striped: not for your size. Dashed orange: check this number.").
- **Moved up (Elizabeth):** Crème Brûlée's partial repeat ("Repeat Rounds 9-16 once more, then repeat
  Rounds 9-11"): at least a note on the counter ("then rounds 9–11 only").
- **Later (Elizabeth):** sections named by bust size (Bra Top), once R3 links measurements to names.

### F1 "Count from here": its own feature, in its own folder

All five agree on: no long press (hidden, clashes with press-and-hold to move the bar, not usable with
VoiceOver, and set off by a resting thumb); one big number (the count from here) with "23 in all" small
underneath; Undo restores and clears it; and never restart the count by itself at "Rnd 1" (at most,
offer it).

- **Where it goes (they differed):** the UI designer would start it from the pattern (tapping "10 rnds"
  offers "Count 10 rounds from here", setting the point and a goal of 10) and from the section dialog,
  for the main row count. The mobile developer and web designer would put it in a counter's edit
  dialog. **Choice:** both entry points. The pattern tap is the natural one for Onigiri and Koinobori;
  the dialog is the fallback. Owner to confirm.
- **Data (architect):** an additive `from` field (the total when it was set), handled in
  `normalizeCounter`, cleared by reset and undo, and defined for laps. **No `SCHEMA_VERSION` bump**: a
  bump would make a device that isn't updated yet refuse projects sent to it. The web designer and
  mobile developer suggested a bump; the architect's reason wins. `aria-live` announces only the short
  count.

### Build order (each step leaves all tests passing)

0. Merge round 1 first, then start round 2 in its own worktree (decision 3 above).
1. P1, P2, and P3 (the existing bugs), with tests.
2. R1 and the Y14 wording (`explainNumber` only).
3. `sameSize` with the collision guard: no change in behaviour.
4. Heading modes and positions carried across pages: report identical before and after.
5. R2, with the full-list override and the 0-times backstop: diff all 54 patterns.
6. R3 (bracket skip, mixed pairs, size line over headings), plus P2's renamed-size message.
7. Y13, then Y3 and Y4.
8. The UI items (Y1 dialog, skip-mark taps and key, Y7 chips).
9. `ANALYSIS_VERSION` (now in `sizes.js`) and `CACHE_VERSION` bumps last.

F1 is built separately, in its own worktree.

### Testing changes (architect)

- `07-real-patterns` only checks that values are marked "mine". Add `notMine: { page: [values] }` to
  catch R2-type bugs.
- Commit the report script (now only in a session scratchpad) under `tools/`, saving per-pattern counts
  and names (not pattern text) so before/after diffs survive between sessions.
- A table test from heading text to positions, for a fixed set of names, covering C1, R2, R3, Y3, and Y13.
- Unit tests for "1 (2) 3" names after R3, and for the carry-over across pages.

### For `docs/device-checks.md` (add when built)

- iPad, older Safari: open a pattern saved before the update (pippi, and the 20 MB Cozy Autumn Socks).
  Note how long until the highlights appear; +1 and scrolling stay smooth while it reads.
- iPad: open a saved pattern, tap Back within a second or two, open it again: the sizes are still found.
- pippi with a size chosen before the update: it asks for the size again, and offers 9 positions.
- Dorm Boots with a size chosen before: a message says the names changed; the right numbers are marked.
- Phone, portrait: the size dialog's warning and Save button can be reached.
- Phone, one hand: "count from here" on a counter, count 3 rows, undo 4 times: the mark comes back and
  clears correctly, and the counter row fits on one line.
