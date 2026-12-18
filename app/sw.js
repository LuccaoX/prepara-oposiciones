// build.py replaces VERSION and PRECACHE; any change to the app shell or content
// produces a new version, which installs in the background and waits for the user.
const VERSION = "__VERSION__";
const PRECACHE = /*__PRECACHE__*/[];
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = "data-v1";
// Unit and question files are kept by the app in IndexedDB, so they are not cached here.
const RETIRED_CACHES = ["content-v1"];

// "reload" skips the HTTP cache: a copy it still holds as fresh would put the previous
// version's files into this version's cache.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(
    PRECACHE.map((url) => new Request(url, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if ((key.startsWith("shell-") && key !== SHELL_CACHE) || RETIRED_CACHES.includes(key)) {
        await caches.delete(key);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

async function networkFirst(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  return cached || fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope);
  const path = url.pathname.slice(scope.pathname.length);
  if (request.mode === "navigate") {
    event.respondWith(caches.match("index.html").then((cached) => cached || fetch(request)));
  } else if (path.startsWith("data/unidades/") || path.startsWith("data/preguntas/")) {
    return;
  } else if (path.startsWith("data/") || path === "version.json") {
    event.respondWith(networkFirst(request));
  } else {
    event.respondWith(cacheFirst(request));
  }
});
