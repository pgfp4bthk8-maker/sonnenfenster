// Service Worker: hält die App selbst auf dem Gerät vor, damit sie auch ohne Internet startet.
// Die Wetterdaten speichert die App selbst (localStorage) – hier geht es nur um die App-Dateien.
// Bei jeder neuen Version CACHE hochzählen – dann lädt das iPhone die neuen Dateien still im Hintergrund.
const CACHE = 'sonnenfenster-v0.6.2';
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/store.js', './js/api.js', './js/wx.js', './js/solar.js', './js/charts.js', './js/radar.js', './js/compass.js', './js/snapshot.js', './js/yield.js',
  './js/brief.js', './js/scales.js', './js/details.js', './js/models.js', './js/sheet.js',
  './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

// Dateien immer frisch vom Server holen (cache: 'reload'), sonst landen nach einem Update
// alte Dateien aus dem Browser-Zwischenspeicher im neuen Cache (GitHub Pages erlaubt 10 Minuten).
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// Nur eigene alte Stände löschen: Die anderen Apps unter derselben Internetadresse teilen sich diesen Speicher.
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('sonnenfenster-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Erst aus dem Cache (schnell und offline), dann im Hintergrund aktualisieren.
// Anfragen an andere Server (Wetterdaten, Karte, Radar) gehen unverändert ins Netz.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request.url, { cache: 'no-cache' }).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || c.match('./index.html');
  }));
});
