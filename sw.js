// Offline: de app zelf, het hoogtemodel en de laatst opgehaalde liftstand en weerdata.
const V = 'pistewijs-1';
const APP = ['./', 'index.html', 'app.css', 'js/app.js', 'js/core.js', 'js/terrain.js', 'data/net.json', 'vendor/leaflet.js', 'vendor/leaflet.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(APP)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'tegels').map(x => caches.delete(x)))).then(() => self.clients.claim())));
// eerst internet, na een paar seconden zonder antwoord de bewaarde versie
const fresh = (req, ms) => new Promise((ok, no) => {
  const old = () => caches.match(req, { ignoreSearch: new URL(req.url).origin === location.origin }).then(r => r ? ok(r) : null);
  const t = setTimeout(old, ms);
  fetch(req).then(r => { clearTimeout(t); if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(req, k)); } ok(r); }, () => { clearTimeout(t); old().then(() => setTimeout(() => no(Error('offline')), 50)); });
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.pathname.includes('/terrarium/')) e.respondWith(caches.open('tegels').then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
  else if (u.origin === location.origin) e.respondWith(fresh(e.request, 2500));
});
