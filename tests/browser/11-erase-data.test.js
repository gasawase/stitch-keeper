// Erasing all data from the ⋯ menu: the "are you sure?" step, Cancel keeping everything,
// and a real erase wiping projects, pattern PDFs, and settings (but not other apps' keys).

await newProject('Keep me');
await plusRow(3);
await attach(await fixture('socks.pdf'));
localStorage.setItem('stitch-keeper:wake', '1');
localStorage.setItem('stitch-keeper:last-backup', String(Date.now()));
localStorage.setItem('other-app:thing', 'mine');

// The button asks first
q('#menu-btn').click();
await wait(30);
q('#erase-btn').click();
await wait(30);
ok(q('#erase-dialog').open, 'Erase all data… opens the "are you sure?" dialog');
ok(/all data and settings/.test(text('#erase-dialog')), 'the dialog says it wipes all data and settings');
ok(/Last backup/.test(text('#erase-backup')), 'the dialog shows when the last backup was saved');

// Cancel keeps everything
q('#erase-dialog [data-close]').click();
await wait(30);
ok(!q('#erase-dialog').open, 'Cancel closes the dialog');
eq(state.projects.map((p) => [p.name, p.rows]), [['Keep me', 3]], 'Cancel keeps the projects');
ok(localStorage.getItem('stitch-keeper:v1'), 'Cancel keeps the saved data');

// Erasing for real: press "Erase everything" (the reload is caught so the test can look first)
let restarted = false;
restartApp = () => { restarted = true; };
q('#erase-btn').click();
await wait(30);
q('#erase-confirm').click();
await waitFor(() => restarted, 5000);
ok(restarted, 'Erase everything restarts the app');
eq(await patternDb('readonly', (s) => s.count()), 0, 'no pattern PDFs are left');
eq(Object.keys(localStorage).filter((k) => k.startsWith('stitch-keeper:')), [], 'every Stitch Keeper key is gone');
eq(localStorage.getItem('other-app:thing'), 'mine', "other apps' saved data is left alone");
localStorage.removeItem('other-app:thing');

// ---- reload ----
eq(state.projects.length, 0, 'no projects after erasing and reloading');
ok(!/Keep me/.test(text('#project-list')), 'the project list is empty');
ok(!q('#wake-toggle').checked, 'settings are back to their defaults');
eq(await patternDb('readonly', (s) => s.count()), 0, 'still no pattern PDFs after the reload');
