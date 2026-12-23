// Holo service worker: gör appen installerbar och användbar offline.
// Appens egna filer hämtas alltid färskt när du är online (se fetch nedan).
// Höj CACHE_VERSION bara om listan APP_SHELL ändras.
const CACHE_VERSION = 'holo-v6';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './images/categories/alla.svg',
  './images/categories/el.svg',
  './images/categories/mobil.svg',
  './images/categories/bredband.svg',
  './images/categories/forsakring.svg',
  './images/menu/hem.svg',
  './images/menu/ekonomi.svg',
  './images/menu/lar-dig.svg',
  './images/menu/feedback.svg',
  './images/menu/meny.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const putInCache = async (request, response) => {
  if (response && (response.ok || response.type === 'opaque')) {
    const cache = await caches.open(CACHE_VERSION);
    await cache.put(request, response.clone());
  }
  return response;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // t.ex. feedback till Supabase går alltid direkt

  const url = new URL(request.url);

  // Appens egna filer (sidan, bilder, ikoner, manifest): alltid senaste versionen när du är
  // online (förbi webbläsarens HTTP-cache), och sparad kopia när du är offline.
  // Därför slår varje ny publicering igenom direkt för alla, utan att CACHE_VERSION behöver ändras.
  if (url.origin === self.location.origin) {
    const cacheKey = request.mode === 'navigate' ? './index.html' : request;
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((res) => putInCache(cacheKey, res))
        .catch(() => caches.match(cacheKey, { ignoreSearch: true }))
    );
    return;
  }

  // Versionslåsta bibliotek från unpkg ändras aldrig: cachen först
  if (url.hostname === 'unpkg.com') {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((res) => putInCache(request, res))));
    return;
  }

  // Övrigt (Tailwind, typsnitt): visa cachen direkt och uppdatera i bakgrunden
  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => putInCache(request, res))
        .catch(() => hit);
      return hit || network;
    })
  );
});
