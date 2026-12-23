// The version in app.js, the ?v= of every script and stylesheet and the offline cache must match,
// otherwise a page can run with scripts of another version. Usage: node test/version-check.js
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const V = (read('app.js').match(/const VERSION = '([^']+)'/) || [])[1];
let bad = 0;
const fail = m => { console.log('FAIL ' + m); bad++; };
for (const page of ['index.html', 'play.html', 'tunnel.html']) {
  const s = read(page);
  for (const m of s.matchAll(/<script src="([^"]+)"/g)) if (!m[1].endsWith('?v=' + V)) fail(page + ': ' + m[1] + ' (expected ?v=' + V + ')');
  for (const m of s.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) if (!/^https?:/.test(m[1]) && !m[1].endsWith('?v=' + V)) fail(page + ': ' + m[1]);
  if (!s.includes("window.ZP_V = '" + V + "'")) fail(page + ': window.ZP_V is not ' + V);
}
if (!read('sw.js').includes("const V = '" + V + "'")) fail('sw.js: V is not ' + V);
console.log(bad ? 'FAIL' : 'OK (version ' + V + ')');
process.exit(bad ? 1 : 0);
