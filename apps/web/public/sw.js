// Compact service worker: caches the app shell only. Mail data (/jmap) and the API (/api) are never cached.
const VERSION = 'fllare-shell-v2';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(['/', '/manifest.webmanifest', '/brand/wordmark_light.svg', '/brand/wordmark_dark.svg', '/brand/mark_light.svg', '/brand/mark_dark.svg'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/jmap') || url.pathname.startsWith('/api') || url.pathname.startsWith('/.well-known') || url.pathname === '/health') return;
  if (e.request.mode === 'navigate') {
    // Network first so deploys show up; fall back to the cached shell offline.
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put('/', copy)); return r; }).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /\.(svg|png|webmanifest)$/.test(url.pathname)) {
    // Hashed assets are immutable: cache first.
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; })));
  }
});
