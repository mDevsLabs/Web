/**
 * Service Worker unique de l'application hôte mAI (scope "/").
 *
 * Architecture & non-conflit de scope :
 * - Un seul SW est enregistré à la racine (`/`) pour l'ensemble de mAI Web,
 *   Vibe (`/vibe`) et Quizzly (`/quizzly`). Aucun SW concurrent n'est
 *   enregistré sur `/vibe` ou `/quizzly`.
 * - Stratégie ULTRA-CONSERVATRICE :
 *   1. Aucune requête `/api/*`, SSE (`text/event-stream`), `/api/chat`, ni
 *      méthode autre que GET n'est jamais mise en cache (network-only strict).
 *   2. Aucune page HTML authentifiée n'est mise en cache (évite toute fuite
 *      de données privées ou rejeu d'un nonce CSP périmé).
 *   3. Seuls les assets statiques immuables (`/_next/static/` servis avec
 *      `Cache-Control: immutable`, `/icons/`, `/models/`) et la page publique
 *      `/offline` sont mis en cache. En développement (`no-cache, must-revalidate`),
 *      les chunks `/_next/static/` ne sont jamais mis en cache afin d'éviter
 *      toute désynchronisation des fabriques de modules Turbopack.
 *   4. Sur échec réseau d'une navigation, la page `/offline` est renvoyée.
 */

const STATIC_CACHE = "mai-static-v2";
const OFFLINE_URL = "/offline";
const PRECACHE_URLS = [OFFLINE_URL, "/icons/icon-192.png"];

function isImmutableStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/models/")
  );
}

function isCacheableStaticResponse(pathname, response) {
  if (!response?.ok || response.type !== "basic") {
    return false;
  }
  const cacheControl = (
    response.headers.get("cache-control") || ""
  ).toLowerCase();
  if (
    cacheControl.includes("no-store") ||
    cacheControl.includes("no-cache") ||
    cacheControl.includes("must-revalidate")
  ) {
    return false;
  }
  // En dev (`next dev`), `/_next/static/` est servi avec
  // `no-cache, must-revalidate` : seuls les chunks marqués `immutable`
  // (production) peuvent être stockés en cache-first.
  if (pathname.startsWith("/_next/static/")) {
    return cacheControl.includes("immutable");
  }
  return true;
}

function shouldBypassCache(request, url) {
  if (request.method !== "GET") {
    return true;
  }
  if (url.origin !== self.location.origin) {
    return true;
  }
  if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
    return true;
  }
  const accept = request.headers.get("accept") || "";
  if (accept.includes("text/event-stream")) {
    return true;
  }
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => undefined)
      // Toujours activer le SW même si le précache transitoire échoue (evite
      // un SW bloqué en `waiting` sur iOS qui empêcherait Web Push).
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Network-only strict sur /api/*, SSE, mutations et origines externes.
  if (shouldBypassCache(request, url)) {
    return;
  }

  // Assets statiques immuables : cache-first borné.
  if (isImmutableStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((response) => {
          if (isCacheableStaticResponse(url.pathname, response)) {
            const copy = response.clone();
            caches
              .open(STATIC_CACHE)
              .then((cache) => cache.put(request, copy))
              .catch(() => undefined);
          }
          return response;
        });
      })
    );
    return;
  }

  // Navigations : réseau direct sans cache de page privée ; repli /offline si hors-ligne.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const fallback = await caches.match(OFFLINE_URL);
        if (fallback) {
          return fallback;
        }
        return new Response(
          "<!doctype html><html lang='fr'><meta charset='utf-8'><title>Hors ligne — mAI</title><body><main><h1>Connexion indisponible</h1><p>Vérifiez votre accès réseau puis réessayez.</p></main></body></html>",
          {
            headers: { "Content-Type": "text/html; charset=utf-8" },
            status: 503,
          }
        );
      })
    );
  }
});

// Réception des notifications Web Push (Lot B2).
// Sur iOS/WebKit, chaque événement `push` DOIT appeler `showNotification`
// dans `event.waitUntil`, sinon le fournisseur révoque la souscription.
self.addEventListener("push", (event) => {
  let payload = { body: "", link: "/", title: "mAI" };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        body: typeof parsed.body === "string" ? parsed.body.slice(0, 240) : "",
        link:
          typeof parsed.link === "string" &&
          parsed.link.startsWith("/") &&
          !parsed.link.startsWith("//")
            ? parsed.link
            : "/",
        title:
          typeof parsed.title === "string" && parsed.title.trim()
            ? parsed.title.slice(0, 120)
            : "mAI",
      };
    } catch {
      payload.body = event.data.text().slice(0, 240);
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      badge: "/icons/icon-192.png",
      body: payload.body,
      data: { link: payload.link },
      icon: "/icons/icon-192.png",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawLink = event.notification.data?.link;
  const targetPath =
    typeof rawLink === "string" &&
    rawLink.startsWith("/") &&
    !rawLink.startsWith("//")
      ? rawLink
      : "/";
  const targetUrl = new URL(targetPath, self.location.origin).toString();

  event.waitUntil(
    self.clients
      .matchAll({ includeUncontrolled: true, type: "window" })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (
            client.url.startsWith(self.location.origin) &&
            "focus" in client
          ) {
            if ("navigate" in client) {
              client.navigate(targetUrl).catch(() => undefined);
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
