const CACHE_NAME = "campus-cms-v4";
const APP_SHELL = ["/", "/index.html", "/favicon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/complaints") ||
    url.pathname.startsWith("/uploads") ||
    url.pathname.startsWith("/.well-known/")
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && url.origin === self.location.origin) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || caches.match("/index.html"))
      )
  );
});

// Background Sync API hook — wakes open clients to flush Dexie IndexedDB offline queue
self.addEventListener("sync", (event) => {
  if (event.tag === "cms-offline-sync") {
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: "CMS_TRIGGER_SYNC", tag: event.tag });
        }
      })
    );
  }
});

// Push notification handler supporting deep links into /ticket/<id>
self.addEventListener("push", (event) => {
  const payload = (() => {
    try {
      return event.data ? event.data.json() : {};
    } catch {
      return { title: "Campus CMS Update", body: event.data?.text() || "" };
    }
  })();
  const title = payload.title || "Campus CMS Alert";
  const url = payload.url || (payload.ticketId ? `/ticket/${payload.ticketId}` : "/");
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "Tap to open Campus CMS",
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      data: { url, ticketId: payload.ticketId || "" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        const client = clients[0];
        if (typeof client.navigate === "function") {
          return client.navigate(targetUrl).then(() => client.focus());
        }
        return client.focus();
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
