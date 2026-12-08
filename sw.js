const CACHE = 'put23-v8';
const SHELL = [
  './',
  'index.html',
  'app.js',
  'core.js',
  'style.css',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // GitHub API answers are never cached — always hit the network.
  if (url.hostname === 'api.github.com') {
    event.respondWith(fetch(event.request));
    return;
  }
  // App shell: network first (updates arrive on the next open), cache when offline.
  event.respondWith(
    // no-cache: revalidate with the server, skip the browser's 10-minute HTTP cache
    (event.request.method === 'GET' ? fetch(event.request.url, { cache: 'no-cache' }) : fetch(event.request)).then((response) => {
      if (event.request.method === 'GET' && response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request))
  );
});
