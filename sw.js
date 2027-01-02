// Mode hors ligne : réseau d'abord (pour toujours avoir la dernière version),
// copie locale si le réseau manque ou tarde.
const CACHE = 'echo-gemmes-23';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/session.js', 'js/group.js', 'js/local.js',
  'js/engine/pieces.js', 'js/engine/board.js', 'js/engine/wave.js', 'js/engine/colors.js', 'js/engine/game.js',
  'js/ai/solver.js', 'js/ai/worker.js',
  'js/net/protocol.js', 'js/net/room.js', 'js/net/relay.js', 'js/net/group-room.js',
  'js/ui/app.js', 'js/ui/board-view.js', 'js/ui/placement.js', 'js/ui/play.js', 'js/ui/rays.js', 'js/ui/faces.js', 'js/ui/group.js', 'js/ui/local.js', 'js/ui/rules.js', 'js/ui/dialog.js', 'js/ui/alerts.js',
  'vendor/peerjs.min.js', 'vendor/qrcode.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('echo-gemmes-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request, { ignoreSearch: true });
    const network = fetch(request).then((r) => {
      if (r.ok) cache.put(request, r.clone());
      return r;
    });
    if (!saved) return network;
    network.catch(() => {});
    const late = new Promise((r) => setTimeout(r, 2500, saved));
    return Promise.race([network, late]).catch(() => saved);
  })());
});
