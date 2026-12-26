// Only for reminders: shows a message and opens the right page. It keeps no copies of pages or data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { /* not ours */ }
  event.waitUntil(self.registration.showNotification(m.title || "FC Manager", {
    body: m.body || "", tag: m.tag, renotify: Boolean(m.tag), icon: "/icon-192.png", badge: "/icon-192.png", data: { url: m.url || "/me" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/me", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const same = open.find((c) => new URL(c.url).pathname === url.pathname);
    if (same) { await same.focus(); same.postMessage("refresh"); return; }
    await self.clients.openWindow(url.href);
  })());
});
