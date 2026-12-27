const CACHE_VERSION = "pf-pwa-v2-20261227";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/pwa-icon.svg",
  "/pwa-icon-maskable.svg",
  "/icon.png?v=20261225-pwa",
  "/logo-nunito.svg",
];

const SENSITIVE_PATHS = [
  "/auth",
  "/login",
  "/register",
  "/subscription",
  "/profile",
  "/admin",
  "/api",
];

function isSensitiveUrl(url) {
  const path = url.pathname.toLowerCase();
  if (SENSITIVE_PATHS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return true;
  return ["access_token", "refresh_token", "code", "token", "payment_id", "preference_id"].some((key) =>
    url.searchParams.has(key),
  );
}

function isCacheableStatic(url) {
  if (url.pathname.startsWith("/assets/")) return true;
  return [
    "/manifest.webmanifest",
    "/pwa-icon.svg",
    "/pwa-icon-maskable.svg",
    "/icon.png",
    "/logo-nunito.svg",
    "/favicon.ico",
    "/favicon.svg",
  ].includes(url.pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("pf-pwa-") && ![STATIC_CACHE, SHELL_CACHE].includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);
  // Supabase, Pix, Stripe, Mercado Pago e qualquer outra origem nunca entram no cache.
  if (url.origin !== self.location.origin || isSensitiveUrl(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Guarda só a casca pública da tela inicial, sem dados de conta.
          if (response.ok && (url.pathname === "/" || url.pathname === "/index.html")) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => {
          const shell = await caches.match("/");
          return shell || caches.match(OFFLINE_URL);
        }),
    );
    return;
  }

  if (!isCacheableStatic(url)) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
