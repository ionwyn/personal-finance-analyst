// Raise this whenever the offline page must change on devices that already have it. It
// reads what src/lib/pwa/offline-snapshots.ts stores, so the two have to match.
const CACHE_NAME = "wyn-pwa-v3";
const OFFLINE_URL = "/offline";
const ICONS = [
  "/icons/wyn-icon-192.png",
  "/icons/wyn-icon-512.png",
  "/icons/wyn-maskable-192.png",
  "/icons/wyn-maskable-512.png",
  "/icons/wyn-apple-touch-icon.png",
  "/icons/wyn-notification-badge.png",
];

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isNeverCached(url) {
  return (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/signin") ||
    (url.pathname.startsWith("/_next/") && !url.pathname.startsWith("/_next/static/"))
  );
}

/** The offline page with its scripts and styles: without those, it can't open anything. */
async function cacheOfflinePage(cache) {
  const page = await fetch(new Request(OFFLINE_URL, { cache: "reload" }));
  if (!page.ok) throw new Error(`The offline page answered ${page.status}`);
  const html = await page.clone().text();
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s<>]+/g));
  await cache.addAll([...files]);
  await cache.put(OFFLINE_URL, page);
}

function isPwaAsset(url) {
  return (
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/manifest.json" ||
    url.pathname === "/favicon.ico"
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(ICONS.map((icon) => cache.add(icon)));
      await cacheOfflinePage(cache);
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("wyn-pwa-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!isSameOrigin(url) || isNeverCached(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match(OFFLINE_URL);
        return cached ?? Response.error();
      })
    );
    return;
  }

  // Only the offline page's own files are kept, for when there's no connection.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(request)) ?? Response.error())
    );
    return;
  }

  if (isPwaAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
  }
});
