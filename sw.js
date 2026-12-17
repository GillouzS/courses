// Fonctionnement hors connexion : on sert la copie locale, et on la met à jour en arrière-plan.
const VERSION = 'courses-v7';
const FILES = ['./', './index.html', './app.js', './catalog.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c =>
    // Fichier par fichier : un échec isolé n'empêche pas le reste d'être mis en cache.
    Promise.allSettled(FILES.map(f => fetch(f, { cache: 'reload' }).then(r => { if (r.ok && !r.redirected) return c.put(f, r); })))
  ));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    // Ouverture de l'app : toujours la page d'accueil en cache, quelle que soit l'adresse exacte.
    const cached = req.mode === 'navigate'
      ? (await cache.match('./index.html')) || (await cache.match('./'))
      : await cache.match(req, { ignoreSearch: true });
    // Sans réseau (mode Avion) : aucune tentative de connexion, pour éviter l'alerte d'iOS.
    if (cached && self.navigator && self.navigator.onLine === false) return cached;
    const net = fetch(req).then(r => {
      if (r.ok && !r.redirected) cache.put(req.mode === 'navigate' ? './index.html' : req, r.clone());
      return r;
    }).catch(() => cached || Response.error());
    return cached || net;
  }));
});
