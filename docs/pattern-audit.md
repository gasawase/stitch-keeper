# Pattern audit (December 2026)

> **Snapshot from before round 1 (December 1, 2026).** Many verdicts below are out of date: round 1
> fixed most of the ❌ and ⚠️ rows, and round 2 is fixing more. For where things stand now, see
> [pattern-fixes-progress.md](pattern-fixes-progress.md) and [round-2-plan.md](round-2-plan.md).
> The fix plan written from this audit was replaced by those two, and removed; it is in git history
> (commit c44aac1, `docs/pattern-fixes-plan.md`).

How well Stitch Keeper reads the 54 PDFs in `Patterns/`. Each PDF was attached in the test browser.
For each one I recorded what `analyzePattern()` stored, then chose a middle size and counted the
`findSizeHits()` hits on every page. A second, looser search looked for size-like runs that got no
hit at all. The worst cases were then checked by eye in screenshots.

Pattern PDFs are copyrighted, so this file quotes only numbers and a word or two. Example lines in
the **Problems** section show the *shape* of the problem, with made-up numbers.

**Columns:** *Text* = scanned (no text), or pages with almost no text (usually a cover photo or a
chart drawn as a picture). *Hits* = mine / skip / check for the middle size. *Verdict*: ✅ fine,
⚠️ partly wrong, ❌ wrong or misleading.

## Summary

