const CACHE_NAME = "gbd-shell-v8";
const APP_SHELL = ["/manifest.json", "/favicon.svg", "/gbd-app-icon.svg", "/offline.html"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    Promise.all([
      caches.keys().then(keys =>
        Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))
      ),
      self.clients.claim()
    ])
  );
});

// Display incoming Web Push notifications even when the website is closed.
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      if (event.data) payload = event.data.json();
    } catch {
      try {
        payload = { body: event.data ? event.data.text() : "" };
      } catch {
        payload = {};
      }
    }

    const title = String(payload.title || "Global Business Directory").slice(0, 100);
    const body = String(payload.body || "You have a new notification.").slice(0, 240);
    const requestedUrl = typeof payload.url === "string" ? payload.url : "/messages.html";
    let targetUrl = "/messages.html";

    try {
      const parsed = new URL(requestedUrl, self.location.origin);
      if (parsed.origin === self.location.origin) {
        targetUrl = parsed.pathname + parsed.search + parsed.hash;
      }
    } catch {
      targetUrl = "/messages.html";
    }

    const callType = payload.callType === "video" ? "video" :
      (payload.callType === "audio" ? "voice" : "");
    const options = {
      body,
      icon: "/gbd-app-icon.svg",
      badge: "/gbd-app-icon.svg",
      tag: String(payload.callId ? "gbd-call-" + payload.callId :
        (payload.type === "incoming-message" ? "gbd-message-" + (payload.conversationId || "new") : "gbd-notification")),
      renotify: true,
      requireInteraction: payload.type === "incoming-call",
      data: {
        url: targetUrl,
        callId: String(payload.callId || ""),
        callType,
        notificationType: String(payload.type || "general")
      }
    };

    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data && event.notification.data.url
    ? event.notification.data.url
    : "/messages.html";

  event.waitUntil((async () => {
    let safeUrl = "/messages.html";
    try {
      const parsed = new URL(target, self.location.origin);
      if (parsed.origin === self.location.origin) {
        safeUrl = parsed.pathname + parsed.search + parsed.hash;
      }
    } catch {}

    const absoluteUrl = new URL(safeUrl, self.location.origin).href;
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    // Reuse an already-open GBD tab even when it is on another same-origin
    // page or has a different conversation query string.
    for (const client of windows) {
      if (!client.url || new URL(client.url).origin !== self.location.origin) continue;
      if ("navigate" in client) {
        try {
          await client.navigate(absoluteUrl);
        } catch (error) {
          // A tab may close between matchAll() and navigation; try the next one.
          continue;
        }
      }
      if ("focus" in client) return client.focus();
    }

    if (self.clients.openWindow) return self.clients.openWindow(absoluteUrl);
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return;

  // Never cache private HTML pages: they must always re-check Firebase sign-in.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlinePage = await caches.match("/offline.html");
        return offlinePage || new Response(
          "You are offline. Reconnect to the internet and sign in to Global Business Directory.",
          { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }
        );
      })
    );
    return;
  }

  const isCodeAsset = request.destination === "script" ||
    request.destination === "style" ||
    /\.(?:m?js|css)$/i.test(url.pathname);

  if (isCodeAsset) {
    // Prefer the newest deployed application code; use a cached copy only offline.
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(async () => {
        const cached = await caches.match(request);
        return cached || new Response("This application file is unavailable offline.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
