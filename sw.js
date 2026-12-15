/* Çevrimdışı çalışma: uygulama dosyaları önbelleğe alınır */
const CACHE = 'apt-v128';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'store.js', 'sakin.js', 'drive.js', 'lock.js', 'config.js', 'server/Code.gs', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (/sakin\.json$/.test(new URL(req.url).pathname)) return; /* her zaman ağdan */
  /* önce ağ (en yeni sürüm), ulaşılamazsa önbellek */
  e.respondWith(
    new Promise((ok) => {
      let bitti = false;
      const sonra = () => caches.match(req, { ignoreSearch: true });
      const t = setTimeout(() => sonra().then((h) => { if (h && !bitti) { bitti = true; ok(h); } }), 3500);
      fetch(req, { cache: 'no-cache' }).then((res) => {
        clearTimeout(t);
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        if (!bitti) { bitti = true; ok(res); }
      }).catch(() => { clearTimeout(t); sonra().then((h) => { if (!bitti) { bitti = true; ok(h || Response.error()); } }); });
    })
  );
});