| PDF | Pages | Text | Sizes found | Right? | Gauge | Hits | Verdict |
| --- | ---: | --- | --- | --- | --- | --- | --- |
| 0603_Project_Bag | 3 | p1 photo | 3, no names | yes ("Size 1…3" only in prose) | 19/29 per 10 cm ✓ | 16/0/0 | ✅ |
| Simple_Summer_Tweed_V-Neck | 5 | | 4, no names | **no**: 7 sizes, `XS (S M L) [XL XXL XXXL]` | 16/23 per 10 cm ✓ | 13/0/0 | ❌ |
| Dahlia_Hair_Tie_Bow | 8 | p1 photo | none | **no**: 2 sizes, "Small size: … \| Large size: …" | none (none given) | – | ⚠️ |
| AllYouNeed_Aran_DK | 4 | | none | yes (one size, two yarn weights) | 22/32 per 10 cm ✓ | – | ✅ |
| AllYouNeed_Recipe | 3 | | none | yes (fill-in recipe) | 6/8 per 1 in (worked example) ✓ | – | ✅ |
| Ariose_Socks | 6 | | 2, no names | yes (shoe sizes `36/37/38/39`) | 32/44 per 10 cm ✓ | 38/0/0 | ✅ |
| Better Dorm Boots | 1 | **only title** | none | can't tell | – | – | ❌ blank save |
| Color_Palette_Socks | 6 | p6 photo | none | yes (one size) | 35/47 per 10 cm ✓ | – | ✅ |
| Cozy_Autumn_Socks | 5 | p5 photo | 2, no names | yes (Medium (Large)) | **missed** ("9 stitches to 1"") | 14/0/0 | ⚠️ |
| Crème Brûlée Cable Hat | 7 | p7 photo | none | yes (one size) | **missed** ("14-15 stitches = 4 inches") | – | ⚠️ |
| Decathlon_Socks | 1 | | 4: S M L XL | yes | **missed** (per-inch style) | **0**/0/0 | ❌ |
| ENG_Ozetta_OctoberPullover | 10 | p1 photo | 9: XS…5XL | yes | 18/28 per 4 in ✓ | 61/1/0 | ✅ |
| FOLKLORE-CARDIGAN | 12 | | 3: S M L | count yes, **names no** (`S/M (L/1X, 2X/3X)`) | **missed** ("16 sts + 22 rows") | 85/0/0 | ⚠️ |
| freckle_sweater | 12 | **scanned** | none | – | – | – | ❌ scanned |
| Clover Tweed Dishcloth | 1 | **only title** | none | can't tell | – | – | ❌ blank save |
| gourdgeous_knit_pumpkin | 5 | | none | yes (one size) | none given | – | ✅ |
| GrrlfriendMarketBag | 4 | | none | yes (one size) | none given | – | ✅ |
| HARVEST-tincanknits | 9 | p8 chart | 12, no names | **no**: 19 sizes (0-6 mo … 5XL) | 18/24 per 4 in ✓ | 6/0/0 | ❌ |
| Haze_Sweater | 16 | p1–2 photos | 5, no names | **no**: 11 sizes A–K, in comma groups | **missed** | 45/2/**43** | ❌ |
| Henry_s_Bunny | 4 | | none | yes (toy) | none given | – | ✅ |
| Hold_the_Line | 8 | | 8: 1–8 | yes | 21/28 per 10 cm ✓ | **1/15**/0 | ❌ |
| How to Knit a Bra Top | 6 | | 6: XS…2XL | yes | 19/27 per 4 in ✓ | 14/0/0 | ✅ |
| HR_SantaBaby | 5 | p5 photo | 5: S…2XL | yes | 20/28 per 10 cm ✓ | 30/6/0 | ✅ |
| Koinobori_Pouch | 7 | p5–6 charts | none | yes (one size) | 23/35 per 10 cm ✓ | – | ✅ |
| LakeReedEN | 4 | | none | yes (one size) | 20/30 per 10 cm ✓ | – | ✅ |
| La_Rentree | 6 | | 10: 1–10 | yes | 19/25 per 10 cm ✓ | 27/0/0 | ⚠️ |
| Lopi_Gjof | 4 | p1 photo | 7: XS…3XL | yes | 18/24 per 10 cm ✓ | **0**/9/0 | ❌ |
| Maker_Maker_Hot_Water_Bottle | 2 | | none | yes (one size) | 22/30 per 10 cm ✓ | – | ✅ |
| My_Cup_of_Tea | 4 | | none | yes (one size) | 17/22 per 2 in ✓ | – | ✅ |
| Nova_Sweater | 16 | p1–2 photos | 4, no names | **no**: 12 sizes A–L, in comma groups | **missed** | 144/0/0 (wrong) | ❌ |
| Onigiri_Pouch | 4 | p1 photo | none | yes (one size) | 24/28 per 10 cm ✓ | – | ✅ |
| On_the_beach_revisited | 5 | | 5: XS…XL | yes | 18/26 per 10 cm ✓ | 35/0/0 | ✅ |
| OzettaSeasonsSweater2021E | 12 | p1 photo | 9: XS…5XL | yes | 15/30 per 4 in ✓ | 55/1/0 | ✅ |
| pippi_pullover | 8 | p1, p8 photos | 10: 1–10 | heading says 10, **every list has 9** | 18/27 per 10 cm ✓ | **0**/0/**64** | ❌ |
| pocket_chicken | 6 | p1 photo | **3** | **no**: one size | none given | 11/0/0 (all false) | ❌ |
| Rug_Ravelry_Release_2017 | 10 | p8 chart | none | yes (one size in the text) | 15/17 per 10 cm ✓ | – | ✅ |
| Sampler_Scarf | 1 | | none | yes | none given | – | ✅ |
| SlowMorningDK | 5 | p5 photo | 3: 1–3 | yes | 28/40 per 10 cm ✓ | 7/1/0 | ✅ |
| Snowbird | 5 | | none | yes (toy) | none given | – | ✅ |
| Sockhead_Hat | 3 | | 3: "5 6 7" | **no**: 7 sizes, as `112 (baby), 120 (child), …` | 32/46 per 10 cm ✓ | **0**/0/0 | ❌ |
| Soho_Scrunchie | 3 | | 3, no names | yes (Mini (Medium, Jumbo)) | 24/32 per 4 in ✓ | 9/0/0 | ✅ |
| Songbird | 8 | | none | yes (toy) | none given | – | ✅ |
| SOS_Basic_Sock | 12 | **scanned** | none | – | – | – | ❌ scanned |
| So_Sporty_Socks | 11 | p1, p4 photos | none | yes (pattern says it's one size) | 44/66 per 10 cm ✓ | – | ✅ |
| Stjärna2 | 4 | | none | yes (one size) | 24/36 per 4 in ✓ | – | ✅ |
| Summer Lace Wavy Cami | 8 | | 4: XXS XS S M | **no**: 10 sizes, `XXS (XS, S, M) {L, XL, 2XL} [3XL, 4XL, 5XL]` | none given | 7/0/0 | ❌ |
| Summer Lotus - Blouse | 5 | | 6: XS…2XL | yes | **missed** ("10 x 10 cm … = 15 sts x 21 rows") | 33/0/0 | ⚠️ |
| Summer_Secret_Crop | 5 | | 6: XXS…1XL | **no**: 10 sizes, `XXS, XS (S, M, L, 1XL){2XL, …}` | 17/29 per 4 in ✓ | **0**/0/0 | ❌ |
| THE_INDOORSY_SOCKS | 5 | | 4: 1–4 | yes | 26/36 per 10 cm ✓ | 22/0/0 | ✅ |
| The_Scrap_Bag | 3 | | 3: S M L | yes | 25/35 per 10 cm ✓ | 5/0/0 | ✅ |
| Tiilda_Hat | 5 | | none | yes (one size) | 15/22 per 4 in ✓ | – | ✅ |
| Tip_Top_Tank | 6 | | 8, no names | count yes (names `SM`, `ML` not known) | **missed** ("21sts to 10cm", no rows) | 31/0/0 | ⚠️ |
| tkm-crew-neck | 10 | p1 photo | 9: XS…5XL | yes | 13/20 per 10 cm ✓ | 28/14/0 | ✅ |
| Vintage_Rabbit | 3 | | none | yes (toy) | none given | – | ✅ |

**Totals:** 31 ✅, 7 ⚠️, 16 ❌. Of the ❌: 2 are scanned, 2 are blank web saves, and 12 are detection problems.
Nothing failed to open, and nothing was slow: the slowest PDF took 9 s in all (the scanned SOS sock, about 2.5 s for its slowest page).
None of the "none" results for one-size items were wrong, except the Dahlia bow.

## Problems

### A. Wrong numbers that look right (most serious)

These mark a number as **yours** when it isn't, which is exactly what the app must never do.

- **Comma-separated groups of sizes.** `Nova_Sweater` (sizes A–L) and `Haze_Sweater` (A–K) print
  each list in groups, e.g. `10 (12) 14 (16), 18 (20) 22 (24), 26 (28) 30 (32)`. Nova's size
  count comes out as 4, so every group is treated as its own list, and **three numbers per list**
  are marked as yours (p3–p14). Haze comes out as 5: the first group is marked, and the rest of
  each list is flagged *check* (43 times, p4–p14). Both patterns spell out the sizes as
  `Size: A (B) C (D), E (F) …`, but `labelKind` doesn't know single letters A–L as size names.
- **Grouped lists with a "Sizes … only" section in front.** `Hold_the_Line` prints lists as
  `20 (22, 24, 26) (28, 30, 32, 34)`. A `Sizes 5, 6, 7, 8` heading then makes the *first group*
  of the lists that follow count as a 4-size section list, so for size 4 those lists are marked
  **not your size** (grey) when they hold size 4's number (p4–p5, 15 skip marks). The main
  lists are otherwise never marked (p3–p6).
- **Stitch counts after numbered rounds.** `pocket_chicken` is one size, but lines like
  `1: k10 (10) 2: …` read as size lists, so 3 sizes are detected and 11 numbers are marked on p4
  (and p5). A knitter choosing "size 2 of 3" would trust them.
- **More size groups than were detected.** `Summer Lace Wavy Cami` (`a (b, c, d) {e, f, g} [h, i, j]`)
  and `Simple_Summer_Tweed` (`a (b c d) [e f g]` names, `a (b, c, d) [e, f, g]` lists) mark
  only the first group. That's correct for the first sizes, but sizes after the first group
  can't be chosen, and nothing warns that the list goes on (Cami p2–p5, Tweed p1–p4).
- **More than 15 sizes.** `HARVEST` has 19 (baby to adult), above `MAX_SIZES = 15`. Lists of 19
  are ignored, and 12-entry adult-only lists set the count to 12, so a child size's position is
  used inside an adult list (p5–p6).

### B. Size lists that are never marked

- **Curly-brace groups:** `Summer_Secret_Crop`, `a, b (c, d, e, f){g, h, i, j}`: 0 marks, about 24 runs (p1–p5).
- **Plain comma lists and tables:** `Lopi_Gjof`, `68, 72, 76, 80, 84, 88, 92 sts`, and a size table
  with names in one row and numbers in the next (p2–p4). Its "size XS, S" sections *are* found.
- **Slash lists:** `Decathlon_Socks`, `9 / 9 / 10 / 10 sts` (p1). The size names `S / M / L / XL` are found.
- **Number then size name:** `Sockhead_Hat`, `112 (baby), 120 (child), …` (p2). The names
  "baby, child, teen, adult small …" aren't known either, and the size names "5 6 7" are wrong.
- **Heading and lists disagree:** `pippi_pullover` names 10 sizes, but every list in the pattern
  has 9 entries, so all 64 lists are flagged *check* and none are marked (p2–p7). The heading
  wins in `detectSizeInfo` whenever it's longer than the usual list length.
- **Grouped yarn line:** `La_Rentree`, `4 (4, 5, 5) (5, 6, 6) (6, 6, 7)` (p2). The rest of the
  pattern uses flat lists and is fine.
- **A list right after a bracketed code:** `Summer Lotus`, a colour number in brackets just before
  `3 (3, 3, 4, 4, 5)` makes `TAIL_OF_LIST` treat it as the tail of another list (p2).

### C. Size names not read (count right, names missing or wrong)

The size dialog then offers "size 2 of 3" instead of a name.

- Word names: `Soho_Scrunchie` (Mini/Medium/Jumbo), `Cozy_Autumn_Socks` (Medium/Large),
  `Sockhead_Hat` (baby … extra-large).
- `SM`, `ML`: `Tip_Top_Tank` (`XS (S, SM, M, ML, L, XL, XXL)`).
- Paired names with slashes: `FOLKLORE-CARDIGAN` (`S/M (L/1X, 2X/3X)`) is read as S, M, L.
- Shoe sizes: `Ariose_Socks` (`36/37/38/39`, `40/41/42/43`).
- Prose: `0603_Project_Bag` ("Size 1 is … Size 2 …").
- Ages: `HARVEST` (`0-6 mo (6-12 mo, 1-2 yrs, …`): `labelKind` knows `2 yrs` but not `0-6 mo` as part of a list with adult names.
- "Size 1: … Size 2: …" lines (`La_Rentree` p4) aren't marked as yours or not yours.
- Two sizes in a `Small size: … | Large size: …` style (`Dahlia_Hair_Tie_Bow` p2) aren't detected at all.

### D. Gauge missed

`parseGauge` needs stitches *and* rows, with only a short stretch of text without a full stop before the measurement.

| Style | Files |
| --- | --- |
| Decimal number (a needle size, like `4.5 mm`) between the rows and the measurement | `Haze_Sweater` p4, `Nova_Sweater` p4 |
| Measurement first: `10 x 10 cm = 15 sts x 21 rows` | `Summer Lotus` p2 |
| `+` between sts and rows, "about 4 in." | `FOLKLORE-CARDIGAN` p2 |
| Per inch, sts and rows in separate sentences | `Decathlon_Socks` p1 |
| Stitches only, no rows | `Cozy_Autumn_Socks` p1, `Tip_Top_Tank` p2, `Crème Brûlée` p3 (a range, 14-15) |

All 33 gauges that were found look right, including the unusual `per 2 in` (My Cup of Tea),
`per 1 in` (the recipe), and `15/30` (fisherman's rib in OzettaSeasons).

### E. Scanned or empty PDFs

- **Scanned (no text on any page):** `freckle_sweater_pattern.pdf` (12 pages) and `SOS_Basic_Sock.pdf` (12 pages). Both are correctly flagged `noText`.
- **Blank web saves:** `Better Dorm Boots` and `Clover Tweed Dishcloth` hold only the title and the
  "Saved from" line; the rest of the page is empty. They aren't scanned: the pattern was never
  captured, probably by an older `tools/web_to_pdf.py` before its full-page fallback. They're
  **not** flagged `noText` (the title is just over the 80-character limit), so the app treats
  them as readable patterns with no sizes. Re-save them with the current tool (or `--full`).
- **Partly scanned:** none. Every low-text page is a cover photo, a chart drawn as a picture
  (Koinobori p5–6, HARVEST p8, Rug p8), or a photo page at the end.

### F. Other things noticed

- **Wording bug:** when the sizes have no names, the toast says "Highlighting size **size** 2 of 3
  in the pattern" (`pattern.js:831` adds "size" to `sizeLabel()`, which already starts with "size").
- Text extraction was clean: no ligatures, no runs of words stuck together, no scrambled order
  that affected sizes. Dahlia draws some headings twice ("A. LENGTH:A. LENGTH:"), which does no harm.
- Non-English text: only Icelandic yarn names in `Lopi_Gjof` and a few Spanish chart labels in
  Dahlia. Every pattern is in English.
- Speed: attaching took 0.5–1.2 s each; the slowest single page was a scanned one (2.5 s).

## Suggested fixes, by priority

1. **Stop false and partial marks (group A).** These do the most harm.
   1. *Grouped lists:* when a run of numbers carries on past a size list with `,`, `(…)`, `{…}`, or `[…]`
      groups, read the whole run as one list: `a (b) c (d), e (f) g (h)`, `a (b, c, d) (e, f, g, h)`,
      `a (b, c, d) {e, f, g} [h, i, j]`, and `a, b (c, d, e, f){g, h, i, j}`. Count all entries
      when working out the size count too. Fixes Nova, Haze, Hold the Line (its main lists), the
      Cami, Simple Summer Tweed, Summer Secret Crop, and the La Rentrée yarn line.
   2. *Never mark part of a longer list:* if a matched list is followed straight away by another
      bracket group of numbers, don't mark it (flag it *check* instead). This is a safety net for
      any group style that fix 1.1 misses, and it stops the Hold the Line "not your size" marks.
   3. *Numbered-step stitch counts:* don't read `N: … kX (X) N+1:` (a number in brackets right
      before the next step number) as a size list, and don't let those set the size count.
      Fixes the pocket chicken.
   4. *Lists win over a disagreeing heading:* if almost every list has n entries and the heading
      names a different number, use n (and drop the names). Fixes pippi.
   5. Raise `MAX_SIZES` to about 20 (HARVEST).
2. **Read more size names (group C):** single letters A–L when they follow "Size(s)" in a list
   with brackets; `SM`, `ML`, `XXL`-style; slash pairs like `S/M`; words like Mini/Medium/Large
   and baby/child/adult. Fix the "size size" toast at the same time (a one-line UI fix).
3. **More gauge styles (group D):** let decimals through between the rows and the measurement;
   accept `+`; accept the measurement first; accept per-inch sentences. Possibly store
   stitches-only gauges (rows unknown), if the gauge calculator can use them.
4. **More list styles (group B):** slash lists (`9 / 9 / 10 / 10`, needs the names `S / M / L / XL`
   to be safe), plain comma lists right after a known size count (`68, 72, 76, 80, 84, 88, 92 sts`
   with 7 sizes), and "number (size name)" lists like Sockhead's. Size tables (Lopi) are harder
   and could wait.
5. **Blank and nearly empty PDFs:** count text without the "Saved from" line, or treat a PDF with
   under ~200 characters across all pages as `noText`, so the app says it can't read it. Re-save the
   two blank web pages.
6. **Smaller fixes:** let a list follow a bracketed colour code (Summer Lotus); recognise
   "Small size: … | Large size: …" (Dahlia) and "Size 1: …" lines (La Rentrée).

## Scanned patterns: candidates for `docs/ocr-plan.md`

- `freckle_sweater_pattern.pdf`: 12 pages, no text on any page.
- `SOS_Basic_Sock.pdf`: 12 pages, no text on any page (already named in the OCR plan).

`Better Dorm Boots` and `Clover Tweed Dishcloth` are *not* OCR candidates: there is nothing on
their pages to read. Save them again from the web.

## Suggested additions to `07-real-patterns`

Once the fixes above are in: `Nova_Sweater` (grouped lists), `Hold_the_Line` (grouped lists and a
4-size section), `pocket_chicken` (one size, no marks), `pippi_pullover` (heading and lists
disagree), `Decathlon_Socks` (slash lists), and `freckle_sweater` (scanned). Also add one that is
already fine and uses a style the current five don't cover: `La_Rentree` (`a (b, c, …)` lists with 10 sizes).
