const SW_VERSION = '__BUILD_VERSION__';
const CACHE_NAME = `myefb-shell-${SW_VERSION}`;
const SHELL_ASSETS = [
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/efb-icon.svg',
];

self.addEventListener('install', (event) => {
  // Immediately activate new builds so deployed browsers/PWAs never stay stuck on stale cached shells
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => undefined)
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // NEVER cache Supabase Auth / REST / Realtime, SimBrief API, sw.js, or non-same-origin requests
  if (
    url.hostname.endsWith('.supabase.co') ||
    url.hostname.endsWith('simbrief.com') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/rest/') ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Navigation HTML requests: Always bypass HTTP cache (no-cache) so new Vercel bundles load immediately
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-cache' }))
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Static hashed assets & icons: Cache-First (immutable content-hashed filenames)
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached);
    })
  );
});
