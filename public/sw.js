const CACHE_VERSION = "menuz-v5.1.1";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const TENANT_HTML_CACHE = `${CACHE_VERSION}-tenant-pages`;
const SHARED_IMAGE_CACHE = `${CACHE_VERSION}-shared-images`;
const TENANT_MEDIA_PREFIX = "menuz-tenant-media-";

const SHELL_ASSETS = [
  "/offline",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/branding/menuz1_logo.png",
  "/branding/menuz2_logo.png",
  "/branding/menuz_mark_navy.png",
  "/branding/menuz_mark_white.png",
];

const MAX_TENANT_HTML_ENTRIES = 12;
const MAX_SHARED_IMAGE_ENTRIES = 80;

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      const excess = keys.slice(0, keys.length - maxItems);
      await Promise.all(excess.map((req) => cache.delete(req)));
    }
  } catch {
    // Ignore quota/storage errors
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (key) =>
              key !== SHELL_CACHE &&
              key !== TENANT_HTML_CACHE &&
              key !== SHARED_IMAGE_CACHE &&
              !key.startsWith(TENANT_MEDIA_PREFIX)
          )
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Web Push Notification listener (Tenant-Scoped Isolation)
self.addEventListener("push", (event) => {
  let payload = {
    title: "مينوز | MENUZ",
    body: "لديك إشعار جديد",
    url: "/",
    icon: "/icons/icon-192.png",
    tenantId: "",
    tenantSlug: "",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const tag = payload.tenantId
    ? `menuz-tenant-${payload.tenantId}`
    : payload.tenantSlug
    ? `menuz-slug-${payload.tenantSlug}`
    : "menuz-notification";

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/icons/icon-192.png",
      badge: payload.icon || "/icons/icon-192.png",
      dir: "rtl",
      lang: "ar",
      data: {
        url: payload.url || "/",
        tenantId: payload.tenantId || "",
        tenantSlug: payload.tenantSlug || "",
      },
      vibrate: [120, 60, 120],
      tag,
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          try {
            const clientPath = new URL(client.url).pathname;
            const targetPath = new URL(targetUrl, self.location.origin).pathname;
            if (clientPath === targetPath && "focus" in client) {
              return client.focus();
            }
          } catch {
            // Ignore malformed URLs
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});

function getImageCacheName(request) {
  try {
    const u = new URL(request.url);
    const match = u.pathname.match(/\/menus-media\/([0-9a-f-]{36})\//i);
    if (match && match[1]) {
      return `${TENANT_MEDIA_PREFIX}${match[1]}`;
    }
  } catch {
    // Fallback to shared image cache
  }
  return SHARED_IMAGE_CACHE;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;

  // Never intercept Next.js RSC flight payloads, auth, dashboard, admin
  if (
    isSameOrigin &&
    (url.pathname.startsWith("/admin") ||
      url.pathname.startsWith("/dashboard") ||
      url.pathname.startsWith("/login") ||
      request.headers.get("RSC") === "1")
  ) {
    return;
  }

  // 1. Dynamic Tenant Manifest JSON (/api/manifest/[slug]):
  // ALWAYS network-first so manifest changes, errors, and inactive states are never stale!
  if (
    isSameOrigin &&
    url.pathname.startsWith("/api/manifest/") &&
    !url.pathname.endsWith("/icon")
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches
              .open(SHELL_CACHE)
              .then((cache) => cache.put(request, copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return (
            cached ||
            new Response(
              JSON.stringify({ error: "offline_manifest_unavailable" }),
              {
                status: 503,
                headers: { "Content-Type": "application/manifest+json" },
              }
            )
          );
        })
    );
    return;
  }

  // 2. Dynamic Tenant Icon (/api/manifest/[slug]/icon?size=...&purpose=...&v=...):
  // Versioned URLs (?v=...) are safe to cache per exact URL; unversioned URLs use network-first
  if (isSameOrigin && url.pathname.startsWith("/api/manifest/") && url.pathname.endsWith("/icon")) {
    const hasVersion = url.searchParams.has("v");
    event.respondWith(
      caches.open(SHARED_IMAGE_CACHE).then(async (cache) => {
        if (hasVersion) {
          const cached = await cache.match(request);
          if (cached) return cached;
        }
        try {
          const response = await fetch(request);
          if (response && response.status === 200) {
            cache.put(request, response.clone()).catch(() => {});
            trimCache(SHARED_IMAGE_CACHE, MAX_SHARED_IMAGE_ENTRIES);
          }
          return response;
        } catch {
          const fallbackCached = await cache.match(request);
          return fallbackCached || caches.match("/icons/icon-192.png");
        }
      })
    );
    return;
  }

  // Never intercept any other API endpoints
  if (isSameOrigin && url.pathname.startsWith("/api/")) {
    return;
  }

  // 3. Navigation requests: network-first, tenant-isolated HTML fallback for /m/[slug], else /offline
  if (request.mode === "navigate" && isSameOrigin) {
    const isTenantMenu = url.pathname.startsWith("/m/");
    const normalizedTenantKey = isTenantMenu
      ? new Request(`${url.origin}${url.pathname}`)
      : request;

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && isTenantMenu) {
            const copy = response.clone();
            caches
              .open(TENANT_HTML_CACHE)
              .then(async (cache) => {
                await cache.put(normalizedTenantKey, copy);
                await trimCache(TENANT_HTML_CACHE, MAX_TENANT_HTML_ENTRIES);
              })
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          if (isTenantMenu) {
            const tenantCache = await caches.open(TENANT_HTML_CACHE);
            const cachedMenu =
              (await tenantCache.match(request)) ||
              (await tenantCache.match(normalizedTenantKey));
            if (cachedMenu) return cachedMenu;
          }
          const cachedExact = await caches.match(request);
          if (cachedExact) return cachedExact;
          const offlinePage = await caches.match("/offline");
          return offlinePage || Response.error();
        })
    );
    return;
  }

  // 4. Next.js immutable build chunks (_next/static): cache-first
  if (isSameOrigin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      })
    );
    return;
  }

  // 5. Menu images, logos, branding assets, Supabase storage & external menu images: stale-while-revalidate
  const isSupabaseMedia =
    url.hostname.endsWith(".supabase.co") &&
    url.pathname.includes("/storage/v1/object/public/menus-media/");
  const isExternalPublicImage =
    !isSameOrigin &&
    url.protocol === "https:" &&
    request.destination === "image";

  if (
    (isSameOrigin &&
      (request.destination === "image" ||
        url.pathname.startsWith("/branding/") ||
        url.pathname.startsWith("/icons/"))) ||
    isSupabaseMedia ||
    isExternalPublicImage
  ) {
    const bucketName = getImageCacheName(request);
    event.respondWith(
      caches.open(bucketName).then(async (cache) => {
        const cached =
          (await cache.match(request)) || (await caches.match(request));
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone()).catch(() => {});
              if (bucketName === SHARED_IMAGE_CACHE) {
                trimCache(SHARED_IMAGE_CACHE, MAX_SHARED_IMAGE_ENTRIES);
              }
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

// Background Sync queue flusher (supported on Chromium/Android PWAs;
// Safari/iOS & Firefox flush via page `online` / `visibilitychange` listeners)
function openOfflineIdbInSw() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open("menuz_offline_v1");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function flushOfflineQueuesFromSw() {
  let db;
  try {
    db = await openOfflineIdbInSw();
  } catch {
    return;
  }

  try {
    if (db.objectStoreNames.contains("pending_events")) {
      const events = await new Promise((resolve) => {
        const tx = db.transaction("pending_events", "readonly");
        const req = tx.objectStore("pending_events").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      for (const ev of events) {
        try {
          const res = await fetch("/api/analytics/event", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tenantId: ev.tenantId,
              eventType: ev.eventType,
              eventId: ev.eventId,
              occurredAt: ev.occurredAt,
              metadata: ev.metadata || {},
            }),
          });
          if (
            res.ok ||
            (res.status >= 400 && res.status < 500 && res.status !== 429)
          ) {
            await new Promise((resolve) => {
              const tx = db.transaction("pending_events", "readwrite");
              tx.objectStore("pending_events").delete(ev.eventId);
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          }
        } catch {
          break;
        }
      }
    }

    if (db.objectStoreNames.contains("pending_feedback")) {
      const feedbacks = await new Promise((resolve) => {
        const tx = db.transaction("pending_feedback", "readonly");
        const req = tx.objectStore("pending_feedback").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      for (const fb of feedbacks) {
        try {
          const res = await fetch("/api/menu-feedback", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tenantId: fb.tenantId,
              clientSubmissionId: fb.clientSubmissionId,
              rating: fb.rating,
              comment: fb.comment || null,
              customerPhone: fb.customerPhone || null,
              shareChannel: fb.shareChannel || null,
              occurredAt: fb.occurredAt,
            }),
          });
          if (
            res.ok ||
            (res.status >= 400 && res.status < 500 && res.status !== 429)
          ) {
            await new Promise((resolve) => {
              const tx = db.transaction("pending_feedback", "readwrite");
              tx.objectStore("pending_feedback").delete(fb.clientSubmissionId);
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          }
        } catch {
          break;
        }
      }
    }
  } finally {
    try {
      db.close();
    } catch {
      // Ignore
    }
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "menuz-flush-queues") {
    event.waitUntil(flushOfflineQueuesFromSw());
  }
});
