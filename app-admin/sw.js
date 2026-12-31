const CACHE_NAME = "msl-admin-v2";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./config.js",
  "./styles/admin.css",
  "./ui/main.js",
  "./ui/renderDashboard.js",
  "./logic/zoneGrouping.js",
  "./data/adminOrdersApi.js",
  "./data/promoApi.js",
  "./data/pushApi.js",
  "./data/supabaseClient.js",
  "./assets/icono192.png",
  "./assets/icono512.png",
  "./assets/logo-mi-super-lavadora.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of CORE_ASSETS) {
        try {
          await cache.add(asset);
        } catch (_) {
          // Evita que un archivo faltante cancele toda la instalación
        }
      }
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;

  if (!isSameOrigin || url.hostname.includes("supabase.co")) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("./index.html").then(
          (cached) =>
            cached ||
            new Response(
              "Sin conexión a internet. Reconecta para gestionar pedidos o promociones.",
              { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
            ),
        ),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    }),
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "Nuevo pedido — Mi super Lavadora",
    body: "Entró un nuevo encargo desde app-cliente.",
    url: "./index.html",
    tag: "msl-order",
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch (_) {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "./assets/icono192.png",
      badge: "./assets/icono192.png",
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "./index.html", self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          return client.focus();
        }
      }
      return clients.openWindow(targetUrl);
    }),
  );
});
