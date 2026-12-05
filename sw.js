/* Venus PWA service worker — cache the app shell, never cache the Apps Script API. */
var CACHE = 'venus-pwa-v11';
var SHELL = ['./', './index.html', './styles.css', './config.js', './api.js', './db.js', './sync.js', './camera.js', './app.js',
  './manifest.webmanifest', './icons/icon-192.svg', './icons/icon-512.svg', './icons/apple-touch-icon.svg'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = e.request.url;
  if (e.request.method !== 'GET') return;
  if (/script\.google\.com|googleusercontent\.com/.test(url)) return; // network only
  e.respondWith(caches.match(e.request).then(function (hit) {
    return hit || fetch(e.request).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    }).catch(function () { return hit || caches.match('./index.html'); });
  }));
});
self.addEventListener('sync', function (e) {
  if (e.tag === 'venus-sync') e.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then(function (cs) {
    cs.forEach(function (c) { c.postMessage({ type: 'venus-sync' }); });
  }));
});
