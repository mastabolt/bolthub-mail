/* Notifications only: no fetch interception, cache, offline data or auth tokens. */
self.addEventListener("push", (event) => {
  event.waitUntil(self.registration.showNotification("BoltMail", {
    body: "You have new email.",
    icon: "/brand/boltmail-v1/icon-192.png",
    badge: "/brand/boltmail-v1/badge-96.png",
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL("/w/bolthub/inbox", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find((w) => w.url.startsWith(self.location.origin + "/w/bolthub/"));
    if (client) { await client.focus(); return; }
    await self.clients.openWindow(url);
  })());
});
