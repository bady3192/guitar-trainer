// Service worker: застосунок працює без інтернету й ставиться на екран як PWA.
//
// ПІСЛЯ КОЖНОГО ОНОВЛЕННЯ САЙТУ збільшіть VERSION (наприклад, 1 → 2).
// Тоді телефон побачить нову версію і покаже кнопку «Оновити».
// Якщо додали новий файл — допишіть його в ASSETS.
const VERSION = 21;
const PREFIX = "gt-";
const CACHE = PREFIX + "v" + VERSION;

const ASSETS = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/analyzer.css",
  "css/base.css",
  "css/chords.css",
  "css/circle.css",
  "css/metronome.css",
  "css/progress.css",
  "css/rhythm.css",
  "css/settings.css",
  "css/theory.css",
  "css/trainer.css",
  "css/tuner.css",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon.svg",
  "icons/maskable-192.png",
  "icons/maskable-512.png",
  "js/core/analyze.js",
  "js/core/attack.js",
  "js/core/back.js",
  "js/core/chordsvg.js",
  "js/core/chroma.js",
  "js/core/denoise.js",
  "js/core/dom.js",
  "js/core/icons.js",
  "js/core/onset.js",
  "js/core/onset-worklet.js",
  "js/core/pitch.js",
  "js/core/pfpitch.js",
  "js/core/pwa.js",
  "js/core/settings.js",
  "js/core/state.js",
  "js/core/stats.js",
  "js/core/tabs.js",
  "js/core/wakelock.js",
  "js/data/chords.js",
  "js/data/harmony.js",
  "js/data/lessons.js",
  "js/data/rhythm.js",
  "js/data/trainer.js",
  "js/main.js",
  "js/modules/analyzer.js",
  "js/modules/chords.js",
  "js/modules/chordtrainer.js",
  "js/modules/circle.js",
  "js/modules/metronome.js",
  "js/modules/progress.js",
  "js/modules/rhythm.js",
  "js/modules/theory.js",
  "js/modules/trainer.js",
  "js/modules/tuner.js",
  "js/sync/firebase-sync.js",
  "js/vendor/pitchfinder.js",
];

self.addEventListener("install", e => {
  // cache:"reload" — беремо свіжі файли з сервера, а не з HTTP-кешу браузера
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, {cache: "reload"})))));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Сторінка просить застосувати нову версію (кнопка «Оновити»)
self.addEventListener("message", e => { if (e.data === "skipWaiting") self.skipWaiting(); });

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Чужі адреси (Firebase, вхід Google, Firestore) не чіпаємо — їх обробляє браузер як завжди
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") e.respondWith(page(req));
  else e.respondWith(asset(e, req));
});

// Сторінка: спершу мережа (щоб бачити свіже), без мережі — з кешу
async function page(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await timeout(fetch(req), 4000);
    if (res.ok) cache.put("index.html", res.clone());
    return res;
  } catch (_) {
    return (await cache.match("index.html")) || (await cache.match("./")) || Response.error();
  }
}

// Файли (JS, CSS, іконки): одразу з кешу, а в фоні підтягуємо свіжу копію з сервера
async function asset(e, req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, {ignoreSearch: true});
  const net = fetch(req).then(res => {
    if (res.ok && res.type === "basic") cache.put(req, res.clone());
    return res;
  });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}

function timeout(p, ms) {
  return new Promise((ok, fail) => { const t = setTimeout(() => fail(new Error("timeout")), ms); p.then(r => { clearTimeout(t); ok(r); }, err => { clearTimeout(t); fail(err); }); });
}
