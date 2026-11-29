const CACHE_PREFIX = 'shamba-ledger-cache-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const CORE_FILES = [
  '/manifest.webmanifest', '/pwa-icon.svg', '/pwa-icon-192.png', '/pwa-icon-512.png',
  '/icons/ai-assistant.svg', '/icons/analytics.svg', '/icons/calf.svg', '/icons/chick.svg',
  '/icons/chicken.svg', '/icons/cow.svg', '/icons/customers.svg', '/icons/eggs.svg',
  '/icons/feed.svg', '/icons/milk.svg', '/icons/money-in.svg', '/icons/money-out.svg',
  '/icons/mortality.svg', '/icons/profit-loss.svg', '/icons/survivors.svg', '/icons/users.svg',
  '/icons/vaccine.svg', '/icons/wallet.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const shell = await fetch('/');
    if (shell.ok) {
      await cache.put('/', shell.clone());
      await cache.put('/index.html', shell.clone());
      const html = await shell.text();
      const assetPaths = Array.from(html.matchAll(/(?:src|href)=["']([^"']+)["']/g), (match) => match[1])
        .filter((path) => /\.(?:m?js|css)(?:\?|$)/.test(path));
      await Promise.all(assetPaths.map(async (path) => {
        const asset = new URL(path, self.location.origin);
        if (asset.origin === self.location.origin) {
          try { await cache.add(asset.href); } catch { /* Optional development asset; runtime caching will retry. */ }
        }
      }));
    }
    await Promise.all(CORE_FILES.map(async (path) => {
      try { await cache.add(path); } catch { /* Keep install usable if a nonessential icon is missing. */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') {
        try {
          await cache.put(request, response.clone());
          if (request.mode === 'navigate') {
            await cache.put('/', response.clone());
            await cache.put('/index.html', response.clone());
          }
        } catch { /* A full cache or an unsupported response must not block the page. */ }
      }
      return response;
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') return (await cache.match('/')) ?? (await cache.match('/index.html')) ?? Response.error();
      return Response.error();
    }
  })());
});
