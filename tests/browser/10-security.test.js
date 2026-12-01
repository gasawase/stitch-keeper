// The security policy (index.html) and safe PDF opening: pattern PDFs can come from other people now.

const csp = q('meta[http-equiv="Content-Security-Policy"]');
ok(csp && /script-src 'self'/.test(csp.content) && !/unsafe-eval/.test(csp.content), 'a policy allows only the app’s own scripts, and no eval');

// An injected inline script must not run (the violation is expected here, so don't count its log line)
const realError = console.error;
console.error = () => {};
window.__injected = false;
const s = document.createElement('script');
s.textContent = 'window.__injected = true';
document.body.append(s);
await wait(100);
console.error = realError;
ok(window.__injected === false, 'an injected inline script is blocked');
s.remove();

// Every place that opens a PDF turns off pdf.js's eval
const src = await (await fetch('/pattern.js')).text();
const calls = src.match(/getDocument\(\{[^}]*\}/g) || [];
ok(calls.length >= 2 && calls.every((c) => /isEvalSupported: false/.test(c)), `every getDocument call has isEvalSupported: false (${calls.length} found)`);

// The viewer still works under the policy (any blocked resource is logged as an error and fails the test)
await newProject('Policy test');
await attach(await fixture('sweater.pdf'));
ok(q('.page canvas').width > 0, 'a pattern still opens and draws under the policy');
