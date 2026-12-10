// Offline support: try the network first so updates arrive, fall back to the cached copy.
const CACHE = 'womp-v2';
const FILES = ['./', './index.html', './game.js', './net.js', './cards.js', './cards.css', './sound.js', './sounds/flip.mp3', './sounds/slide.mp3', './sounds/win.mp3', './manifest.webmanifest', './icon-180.png', './icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
// the other games share this origin (github.io), so only clear our own old caches
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('womp-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(r => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
      // offline: read only this version's cache, never a leftover older one
      .catch(() => caches.open(CACHE).then(c => c.match(e.request, {ignoreSearch: true}).then(r => r || c.match('./index.html'))))
  );
});
