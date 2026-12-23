// History: nothing lost, mixed up or duplicated between controllers; import; stored PDF reports.
// Usage: node test/history-test.js
const { chromium } = require('playwright');
const path = require('path');
const MOCK = require('./mock');
const url = 'file://' + path.resolve(__dirname, '..', 'index.html');

(async () => {
  const browser = await chromium.launch();
  let fail = 0;
  const errors = [];
  const check = (name, ok, extra) => { console.log((ok ? 'OK   ' : 'FAIL ') + name + (ok || extra === undefined ? '' : ' ' + JSON.stringify(extra))); if (!ok) fail++; };
  const open = async () => {
    const p = await (await browser.newContext({ locale: 'fr-FR' })).newPage();
    p.said = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('dialog', d => { p.said.push(d.message()); d.accept(); });
    await p.addInitScript(MOCK);
    await p.addInitScript(() => { window.print = () => { window.__printed = { n: document.querySelectorAll('#printReport .rp').length, title: document.title, text: document.getElementById('printReport').textContent }; }; });
    await p.goto(url);
    return p;
  };
  const list = p => p.evaluate(() => JSON.parse(localStorage.getItem('zerpad.history') || '[]'));
  const reports = p => p.evaluate(() => JSON.parse(localStorage.getItem('zerpad.reports') || '[]'));
  const connect = async p => {
    await p.click('#btnConnect2');
    await p.waitForFunction(() => window.ds.factory && window.ds.telemetry);
    await p.waitForTimeout(450);
    await p.click('.tab[data-tab=val]');
  };
  const run = async (p, id) => { await p.click('#test-' + id + ' .tact button >> nth=0'); await p.waitForSelector('#test-' + id + '.pass, #test-' + id + '.fail'); };

  const live = async () => {
    const p = await open();
    await connect(p); await run(p, 'battery');
    await p.fill('#unitLabel', 'Client A'); await p.waitForTimeout(400);
    let h = await list(p);
    check('name typed after the last test is saved', h.length === 1 && h[0].unit === 'Client A', h);
    await p.click('#btnDisconnect'); await connect(p);
    h = await list(p);
    check('short drop: same entry, name kept', h.length === 1 && h[0].unit === 'Client A', h);
    await p.click('#btnResetTests'); await run(p, 'conn'); await p.waitForTimeout(400);
    const r = await reports(p);
    check('"Recommencer" keeps the earlier report', r.length === 2 && r.some(x => x.tests.find(t => t.id === 'battery').status === 'pass'), r.length);
    // unplugged at once after a test
    await run(p, 'battery'); await p.evaluate(() => window.ds.detach());
    check('unplugged right after a test: result kept', (await reports(p))[0].tests.filter(t => t.status !== 'pending').length === 2);
    // another controller
    await p.evaluate(() => { const o = window.__dev.receiveFeatureReport.bind(window.__dev); window.__dev.receiveFeatureReport = async id => { const v = await o(id); if (id === 0x09) v.setUint8(1, 0x99); return v; }; });
    await connect(p);
    h = await list(p);
    check('another controller does not take the previous name', h.length === 3 && h[0].unit === '' && await p.inputValue('#unitLabel') === '', h);
    await p.context().close();
  };
  const resume = async () => {
    const p = await open();
    await connect(p); await run(p, 'battery'); await p.fill('#unitLabel', 'Client B'); await p.reload(); await connect(p);
    check('name saved when the page closes', (await list(p)).some(x => x.unit === 'Client B'));
    await p.click('#btnResume'); await p.waitForTimeout(450);
    const h = await list(p);
    check('unfinished check continued after a reload', h.length === 1 && h[0].unit === 'Client B' && await p.locator('#test-battery.pass').count() === 1, h);
    await p.context().close();
  };
  const stored = async () => {
    const p = await open();
    const rep = (date, serial, unit) => ({ tool: 'ZerPad', date, unit, notes: '', verdict: 'VALIDÉE', verdictDetail: 'x', device: { model: 'DualSense', mac: 'AA', transport: 'usb' }, factory: { serial }, usage: null, tests: [{ id: 'drift', title: 'Dérive', required: true, status: 'pass', detail: 'mesure ' + serial, data: {} }] });
    const a = rep('2026-10-01T10:00:00.000Z', 'AAA', ''), b = rep('2026-10-02T10:00:00.000Z', 'BBB', 'Dupont');
    // an entry of an early version: summary only, no id
    await p.evaluate(x => localStorage.setItem('zerpad.history', JSON.stringify([x])), { date: a.date, unit: 'Ancien', serial: 'AAA', mac: 'AA', verdict: 'VALIDÉE', model: 'DualSense' });
    await p.reload();
    const file = (name, data) => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)) });
    await p.setInputFiles('#histImportFile', [file('a.json', a), file('b.json', b), file('c.json', '{"x":1}')]); for (let i = 0; i < 100 && !p.said.length; i++) await p.waitForTimeout(100);
    const h = await list(p);
    check('import completes a summary-only entry', h.length === 2 && (await reports(p)).length === 2 && h.some(x => x.serial === 'AAA' && x.unit === 'Ancien'), h);
    check('import names the unreadable file', /c\.json/.test(p.said.join()), p.said);
    await p.click('#btnHistPdf'); await p.waitForFunction(() => window.__printed);
    let pr = await p.evaluate(() => window.__printed);
    check('all reports in one PDF, with measurements', pr.n === 2 && /mesure AAA/.test(pr.text) && /mesure BBB/.test(pr.text), pr);
    await p.fill('tr[data-key^="2026-10-02"] .hist-name', 'Client Été 7'); await p.press('tr[data-key^="2026-10-02"] .hist-name', 'Tab');
    await p.evaluate(() => { window.__printed = null; }); await p.click('tr[data-key^="2026-10-02"] [data-pdf]'); await p.waitForFunction(() => window.__printed);
    pr = await p.evaluate(() => window.__printed);
    check('name edited without the controller, used in the PDF and its file name', /Client Été 7/.test(pr.text) && pr.title === 'ZerPad-Client-Été-7-BBB-2026-10-02', pr.title);
    await p.click('tr[data-key^="2026-10-02"] [data-del]');
    check('one line deleted', (await list(p)).length === 1 && (await reports(p)).length === 1);
    // hundreds of controllers: summaries all kept, storage never blocked
    const many = Array.from({ length: 700 }, (_, i) => { const r = rep(new Date(1.7e12 + i * 6e4).toISOString(), 'S' + i, 'U' + i); r.tests[0].detail = 'd'.repeat(9000); return r; });
    await p.setInputFiles('#histImportFile', file('many.json', { controllers: many })); await p.waitForFunction(() => JSON.parse(localStorage.getItem('zerpad.history')).length > 600);
    const kept = (await reports(p)).length;
    check('700 controllers: every line kept, newest full reports kept', (await list(p)).length === 701 && kept > 300 && kept < 701, kept);
    await p.fill('#histSearch', 's69 u69'); await p.waitForFunction(() => document.querySelectorAll('#history tr').length < 50);
    check('search', await p.locator('#history tr').count() === 11, await p.locator('#history tr').count());
    await p.context().close();
  };
  await Promise.all([live(), resume(), stored()]);
  check('no errors', !errors.length, errors);
  await browser.close();
  console.log(fail ? 'FAIL' : 'OK');
  process.exit(fail ? 1 : 0);
})();
