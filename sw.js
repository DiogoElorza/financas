// Cache só para abrir sem internet. Com internet, sempre busca a versão nova (rede primeiro).
// Ao mudar os arquivos, suba V e APP_VERSION (app.js).
const V = 'fin-v3';
const FILES = ['./', 'index.html', 'style.css', 'parsers.js', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))   // ignora o cache HTTP do GitHub
  .then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // API do Pluggy e CDNs: direto
  e.respondWith(fetch(e.request, { cache: 'no-cache' })
    .then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(ca => ca.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
