const CACHE_NAME = 'vollyzync-shell-v2.2.0';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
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
  './js/i18n/hi.json',
  './js/views/auth/auth-view.js',
  './js/views/public/directory.js',
  './js/views/public/live-hero.js',
  './js/views/public/tournament.js',
  './js/views/public/match-view.js',
  './js/views/scorer/my-matches.js',
  './js/views/scorer/setup-stepper.js',
  './js/views/scorer/deck.js',
  './js/views/organiser/workspace.js',
  './js/views/organiser/create-tournament.js',
  './js/views/admin/admin-shell.js',
  './js/views/admin/tournaments.js',
  './js/views/admin/teams.js',
  './js/views/admin/fixtures.js',
  './js/views/admin/people.js',
  './js/views/admin/results.js',
  './js/views/admin/layout-builder.js',
  './js/views/admin/settings.js',
  './js/views/admin/health.js',
  './js/views/overlay/obs-overlay.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(SHELL_ASSETS.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && !k.startsWith('vz-media-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return;

  // Network-first for config files so updates to site-config.json / firebase-config.json take effect immediately
  if (url.pathname.endsWith('firebase-config.json') || url.pathname.endsWith('site-config.json')) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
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
