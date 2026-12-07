// Service worker: permite abrir la app sin conexión (los datos de OneDrive se leen de la caché).
const CACHE = 'mcf-v1';
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/styles.css',
  'js/app.js', 'js/store.js', 'js/logic.js', 'js/docgen.js',
  'vendor/jszip.min.js', 'vendor/jspdf.umd.min.js', 'vendor/msal-browser.min.js',
  'assets/plantilla.docx',
  'assets/fonts/Carlito-Regular.ttf', 'assets/fonts/Carlito-Bold.ttf', 'assets/fonts/Carlito-Italic.ttf', 'assets/fonts/Carlito-BoldItalic.ttf',
  'assets/fonts/LiberationSans-Regular.ttf', 'assets/fonts/LiberationSans-Bold.ttf', 'assets/fonts/LiberationSans-Italic.ttf', 'assets/fonts/LiberationSans-BoldItalic.ttf',
  'icons/icon-192.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Red primero (para recibir actualizaciones), caché si no hay conexión.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
