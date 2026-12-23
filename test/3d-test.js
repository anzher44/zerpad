// 3D controller (home page, Inputs tab) and ZP Tunnel. Served over http: a page opened as a file
// may not read its own pictures. Usage: node test/3d-test.js [folder for screenshots]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const MOCK = require('./mock');
const root = path.resolve(__dirname, '..'), shots = process.argv[2];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' };

(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[f.split('.').pop()] || 'application/octet-stream'); r.end(d); });
  });
  await new Promise(r => srv.listen(0, r));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let fail = 0;
  const errors = [];
  const check = (n, ok, x) => { console.log((ok ? 'OK   ' : 'FAIL ') + n + (ok || x === undefined ? '' : ' ' + JSON.stringify(x))); if (!ok) fail++; };
  const open = async (page, opts = {}) => {
    const p = await browser.newPage({ locale: 'fr-FR', viewport: { width: 1000, height: 760 }, ...opts });
    p.on('pageerror', e => errors.push(page + ': ' + e.message));
    await p.addInitScript(MOCK); await p.goto(url + page);
    return p;
  };
  // waits for a condition rather than a time: machines without a graphics card draw a few images per second
  const until = (p, f, arg) => p.waitForFunction(f, arg, { timeout: 15000 }).then(() => true, () => false);
  if (process.env.SLOW) { const o = browser.newPage.bind(browser); browser.newPage = async x => { const p = await o(x); const c = await p.context().newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: +process.env.SLOW }); return p; }; }
  // share of the canvas that is drawn on, and its picture
  const drawn = (p, id) => p.evaluate(id => new Promise(res => requestAnimationFrame(() => {
    const c = document.getElementById(id), t = document.createElement('canvas'); t.width = 200; t.height = 120;
    const x = t.getContext('2d'); x.drawImage(c, 0, 0, 200, 120); const d = x.getImageData(0, 0, 200, 120).data;
    let n = 0, h = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 20) n++; h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0; }
    res({ share: n / 24000, hash: h });
  })), id);

  const model = async () => {
    const p = await open('');
    await p.waitForSelector('#homeView.is3d', { timeout: 15000 }); await p.waitForTimeout(500);
    const a = await drawn(p, 'home3d');
    check('home page: 3D controller drawn', a.share > 0.12 && a.share < 0.9, a);
    if (shots) await p.screenshot({ path: shots + '/home.png' });
    await p.selectOption('#homeEdition', '02'); await p.waitForTimeout(500);
    check('home page: other edition', (await drawn(p, 'home3d')).hash !== a.hash);
    await p.click('#btnConnect2'); await p.waitForFunction(() => window.ds.factory); await p.click('.tab[data-tab=live]');
    await p.waitForSelector('#live3dCard:not([hidden])'); await p.waitForTimeout(500);
    const up = () => p.evaluate(() => GL3D.Q.turn(__view3d.live.q, [1, 0, 0]));
    check('Inputs tab: model follows the connected controller', await p.evaluate(() => __view3d.live.live) && (await drawn(p, 'live3d')).share > 0.08);
    // right side down: gravity measured towards the left
    await p.evaluate(() => { window.__pad.accel = [-5800, 5800, 0]; Object.assign(window.__pad, { r2: 200, lx: 250, b0: 0x28 }); }); await p.waitForTimeout(2500);
    const x = await up();
    check('right side down on the controller, right side down on the model', x[1] < -0.55 && x[1] > -0.85, x);
    if (shots) await p.screenshot({ path: shots + '/live.png' });
    // turned to one side by the gyroscope, then recentred: faces the screen again, still tilted
    await p.evaluate(() => { window.__pad.gyro = [0, 900, 0]; }); await p.waitForTimeout(700); await p.evaluate(() => { window.__pad.gyro = [0, 0, 0]; });
    const y0 = await up(); await p.click('#btn3dReset'); await p.waitForTimeout(100); const y1 = await up();
    check('recentre', Math.abs(y0[2]) > 0.1 && Math.abs(y1[2]) < 0.08 && y1[0] > 0.4 && y1[1] < -0.4, [y0, y1]);
    await p.click('.tab[data-tab=games]'); await p.waitForTimeout(300); if (shots) await p.screenshot({ path: shots + '/games.png' });
    await p.close();
  };
  const game = async () => {
    const p = await open('tunnel.html');
    await p.waitForTimeout(300); await p.keyboard.press('Enter');
    check('tunnel: starts', await until(p, () => __tunnel.state === 'play'));
    const x0 = await p.evaluate(() => __tunnel.pos[0]);
    await p.keyboard.down('ArrowRight');
    check('tunnel: arrows steer', await until(p, x => __tunnel.pos[0] > x + 0.1, x0)); await p.keyboard.up('ArrowRight');
    const box = await p.locator('#hud').boundingBox();
    await p.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2);
    check('tunnel: pointer steers', await until(p, () => __tunnel.pos[0] < -0.1));
    // every kind of wall, at every difficulty, leaves room for the ship
    const blocked = await p.evaluate(() => {
      const g = __tunnel; let bad = 0, n = 0, least = 1;
      const keep = g.pos;
      for (const d of [0, 200, 400, 700, 1500, 4000]) for (let k = 0; k < 60; k++) {
        g.dist = d; const before = new Set(g.walls); g.build(); const w = g.walls.find(o => !before.has(o)); n++;
        let free = 0, all = 0;
        for (let x = -0.75; x <= 0.75; x += 0.05) for (let y = -0.75; y <= 0.75; y += 0.05) if (Math.hypot(x, y) < 0.8) { all++; g.pos = [x, y]; if (!g.hits(w)) free++; }
        least = Math.min(least, free / all); if (free / all < 0.08) bad++;
        g.walls.pop();
      }
      g.pos = keep; return { n, bad, least };
    });
    check('tunnel: ' + blocked.n + ' walls all leave a way through', !blocked.bad, blocked);
    await p.reload(); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await until(p, () => __tunnel.state === 'play');
    // flown into the walls until the end
    await p.evaluate(() => { window.__t = setInterval(() => { const g = __tunnel, w = g.walls.find(o => !o.seen); g.inv = 0; if (!w) return; for (const q of [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) { g.pos = q.slice(); if (g.hits(w)) break; } }, 8); });
    await p.waitForFunction(() => __tunnel.state === 'over', null, { timeout: 25000 }).catch(() => {});
    const o = await p.evaluate(() => { clearInterval(window.__t); return [__tunnel.state, __tunnel.lives]; });
    check('tunnel: three hits end the game', o[0] === 'over' && o[1] === 0, o);
    await p.waitForTimeout(1500); await p.keyboard.press('Enter');
    check('tunnel: restart', await until(p, () => __tunnel.state === 'play' && __tunnel.lives === 3));
    await p.close();
  };
  const pad = async () => {
    const p = await open('tunnel.html', { locale: 'en-US' });
    await p.click('#btnPad'); await p.waitForFunction(() => __tunnel.ds.state);
    await p.waitForFunction(() => !document.getElementById('btnTilt').hidden);
    check('tunnel: translated', /Control: stick/.test(await p.textContent('#btnTilt')), await p.textContent('#btnTilt'));
    await p.click('#btnTilt');
    await p.evaluate(() => { window.__pad.b0 = 0x28; }); await p.waitForFunction(() => __tunnel.state === 'play', null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => { window.__pad.b0 = 8; }); await p.waitForTimeout(150);
    await p.evaluate(() => { window.__pad.accel = [-3500, 7400, 0]; }); await until(p, () => __tunnel.pos[0] > 0.2);
    const r = await p.evaluate(() => ({ s: __tunnel.state, x: __tunnel.pos[0], leds: __tunnel.ds.out.playerLeds, trig: __tunnel.ds.out.trigR[0], blue: __tunnel.ds.out.b }));
    check('tunnel: DualSense tilted right flies right, triggers and lights follow', r.s === 'play' && r.x > 0.2 && r.leds && r.trig === 0x21 && r.blue > 200, r);
    await p.close();
  };
  const phone = async () => {
    const p = await open('tunnel.html', { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    await p.waitForTimeout(400); const b = await p.locator('#hud').boundingBox();
    await p.touchscreen.tap(b.x + b.width * 0.7, b.y + b.height / 2); await until(p, () => __tunnel.state === 'play' && __tunnel.pos[0] > 0.1);
    check('tunnel: played with a finger, fits the phone', await p.evaluate(() => __tunnel.state === 'play' && __tunnel.pos[0] > 0.1 && document.documentElement.scrollWidth <= innerWidth), await p.evaluate(() => [__tunnel.state, __tunnel.pos, document.documentElement.scrollWidth]));
    if (shots) await p.screenshot({ path: shots + '/phone.png' });
    const h = await open('', { viewport: { width: 390, height: 800 } }); await h.waitForSelector('#homeView.is3d', { timeout: 15000 }); await h.waitForTimeout(400);
    check('home page fits the phone', await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (shots) await h.screenshot({ path: shots + '/phonehome.png' });
    await p.close(); await h.close();
  };
  await Promise.all([model(), game()]);
  await Promise.all([pad(), phone()]);
  check('no errors', !errors.length, errors);
  await browser.close(); srv.close();
  console.log(fail ? 'FAIL' : 'OK');
  process.exit(fail ? 1 : 0);
})();
