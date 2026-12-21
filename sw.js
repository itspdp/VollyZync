const CACHE_NAME = 'vollyzync-shell-v2.1.0';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './site-config.json',
  './css/tokens.css',
  './css/components.css',
  './css/views.css',
  './css/overlay.css',
  './js/app.js',
  './js/engine/engine.js',
  './js/core/sdk-config.js',
  './js/core/dom.js',
  './js/core/media.js',
  './js/core/i18n.js',
  './js/core/qr.js',
  './js/core/firebase.js',
  './js/core/transport.js',
  './js/core/router.js',
  './js/core/ui.js',
  './js/i18n/en.json',
  './js/i18n/hi.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('firebase-config.json')) {
    event.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || networkFetch;
    })
  );
});
