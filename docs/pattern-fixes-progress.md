# Grandma Elizabeth's report on the Patterns folder (December 2026)

Her full report, as she gave it. File names are in `Patterns/`; line numbers refer to the code
before the fixes below.

**A few words from Elizabeth**

Well, dear, I've been through the basket. Most of these patterns are honest work: almost every stitch count I checked adds up, which is more than I can say for some of the photocopies I've knit from. The red flags are mostly about Stitch Keeper reading a size line differently from how a knitter reads it. A few of those cases are worse than no help at all, because the app quietly marks the wrong numbers.

One honest note first. My first pass got cut off, and I lost my notes for 29 of the files (they're listed at the end). I didn't want to pass them off as clean, so they need a second look.

## RED: real problems

**Stitch Keeper reads the wrong sizes**

1. **FOLKLORE-CARDIGAN (p.2), app.** The sizes are written "S/M (L/1X, 2X/3X)". `readLabels` (sizes.js:61) stops at "/1X", so the picker offers **S, M, L**. A knitter who picks "M" gets the **L/1X** numbers all the way through. This is the worst one: nothing looks wrong, but every number is. The gauge "16 sts + 22 rows = about 4 in." isn't read either, because "+" isn't one of the separators parseGauge (sizes.js:313) knows.
2. **Nova_Sweater (p.4), app.** The sizes are "A (B) C (D), E (F) G (H), I (J) K (L)". Letters A to L aren't size names to `labelKind` (sizes.js:47). Every list is split into groups of four by commas ("76 (80) 84 (88), 92 (96) 100 (104), …"), so the fallback counting decides there are **4 sizes**. Pick the 2nd and the app marks B, F, *and* J in every list.
3. **Haze_Sweater (p.4), app.** Same trouble with A to K: "76 (82) 84 (88) 92, (96) 98 (102) 110 (108) 114". It counts **5 sizes**, so the knitter gets a wrong number in each half.
4. **HARVEST-tincanknits (p.2), app.** It has 19 sizes, and `MAX_SIZES = 15` (sizes.js:28) throws those lists out. On top of that, the heading says "sizing:", which `\bsizes?\b` (sizes.js:86) doesn't match. The sizes "0-6 mo" have a space before the unit, and "SM" and "ML" aren't known letter sizes. The pattern comes out as unsized. Its math is spotless, by the way.
5. **Lopi_Gjof (p.3 chart), app.** The chart notes "skip rnd size XS, S, M, L" look like a "Sizes … only" section to `sizeHeadings`. So the app marks those rounds as *yours* for XS to L, and greys them out for everyone else. That's backwards. And since sizes skip different rounds, the bar moving one chart row per +1 lands on the wrong row for those sizes.

**Stitch Keeper sets a counter one short**

6. **THE_INDOORSY_SOCKS (p.3), app.** "Rep rows 1-2, 8 (9, 9, 10) times more". sizes.js:345 only knows "N **more times**", so a size 1 counter gets 8 repeats instead of 9 and the heel flap comes out two rows short. "Another N times" would trip the same way.

**Stitch Keeper highlights nothing (it fails quietly, but a whole common style is missed)**

7. **Simple_Summer_Tweed (p.1–3), app.** It reads all 7 size names, but lists like "42 (48, 48, 50) [52, 54, 54]" don't match any of the four list styles (sizes.js:155–172).
8. **Hold_the_Line, app.** Lists like "1 (2, 3, 4) (5, 6, 7, 8)" give either 4 or 5 entries in the counting, never 8. There's no test for this style.
9. **Lopi_Gjof (p.2) and Sockhead_Hat, app.** Comma-only lists ("156, 168, 180, 192, …") with sizes shown only by **colour**. The loose style needs brackets, so nothing gets marked.

**Problems in the pattern itself (nothing the app can do)**

10. **Haze (p.4).** The yoke depth (cm) line "(20.5) 21 (21.5) 23, (25) …" is missing size A's number: 10 entries for 11 sizes. Page 11 has it right.
11. **Nova and Haze (p.8).** The abbreviation key swaps "WYIB: With yarn in front" and "WYIF: With yarn in back". Anyone following the key works the tubular cast-off set-up backwards.
12. **La_Rentree.** Size 3's short-row number "51" breaks the steady +3 run that every other size follows. It's likely a typo, worth checking against errata.
13. **Better Dorm Boots and Clover Tweed Dishcloth (about 23 KB each), tool.** Both PDFs came out **blank**, probably made by `tools/web_to_pdf.py` from Blogspot. Its "under 300 characters, save the whole page instead" fallback didn't save them.

## YELLOW: worth a caution

- **Folklore (p.7–8):** neck and armhole shaping run AT THE SAME TIME, so it needs two counters at once. Its errata are already worked in (Sept 2020 and Jul 2022), bless them.
- **Simple Summer Tweed (p.2):** "READ AHEAD TO **!" with three shapings running at once. The per-size blocks ("XS: every 2nd row 7 times, then every 4th row 7 times") aren't size lists, so they get no highlight, and the counter has to change partway through.
- **La_Rentree:** "Size 7:" per-size lines are ignored (only one name, so it's no heading). It also uses LL1/LLI, and the cuff's "knit 5 rows, then bind off in pattern" needs a second read.
- **Harvest:** separate lists for "Child sizes", "Adult sizes", and "3XL (4XL, 5XL, 6XL)", plus lengths with no inch mark ("4.5 (5.5, … 17) from underarm"), so tap-to-use won't know they're lengths.
- **Nova and Haze (p.4), app:** the gauge "20 sts x 24 rounds … on 4.5 mm [US 7] needles = 10 x 10 cm" isn't read, because the "." in "4.5" stops parseGauge's `[^.;]` before it reaches the "10 cm". Nova's "Set up the yoke (Sizes I-L only)" range isn't understood either.
- **Gjöf:** separate women's and men's lengths, and "in sizes XS, M, XL and 3XL inc only 1 st in last inc rnd". The sleeve math checks out for all seven sizes.
- **Indoorsy (p.3):** a stray comma in "(k2, p2) 6, (7, 7, 8) times" stops that list being marked.
- **Songbird and Vintage_Rabbit:** rows set in two columns, which the bar (straight down only) can't follow.
- **SOS_Basic_Sock:** scanned, no text. The app already says so, and it's in the tests.
- **Cozy_Autumn_Socks:** over 20 MB, too big for my reader, so I couldn't open it. That's under the app's 60 MB limit, but worth timing on an older iPad.

## BEIGE: eyebrow-raisers

- Haze: "(1,1,99)" in the yards, the link "youtube.com/wbatch", and size J casting on fewer stitches than size I (it checks out later).
- Simple Summer Tweed: "8, (8, 9, 10)" and "next and following 2 10th rounds".
- Pocket Chicken: an abbreviation that's never used, plus "use ad a keychain". Its "no-pressure chicken" made me smile.
- Snowbird: "larger size dons" and "3Rd don". Stjärna: "wyib" is defined but never used. Sockhead: "stitche(s)". Vintage Rabbit: "seemed to another piece", from a 1940s Patons pattern with no gauge.

## Made-up fixture lines

- `Sizes S/M (L/1X, 2X/3X)` / `Cast on 88 (104, 120) sts.` (expect 3 sizes named S/M, L/1X, 2X/3X)
- `Size: A (B) C (D), E (F) G (H)` / `Cast on 72 (76) 80 (84), 88 (92) 96 (100) sts.` (expect 8 sizes)
- `Rep Rows 1-2, 7 (8, 8, 9) times more.` (expect 8 repeats for size 1)
- `Cast on 40 (44, 48, 52) [56, 60, 64] sts.` (expect 7 entries)
- `Rnd 23 skip rnd size XS, S` (expect no section greying)

## Looked clean

Maker_Maker_Hot_Water_Bottle, gourdgeous_knit_pumpkin, Songbird, Snowbird, Vintage_Rabbit, pocket_chicken, Stjärna2 (the counts all work; only beige or layout notes). ENG_Ozetta_OctoberPullover, OzettaSeasonsSweater2021E, SlowMorningDK, and tkm-crew-neck are already covered by `tests/browser/07-real-patterns.test.js`.

**Notes lost, needs a second skim:** Color_Palette_Socks, Soho_Scrunchie, Summer_Secret_Crop, Tip_Top_Tank, LakeReed, Summer Lotus, both AllYouNeed files, freckle, Dahlia, Tiilda, Onigiri, Koinobori, 0603_Project_Bag, GrrlfriendMarketBag, pippi, My_Cup_of_Tea, Sampler_Scarf, Decathlon, Rug, On_the_beach, SantaBaby, Henry's Bunny, So_Sporty, Scrap_Bag, Ariose, Crème Brûlée, Summer Lace Cami, and the Bra Top.

If you only fix one thing first, dear, make it Folklore, Nova, and Haze: wrong numbers that look right are the only kind that make a knitter rip back a whole yoke.

---

# Second report: the 29 lost-notes patterns, plus three web saves (December 2026)

Elizabeth re-checked the 29 files in three baskets, then the re-saved Better Dorm Boots and Clover
Tweed and the new Chinese Waves Dishcloth, then pippi, Decathlon, and the Rug again (to get their
notes and page numbers back). Checked against the code on this branch (round 1 fixes in).
App findings marked "confirmed" were checked against the code by Claude; the rest are from her reading.

## Verdicts

| Pattern | Verdict |
| --- | --- |
| Tip_Top_Tank | **Red** (app) |
| Ariose_Socks | **Red** (app, and pattern errors) |
| Better Dorm Boots | **Red** (app) |
| Summer Lotus | **Red** (pattern error), plus yellow |
| 0603_Project_Bag | **Red** (pattern error), plus yellow |
| pippi_pullover | **Red** (pattern errors), plus yellow |
| Summer_Secret_Crop, Dahlia, freckle, AllYouNeed Aran DK, Soho, Onigiri, Koinobori, On_the_beach, SantaBaby, Crème Brûlée, Summer Lace Cami, Bra Top, Decathlon | Yellow |
| Color_Palette_Socks, LakeReed, AllYouNeed Recipe, Tiilda, GrrlfriendMarketBag, My_Cup_of_Tea, Sampler_Scarf, Rug, Henry's Bunny*, So_Sporty*, Scrap_Bag*, Clover Tweed, Chinese Waves | Clean (beige at most) |

\* Verdict only: the page-by-page notes for these three were lost when her reading room ran out.

## RED: the app

1. **Tip Top Tank (p.3–4): "ALL SIZES EXCEPT XL:".** The block says "Repeat these two rows 8 (6, 5, 2,
   1, 1, 0, 0) more times". XL's "0 more times" becomes a 1-repeat counter (`explainNumber`, 0 + 1), and
   `sizeHeadings` reads no names after "SIZES EXCEPT", so the block isn't greyed out for XL. An XL
   knitter works two extra rows and ends with 14 strap sts, not 15. XXL's "0" really is 1 repeat, so
   the fix is reading "except", not the counting.
2. **Ariose (p.2 and p.4): "an additional N times" (confirmed).** "Repeat rows 1 and 2 an additional
   13(14) times": the +1 only follows "more" or "another", so the counter gets 13 instead of 14. The
   heel flap comes out 2 rows short and the heel turn one pair short. Same trouble as Indoorsy (fix 4).
3. **Better Dorm Boots (p.1–3): size names come out M, L, XL (confirmed by running `detectSizeInfo`).**
   "Wms Sizes: Sm (6-7.5), M/L (8-9), XL (9.5-10.5)": `readLabels` stops at the shoe-size bracket, so
   the names come from the heading "Sizes M/L & XL ONLY", which splits M/L into M and L. Picking "M"
   gives Sm's numbers. Those headings also count as covering all three sizes, so M/L-and-XL-only rows
   aren't greyed out for Sm. `labelKind` also reads "Sm" as the size SM.

## RED: mistakes in the patterns (for the owner and the corrections feature)

- **Summer Lotus (p.4):** 2XL body split 38 + 10 + 76 + 10 + 38 = 172, but it says 168 (168 matches the
  bust). Every other size adds up.
- **0603 Project Bag (p.3):** "You now have 91 (122) 152 sts": size 1 is 34 + 11 + 34 + 11 = 90.
- **Ariose (p.4):** the second gusset side says "an additional 15 stitches" for both sizes (the first
  side is 15(16)), so the large size has 87, not 88. "(for a total of 11 rows)" is right only for the
  small size; the large works 13.
- **pippi** (printed page numbers, one ahead of the PDF's):
  - p.7 (PDF 6): the front yoke has an extra blue section plus 20 rows (red, blue, blue, red against
    the back's red, blue, red). Without it the front is 68 rows for size 1, like the back.
  - p.8 (PDF 7): the six sleeve pick-up parts don't add up to the total "80 (92) 96 (104) 112 (120)…":
    they give 88 (2), 90 (3), 110 (5), and 118 (6). Sizes 1, 4, 7, 8, and 9 add up. (Nothing is on hold.)
  - p.5 (PDF 4) and p.7 (PDF 6): "Sizes 4-8 only" should be 4-9: the lists give size 9 a count
    ("… 4 (5) 5 times", 146 + 10 = 156), and the body join only adds up if size 9 works it.
  - p.8 (PDF 7): neckband "R16-29: repeat R1 another 13 times": rounds 16-29 are 14, not 13. Trust the
    round numbers (they match the band's first half).

## YELLOW: the app misses something (quietly; nothing wrong is marked)

- **Sections for one size aren't understood:** "Size XS only" … "Size XL only" (On the beach p.2–3,
  five in a row), "Only size M" (Santa Baby p.3). "Only sizes S and M" does work. See round 2 item Y4.
- **Secret Crop (p.3–4):** "Sizes (S, M, L){1X} Only" and "Sizes {2X, 3X, 4X, 5X} Only": 1X isn't
  matched to the size line's 1XL, so the sections are ignored (Y3).
- **Repeat wording with no counter, or a thin one:**
  - "Repeat from * to * 1, 2 (3, 4, 3, 4){3, 6, 6, 10} \*more\* times" (Secret Crop p.3): the asterisks
    around "more" stop the "times" match.
  - "until you have worked a total of 16 (…) increase rounds" (Summer Lotus p.3): no counter.
  - "every 12th (9th) 9th (9th) 9th round, a total of 6 (6) 8 (8) 9 times" (Santa Baby p.4): the "th"
    endings stop the list, so no "every N rounds" counter.
  - "Repeat Rnd 2-3 a total of 6 times": the count is right (no +1), but the range regex allows only
    two words before the number, so "rounds per repeat" is lost (`explainNumber`).
- **Size lines not read:**
  - Ariose (p.1): "36/37/38/39 (60 sts), 40/41/42/43 (68 sts)" gives 2 sizes, no names (Y7). Careful
    not to make it 8.
  - Bra Top (p.3): "Sizes: Women's XS (S, M, …)": "Women's" stops the heading (Y7).
  - 0603 (p.2): "Sizes" and ": 1 (2) 3" sit in different table columns; 3 sizes found, no names.
  - Dorm Boots (p.2–3): two-number lists for some sizes only ("k(23,24)", "[75,77 sts]").
- **Stray commas:** "64, (68, 74, 78, 82, 88) sts" (Bra Top p.5), like Indoorsy's (Y10).
- **Gauges not read:**
  - "24 stiches x 36 rows = 10X10 cm" (Dahlia p.3): misspelled, so the audit's "none given" is wrong.
  - Stitches only: Dorm Boots, Clover Tweed, Crème Brûlée (p.3), and the Cami's swatch (p.3) (Y5).
  - One gauge per yarn weight: AllYouNeed Aran DK (p.2–3) and Soho (p.2–3) keep only the first.
- **Lengths:** Soho's "2” (4”, 6’)" uses a foot mark for Jumbo, so no length for that size.
- **Counts that start over:**
  - Onigiri and Koinobori (p.3): "until 10 rnds have been completed" means plain rounds *after* the
    shaping (Koinobori's chart: 17 + 23 = 40). Elizabeth's idea: a "count from here" mark on a counter.
  - Koinobori (p.3, p.7): "Repeat Rnd 1-2 one more time", then "Rnd 9": round numbers drift.
  - Rug (pp.4–9) and Colour Palette (all six blocks): "Rnd 1" starts over in every section.
- **Decathlon (p.1):** the toe note "[18 / 19 / 22 / 25 rounds worked]" is 2 rounds short in every size
  if every repeat is worked; go by the stitch counts.
- **Rug (p.8):** the text says "( Section 4 chart )", but a "Section 13 Chart" is printed beside it.
- **Partial repeats:** "Repeat Rounds 9-16 once more, after that repeat Rounds 9-11" (Crème Brûlée p.6).
- **Bra Top (p.5):** a section named by bust measurement ("For the 38”, 40”, and 42” bust…").
- **To-fit ranges** "24-26, (28-30, …" (Cami p.2) and "80-88 (88-94) 96-104" (Santa Baby p.1) aren't
  marked. Harmless.
- **freckle:** pictures only (12 pages, crisp). A good OCR test.
- **Pattern-side cautions:** Ariose's heel flap says "sl1 wyif" but the turn says "wyib" (p.4); On the
  beach sends size L to "page 5" (p.3) and swaps M1L/M1R in the XL sleeve row; Crème Brûlée's markers
  ("every 10/…/8") don't line up with Round 2's rib (p.5); Chinese Waves only says how to hold the yarn
  for the slips after the rows; pippi says "rows" while working in the round (p.7–8); Freckle's size 1
  marker round adds up to 185, not 184 (p.9–10), the "184 (196) …" total misses the 8 just added
  (p.10), and the collar depth is a blank placeholder (p.11).

## BEIGE: typos and leftovers (pattern side, nothing for the app)

Colour Palette: "go to page …" placeholder, "N5". Lake Reed: "kRCtog" against "kCRtog", "needle
needle". Tip Top: bust 76/99 (p.2) against 75/100 (p.6), an unclosed inch list, a stray "[" (p.5).
Secret Crop: "Beta v1.0" footer. Recipe: the worked example's 6 sts per inch gets saved as the gauge;
an unclosed bracket (p.1). AllYouNeed Aran DK: "wides point". Dahlia: "Dec" on row 39 instead of 38
(p.8). Dorm Boots: "descreases", mismatched brackets. Clover: no yarn given. Cami: "[153, 167.75,
181.75}", "sl1kwtyib". Santa Baby: size S 184 sts is 92 cm, not 90. On the beach: "nefore". Ariose:
"40/41/42/23". Crème Brûlée: "Cut he yarn", web leftovers. Bra Top: "Get if Girl". Rug: "Place M"
against "sl MM", hem 124 cm looks generous. pippi: "SM = marker", "bac ward". Decathlon: "5 / cm]".

## Made-up fixture lines (her suggestions)

- `ALL SIZES EXCEPT L:` / `Repeat these two rows 6 (4, 0, 0) more times.` (S, M, L, XL: "skip" for L, 1 repeat for XL)
- `Repeat Rnd 2 an additional 11 (13) times.` (12 (14) repeats in all)
- `Wms Sizes: Sm (5-6.5), M/L (7-8), XL (8.5-9.5)` / `Cast on 41(44,46) sts.` (names Sm, M/L, XL)
- `Row 10: Sizes M/L & XL ONLY: K5, yo, k(20,22), yo, k5. [61,65 sts]` (greyed out for Sm)
- `Sizes: XS, S (M, L){1XL, 2XL}` then `Sizes (M, L){1X} Only` (1X means 1XL)
- `Repeat from * to * 2, 3 (3, 4){5, 6} *more* times.` (count + 1)
- `Dec every 10th (8th) 8th (8th) 6th rnd, a total of 5 (6) 6 (7) 8 times.` (5 entries, "every 10 rounds", 5 times)
- `Repeat Rnds 2-3 a total of 4 (5, 6) times.` (2 rounds per repeat, no +1)
- `Rep last 2 rows twice more – 58, (62, 66, 70, 74, 78) sts.` (6 entries)
- `Sizes: Women's XS (S, M, L)` (4 names)
- `Sizes: 35/36/37 (56 sts), 38/39/40 (64 sts)` (2 sizes named "35/36/37" and "38/39/40", not 6)
- `Size S only` / `Rep rows 3 and 4 12 times more.` (greyed out for other sizes)
- `Sizes 3-7 only:` (a range: 3, 4, 5, 6, and 7)
- `Note for L & S only:` (sizes out of order: still S and L)
- `R12-25: repeat R1 another 12 times` (range says 14 rounds, count says 13: flag it)
- `Repeat R1, R2 & R3 until 44 / 48 / 48 / 44 sts remain` (one 4-size list; "R1, R2 & R3" is not a list)
- `until foot measures ≈1 / 1.25 / 1.5 / 1.75"/ [2.5 / 3.25 / 3.75 / 4.5 / cm] less` (4 entries)
- `Knit until piece measures 3” (5”, 7’) / 8 (13, 18) cm.` (a length for all three sizes)
- Two-column page text: `Sizes\nGauge\n:\n:\n1 (2) 3\n22 sts x 30 rows = 10 cm x 10 cm` (3 sizes, gauge read)
- `Gauge: 22 stiches x 30 rows = 10x10 cm` (optional: forgive the typo)
- `Gauge: 16 sts = 4" in stockinette` (stitches only: say "rows not given")

## Notes for `07-real-patterns`

The re-saved Better Dorm Boots and Clover Tweed now have text, but this folder's `Patterns/` still
has the old blank copies. When the new copies are copied in, the two `noText` checks will fail: change
them to check the text is found (and, once fixed, Dorm Boots' names Sm, M/L, XL).

---

# Pattern fixes: red flags (progress notes)

Fixes for the red flags Grandma Elizabeth found in `Patterns/`, cross-checked with the earlier
machine audit (`../stitch-keeper-pattern-audit/docs/pattern-audit.md`, uncommitted there).
Only app-side red flags are in scope; yellow and beige flags wait for the owner.
Nothing is committed yet (commit only when asked). All tests pass after each step.

## Done

1. **Paired size names** `S/M (L/1X, 2X/3X)` read as 3 sizes with those names (Folklore: choosing
   "M" used to give L/1X's numbers). Also gauge with `+` ("16 sts + 22 rows"), and `{…}` groups in
   size names (Cami and Secret Crop now find all 10 names).
2. **Letter-named sizes A–O** and **comma-grouped lists** for 6+ sizes
   (`76 (80) 84 (88), 92 (96) …`). Nova (12) and Haze (11) are now right everywhere; they used to
   mark 2–3 numbers per list. A list followed by `, 92 (96)` is no longer marked as a list of its own.
   `ANALYSIS_VERSION` 2 → 3, `CACHE_VERSION` v9 → v10. Real-pattern checks added for all three.

3. **Grouped bracket lists** read as one list: `a (b, c, d) [e, f, g]` (Tweed),
   `a (b, c, d) (e, f, g, h)` (Hold the Line), `a (b, c, d) {e, f, g} [h, i, j]` (Cami),
   `a, b (c, d, e, f){g, h, i, j}` (Secret Crop), and La Rentrée's yarn line. A list followed by
   another bracket group is never marked on its own (Hold the Line's wrong "not your size" is gone).
   Tweed's names come from the standard list, which now has XXL and XXXL. Real-pattern checks added.

4. **"N times more" / "another N times"** count as N + 1 repeats, like "N more times" (Indoorsy's
   heel flap counter was one repeat short).
5. **"skip rnd size XS, S" chart notes** (Lopi) mark "skip" for the sizes named, nothing for the
   others, and never start a section. They used to be read as sections *for* those sizes.
6. **Stitch counts after numbered steps** (`1: k10 (10) 2:`, `12. k8 (8) 13.`) aren't size lists.
   Pocket chicken is one size again, with no marks. Real-pattern check added.

7. **Up to 20 sizes** (HARVEST has 19): `MAX_SIZES` 15 → 20, used in `app.js` (loading saved
   projects), `pattern.js` (typing the sizes in), and `index.html` too. "sizing:" headings,
   ages with a space ("0-6 mo"), ages then "Adult XS, S, …", and SM/ML as size names
   (Tip Top Tank gets its names too).
8. **Blank web saves** (Better Dorm Boots, Clover Tweed) now count as "no text" (`hasPatternText`
   in sizes.js ignores the "Saved from" line and needs over 200 letters). The size dialog says
   "scanned picture, or a web page that saved blank".

All red flags on the app side are done: 358 checks pass. Nothing is committed.

### Review before merging (December 2)

Found by the round 2 reviewers, but caused or made worse by this round's `ANALYSIS_VERSION` bump,
which re-reads every saved pattern when it's opened. Fixed here, before merging:

9. **Your size after a re-read.** Only attaching a PDF used to check the saved size. Now a re-read
   does too: if the number of sizes changed (Nova 4 → 12, Haze 5 → 11), the size is cleared and a
   message asks you to choose again; if only the names changed (Folklore "M" → "L/1X"), your place is
   kept and the message names it. (`pattern.js`, in `openPattern`.)
10. **Closing a pattern while it's re-read.** A read that fails partway (the PDF is closed under it)
    used to be saved as "no text", for good. `analyzePattern` now returns `null` then, and the pattern
    is read again the next time it's opened.
11. **A race in drawing the marks.** `applySizeMarks` read `p.size` again after an `await`, so
    clearing the size (item 9) mid-draw threw. It now uses the size it started with.
12. **Re-saved web pages.** Better Dorm Boots and Clover Tweed now have text, so their
    `07-real-patterns` checks look for the text instead of "no text" (blank saves are still covered by
    the `hasPatternText` unit test).

361 checks pass.

**Left for round 2:** mixed app versions offline (a new `pattern.js` with an old `sizes.js` calls
`hasPatternText`, which isn't there yet, until the app reloads), and the rest of the reviewers' notes
(`docs/round-2-plan.md`).

## Needs a real device

- The size dialog with 19 sizes (HARVEST) on the iPad and a phone: does the list fit and scroll?
  (`docs/device-checks.md` only exists, uncommitted, in the main folder, so add it there when merging.)

## Left for the owner (not red, or not the app's to fix)

- **Pattern errors** (Elizabeth): Haze's yoke-depth (cm) line is missing size A (p.4; the app
  flags it "check"); Nova and Haze swap WYIB and WYIF in the key (p.8); La Rentrée size 3's "51"
  breaks the +3 run. Worth checking against errata.
- **Re-save** Better Dorm Boots and Clover Tweed with `tools/web_to_pdf.py --full`; maybe look at
  why the tool's fallback (`MIN_CLEAN_TEXT = 300`) didn't catch them.
- **Yellow, not done:** comma-only lists with sizes shown by colour (Lopi, Sockhead); slash lists
  (Decathlon); pippi (heading names 10 sizes, lists have 9); "Sizes I-L only" ranges (Nova);
  "Size 7:" one-size lines (La Rentrée); more gauge styles (Nova, Haze, Summer Lotus, Decathlon,
  stitches-only); word size names (Mini/Medium/Jumbo, baby/child…); two-column rows (Songbird,
  Vintage Rabbit); timing the 20 MB Cozy Autumn Socks on an older iPad; the "size size 2 of 3" toast.
- **Elizabeth's lost notes:** she couldn't re-check 29 files (listed in her report); the machine
  audit covers them for sizes and gauge.

Tools used (in the session scratchpad, not the repo): a Node script that extracts each PDF's text like
`pageText()` does, a report of sizes/gauge/marks per pattern, and a hit dump with context.

## Next

Round 2 (the yellow flags, and sorting Elizabeth's notes on the 29 patterns) is planned in
`docs/round-2-plan.md`. Nothing from it is built yet.
