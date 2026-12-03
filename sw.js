// Caches the app's files so it opens and works with no internet connection.
// Change CACHE_VERSION whenever you change an app file so phones get the update.
const CACHE_VERSION = 'stitch-keeper-v12';
const APP_FILES = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'sizes.js',
  'transfer.js',
  'pattern.js',
  'manifest.webmanifest',
  'lib/pdfjs/pdf.min.js',
  'lib/pdfjs/pdf.worker.min.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never stores stale files.
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

function fromNetwork(request) {
  return fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
    }
    return response;
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const path = new URL(request.url).pathname;

  // pdf.js and icons only change with a new CACHE_VERSION: use the cached copy (fast, no 1 MB download).
  if (/\/(lib|icons)\//.test(path)) {
    event.respondWith(caches.match(request).then((hit) => hit || fromNetwork(request)));
    return;
  }

  // App files: try the network so updates show up, but don't wait more than 3 s on a weak signal.
  event.respondWith((async () => {
    const network = fromNetwork(request);
    network.catch(() => {}); // handled below
    const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));
    try {
      const response = await Promise.race([network, timeout]);
      if (response) return response;
    } catch (err) { /* offline */ }
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try { return await network; } catch (err) { /* offline and not cached */ }
    return (await caches.match('index.html')) || Response.error();
  })());
});
