// Verkko ensin, välimuisti varalla: uusi versio tulee käyttöön heti, ja appi aukeaa myös ilman yhteyttä.
// HA-liikenne ja kirjautumisen paluuosoite (?code=…) eivät koskaan mene välimuistiin.
const CACHE = 'hapanjuuri-v18', FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'recipes.js', 'ha.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
const FONTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('hapanjuuri-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (FONTS.includes(u.hostname)) return e.respondWith(caches.match(r).then(h => h || fetch(r).then(x => { if (x.ok) { const c = x.clone(); caches.open(CACHE).then(k => k.put(r, c)); } return x; })));
  if (u.origin !== location.origin) return;
  // Palvelin sallii 10 min välimuistin, joten kysytään aina tuorein versio
  e.respondWith(fetch(r.url, { cache: 'no-cache' }).then(x => { if (x.ok && !u.search) { const c = x.clone(); caches.open(CACHE).then(k => k.put(r, c)); } return x; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then(h => h || (r.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
