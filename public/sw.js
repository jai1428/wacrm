/* App service worker: push notifications and an offline page.
 * App pages and data are never cached, so nobody sees stale or
 * someone else's data; only the offline page and icons are. */
'use strict';

var CACHE = 'metawox-shell-v2';
var SHELL = ['/offline.html', '/metawox-icon-192.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Page loads only: if the network is down, show the offline page.
self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate') return;
  event.respondWith(
    fetch(req).catch(function () {
      return caches.match('/offline.html');
    })
  );
});

function safePath(url) {
  if (typeof url !== 'string' || url.charAt(0) !== '/' || url.charAt(1) === '/') return '/notifications';
  return url;
}

self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var title = typeof data.title === 'string' && data.title ? data.title : 'New notification';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      renotify: !!data.tag,
      icon: '/metawox-icon-192.png',
      badge: '/metawox-icon-192.png',
      data: { url: safePath(data.url) },
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          return c.focus().then(function (fc) { return fc && 'navigate' in fc ? fc.navigate(target) : null; });
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
