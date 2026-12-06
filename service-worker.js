const CACHE_NAME = "gbd-shell-v4";
const APP_SHELL = ["/", "/index.html", "/manifest.json", "/favicon.svg", "/gbd-app-icon.svg"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The private admin app has its own worker and cache scope. Never fall back to public index.html for /admin/.
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return;
  // The private administrator app has its own service worker and cache scope.
  // Never let the public worker substitute the public homepage for an /admin/ route.
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() =>
        caches.match(request).then(cached => cached || caches.match("/index.html"))
      )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});


self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Global Business Directory", body: "You have a new notification." };
  }

  const isCall = payload.type === "incoming-call";
  const title = payload.title || (isCall ? "Incoming call" : "Global Business Directory");
  const options = {
    body: payload.body || (isCall ? "Someone is calling you." : "You have a new notification."),
    icon: "/gbd-app-icon.svg",
    badge: "/favicon.svg",
    tag: isCall ? "gbd-call-" + (payload.callId || Date.now()) : "gbd-notification",
    renotify: isCall,
    requireInteraction: isCall,
    data: {
      url: payload.url || "/messages.html",
      callId: payload.callId || "",
      type: payload.type || ""
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/messages.html", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clientList => {
    for (const client of clientList) {
      if (new URL(client.url).origin === self.location.origin) {
        if (typeof client.navigate === "function") client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
