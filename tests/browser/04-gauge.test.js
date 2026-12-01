// The gauge calculator in the section dialog: "work until 8½ in" → rows.

ok(parseLength('8½') === 8.5 && parseLength('8 1/2') === 8.5 && parseLength('20,5') === 20.5, 'reads 8½, 8 1/2 and 20,5');
ok(parseLength('3') === 3 && parseLength('½') === 0.5 && isNaN(parseLength('abc')), 'reads 3 and ½, rejects text');

await newProject('Gauge test');
q('.section-tab.active').click(); await wait(30);
const f = q('#section-form');
f.elements.name.value = 'Body';
typeInto(f.elements.gaugeRows, '28');
typeInto(f.elements.gaugePer, '4');
typeInto(f.elements.workLength, '8½');
ok(text('#gauge-result').includes('≈ 60 rows') && !q('#gauge-use').hidden, '8½ in at 28 rows per 4 in ≈ 60 rows');
q('#gauge-use').click();
eq(f.elements.target.value, '60', '"Use as row goal" fills in 60');
f.requestSubmit(); await wait(30);
ok(current().target === 60 && current().gauge.rows === 28, 'goal saved and gauge remembered for the project');
eq(text('#row-target'), 'of 60', 'goal shown');

q('.section-tab.add').click(); await wait(30);
eq([f.elements.gaugeRows.value, f.elements.gaugePer.value], ['28', '4'], 'gauge filled in for the next section');
typeInto(f.elements.workLength, '3');
ok(text('#gauge-result').includes('≈ 21 rows'), '3 in hem ≈ 21 rows');
typeInto(f.elements.workLength, '');
ok(q('#gauge-use').hidden, 'no button without a length');
q('#section-dialog').close();
