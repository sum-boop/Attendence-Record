self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(clients.claim());
});

self.addEventListener('fetch', (e) => {
  // Pass-through network fetch with offline fallback capability
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
