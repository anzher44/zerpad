// 3D controller. The shell is inflated from the outline of the 2D picture and keeps its colours;
// sticks and triggers are separate parts. It follows the connected controller (orientation from the
// gyroscope and accelerometer, buttons, sticks, triggers, touches, light bar) or can be turned by hand.
(function () {
  'use strict';
  const { M, Q, create, surface, lathe } = window.GL3D;
  const IW = 880, IH = 489, K = 1 / 300;               // picture size, picture pixels to 3D units
  const X = x => (x - IW / 2) * K, Y = y => (IH / 2 - y) * K;
  const STICKS = [[297, 360], [584, 360]];
  const hexRgb = (r, g, b) => 'rgb(' + r + ',' + g + ',' + b + ')';
  // Buttons on the picture: x, y, radius (or a rounded box w, h)
  const SPOTS = {
    up: [157, 214, 27], down: [157, 294, 27], left: [112, 258, 27], right: [202, 258, 27],
    triangle: [726, 202, 31], circle: [790, 256, 31], cross: [722, 312, 31], square: [657, 258, 31],
    create: [226, 172, 14, 22], options: [655, 172, 14, 22], ps: [442, 345, 30, 18], mute: [442, 378, 26, 7],
    l1: [157, 82, 58, 26], r1: [723, 82, 58, 26], touchpad: [440, 187, 165, 88],
  };
  const COLORS = { triangle: '#38d6a4', circle: '#ff5d6c', cross: '#5b9bff', square: '#e58cd6' };

  let inside = null;
  // Distance to the outline, on a grid (two-pass chamfer), used as the thickness of the shell
  function distances(ctx, nx, ny) {
    const px = ctx.getImageData(0, 0, IW, IH).data, d = new Float32Array((nx + 1) * (ny + 1));
    const sx = IW / nx, sy = IH / ny, w = nx + 1, s = (sx + sy) / 2;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const x = Math.min(IW - 1, Math.round(i * sx)), y = Math.min(IH - 1, Math.round(j * sy));
      const edge = !i || !j || i === nx || j === ny;
      d[j * w + i] = !edge && px[(y * IW + x) * 4 + 3] > 128 ? 1e6 : 0;
    }
    const relax = (k, o, c) => { if (d[k + o] + c < d[k]) d[k] = d[k + o] + c; };
    for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = j * w + i; relax(k, -1, s); relax(k, -w, s); relax(k, -w - 1, s * 1.41); relax(k, -w + 1, s * 1.41); }
    for (let j = ny - 1; j > 0; j--) for (let i = nx - 1; i > 0; i--) { const k = j * w + i; relax(k, 1, s); relax(k, w, s); relax(k, w + 1, s * 1.41); relax(k, w - 1, s * 1.41); }
    inside = d.map(v => (v ? 1 : 0));
    // smooth, so that the facets of the distance field do not show
    for (let n = 0; n < 5; n++) { const o = d.slice(); for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const k = j * w + i; if (o[k]) d[k] = (o[k] * 4 + o[k - 1] + o[k + 1] + o[k - w] + o[k + w]) / 8; } }
    // the first ring inside the outline stays flat, so that front and back meet without a gap
    for (let k = 0; k < d.length; k++) d[k] = Math.max(0, d[k] - s * 1.5);
    return d;
  }
  function shell(d, nx, ny, z) {
    const w = nx + 1, p = [], n = [], t = [], idx = [], h = new Float32Array(d.length);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) h[j * w + i] = z(d[j * w + i], i / nx * IW, j / ny * IH);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const k = j * w + i, L = h[k - (i ? 1 : 0)], R = h[k + (i < nx ? 1 : 0)], T = h[k - (j ? w : 0)], B = h[k + (j < ny ? w : 0)];
      p.push(X(i / nx * IW), Y(j / ny * IH), h[k] * K);
      const v = [(L - R) / (2 * IW / nx), (B - T) / (2 * IH / ny), 1], l = Math.hypot(...v), f = z.back ? -1 : 1;
      n.push(f * v[0] / l, f * v[1] / l, f / l); t.push(i / nx, j / ny);
      if (i < nx && j < ny && inside[k] + inside[k + 1] + inside[k + w] + inside[k + w + 1]) idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
    return { p, n, t, i: idx };
  }
  const dome = (v, r) => { const q = 1 - Math.min(1, v / r); return Math.sqrt(1 - q * q); };
  const front = v => 30 * dome(v, 46);
  const grip = (x, y) => { const g = Math.max(0, Math.abs(x - IW / 2) - 170) / 200; return Math.min(1, g) * Math.min(1, Math.max(0, y - 90) / 200); };
  const back = (v, x, y) => -(34 + 46 * grip(x, y)) * dome(v, 60 + 30 * grip(x, y)) - 1; back.back = true;

  function Pad3D(canvas, opts = {}) {
    let g; try { g = create(canvas); } catch (e) { g = null; }
    if (!g) return null;
    const tcv = document.createElement('canvas'); tcv.width = IW; tcv.height = IH;
    const tc = tcv.getContext('2d', { willReadFrequently: true });
    let img = null, meshes = null, tex = null, shellColor = [0.9, 0.9, 0.92], painted = '';
    let q = [0, 0, 0, 1], bias = [0, 0, 0], lastT = 0, hand = [0.35, 0], drag = null, live = false;

    const cap = g.mesh(lathe([[0, 38], [30, 38], [40, 41], [48, 41], [53, 37], [52, 29], [40, 23], [24, 18], [22, -8]].map(a => a.map(v => v * K))));
    const well = g.mesh(lathe([[64, -2], [64, 4], [57, 5], [50, 1], [20, -3], [0, -3]].map(a => a.map(v => v * K))));
    // trigger: a flattened egg, wider at the top
    const trig = g.mesh(surface(28, 18, (u, v) => {
      const a = u * 2 * Math.PI, b = v * Math.PI, s = Math.sin(b) + 1e-4, pw = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), e);
      return [pw(Math.cos(a), 0.7) * s * 60 * K, pw(Math.sin(a), 0.8) * s * 40 * K, Math.cos(b) * 46 * K];
    }));

    function load(src) {
      return new Promise(res => {
        const im = new Image();
        im.onload = () => {
          try {
            tc.clearRect(0, 0, IW, IH); tc.drawImage(im, 0, 0, IW, IH);
            if (!meshes) { const nx = 260, ny = 144, d = distances(tc, nx, ny); meshes = { f: g.mesh(shell(d, nx, ny, front)), b: g.mesh(shell(d, nx, ny, back)) }; }
            shellColor = [...tc.getImageData(60, 330, 1, 1).data].slice(0, 3).map(v => v / 255);
            img = im; painted = ''; res(true);
          } catch (e) { res(false); }     // page opened as a file: the browser forbids reading the picture
        };
        im.onerror = () => res(false);
        im.src = src;
      });
    }

    // The picture with what is pressed, touched and lit drawn on top
    function paint(st, led) {
      const b = (st && st.buttons) || {}, touches = ((st && st.touches) || []).filter(p => p.active);
      const key = Object.keys(SPOTS).filter(k => b[k]).join() + '|' + led + '|' + touches.map(p => (p.x >> 3) + ',' + (p.y >> 3)).join(';');
      if (key === painted) return;
      painted = key;
      tc.globalCompositeOperation = 'source-over'; tc.clearRect(0, 0, IW, IH); tc.drawImage(img, 0, 0, IW, IH);
      tc.lineCap = 'round'; tc.strokeStyle = hexRgb(...led); tc.lineWidth = 9;
      for (const s of [1, -1]) { const x = v => s > 0 ? v : IW - v; tc.beginPath(); tc.moveTo(x(254), 126); tc.quadraticCurveTo(x(252), 150, x(260), 180); tc.lineTo(x(277), 244); tc.stroke(); }
      for (const [k, [x, y, w, h]] of Object.entries(SPOTS)) {
        if (!b[k]) continue;
        tc.fillStyle = COLORS[k] || '#5b9bff'; tc.globalAlpha = k === 'touchpad' ? 0.35 : 0.8;
        tc.beginPath(); if (h) tc.roundRect(x - w, y - h, 2 * w, 2 * h, Math.min(w, h)); else tc.arc(x, y, w, 0, 7);
        tc.fill(); tc.globalAlpha = 1;
      }
      tc.fillStyle = '#2f6bff';
      for (const p of touches) { const v = p.y / 1080, l = 262 + 26 * v, r = IW - l; tc.beginPath(); tc.arc(l + (r - l) * p.x / 1920, 102 + 172 * v, 13, 0, 7); tc.fill(); }
      tex = g.texture(tcv, tex);
    }

    // Orientation: gyroscope for the motion, gravity to correct pitch and roll. Heading is free, hence "recentre".
    function track(st, now) {
      const dt = Math.max(0, Math.min(0.05, (now - lastT) / 1000)); lastT = now;
      if (!st || !st.gyro || !st.accel) return false;
      const a = st.accel, m = Math.hypot(...a) || 1, w = st.gyro.map((v, i) => v - bias[i]);
      if (Math.abs(m - 1) < 0.05 && Math.hypot(...w) < 5) bias = bias.map((v, i) => v + w[i] * Math.min(1, dt * 1.5));   // at rest: learn the constant offset
      const sp = Math.hypot(...w) * Math.PI / 180;
      if (sp > 1e-4) q = Q.mul(q, Q.axis(w[0], w[1], w[2], sp * dt));
      const up = Q.turn(q, a.map(v => v / m)), c = [-up[2], 0, up[0]], s = Math.hypot(...c);   // up x (0,1,0)
      if (s > 1e-5) q = Q.mul(Q.axis(...c, Math.atan2(s, up[1]) * Math.min(1, dt * (Math.abs(m - 1) < 0.2 ? 4 : 0.5))), q);
      q = Q.norm(q);
      return true;
    }

    const FLAT = Q.axis(1, 0, 0, -Math.PI / 2);        // picture plane laid flat: its top edge points away
    function render(now, st, led) {
      if (!img || !canvas.clientWidth) return;
      if (!led) led = [47, 107, 255];
      paint(st, led);
      live = track(st, now) && !opts.handOnly;
      let model;
      if (live) model = M.fromQuat(Q.mul(q, FLAT));
      else {
        const sway = drag || opts.still ? 0 : Math.sin(now / 1700) * 0.45;
        model = M.fromQuat(Q.mul(Q.mul(Q.axis(1, 0, 0, hand[0]), Q.axis(0, 1, 0, hand[1] + sway)), FLAT));
        model = M.mul(M.rot(1, 0, 0, 0.62), model);
      }
      const asp = canvas.clientWidth / canvas.clientHeight, dist = Math.max(3.9, 5.4 / asp), eye = [0, dist * 0.78, dist * 0.62];
      const look = M.mul(M.persp(0.72, asp, 0.1, 40), M.rot(1, 0, 0, Math.atan2(eye[1], eye[2])), M.move(0, -eye[1], -eye[2]));
      g.begin(look, eye);
      g.draw(meshes.f, model, [1, 1, 1], { mode: 1, tex, shine: 0.12 });
      g.draw(meshes.b, model, shellColor, { mode: 2, tex, shine: 0.1 });
      const b = (st && st.buttons) || {}, dark = [0.1, 0.11, 0.14];
      STICKS.forEach(([x, y], i) => {
        const at = M.mul(model, M.move(X(x), Y(y), 30 * K));
        g.draw(well, at, [0.05, 0.055, 0.07]);
        const n = v => (v - 127.5) / 127.5, sx = st ? n(i ? st.rx : st.lx) : 0, sy = st ? n(i ? st.ry : st.ly) : 0;
        const press = b[i ? 'r3' : 'l3'];
        g.draw(cap, M.mul(at, M.rot(sy, sx, 0, Math.min(1, Math.hypot(sx, sy)) * 0.42), M.move(0, 0, press ? -7 * K : 0)), press ? [0.36, 0.61, 1] : dark, { shine: 0.3 });
      });
      [['l2', 157], ['r2', 723]].forEach(([k, x]) => {
        const v = st ? st[k] / 255 : 0;
        // hinged at the top, turns towards the back when pulled
        g.draw(trig, M.mul(model, M.move(X(x), Y(78), -34 * K), M.rot(1, 0, 0, 0.35 - v * 0.42), M.move(0, 4 * K, -16 * K)), dark.map((c, i) => c + ([0.36, 0.61, 1][i] - c) * v), { shine: 0.35 });
      });
    }

    canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', e => { if (live) return; drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      hand[1] += (e.clientX - drag[0]) * 0.01; hand[0] = Math.max(-1.6, Math.min(1.8, hand[0] + (e.clientY - drag[1]) * 0.01));
      drag = [e.clientX, e.clientY];
    });
    ['pointerup', 'pointercancel'].forEach(n => canvas.addEventListener(n, () => { drag = null; }));
    return { load, render, // facing the screen again; the tilt is real (gravity) and stays
      recentre() { const x = Q.turn(q, [1, 0, 0]); q = Q.norm(Q.mul(Q.axis(0, 1, 0, -Math.atan2(-x[2], x[0])), q)); hand = [0.35, 0]; }, get live() { return live; }, get q() { return q; }, set opts(o) { Object.assign(opts, o); } };
  }
  window.Pad3D = Pad3D;
})();
