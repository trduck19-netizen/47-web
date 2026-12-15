const CACHE_NAME = 'pine-mall-pwa-v13';
const isValidImageResponse = (res) => {
  if (!res || res.status !== 200) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.startsWith('image/');
};
const isValidStaticAssetResponse = (pathname, res) => {
  if (!res || res.status !== 200) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct || ct.includes('text/html')) return false;
  if (/\.(png|jpg|jpeg|svg|webp|ico)$/i.test(pathname)) {
    return ct.startsWith('image/');
  }
  if (/\.css$/i.test(pathname)) {
    return ct.includes('text/css');
  }
  if (/\.js$/i.test(pathname)) {
    return ct.includes('javascript') || ct.includes('ecmascript');
  }
  return true;
};
const STATIC_ASSETS = [
  '/logo.webp',
  '/favicon.ico'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Bypass non-GET requests, all cross-origin requests, dynamic API calls, and external font providers
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/.well-known/') ||
    url.pathname === '/llms.txt' ||
    url.pathname.endsWith('/llms.txt') ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  ) {
    return;
  }

  // Network first for HTML page navigations with cache fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => {
        return caches.match(event.request).then((res) => res || caches.match('/'));
      })
    );
    return;
  }

  // Legacy /game_icons/ Cache-First handler removed in Chặng 1 Đợt 1.1.

  // Stale-while-revalidate for static assets (images, icons, fonts, css, js) — verify content-type is never SPA text/html
  if (url.pathname.match(/\.(png|jpg|jpeg|svg|webp|ico|woff2?|css|js)$/i) && !url.pathname.endsWith('/trust-badge.svg')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cachedResponse) => {
          const validCached = isValidStaticAssetResponse(url.pathname, cachedResponse) ? cachedResponse : null;
          if (cachedResponse && !validCached) {
            cache.delete(event.request).catch(() => {});
          }

          const fetchPromise = fetch(event.request)
            .then((networkResponse) => {
              if (isValidStaticAssetResponse(url.pathname, networkResponse)) {
                cache.put(event.request, networkResponse.clone()).catch(() => {});
              }
              return networkResponse;
            })
            .catch(() => null);

          return validCached || fetchPromise;
        })
      )
    );
    return;
  }

  event.respondWith(fetch(event.request));
});

// Đợt 7.4: Web Push PWA (RFC 8291) listener with offline fallback & safe notificationclick
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let title = 'Pine Universal Mall';
      let body = 'You have a new update.';
      let url = '/';
      try {
        if (event.data) {
          const parsed = event.data.json();
          if (parsed && typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title.trim().slice(0, 80);
          if (parsed && typeof parsed.body === 'string' && parsed.body.trim()) body = parsed.body.trim().slice(0, 160);
          if (parsed && typeof parsed.url === 'string' && parsed.url.startsWith('/')) url = parsed.url.slice(0, 120);
        }
      } catch {
        try {
          const txt = event.data ? event.data.text() : '';
          if (txt) body = txt.slice(0, 160);
        } catch {}
      }
      await self.registration.showNotification(title, {
        body,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        data: { url },
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url;
  const targetUrl = typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
