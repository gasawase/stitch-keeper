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
