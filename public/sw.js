/* Busicon service worker — deliberately conservative.
   Network-first for everything (so deploys are never stale), with a cached
   fallback for offline. API requests are never cached. */
const VERSION = 'busicon-sw-v1';
const PRECACHE = ['/', '/styles.css', '/js/core.js', '/js/views1.js', '/js/views2.js', '/js/app.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;          // let CDN/fonts/Razorpay pass through
  if (url.pathname.startsWith('/api/')) return;        // never cache API

  e.respondWith(
    fetch(req)
      .then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() =>
        caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('/') : Response.error()))
      )
  );
});
