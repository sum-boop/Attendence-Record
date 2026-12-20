const CACHE_NAME = 'hajri-register-v7';
const ASSETS_TO_PRECACHE = [
  '/',
  '/css/styles.css',
  '/js/constants.js',
  '/js/i18n.js',
  '/js/app.js?v=7',
  '/manifest.json?v=3',
  '/favicon.ico?v=3',
  '/favicon-32.png?v=3',
  '/icon-192.png?v=3',
  '/icon-512.png?v=3',
  '/apple-touch-icon.png?v=3'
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

  // Never intercept non-GET or cross-origin API hosts (Firestore, identitytoolkit, securetoken)
  if (e.request.method !== 'GET') return;
  if (url.hostname.includes('firestore.googleapis.com') || url.hostname.includes('identitytoolkit.googleapis.com') || url.hostname.includes('securetoken.googleapis.com')) {
    return;
  }
  if (url.origin === location.origin && url.pathname === '/firebase-applet-config.json') {
    return;
  }

  const isSameOrigin = url.origin === location.origin;
  const isAllowedCrossOrigin =
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com' ||
    (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'));

  if (!isSameOrigin && !isAllowedCrossOrigin) {
    return;
  }

  // Same-origin GET navigations: network-first, falling back to cached "/"
  if (isSameOrigin && e.request.mode === 'navigate') {
    let cacheWrite = Promise.resolve();
    const navFetch = fetch(e.request).then((res) => {
      if (res.ok) {
        const clone = res.clone();
        cacheWrite = caches.open(CACHE_NAME).then((cache) => cache.put('/', clone)).catch(() => {});
      }
      return res;
    });
    e.waitUntil(navFetch.then(() => cacheWrite).catch(() => {}));
    e.respondWith(
      navFetch.catch(() => caches.match('/').then((cached) => cached || caches.match(e.request)))
    );
    return;
  }

  // Same-origin JS/CSS: network-first with cache fallback so updates apply immediately while staying offline-ready
  if (isSameOrigin && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css'))) {
    let cacheWrite = Promise.resolve();
    const assetFetch = fetch(e.request).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200) {
        const clone = networkResponse.clone();
        cacheWrite = caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone)).catch(() => {});
      }
      return networkResponse;
    });
    e.waitUntil(assetFetch.then(() => cacheWrite).catch(() => {}));
    e.respondWith(
      assetFetch.catch(() => caches.match(e.request).then((cached) => cached || Response.error()))
    );
    return;
  }

  // Runtime cache for static images/fonts and Firebase JS SDK hosts (stale-while-revalidate)
  if (isSameOrigin || isAllowedCrossOrigin) {
    const cachedPromise = caches.match(e.request);
    const networkAndCachePromise = fetch(e.request).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200) {
        const clone = networkResponse.clone();
        return caches.open(CACHE_NAME)
          .then((cache) => cache.put(e.request, clone))
          .catch(() => {})
          .then(() => networkResponse);
      }
      return networkResponse;
    });

    e.waitUntil(networkAndCachePromise.catch(() => {}));
    e.respondWith(
      cachedPromise.then((cachedResponse) => {
        return cachedResponse || networkAndCachePromise.catch(() => Response.error());
      })
    );
  }
});
