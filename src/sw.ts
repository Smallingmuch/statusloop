/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute, createHandlerBoundToURL } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { resolveTargetUrl } from "./lib/notificationTarget";

declare const self: ServiceWorkerGlobalScope;

// Precache the app shell (manifest injected by vite-plugin-pwa at build time).
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA fallback: serve index.html for navigations, except API-ish paths.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/rest\//, /^\/functions\//],
  }),
);

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Tapping a notification focuses an open StatusLoop window (navigating it to the target) or opens a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = resolveTargetUrl(event.notification.data?.url, self.location.origin);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        try {
          await client.focus();
          const navigated = await (client as WindowClient).navigate(target);
          if (navigated) return;
        } catch {
          /* fall through to openWindow */
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
