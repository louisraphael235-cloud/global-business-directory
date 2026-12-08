const CACHE_NAME = "gbd-admin-shell-v4";
const ADMIN_SHELL = [
  "/admin/admin-manifest.webmanifest",
  "/admin/admin-icon.svg",
  "/admin/admin-guard.js"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ADMIN_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    Promise.all([
      caches.keys().then(keys =>
        Promise.all(keys.filter(key => key.startsWith("gbd-admin-") && key !== CACHE_NAME).map(key => caches.delete(key)))
      ),
      self.clients.claim()
    ])
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/admin/")) return;

  // Admin pages and navigation responses are always fetched fresh and never stored.
  if (request.mode === "navigate" || url.pathname.toLowerCase().endsWith(".html")) {
    event.respondWith(
      fetch(request).catch(() => new Response(
        "You are offline. Reconnect to the internet to open the private GBD Admin app.",
        { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }
      ))
    );
    return;
  }

  // Keep only static shell assets available offline; scripts/styles use network-first.
  if ([".js", ".css", ".webmanifest"].some(extension => url.pathname.toLowerCase().endsWith(extension))) {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
});
