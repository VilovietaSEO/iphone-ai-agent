const cacheName = "agent-offline-v1";
const offline = "/offline.html";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.add(offline)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith("agent-offline-") && key !== cacheName).map(key => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== "navigate" || url.origin !== self.location.origin || url.pathname !== "/") return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(offline)) ?? Response.error()));
});

self.addEventListener("push", event => {
  let notice;
  try { notice = event.data?.json(); } catch { return; }
  if (notice?.type !== "reminder" || !/^reminder-\d+$/.test(notice.tag)) return;
  event.waitUntil(self.registration.showNotification("AI Agent reminder", {
    body: "A reminder is ready.", icon: "/icon-192.png", tag: notice.tag,
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const root = new URL("/", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find(client => client.url === root);
    if (open) await open.focus();
    else await self.clients.openWindow(root);
  })());
});
