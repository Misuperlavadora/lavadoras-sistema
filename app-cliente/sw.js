const CACHE_NAME = "msl-cliente-v3";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./confirmado.html",
  "./manifest.json",
  "./config.js",
  "./styles/tokens.css",
  "./styles/cliente.css",
  "./ui/main.js",
  "./ui/renderOrders.js",
  "./logic/orderRules.js",
  "./logic/sessionStore.js",
  "./data/authApi.js",
  "./data/geoService.js",
  "./data/ordersApi.js",
  "./data/supabaseClient.js",
  "./assets/icono192.jpg",
  "./assets/icono512.jpg",
  "./assets/logo-mi-super-lavadora.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const asset of CORE_ASSETS) {
        try {
          await cache.add(asset);
        } catch (_) {
          // Evita que un archivo faltante o distinto cancele toda la instalación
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

  // Nunca cachear Auth, API ni Realtime de Supabase
  if (!isSameOrigin || url.hostname.includes("supabase.co")) {
    return;
  }

  // Navegación HTML: red primero, respaldo en caché local
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("./index.html").then(
          (cached) =>
            cached ||
            new Response(
              "Sin conexión a internet. Reconecta para iniciar sesión o gestionar encargos.",
              { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
            ),
        ),
      ),
    );
    return;
  }

  // Estáticos propios: caché primero con actualización en segundo plano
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
