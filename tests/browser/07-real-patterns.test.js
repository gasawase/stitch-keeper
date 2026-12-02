// Your real patterns from the Patterns/ folder (not in git: they're copyrighted).
// Each check is skipped when that PDF isn't on this computer.

const NINE = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];

async function check(file, expect) {
  const pdf = await realPattern(file);
  if (!pdf) { skip(`${file} is not in Patterns/`); return; }
  await newProject(file);
  await attach(pdf);
  const pat = current().pattern;
  if (expect.noText) { ok(pat.noText === true, `${file}: recognised as a scanned pattern with no text`); q('#pattern-back').click(); await wait(150); return; }
  eq([pat.sizes, pat.sizeCount], [expect.sizes, expect.sizes.length], `${file}: sizes`);
  eq(pat.gauge && [pat.gauge.rows, pat.gauge.per, pat.gauge.unit], expect.gauge, `${file}: gauge`);
  await chooseSize(expect.size);
  let total = 0;
  for (let i = 0; i < viewer.pages.length; i++) {
    const hits = await marksOnPage(i);
    total += mine(hits).length;
    if (expect.pages[i]) {
      for (const value of expect.pages[i]) ok(mine(hits).includes(value), `${file} p.${i + 1}: ${value} marked for size ${expect.sizes[expect.size]}`);
    }
    if (expect.skipOn && expect.skipOn.includes(i)) ok(hits.some((h) => h.kind === 'skip'), `${file} p.${i + 1}: a section that isn't for your size is marked`);
  }
  ok(total >= expect.atLeast, `${file}: ${total} of your numbers marked (expected at least ${expect.atLeast})`);
  q('#pattern-back').click(); await wait(150);
}

await check('ENG_Ozetta_OctoberPullover.pdf', {
  sizes: NINE, gauge: [28, 4, 'in'], size: 2, atLeast: 50,
  // p.5: "Repeat Rounds 1-4, 12 (14) 15 (16) …" → 15 for M
  pages: { 1: ['47', '118'], 3: ['88'], 4: ['15', '256'] },
  skipOn: [4],
});
await check('OzettaSeasonsSweater2021E.pdf', { sizes: NINE, gauge: [30, 4, 'in'], size: 2, atLeast: 50, pages: { 1: ['42½'] }, skipOn: [8] }); // p.9: a section for XL–5XL only, carried over from p.8
await check('SlowMorningDK_EN_v1.pdf', { sizes: ['1', '2', '3'], gauge: [40, 10, 'cm'], size: 1, atLeast: 6, pages: { 1: ['22', '8,6'], 2: ['52', '26'] } });
await check('tkm-crew-neck-cropped-balloon-sleeves.pdf', { sizes: NINE, gauge: [20, 10, 'cm'], size: 2, atLeast: 28, pages: { 3: ['74'], 5: ['30'] }, skipOn: [5] });
await check('SOS_Basic_Sock.pdf', { noText: true });
// Paired size names: the 2nd size is L/1X (it used to be read as S, M, L, so "M" gave L/1X's numbers)
await check('FOLKLORE-CARDIGAN_M20277-WE-v1669899790557.pdf', { sizes: ['S/M', 'L/1X', '2X/3X'], gauge: [22, 4, 'in'], size: 1, atLeast: 60, pages: { 1: ['53', '134.5'], 5: ['59'] } });
// Sizes A–L, lists split into groups with commas: "76 (80) 84 (88), 92 (96) …"
const LETTERS = 'ABCDEFGHIJKL'.split('');
await check('Nova_Sweater_ENG_1.0.pdf', { sizes: LETTERS, gauge: null, size: 1, atLeast: 40, pages: { 8: ['80'], 10: ['280'] } });
// Web pages that once saved blank, now re-saved with their text: read as patterns, not "no text".
// (A blank save is still caught: see the hasPatternText unit test. Dorm Boots' size names are a
// round 2 fix, so only the text is checked here.)
for (const file of ['Better Dorm Boots - Free Knitting Pattern!.pdf', 'FREE PATTERN Clover Tweed Dishcloth.pdf']) {
  const pdf = await realPattern(file);
  if (!pdf) { skip(`${file} is not in Patterns/`); continue; }
  await newProject(file);
  await attach(pdf);
  ok(current().pattern.noText !== true, `${file}: its text is found (re-saved web page)`);
  q('#pattern-back').click(); await wait(150);
}
// One size: "1: k10 (10) 2: …" stitch counts used to be read as 3 sizes, with numbers marked
{
  const pdf = await realPattern('pocket_chicken_pattern_ENG.pdf');
  if (!pdf) skip('pocket_chicken_pattern_ENG.pdf is not in Patterns/');
  else {
    await newProject('pocket chicken');
    await attach(pdf);
    eq([current().pattern.sizes, current().pattern.sizeCount], [null, null], 'pocket chicken: one size, no size lists');
    q('#pattern-back').click(); await wait(150);
  }
}
// 19 sizes, baby to adult (over the old limit of 15)
await check('HARVEST-tincanknits.pdf', {
  sizes: ['0-6 mo', '6-12 mo', '1-2 yrs', '2-4 yrs', '4-6 yrs', '6-8 yrs', '8-10 yrs', 'XS', 'S', 'SM', 'M', 'ML', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', '6XL'],
  gauge: [24, 4, 'in'], size: 3, atLeast: 20, pages: { 3: ['12', '48'], 4: ['72', '98'] },
});
// One list in several bracket groups: "336 (356, 376, 404) (424, 452, 472, 500)", "42 (48, 48, 50) [52, 54, 54]"
await check('Hold_the_Line_-_FINAL1.pdf', { sizes: ['1', '2', '3', '4', '5', '6', '7', '8'], gauge: [28, 10, 'cm'], size: 3, atLeast: 30, pages: { 2: ['104'], 3: ['404', '10'] }, skipOn: [3] });
await check('2010-02-17_Simple_Summer_Tweed_V-Neck_all_sizes_with_pix.pdf', { sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'], gauge: [23, 10, 'cm'], size: 4, atLeast: 12, pages: { 0: ['52'], 1: ['96'] } });
await check('Haze_Sweater_ENG_1.0.pdf', { sizes: LETTERS.slice(0, 11), gauge: null, size: 5, atLeast: 35, pages: { 7: ['96'], 11: ['220'] } });
