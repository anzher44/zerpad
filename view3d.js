// 3D controller on the home page (any edition, turned by hand) and in the Inputs tab (follows the
// connected one). Where 3D is unavailable the pictures stay and the card is hidden.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), ds = window.ds;
  const known = code => (window.PAD_IMAGES.includes(code) ? code : '00');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('homeEdition').innerHTML = window.PAD_IMAGES.map(c => '<option value="' + c + '">' + (window.DSUtil.COLORS[c] || c) + '</option>').join('');

  let home = null, live = null, liveCode = '';
  async function startHome() {
    if (navigator.connection && navigator.connection.saveData) return;   // the parts weigh about 1 MB: the picture stays
    home = window.Pad3D($('home3d'), { still: calm, handOnly: true });
    if (!home || !await home.load('00')) { home = null; return; }
    // draw once before swapping, so nothing flashes
    $('homeView').classList.add('is3d');
    home.render(performance.now());
  }
  $('homeEdition').addEventListener('change', e => home && home.load(e.target.value));
  async function startLive() {
    if (live === false) return;
    live = live || window.Pad3D($('live3d')) || false;
    const s = known((ds.factory && ds.factory.colorCode) || '00');
    if (live && s !== liveCode) { liveCode = s; if (!await live.load(s)) live = false; }
    $('live3dCard').hidden = !live;
  }
  ds.addEventListener('ready', startLive);
  ds.addEventListener('factory', startLive);
  $('btn3dReset').addEventListener('click', () => live && live.recentre());

  // Without a graphics card every image is slow and the whole page with it: after a few slow images the
  // home model stops swaying and is only drawn again when it is touched or its edition changes
  let slow = 0, seen = 0, before = 0, wake = 0;
  const touch = () => { wake = performance.now() + 400; };
  $('home3d').addEventListener('pointermove', e => e.buttons && touch());
  $('homeEdition').addEventListener('change', () => setTimeout(touch, 0));
  function loop(now) {
    requestAnimationFrame(loop);
    if (!ds.device && home && seen < 40) { seen++; if (now - before > 70) slow++; before = now; if (slow === 6) home.still = true; }
    if (!ds.device && slow >= 6 && now > wake) return;
    if (ds.device) { if (live && $('tab-live').classList.contains('active')) live.render(now, ds.state, [ds.out.r, ds.out.g, ds.out.b]); }
    else if (home && $('home3d').getBoundingClientRect().bottom > 0) home.render(now);
  }
  // after the page itself is up: the 3D view must not delay the first display
  const go = () => { startHome(); requestAnimationFrame(loop); };
  if (document.readyState === 'complete') setTimeout(go, 50); else window.addEventListener('load', () => setTimeout(go, 50));
  window.__view3d = { get home() { return home; }, get live() { return live; } };
})();
