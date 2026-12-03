// Saved data: upgrading old saves, refusing bad backups, the "not saving" banner,
// and keeping unreadable data instead of overwriting it.

const KEY = 'stitch-keeper:v1';

// Version 1 data: string undo steps, missing fields, duplicate and missing ids
const v1 = {
  version: 1,
  projects: [
    { id: 'a', name: 'Old', rows: 3, counters: [{ id: 'c', name: 'Rep', value: 2, max: 4, follow: true }], history: [JSON.stringify({ rows: 2, counters: [] })] },
    { name: 'No id' },
    { id: 'a', name: 'Dup id' },
    null,
  ],
};
const m = migrate(v1);
ok(m.version === SCHEMA_VERSION && m.projects.length === 3, 'migrate keeps the 3 usable projects');
ok(typeof m.projects[0].history[0] === 'object' && m.projects[0].history[0].rows === 2, 'string undo steps become objects');
ok(m.projects[0].counters[0].laps === 0 && m.projects[0].notes === '' && m.projects[0].target === null, 'missing fields filled in');
eq(new Set(m.projects.map((p) => p.id)).size, 3, 'duplicate and missing ids fixed');
ok(m.projects[0].bar && m.projects[0].barDir === 'down', 'pattern viewer defaults filled in');
eq(m.projects[0].sections.map((s) => [s.name, s.rows]), [['Main', 3]], 'old projects get one "Main" section');

// Version 2 data (before sections) keeps its bar and counters
const m2 = migrate({ version: 2, projects: [{ id: 'x', name: 'V2', rows: 7, target: 20, counters: [{ id: 'c', name: 'Rep', value: 1, max: 4, follow: true }], bar: { page: 2, y: 0.3, h: 0.05 } }] });
const p2 = m2.projects[0];
ok(p2.rows === 7 && p2.target === 20 && p2.counters[0].name === 'Rep' && p2.bar.page === 2, 'version 2 project keeps rows, goal, counters and bar');

// Bad input
let threw = false;
try { migrate({ version: 99, projects: [] }); } catch (err) { threw = /newer/.test(err.message); }
ok(threw, 'a backup from a newer version is refused');
threw = false;
try { migrate({ foo: 1 }); } catch (err) { threw = true; }
ok(threw, 'a file that is not a backup is refused');
ok(normalizeSize({ count: 9, index: 9 }) === null && normalizeSize({ count: 9, index: 2 }).index === 2, 'size choice is checked');
// up to 20 sizes (HARVEST has 19, baby to adult); more than that is refused
const nineteen = Array.from({ length: 19 }, (_, i) => `s${i}`);
eq([normalizeSize({ count: 19, index: 18 }) && normalizeSize({ count: 19, index: 18 }).index, normalizeSize({ count: 21, index: 2 })], [18, null], '19 sizes are kept, 21 are not');
eq([normalizePattern({ sizes: nineteen, sizeCount: 19 }).sizeCount, normalizePattern({ sizes: nineteen, sizeCount: 19 }).sizes.length], [19, 19], 'a 19-size pattern keeps its sizes when loaded');
ok(normalizeGauge({ rows: 0, per: 4 }) === null && normalizeGauge({ rows: 28, per: 4 }).unit === 'in', 'gauge is checked');

// The "not saving" banner
const orig = Storage.prototype.setItem;
Storage.prototype.setItem = function (k, v) { if (k === KEY) throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); };
ok(save() === false && !q('#save-warning').hidden, 'banner shows when saving fails');
Storage.prototype.setItem = orig;
ok(save() === true && q('#save-warning').hidden, 'banner hides after a good save');

// Undo steps are stored as objects
await newProject('Data test');
await plusRow(2);
q('#undo-btn').click(); await wait(30);
eq(text('#row-number'), '1', 'undo works');
eq(typeof current().history[0], 'object', 'undo steps stored as objects');

// Saved data survives a reload: check it in the next part
await plusRow(4);
// ---- reload ----
eq(state.projects.map((p) => [p.name, p.rows]), [['Data test', 5]], 'projects are still there after a reload');
// Now save something unreadable and reload again
localStorage.setItem('stitch-keeper:v1', '{not json');
// ---- reload ----
const keys = Object.keys(localStorage);
ok(keys.some((k) => k.startsWith('stitch-keeper:unreadable-')), 'unreadable data is copied aside');
eq(localStorage.getItem('stitch-keeper:v1'), '{not json', 'and is not overwritten on load');
ok(q('#toast').classList.contains('show'), 'you are told about it');

// Stored PDFs aren't tidied away while the saved projects couldn't be read (they may come back)
await putPatternFile('gone-project', { name: 'gone.pdf', data: new ArrayBuffer(4) });
ok(loadProblem, 'the load problem is known');
await reconcilePatterns();
ok(await getPatternFile('gone-project'), 'nothing is tidied away when the saved projects couldn’t be read');
loadProblem = null;
await reconcilePatterns();
ok(await getPatternFile('gone-project'), 'nor while an unreadable copy is kept');
for (const k of Object.keys(localStorage)) if (k.startsWith('stitch-keeper:unreadable-')) localStorage.removeItem(k);
localStorage.setItem('stitch-keeper:before-restore', JSON.stringify({ projects: [{ id: 'gone-project' }] }));
await reconcilePatterns();
ok(await getPatternFile('gone-project'), 'nor the PDF of a project kept from before a restore');
localStorage.removeItem('stitch-keeper:before-restore');
await reconcilePatterns();
eq(await getPatternFile('gone-project'), undefined, 'once nothing could need it, it is tidied away');
