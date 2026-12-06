/* Noah Music service worker：殼層先快取，頁面走網路優先（有新版就拿新版，離線用快取），字型與 ffmpeg 這類外部檔案用到才存。 */
const V = 'noah-9802e4cdc3';
const RT = 'noah-runtime';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/wave.svg', './icons/wave-192.png', './icons/wave-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== V && k !== RT).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);

  if (r.mode === 'navigate') {
    e.respondWith(fetch(r)
      .then(res => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put('./index.html', c)); } return res; })
      .catch(() => caches.match('./index.html')));
    return;
  }

  if (u.origin === location.origin && /manifest\.webmanifest$|\/icons\//.test(u.pathname)) {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(V).then(x => x.put(r, c)); } return res; }).catch(() => caches.match(r, { ignoreSearch: true })));
    return;
  }

  if (u.origin === location.origin) {
    e.respondWith(caches.match(r).then(m => m || fetch(r)));
    return;
  }

  if (/(^|\.)fonts\.(googleapis|gstatic)\.com$|(^|\.)cdn\.jsdelivr\.net$/.test(u.hostname)) {
    e.respondWith(caches.open(RT).then(c => c.match(r).then(m => m || fetch(r).then(res => {
      if (res.ok || res.type === 'opaque') c.put(r, res.clone());
      return res;
    }))));
  }
});
