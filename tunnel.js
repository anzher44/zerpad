// ZP Tunnel: a 3D flight through a tunnel. Slip through the gaps, collect crystals, go faster.
// Steered with a stick, by tilting a DualSense, with any controller, the keyboard, the mouse or a finger.
(function () {
  'use strict';
  const { M, Q, create, lathe, facets } = window.GL3D;
  const $ = id => document.getElementById(id);
  const cv = $('tunnel'), hud = $('hud'), hc = hud.getContext('2d');
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), rand = (a, b) => a + Math.random() * (b - a);
  const TAU = Math.PI * 2;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('zerpad.tunnel') || '{}') || {}; } catch (e) { /* storage unavailable */ }
  const keep = () => { try { localStorage.setItem('zerpad.tunnel', JSON.stringify(saved)); } catch (e) { /* storage unavailable */ } };

  // ---------- DualSense, other controllers, keyboard, pointer ----------
  const ds = window.DualSense && DualSense.supported ? new DualSense() : null;
  const Fx = window.DSUtil && window.DSUtil.TriggerFx;
  const known = d => DualSense.filters.some(f => f.vendorId === d.vendorId && f.productId === d.productId);
  let lastOut = '';
  if (ds) {
    navigator.hid.getDevices().then(l => { const d = l.find(known); if (d) ds.open(d).catch(() => {}); });
    navigator.hid.addEventListener('disconnect', e => { if (ds.device && e.device === ds.device) ds.detach(); });
    navigator.hid.addEventListener('connect', e => { if (!ds.device && known(e.device)) ds.open(e.device).catch(() => {}); });
    ds.addEventListener('ready', () => { lastOut = ''; });
    ds.addEventListener('closed', () => { if (state === 'play') state = 'pause'; });
    $('btnPad').addEventListener('click', () => ds.request().catch(() => {}));
    window.addEventListener('pagehide', () => { if (ds.device) ds.update({ motorL: 0, motorR: 0, r: 0, g: 64, b: 255, playerLeds: 0, trigL: Fx.off(), trigR: Fx.off() }); });
  }
  const hid = () => !!(ds && ds.device && ds.state);
  const gamepad = () => [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(g => g && g.connected && !(hid() && /054c|dualsense/i.test(g.id))) || null;
  const keys = new Set(), tapped = new Set(), prev = {};
  window.addEventListener('keydown', e => {
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
    keys.add(e.code); if (!e.repeat) tapped.add(e.code);
    if (/^(Space|Arrow)/.test(e.code)) e.preventDefault();
    pointer = null;
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); if (state === 'play') state = 'pause'; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') state = 'pause'; });
  let pointer = null;     // aimed position in the tunnel, -1..1
  const aim = e => { const r = hud.getBoundingClientRect(), k = r.height * 0.42; pointer = [(e.clientX - r.left - r.width / 2) / k, -(e.clientY - r.top - r.height / 2) / k]; };
  hud.addEventListener('pointerdown', e => { aim(e); tapped.add('Tap'); hud.setPointerCapture(e.pointerId); });
  hud.addEventListener('pointermove', aim);
  hud.addEventListener('contextmenu', e => e.preventDefault());

  let tiltRef = null;
  function input() {
    const i = { x: 0, y: 0, boost: 0, brake: 0, direct: null }; let start = false, pause = false;
    const stick = (x, y) => { const m = Math.hypot(x, y); if (m > 0.15) { const k = Math.min(1, (m - 0.15) / 0.8) / m; i.x = x * k; i.y = -y * k; pointer = null; } };
    if (hid()) {
      const s = ds.state, n = v => (v - 127.5) / 127.5, b = s.buttons;
      stick(n(s.lx), n(s.ly));
      if (saved.tilt && s.accel) {
        if (!tiltRef) tiltRef = [s.accel[0], s.accel[2]];
        i.x = clamp(-(s.accel[0] - tiltRef[0]) * 2.2, -1, 1); i.y = clamp(-(s.accel[2] - tiltRef[1]) * 2.2, -1, 1); pointer = null;
      }
      i.boost = s.r2 / 255; i.brake = s.l2 / 255; start = b.cross || b.options; pause = b.options;
    } else {
      const g = gamepad();
      if (g) {
        const bt = k => g.buttons[k] || { value: 0, pressed: false };
        stick(g.axes[0] || 0, g.axes[1] || 0);
        i.boost = bt(7).value; i.brake = bt(6).value; start = bt(0).pressed || bt(9).pressed; pause = bt(9).pressed;
      }
    }
    const k = (...c) => (c.some(x => keys.has(x)) ? 1 : 0);
    const kx = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), ky = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
    if (kx || ky) { const m = Math.hypot(kx, ky); i.x = kx / m; i.y = ky / m; }
    if (k('Space')) i.boost = 1; if (k('ShiftLeft', 'ShiftRight')) i.brake = 1;
    i.direct = pointer;
    const edge = (n, v) => { const w = prev[n]; prev[n] = !!v; return !!v && !w; };
    i.start = edge('s', start) | ['Enter', 'Space', 'Tap'].some(x => tapped.has(x));
    i.pause = edge('p', pause) | ['Escape', 'KeyP'].some(x => tapped.has(x));
    tapped.clear();
    return i;
  }

  // ---------- Sound and controller feedback ----------
  let actx = null;
  function tone(f, d, type = 'sine', vol = 0.06, to = 1) {
    if (saved.sound === false) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume();
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f * to), t + d);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(1e-4, t + d); o.connect(g).connect(actx.destination); o.start(); o.stop(t + d);
    } catch (e) { /* no audio */ }
  }
  let hitUntil = 0, softUntil = 0;
  function rumble(strong, ms) {
    const t = performance.now(); if (strong) hitUntil = t + ms; else softUntil = t + ms;
    const g = !hid() && gamepad(), a = g && g.vibrationActuator;
    if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong ? 1 : 0, weakMagnitude: strong ? 0.6 : 0.4 }).catch(() => {});
  }
  function feedback(now) {
    if (!hid()) return;
    const on = state === 'play', c = SECTORS[sector()];
    const o = { motorL: now < hitUntil ? 255 : 0, motorR: now < hitUntil ? 150 : now < softUntil ? 90 : 0,
      r: now < hitUntil ? 255 : Math.round(c[0] * 255), g: now < hitUntil ? 0 : Math.round(c[1] * 255), b: now < hitUntil ? 0 : Math.round(c[2] * 255),
      playerLeds: on ? [0, 4, 10, 21][clamp(lives, 0, 3)] : 0, trigR: on ? Fx.feedback(1, 3) : Fx.off(), trigL: on ? Fx.feedback(2, 5) : Fx.off() };
    const k = JSON.stringify(o); if (k !== lastOut) { lastOut = k; ds.update(o); }
  }

  // ---------- Scene ----------
  const g = (() => { try { return create(cv); } catch (e) { return null; } })();
  const SECTORS = [[0.18, 0.42, 1], [0.05, 0.7, 0.62], [0.52, 0.32, 1], [0.25, 0.75, 0.35], [0.45, 0.7, 0.9]];
  const WALL = [1, 0.45, 0.3];   // obstacles keep one warm colour, the tunnel only cool ones
  const FOG = [0.027, 0.043, 0.082], R = 1, SHIP_Z = 0, FAR = 34, LIMIT = 0.8, SIZE = 0.085;
  let wall, ship, flame, gem, slabs = {};
  if (g) {
    const seg = 48, len = 44, p = [], n = [], t = [], idx = [];
    for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) { const a = i / seg * TAU; p.push(Math.cos(a) * R, Math.sin(a) * R, 6 - j * len); n.push(-Math.cos(a), -Math.sin(a), 0); t.push(i / seg, j * len); if (!j && i < seg) idx.push(i, i + 1, i + seg + 1, i + 1, i + seg + 2, i + seg + 1); }
    wall = g.mesh({ p, n, t, i: idx });
    const A = [0, 0, -0.17], B = [-0.13, -0.01, 0.09], C = [0.13, -0.01, 0.09], T = [0, 0.05, 0.06], D = [0, -0.025, 0.05], F1 = [-0.12, 0.05, 0.12], F2 = [0.12, 0.05, 0.12], E1 = [-0.09, 0, 0.02], E2 = [0.09, 0, 0.02];
    ship = g.mesh(facets([[A, T, B], [A, C, T], [A, B, D], [A, D, C], [T, D, B], [T, C, D], [E1, F1, B], [E2, C, F2]]));
    flame = g.mesh(lathe([[0.03, 0], [0.02, 0.05], [0, 0.14]], 12));
    const o = 0.07, U = [0, o * 1.5, 0], V = [0, -o * 1.5, 0], S4 = [[o, 0, 0], [0, 0, o], [-o, 0, 0], [0, 0, -o]];
    gem = g.mesh(facets(S4.flatMap((a, i) => [[a, S4[(i + 1) % 4], U], [S4[(i + 1) % 4], a, V]])));
  }
  // Slab filling part of the tunnel between two radii and two angles
  function slab(r0, r1, w) {
    const k = r0 + '_' + r1 + '_' + w.toFixed(3);
    if (slabs[k]) return slabs[k];
    const n = Math.max(3, Math.ceil(w / 0.13)), h = 0.09, T = [], P = (r, a, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
    const quad = (a, b, c, d) => T.push([a, b, c], [a, c, d]);
    for (let i = 0; i < n; i++) {
      const a = w * i / n, b = w * (i + 1) / n;
      quad(P(r0, a, h), P(r1, a, h), P(r1, b, h), P(r0, b, h));
      quad(P(r1, a, h), P(r1, a, -h), P(r1, b, -h), P(r1, b, h));
      if (r0) quad(P(r0, a, -h), P(r0, a, h), P(r0, b, h), P(r0, b, -h));
    }
    for (const a of [0, w]) quad(P(r0, a, h), P(r1, a, h), P(r1, a, -h), P(r0, a, -h));
    return (slabs[k] = g.mesh(facets(T)));
  }

  // ---------- Game ----------
  let state = 'title', dist = 0, speed = 0, lives = 3, score = 0, combo = 0, inv = 0, walls = [], gems = [], nextZ = 0, sparks = [], pops = [], overAt = 0, shake = 0, record = false;
  let pos = [0, 0], vel = [0, 0], bank = 0;
  const sector = () => Math.floor(dist / 250) % SECTORS.length;
  function reset() {
    dist = 0; speed = 7; lives = 3; score = 0; combo = 0; inv = 1.5; walls = []; gems = []; nextZ = 14; sparks = []; pops = []; pos = [0, 0]; vel = [0, 0]; tiltRef = null; record = false;
    state = 'play'; overAt = 0;
  }
  // Every wall leaves a way through; a crystal sits in the gap or just before it
  function build() {
    const lv = Math.min(1, dist / 1200), kinds = ['half', 'ring', 'core'];
    if (dist > 120) kinds.push('door', 'door'); if (dist > 300) kinds.push('fan', 'fan'); if (dist > 550) kinds.push('mix');
    const kind = kinds[Math.floor(Math.random() * kinds.length)], a = rand(0, TAU), way = Math.random() < 0.5 ? 1 : -1;
    const o = { z: dist + nextZ, a, spin: 0, parts: [], seen: false };
    let at = [0, 0];
    const polar = (r, b) => [Math.cos(b) * r, Math.sin(b) * r];
    if (kind === 'half') { o.parts.push([0, 1, 0, Math.PI * (1 + lv * 0.25)]); o.spin = lv * 0.5 * way; at = polar(0.5, a + Math.PI * (1.5 + lv * 0.12)); }
    if (kind === 'ring') { o.parts.push([0.5 - lv * 0.1, 1, 0, TAU]); at = [0, 0]; }
    if (kind === 'core') { o.parts.push([0, 0.46 + lv * 0.08, 0, TAU]); at = polar(0.72, a); }
    if (kind === 'door') { const gap = 1.7 - lv * 0.5; o.parts.push([0, 1, 0, TAU - gap]); o.spin = (0.3 + lv * 0.5) * way; at = polar(0.55, a - gap / 2); }
    if (kind === 'fan') { for (let i = 0; i < 3; i++) o.parts.push([0, 1, i * TAU / 3, 0.75 + lv * 0.25]); o.spin = (0.5 + lv * 0.6) * way; at = polar(0.55, a + 0.75 + lv * 0.25 + 0.55); }
    if (kind === 'mix') { o.parts.push([0, 0.42, 0, TAU], [0.42, 1, 0, 3.4]); o.spin = 0.5 * way; at = polar(0.7, a + 4.8); }
    walls.push(o);
    // the gap of a turning wall moves on: its crystal is placed ahead of the wall
    gems.push({ z: o.z - (o.spin ? 3.2 : 0), p: at.map(v => clamp(v, -0.75, 0.75)) });
    if (Math.random() < 0.5) gems.push({ z: o.z + 2.6, p: polar(rand(0, 0.6), rand(0, TAU)) });
    // at least 0.8 s between two walls at normal speed: enough to cross the tunnel
    nextZ += Math.max(7.5, (7 + Math.min(9, dist / 170)) * 0.8) + rand(0, 1.5);
  }
  function hits(o) {
    const r = Math.hypot(...pos), b = Math.atan2(pos[1], pos[0]), m = SIZE * 0.6;
    return o.parts.some(([r0, r1, s, w]) => {
      if (r < r0 - m || r > r1 + m) return false;
      if (w >= TAU - 0.01 || r < m) return true;
      const e = m / r, rel = (((b - o.a - s + e) % TAU) + TAU) % TAU;
      return rel < w + 2 * e;
    });
  }
  function burst(p, col, n) { for (let i = 0; i < n; i++) sparks.push({ p: [...p, SHIP_Z], v: [rand(-1.6, 1.6), rand(-1.6, 1.6), rand(-1, 3)], t: rand(0.3, 0.7), col }); }
  function step(dt, i) {
    const goal = (7 + Math.min(9, dist / 170)) * (1 + 0.55 * i.boost) * (1 - 0.45 * i.brake);
    speed += (goal - speed) * Math.min(1, dt * 3); dist += speed * dt; score += speed * dt * (1 + i.boost); nextZ -= speed * dt; inv = Math.max(0, inv - dt);
    for (let k = 0; k < 2; k++) {
      const want = i.direct ? clamp((i.direct[k] - pos[k]) * 7, -2.6, 2.6) : [i.x, i.y][k] * 1.9;
      vel[k] += (want - vel[k]) * Math.min(1, dt * 9); pos[k] += vel[k] * dt;
    }
    const r = Math.hypot(...pos); if (r > LIMIT) pos = pos.map(v => v / r * LIMIT);
    bank += (-vel[0] * 0.45 - bank) * Math.min(1, dt * 8);
    while (nextZ < FAR) build();
    for (const o of walls) {
      o.a += o.spin * dt;
      if (!o.seen && o.z <= dist) {
        o.seen = true;
        if (inv <= 0 && hits(o)) {
          lives--; combo = 0; inv = 1.8; shake = 0.12; speed *= 0.5; burst(pos, [1, 0.35, 0.4], 26); rumble(true, 320); tone(140, 0.4, 'sawtooth', 0.09, 0.3);
          if (lives <= 0) { state = 'over'; record = Math.floor(score) > (saved.best || 0); if (record) { saved.best = Math.floor(score); saved.dist = Math.floor(dist); keep(); } }
        } else score += 25;
      }
    }
    for (const c of gems) {
      if (c.got || Math.abs(c.z - dist) > 0.35 + speed * dt) continue;
      if (Math.hypot(c.p[0] - pos[0], c.p[1] - pos[1]) < 0.2) {
        c.got = true; combo = Math.min(10, combo + 1); score += 50 * combo; pops.push({ s: '+' + 50 * combo, p: [...c.p], t: 0.8 });
        burst(c.p, [0.3, 1, 0.8], 10); rumble(false, 70); tone(500 + combo * 70, 0.14, 'sine', 0.07, 1.5);
      }
    }
    for (const c of gems) if (!c.got && c.z < dist - 0.5 && !c.miss) { c.miss = true; combo = 0; }
    walls = walls.filter(o => o.z > dist - 3); gems = gems.filter(c => !c.got && c.z > dist - 3);
  }

  function scene(now, dt, i) {
    shake = Math.max(0, shake - dt * 0.3);
    for (const s of sparks) { s.t -= dt; s.p = s.p.map((v, k) => v + s.v[k] * dt); } sparks = sparks.filter(s => s.t > 0);
    for (const p of pops) p.t -= dt; pops = pops.filter(p => p.t > 0);
    const c = SECTORS[sector()], asp = cv.clientWidth / Math.max(1, cv.clientHeight);
    const eye = [pos[0] * 0.55 + rand(-shake, shake), pos[1] * 0.55 + 0.17 + rand(-shake, shake), 1.55 + Math.max(0, 1 - asp) * 0.9];
    const V = M.mul(M.persp(1.15 + 0.12 * (i.boost || 0), asp, 0.05, 60), M.move(-eye[0], -eye[1], -eye[2]));
    scene.V = V;
    g.begin(V, eye, { fog: FOG, fogDist: 17, clear: FOG });
    g.draw(wall, M.id(), c, { mode: 3, shift: dist % 1000 });
    for (const o of walls) for (const [r0, r1, s, w] of o.parts) g.draw(slab(r0, r1, w), M.mul(M.move(0, 0, dist - o.z), M.rot(0, 0, 1, o.a + s)), WALL, { shine: 0.2 });
    for (const q of gems) g.draw(gem, M.mul(M.move(q.p[0], q.p[1], dist - q.z), M.rot(0, 1, 0, now / 400)), [0.35, 1, 0.8], { emit: 0.35, shine: 0.6 });
    for (const s of sparks) g.draw(gem, M.mul(M.move(...s.p), M.scale(0.16)), s.col, { emit: 1 });
    if (state !== 'over' && !(inv > 0 && state === 'play' && Math.floor(now / 90) % 2)) {
      const m = M.mul(M.move(pos[0], pos[1], SHIP_Z), M.rot(0, 0, 1, bank), M.rot(1, 0, 0, vel[1] * 0.18));
      g.draw(ship, m, [0.88, 0.92, 1], { shine: 0.5 });
      g.draw(flame, M.mul(m, M.move(0, 0.01, 0.07), M.scale(1, 1, 0.6 + (i.boost || 0) * 1.4 + Math.random() * 0.3)), [0.4, 0.75, 1], { emit: 1 });
    }
  }

  // ---------- Text over the picture ----------
  function text(s, x, y, px, col, align = 'center', w = 600) { hc.font = w + ' ' + px + 'px ' + css('--font'); hc.textAlign = align; hc.textBaseline = 'middle'; hc.fillStyle = col; hc.fillText(s, x, y); }
  function wrap(s, x, y, px, col, max) {
    hc.font = '400 ' + px + 'px ' + css('--font'); let l = '';
    for (const w of s.split(' ')) { if (l && hc.measureText(l + ' ' + w).width > max) { text(l, x, y, px, col, 'center', 400); y += px * 1.45; l = w; } else l = l ? l + ' ' + w : w; }
    text(l, x, y, px, col, 'center', 400); return y + px * 1.6;
  }
  function overlay(now) {
    const r = Math.min(2, window.devicePixelRatio || 1), W = hud.clientWidth, H = hud.clientHeight;
    if (hud.width !== Math.round(W * r) || hud.height !== Math.round(H * r)) { hud.width = Math.round(W * r); hud.height = Math.round(H * r); }
    hc.setTransform(r, 0, 0, r, 0, 0); hc.clearRect(0, 0, W, H);
    const T = css('--text'), mu = css('--muted'), num = v => Math.floor(v).toLocaleString(I18N.locale), k = clamp(Math.min(W / 900, H / 500), 0.55, 1.25);
    if (state !== 'title') {
      text(num(score), 18, 26 * k + 4, 26 * k, T, 'left');
      text(num(dist) + ' m · ' + Math.round(speed * 20) + ' km/h', 18, 54 * k + 4, Math.max(11, 14 * k), mu, 'left', 400);
      if (combo > 1) text('x' + combo, W / 2, 30 * k, 24 * k, '#5fffd0');
      for (let i = 0; i < 3; i++) { hc.fillStyle = i < lives ? css('--accent') : css('--line'); const x = W - 26 * k - i * 26 * k, y = 26 * k + 2, z = 9 * k; hc.beginPath(); hc.moveTo(x, y - z); hc.lineTo(x + z, y + z); hc.lineTo(x, y + z * 0.45); hc.lineTo(x - z, y + z); hc.fill(); }
      for (const p of pops) { const v = scene.V; if (!v) continue; const w = v[15] + v[11] * 0, x = (v[0] * p.p[0] + v[12]) / w, y = (v[5] * p.p[1] + v[13]) / w; hc.globalAlpha = Math.min(1, p.t * 2); text(p.s, (x + 1) / 2 * W, (1 - y) / 2 * H - (1 - p.t) * 46, 18 * k, '#5fffd0'); hc.globalAlpha = 1; }
    }
    if (state === 'play') return;
    hc.fillStyle = 'rgba(7,11,21,.72)'; hc.fillRect(0, 0, W, H);
    const best = saved.best ? tr('Record : {s} points ({d} m)', { s: num(saved.best), d: num(saved.dist || 0) }) : '';
    const pad = hid() || gamepad();
    const how = pad ? [saved.tilt && hid() ? tr('Inclinez la manette pour vous diriger · R2 : accélérer · L2 : freiner') : tr('Stick gauche : se diriger · R2 : accélérer · L2 : freiner'), tr('Options : pause')]
      : [tr('Souris, doigt ou flèches : se diriger · Espace : accélérer · Maj : freiner'), tr('Échap : pause')];
    let y = H * 0.27;
    text(state === 'title' ? 'ZP TUNNEL' : state === 'pause' ? tr('Pause') : tr('Partie terminée'), W / 2, y, 50 * k, T, 'center', 700); y += 52 * k;
    if (state === 'over') { y = wrap(tr('Score : {s} points, {d} m', { s: num(score), d: num(dist) }), W / 2, y, 20 * k, T, W - 40); y = wrap(record ? tr('Nouveau record !') : best, W / 2, y, 17 * k, record ? '#5fffd0' : mu, W - 40); }
    else { for (const l of [tr('Passez par les ouvertures, ramassez les cristaux d\'affilée pour multiplier les points.'), ...how]) y = wrap(l, W / 2, y, Math.max(12, 17 * k), mu, W - 40); if (state === 'title' && best) wrap(best, W / 2, y, 15 * k, mu, W - 40); }
    if (Math.floor(now / 600) % 3) text(state === 'pause' ? tr('Appuyez encore pour reprendre') : pad ? tr('✕ ou Options pour jouer') : tr('Clic, doigt ou Entrée pour jouer'), W / 2, H * 0.86, 20 * k, css('--accent'));
  }

  let last = performance.now(), chrome = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
    if (now - chrome > 1000) { chrome = now; page(); }
    const i = input();
    if (state === 'play') { if (i.pause) state = 'pause'; else step(dt, i); }
    else if (state === 'pause') { if (i.start || i.pause) { state = 'play'; tiltRef = null; } }
    else {
      if (state === 'over' && !overAt) overAt = now;
      if (state === 'title') { dist += dt * 5; pos = [Math.sin(now / 1300) * 0.35, Math.sin(now / 900) * 0.2]; bank = -Math.cos(now / 1300) * 0.4; }
      if (i.start && (state === 'title' || now - overAt > 800)) reset();
    }
    feedback(now); scene(now, state === 'pause' ? 0 : dt, state === 'play' ? i : {}); overlay(now);
  }

  // ---------- Page ----------
  function page() {
    const on = hid() || !!gamepad();
    $('padStatus').className = 'pill ' + (on ? 'on' : 'off');
    $('padStatus').textContent = hid() ? tr('DualSense connectée') : on ? tr('Manette détectée') : tr('Clavier et souris');
    $('btnPad').hidden = !ds || !!ds.device; $('btnPad').textContent = tr('Connecter la DualSense');
    $('gameSub').textContent = tr('Le jeu 3D de ZerPad');
    $('btnTilt').hidden = !hid(); $('btnTilt').textContent = saved.tilt ? tr('Commande : inclinaison') : tr('Commande : stick');
    $('btnSound').textContent = saved.sound === false ? tr('Son : coupé') : tr('Son : activé');
    $('btnFull').textContent = tr('Plein écran'); $('btnFull').hidden = !$('gameBox').requestFullscreen;
    $('linkArena').textContent = tr('Jouer à ZP Arena');
    const l = I18N.lang === 'fr' ? '' : '?lang=' + I18N.lang; $('backHome').href = './' + l; $('linkArena').href = 'play.html' + l;
  }
  $('btnTilt').addEventListener('click', e => { saved.tilt = !saved.tilt; tiltRef = null; keep(); page(); e.target.blur(); });
  $('btnSound').addEventListener('click', e => { saved.sound = saved.sound === false; keep(); page(); e.target.blur(); });
  $('btnFull').addEventListener('click', e => { e.target.blur(); if (document.fullscreenElement) document.exitFullscreen(); else $('gameBox').requestFullscreen().catch(() => {}); });
  document.addEventListener('langchange', page);
  page();
  if (g) requestAnimationFrame(frame);
  else $('gameHelp').textContent = tr('La 3D (WebGL 2) n\'est pas disponible dans ce navigateur.');
  cv.addEventListener('webglcontextlost', () => location.reload());

  // automated checks
  window.__tunnel = { get ds() { return ds; }, get state() { return state; }, get lives() { return lives; }, get dist() { return dist; }, get score() { return score; }, get pos() { return pos; }, set pos(p) { pos = p; }, get walls() { return walls; }, get gems() { return gems; }, hits, build, get speed() { return speed; }, set inv(v) { inv = v; }, set dist(d) { dist = d; } };
})();
