const CACHE_NAME = 'geesha-bite-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache
          .addAll(['/manifest.webmanifest', '/pwa-192x192.png', '/apple-touch-icon.png'])
          .catch(() => undefined)
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// Network-first pass-through; never intercept API calls
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/') || Response.error())
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    if (event.data) {
      payload = event.data.json();
    }
  } catch {
    const text = event.data ? event.data.text() : '';
    payload = { body: text };
  }

  const orderNumber = payload.orderNumber || 0;
  const orderTag = orderNumber ? `geesha-order-${orderNumber}` : 'geesha-order-ready';
  const title =
    payload.title ||
    (orderNumber
      ? `طلبك جاهز للاستلام! #${orderNumber} — قيشا بايتز`
      : 'طلبك جاهز للاستلام! — قيشا بايتز');
  const body =
    payload.body || 'تفضّل إلى شباك الاستلام الآن، طلبك جاهز وطازج.';
  const rawUrl = payload.url || '/';
  const targetUrl = rawUrl === '/' ? '/?track=1' : rawUrl;

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: orderTag,
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 140, 300, 140, 500],
    dir: 'rtl',
    lang: 'ar',
    data: {
      url: targetUrl,
      orderId: payload.orderId || '',
      orderNumber,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/?track=1';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'GEESHA_OPEN_ORDER',
            orderId: data.orderId,
            orderNumber: data.orderNumber,
          });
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
