/*
 * Notification-only service worker for the optional observation alert.
 *
 * It is registered only when the user enables system notifications. It does
 * not cache, fetch, store or push anything. Android Chrome requires a service
 * worker registration for notification display (the page constructor throws
 * there). Clicking a notification focuses the app or opens it.
 */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const scope = self.registration.scope;
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        if (client.url.startsWith(scope) && "focus" in client) {
          try {
            await client.focus();
            return;
          } catch {
            // Try the next window or open a new one.
          }
        }
      }
      await self.clients.openWindow(scope);
    })(),
  );
});
