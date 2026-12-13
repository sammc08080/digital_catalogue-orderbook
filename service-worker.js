const CACHE_NAME = 'smart-diary-cache-v54';
const ASSETS = [
  './',
  './index.html',
  './manifest.json?v=2',
  './icon-192.png?v=2',
  './icon-512.png?v=2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(()=>{})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Only the app's own files are kept for offline use.
// App files: try the internet first (so updates show), use the saved copy when offline.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req).then((resp) => {
      if (resp && resp.ok) {
        const clone = resp.clone();
        const key = req.mode === 'navigate' ? './index.html' : req;
        caches.open(CACHE_NAME).then((cache) => cache.put(key, clone));
      }
      return resp;
    }).catch(() =>
      caches.match(req.mode === 'navigate' ? './index.html' : req)
        .then((c) => c || caches.match(req, { ignoreSearch: true }))
        .then((c) => c || caches.match('./'))
    )
  );
});
