// Siłka (dawniej GREG Gym) — service worker: trzyma pliki aplikacji w pamięci telefonu, żeby działała offline.
// Po każdej zmianie plików aplikacji podbij VERSION (tu i w app.js) — inaczej iPhone nie pobierze nowej wersji.
'use strict';
const VERSION = '2.4.0';
// BUILD: ukryty numer wgrania. Greg nie chce dopisków do wersji (2026-12-11) — gdy poprawka idzie pod tym samym
// numerem, podbij BUILD (tu i w app.js). Inaczej sw.js się nie zmienia i iPhone zostaje na starych plikach.
const BUILD = 13;
const CACHE = 'greg-gym-' + VERSION + '-' + BUILD;
const FILES = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './exercises.js',
  './body.js',
  './body3d.js',
  './body.bin',
  './voice.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  // v1.15.1: pliki prosto z serwera (cache: 'reload') — GitHub Pages pozwala trzymać pliki 10 min, a wtedy nowa wersja
  // mogłaby zapisać się ze starym app.js i iPhone zostałby na starej wersji do kolejnej aktualizacji.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('greg-gym-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Najpierw pamięć telefonu (działa bez zasięgu), sieć tylko dla brakujących plików.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});
