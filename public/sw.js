const SW_VERSION = "v6";
const CORE_CACHE_NAME = `menuz-shell-${SW_VERSION}`;
const SHARED_IMAGE_CACHE = `menuz-shared-images-${SW_VERSION}`;
const TENANT_PAGE_CACHE_PREFIX = `menuz-tenant-pages-${SW_VERSION}-`;
const TENANT_IMAGE_CACHE_PREFIX = `menuz-tenant-images-${SW_VERSION}-`;
const MAX_CACHED_IMAGES_PER_BUCKET = 80;

const STATIC_ASSETS = [
  "/",
  "/offline",
  "/manifest.webmanifest",
  "/branding/menuz1_logo.png",
  "/branding/menuz2_logo.png",
  "/branding/menuz_mark_white.png",
  "/branding/menuz_mark_navy.png",
  "/branding/samerz_logo.png",
  "/branding/indomito_logo.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

function extractTenantSlugFromPath(pathname) {
  const match = /^\/m\/([^/?#]+)/i.exec(pathname || "");
  if (!match) return null;
  return decodeURIComponent(match[1]).toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

function getTenantPageCacheName(pathname) {
  const slug = extractTenantSlugFromPath(pathname);
  return slug ? `${TENANT_PAGE_CACHE_PREFIX}${slug}` : CORE_CACHE_NAME;
}

function getImageCacheName(request) {
  try {
    if (request.referrer) {
      const refUrl = new URL(request.referrer);
      const slug = extractTenantSlugFromPath(refUrl.pathname);
      if (slug) return `${TENANT_IMAGE_CACHE_PREFIX}${slug}`;
    }
    const reqUrl = new URL(request.url);
    const manifestMatch = /^\/api\/manifest\/([^/?#]+)\/icon/i.exec(
      reqUrl.pathname
    );
    if (manifestMatch) {
      const slug = decodeURIComponent(manifestMatch[1])
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, "");
      if (slug && slug !== "default") {
        return `${TENANT_IMAGE_CACHE_PREFIX}${slug}`;
      }
    }
  } catch {
    // ignore URL parse errors
  }
  return SHARED_IMAGE_CACHE;
}

function isActiveMenuzCache(key) {
  return (
    key === CORE_CACHE_NAME ||
    key === SHARED_IMAGE_CACHE ||
    key.startsWith(TENANT_PAGE_CACHE_PREFIX) ||
    key.startsWith(TENANT_IMAGE_CACHE_PREFIX)
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          // Clean only obsolete MENUZ caches; preserve v6 per-tenant caches and external caches
          if (key.startsWith("menuz-") && !isActiveMenuzCache(key)) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "MENUZ_CLEAR_TENANT_CACHE" && typeof data.slug === "string") {
    const cleanSlug = data.slug.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!cleanSlug) return;
    event.waitUntil(
      Promise.all([
        caches.delete(`${TENANT_PAGE_CACHE_PREFIX}${cleanSlug}`),
        caches.delete(`${TENANT_IMAGE_CACHE_PREFIX}${cleanSlug}`),
      ])
    );
  }
});

async function trimImageCache(cacheName) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > MAX_CACHED_IMAGES_PER_BUCKET) {
    const excess = keys.length - MAX_CACHED_IMAGES_PER_BUCKET;
    await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never cache private APIs, auth routes, admin, or dashboard pages
  if (
    url.pathname.startsWith("/admin") ||
    url.pathname.startsWith("/dashboard") ||
    url.pathname.startsWith("/login") ||
    url.pathname.startsWith("/auth") ||
    (url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/api/manifest/"))
  ) {
    return;
  }

  // Navigation requests: Network first with tenant-isolated offline fallback
  if (request.mode === "navigate") {
    const pageCacheName = getTenantPageCacheName(url.pathname);
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(pageCacheName).then((cache) => {
              // Store clean canonical pathname key as well as full request URL
              cache.put(request, copy.clone()).catch(() => {});
              if (url.search) {
                cache.put(new Request(url.origin + url.pathname), copy).catch(() => {});
              }
            });
          }
          return response;
        })
        .catch(async () => {
          const tenantCache = await caches.open(pageCacheName);
          const cached =
            (await tenantCache.match(request)) ||
            (await tenantCache.match(url.origin + url.pathname)) ||
            (await caches.match(request));
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set("x-menuz-offline-cache", "1");
            return new Response(cached.body, {
              status: cached.status,
              statusText: cached.statusText,
              headers,
            });
          }
          const offlinePage = await caches.match("/offline");
          return (
            offlinePage ||
            new Response("Offline — تعذر الاتصال بالإنترنت", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        })
    );
    return;
  }

  // Public images & branding/manifest icons: Stale-while-revalidate isolated per tenant bucket
  if (
    request.destination === "image" ||
    url.pathname.startsWith("/branding/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/api/manifest/")
  ) {
    const bucketName = getImageCacheName(request);
    event.respondWith(
      caches.open(bucketName).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              cache
                .put(request, copy)
                .then(() => trimImageCache(bucketName))
                .catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

// Tenant-isolated Web Push notification receiver
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = {
    tenantId: null,
    tenantSlug: null,
    title: "مينوز | MENUZ",
    body: "عرض جديد متاح الآن في المنيو",
    icon: "/icons/icon-192.png",
    tag: "menuz-general",
    url: "/",
  };
  try {
    const parsed = event.data.json();
    payload = { ...payload, ...parsed };
  } catch {
    payload.body = event.data.text();
  }

  const tag =
    payload.tag ||
    (payload.tenantId ? `menuz-tenant-${payload.tenantId}` : "menuz-general");

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag,
      renotify: true,
      dir: "rtl",
      lang: "ar",
      data: {
        url: payload.url || "/",
        tenantId: payload.tenantId || null,
        tenantSlug: payload.tenantSlug || null,
      },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || "/";
  const targetPath = new URL(targetUrl, self.location.origin).pathname;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          try {
            const clientPath = new URL(client.url).pathname;
            if (clientPath === targetPath && "focus" in client) {
              return client.focus();
            }
          } catch {
            // ignore
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
