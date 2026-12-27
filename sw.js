const CACHE = 'family-tree-shell-v6';
const SHELL = ['./', './index.html', './app.js', './gedcom.js', './ui-helpers.js', './kinship.js', './manifest.webmanifest', './icon.svg'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  // داده و ورود Supabase هرگز از کش خوانده نمی‌شود.
  if (url.hostname.endsWith('.supabase.co') || event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request).then(response => {
    if (url.origin === location.origin && response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy));
    }
    return response;
  }).catch(() => caches.match(event.request).then(cached => cached || caches.match('./index.html'))));
});
