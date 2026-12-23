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

  function loop(now) {
    requestAnimationFrame(loop);
    if (ds.device) { if (live && $('tab-live').classList.contains('active')) live.render(now, ds.state, [ds.out.r, ds.out.g, ds.out.b]); }
    else if (home && $('home3d').getBoundingClientRect().bottom > 0) home.render(now);
  }
  // after the page itself is up: the 3D view must not delay the first display
  const go = () => { startHome(); requestAnimationFrame(loop); };
  if (document.readyState === 'complete') setTimeout(go, 50); else window.addEventListener('load', () => setTimeout(go, 50));
  window.__view3d = { get home() { return home; }, get live() { return live; } };
})();
