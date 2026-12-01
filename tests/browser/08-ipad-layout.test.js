// @viewport 1024x1366
// iPad layout: the counter sits in a side panel next to the pattern.

await newProject('iPad test');
await addCounter({ name: 'Repeat', max: '4', follow: true });
await attach(await fixture('sweater.pdf'));
const pages = q('#pages').getBoundingClientRect();
const side = q('.pattern-side').getBoundingClientRect();
ok(side.left >= pages.right - 1, 'side panel is to the right of the pattern');
ok(side.width >= 250 && side.width <= 340, 'side panel is about 300px wide: ' + Math.round(side.width));
ok(pages.width > 600, 'the pattern gets most of the screen: ' + Math.round(pages.width));
const plus = q('#pattern-plus').getBoundingClientRect();
ok(plus.width >= 200 && plus.height >= 56, '+1 row is a big target on iPad');
ok(q('#pattern-counters .chip') && q('#pattern-counters .chip').getBoundingClientRect().left >= side.left, 'counter chips are in the side panel');
