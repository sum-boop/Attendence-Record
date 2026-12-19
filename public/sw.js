const CACHE_NAME = 'hajri-register-v3';
const ASSETS_TO_PRECACHE = [
  '/',
  '/manifest.json?v=3',
  '/favicon.ico?v=3',
  '/favicon-32.png?v=3',
  '/icon-192.png?v=3',
  '/icon-512.png?v=3',
  '/apple-touch-icon.png?v=3',
  '/firebase-applet-config.json'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        ASSETS_TO_PRECACHE.map((url) => cache.add(url).catch(() => {}))
      );
    })
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Never intercept non-GET or cross-origin API hosts (Firestore, googleapis, identitytoolkit, securetoken)
  if (e.request.method !== 'GET') return;
  if (url.origin !== location.origin && !url.hostname.includes('gstatic.com') && !url.hostname.includes('googleapis.com') && !url.hostname.includes('fonts.gstatic.com') && !url.hostname.includes('fonts.googleapis.com')) {
    return;
  }
  if (url.hostname.includes('firestore.googleapis.com') || url.hostname.includes('identitytoolkit.googleapis.com') || url.hostname.includes('securetoken.googleapis.com')) {
    return;
  }

  // Same-origin GET navigations: network-first, falling back to cached "/"
  if (url.origin === location.origin && e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/', clone));
          return res;
        })
        .catch(() => caches.match('/').then((cached) => cached || caches.match(e.request)))
    );
    return;
  }

  // Runtime cache for static assets, Google Fonts, and Firebase JS SDK hosts (stale-while-revalidate)
  if (url.hostname.includes('gstatic.com') || url.hostname.includes('googleapis.com') || url.hostname.includes('fonts.gstatic.com') || url.hostname.includes('fonts.googleapis.com') || url.origin === location.origin) {
    e.respondWith(
      caches.match(e.request).then((cachedResponse) => {
        const fetchPromise = fetch(e.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
          }
          return networkResponse;
        }).catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      })
    );
  }
});
