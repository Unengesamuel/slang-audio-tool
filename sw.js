// Offline support: cache the app so it opens without internet once installed.
const CACHE = 'slang-audio-tool-v29';
const FILES = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/zip.js', 'js/csv.js', 'js/denoise.js', 'js/audio.js', 'js/airtable.js', 'js/store.js', 'js/quality.js', 'js/projectfile.js', 'js/textfile.js', 'js/backup.js', 'js/app.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
// Network first (so updates show up), fall back to the cache when offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
