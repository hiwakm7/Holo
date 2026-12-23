// Holo service worker: gör appen installerbar och användbar offline.
// Höj CACHE_VERSION när appens filer ändras så att gamla cachar rensas.
const CACHE_VERSION = 'holo-v5';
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

  // Sidan själv: nätet först så att uppdateringar kommer fram, cachen om du är offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => putInCache('./index.html', res))
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Versionslåsta bibliotek från unpkg ändras aldrig: cachen först
  if (url.hostname === 'unpkg.com') {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((res) => putInCache(request, res))));
    return;
  }

  // Övrigt (egna filer, Tailwind, typsnitt): visa cachen direkt och uppdatera i bakgrunden
  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => putInCache(request, res))
        .catch(() => hit);
      return hit || network;
    })
  );
});
