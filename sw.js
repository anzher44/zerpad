// ZerPad service worker: caches the site so it works offline.
const V = '3.4.0';   // same as ?v= in index.html, play.html and tunnel.html
const CACHE = 'zerpad-' + V;
const FILES = ['./', 'index.html', 'style.css?v=' + V, 'i18n.js?v=' + V, 'i18n-en.js?v=' + V, 'i18n-es.js?v=' + V, 'i18n-de.js?v=' + V, 'i18n-it.js?v=' + V, 'i18n-pt.js?v=' + V, 'dualsense.js?v=' + V, 'app.js?v=' + V, 'calibration.js?v=' + V, 'games.js?v=' + V, 'quick.js?v=' + V, 'play.html', 'arena.js?v=' + V, 'tunnel.html', 'tunnel.js?v=' + V, 'gl3d.js?v=' + V, 'pad3d.js?v=' + V, 'view3d.js?v=' + V, 'assets/controllers/00.webp', 'assets/games/tunnel.webp', 'assets/games/arena.webp', 'icon.svg', 'manifest.webmanifest',
  'assets/fonts/plex-sans-400.woff2', 'assets/fonts/plex-sans-500.woff2', 'assets/fonts/plex-sans-600.woff2', 'assets/fonts/plex-mono-400.woff2', 'assets/fonts/plex-mono-500.woff2'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first (to get updates), cache when offline
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request))
  );
});
