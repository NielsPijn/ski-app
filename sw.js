// Offline. De app zelf komt altijd uit het geheugen van de telefoon: meteen op je scherm bij slecht bereik, en oude en nieuwe bestanden lopen nooit door elkaar.
// Gewijzigd? Draai node tools/versie.mjs: dan krijgt V de code die bij de inhoud hoort en halen telefoons de nieuwe versie op. De test controleert dat.
const V = 'pistewijs-f09c9ceb';
const APP = ['./', 'index.html', 'app.css', 'js/app.js', 'js/core.js', 'js/terrain.js', 'js/pano.js', 'js/gebied.js', 'js/zicht.js', 'js/sneeuw.js', 'js/gpx.js', 'js/kaart3d.js', 'js/berg3d.js', 'js/glsl.js', 'data/net.json', 'data/bos.png', 'data/bos-fijn.png', 'data/bos-wijd.png', 'vendor/leaflet.js', 'vendor/leaflet.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(APP.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('message', e => { if (e.data === 'wissel') self.skipWaiting(); });      // sein van de pagina, zodra die zelf klaar is met laden
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('pistewijs-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
