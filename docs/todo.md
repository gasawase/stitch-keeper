# To do: things to add to Stitch Keeper

A running list of features and ideas. Add to it freely; when something is built, tick it off or delete it. Bigger items get their own plan in `docs/` (like [ocr-plan.md](ocr-plan.md)) when work starts.

## Features

### Pick my size from my measurements
Enter my body measurements once, and when a pattern is opened, the app suggests the size that will fit best. Size names don't mean the same thing across patterns (one designer's Medium is another's Large), so it should go by the pattern's **finished measurements** and **ease**, never by the size name.

It should work for anything knitted and worn: hats, shirts, sweaters, cardigans, vests, cowls, scarves, shawls, gloves, mittens, socks, and so on.

**My measurements** (saved once, in inches or cm, editable any time):
- Head circumference (hats, headbands, cowls worn over the head)
- Neck circumference (cowls, collars, turtlenecks)
- Chest/bust, waist, and hip (sweaters, shirts, vests, cardigans)
- Upper arm, wrist, and sleeve length (anything with sleeves)
- Shoulder width, armhole depth, and body length (sweaters, shirts)
- Hand circumference, hand length, and finger lengths (gloves, mittens)
- Foot circumference, foot length, and leg/calf (socks)
- Only the ones relevant to the item need to be filled in.

**Profiles (who I'm knitting for):**
- Save a profile for each person (me, family, friends), each with its own name and measurements.
- When starting a project, choose who it's for. The size suggestion uses that person's measurements.
- I can change who a project is for later, and the suggestion updates.
- Each profile has a default fit (snug, standard, or relaxed), set when the profile is made. If I don't choose one, it's standard.
- Profiles live in settings.

**How it picks the size:**
- Each kind of item has a key measurement: head for hats, chest for sweaters, hand for gloves, foot for socks, and so on.
- Read the pattern's finished measurements for each size (for example "Finished chest: 34 (38, 42, 46)"), lined up with the size list `sizes.js` already reads.
- Read the recommended ease if the pattern gives one ("to be worn with 4" positive ease"). Otherwise use a sensible default per item: hats and socks usually have negative ease (about 10% smaller than the body), sweaters usually have positive ease, and scarves and most shawls aren't sized at all.
- Suggest the size whose finished measurement is closest to body + ease, and say why ("Size 3: 42" finished chest, your 38" + 4" ease"). If it falls between two sizes, show both and let me choose.
- Each project starts with the profile's default fit, and I can change it for that project (snug, standard, or relaxed). The fit nudges the ease down or up from the pattern's own number or the default.
- I always get the final say: the suggestion just pre-selects the size used for highlighting.
- If the pattern has no finished measurements the app can read, ask me to type them in (this ties in with the "check the numbers" screen in the OCR plan).

### Several of the same project at once
Knit the same pattern more than once at the same time, like a sweater for me and one for my partner.
- Start another copy from an existing project: it shares the same pattern PDF (stored once, not twice) but has its own counters, sections, size, and notes.
- A new copy starts from scratch, at row 0.
- Each copy gets a label so they're easy to tell apart. By default it's the name of who it's for ("Cabled Pullover · Me" and "Cabled Pullover · Sam"), and I can rename it.
- Each copy can be for a different profile, so each gets its own size suggestion and highlighting.
- In the project list, copies show as separate projects, kept next to each other.

## Integrations
- Ravelry: load projects and patterns from your Ravelry account.

## From the code reviews
- Switch to ES modules and add `node --test` unit tests for the pure logic (migrate, counters, size regex)
- Put every state change through one `commit()` entry point
- Optionally include pattern PDFs in backups
- Detect gauge from the pattern text to pre-fill the calculator

## Done
- Row counter
- Pattern viewer
- Tailored to a real pattern (sections, repeat totals, reminders, size highlighting, gauge)
