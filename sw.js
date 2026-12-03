// Caches the app's files so it opens and works with no internet connection.
// Change CACHE_VERSION whenever you change an app file so phones get the update.
const CACHE_VERSION = 'stitch-keeper-v14';
// The scan reader (lib/tesseract, about 7 MB per device) isn't in APP_FILES: it's downloaded the first
// time a scan is read, then kept in its own cache, which app updates don't clear. Change this name
// only when the files in lib/tesseract change.
const OCR_CACHE = 'stitch-keeper-ocr-tesseract-7.0.0';
const APP_FILES = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'sizes.js',
  'ocr.js',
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
      Promise.all(keys.filter((key) => key !== CACHE_VERSION && key !== OCR_CACHE).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

// Fetches and caches a file. A file already on its way is fetched once (the scan reader's 3 MB
// English data is asked for twice on first use), and the worker is kept alive until it's stored
// (iOS may stop it otherwise, and the reader wouldn't work offline).
const inFlight = new Map();
function fromNetwork(request, cacheName, event) {
  const key = cacheName + ' ' + request.url;
  if (!inFlight.has(key)) {
    inFlight.set(key, fetch(request).then(async (response) => {
      if (response.ok) {
        try { await (await caches.open(cacheName)).put(request, response.clone()); } catch (err) { /* storage full: still answer */ }
      }
      return response;
    }).finally(() => inFlight.delete(key)));
  }
  const answer = inFlight.get(key).then((response) => response.clone());
  if (event) event.waitUntil(answer.catch(() => {}));
  return answer;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  const path = new URL(request.url).pathname;

  // The scan reader: cached the first time it's used, in a cache of its own.
  if (/\/lib\/tesseract\//.test(path)) {
    event.respondWith(caches.open(OCR_CACHE).then((cache) => cache.match(request)).then((hit) => hit || fromNetwork(request, OCR_CACHE, event)));
    return;
  }

  // pdf.js and icons only change with a new CACHE_VERSION: use the cached copy (fast, no 1 MB download).
  if (/\/(lib|icons)\//.test(path)) {
    event.respondWith(caches.match(request).then((hit) => hit || fromNetwork(request, CACHE_VERSION, event)));
    return;
  }

  // App files: try the network so updates show up, but don't wait more than 3 s on a weak signal.
  event.respondWith((async () => {
    const network = fromNetwork(request, CACHE_VERSION, event);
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
