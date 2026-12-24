// Offline page and push alerts. Prices are never cached here: an old price is worse than none.
const CACHE = "pg-v1";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request("/offline.html", { cache: "reload" }))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => { if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html"))); });
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "PriceGhost", { body: d.body || "A price you're watching changed.", icon: "/icon", badge: "/icon", data: { href: d.href || "/notifications" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.href || "/notifications", self.location.origin);
  const to = url.origin === self.location.origin ? url.href : self.location.origin + "/notifications";
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((w) => (w[0] ? w[0].focus().then((c) => c.navigate(to)) : self.clients.openWindow(to))));
});
