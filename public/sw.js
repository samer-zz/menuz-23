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
const MAX_TENANT_IMAGE_ENTRIES = 60;
const SYNC_FETCH_TIMEOUT_MS = 10000;

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "id_token",
  "refresh_token",
  "signature",
  "sig",
  "x-amz-signature",
  "x-amz-credential",
  "x-amz-security-token",
  "x-amz-algorithm",
  "x-amz-date",
  "x-amz-expires",
  "x-amz-signedheaders",
  "goog-signature",
  "x-goog-signature",
  "x-goog-credential",
  "x-goog-algorithm",
  "authorization",
  "apikey",
  "api_key",
  "key",
  "secret",
  "password",
  "download",
]);

// Explicit Trusted Public Image Host Allowlist for cross-origin `opaque` responses.
// `opaque` responses conceal HTTP status and headers (`Cache-Control`, `Content-Type`),
// so arbitrary HTTPS hosts MUST NEVER be cached as `opaque`.
const TRUSTED_PUBLIC_IMAGE_HOSTS = new Set([
  "images.unsplash.com",
  "plus.unsplash.com",
]);

const SUPABASE_PUBLIC_MEDIA_PREFIX = "/storage/v1/object/public/menus-media/";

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

function hasSensitiveQueryParams(url) {
  for (const [key] of url.searchParams.entries()) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function hasPathTraversal(pathname) {
  return (
    /(?:^|\/)\.\.(?:\/|$)/.test(pathname) || /%2e%2e/i.test(pathname)
  );
}

function isPrivateOrLoopbackHost(hostname) {
  const h = (hostname || "").toLowerCase();
  if (
    !h ||
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h === "[::1]" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  if (/^10\.\d+\.\d+\.\d+$/.test(h)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(h)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function isSameOriginPublicImagePath(pathname) {
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/_next/data/")
  ) {
    return false;
  }
  return (
    pathname.startsWith("/branding/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/_next/image" ||
    /\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i.test(pathname)
  );
}

function hasNonImageDocumentExtension(pathname) {
  return /\.(?:html?|xhtml|js|mjs|cjs|css|json|xml|txt|csv|pdf|zip|tar|gz|wasm|map|php|asp|aspx|jsp)$/i.test(
    pathname || ""
  );
}

function isTrustedSupabasePublicMediaUrl(url) {
  const host = (url.hostname || "").toLowerCase();
  if (!/^[a-z0-9-]+\.supabase\.co$/.test(host)) {
    return false;
  }
  if (
    !url.pathname.startsWith(SUPABASE_PUBLIC_MEDIA_PREFIX) ||
    url.pathname.length <= SUPABASE_PUBLIC_MEDIA_PREFIX.length
  ) {
    return false;
  }
  const lowerPath = url.pathname.toLowerCase();
  if (
    lowerPath.includes("/sign/") ||
    lowerPath.includes("/authenticated/") ||
    hasNonImageDocumentExtension(lowerPath)
  ) {
    return false;
  }
  return true;
}

function isTrustedAllowlistedExternalImageUrl(url) {
  const host = (url.hostname || "").toLowerCase();
  if (!TRUSTED_PUBLIC_IMAGE_HOSTS.has(host)) {
    return false;
  }
  if (!url.pathname || url.pathname.length <= 1) {
    return false;
  }
  const lowerPath = url.pathname.toLowerCase();
  if (
    lowerPath.startsWith("/api/") ||
    lowerPath.includes("/private/") ||
    lowerPath.includes("/admin/") ||
    lowerPath.includes("/auth/") ||
    hasNonImageDocumentExtension(lowerPath)
  ) {
    return false;
  }
  return true;
}

function classifyPublicImageTarget(request, url, isSameOrigin) {
  if (request.method !== "GET") {
    return { eligible: false, allowOpaque: false };
  }
  if (url.username || url.password) {
    return { eligible: false, allowOpaque: false };
  }
  if (request.headers && request.headers.get("Authorization")) {
    return { eligible: false, allowOpaque: false };
  }
  if (hasSensitiveQueryParams(url) || hasPathTraversal(url.pathname)) {
    return { eligible: false, allowOpaque: false };
  }

  if (isSameOrigin) {
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/admin") ||
      url.pathname.startsWith("/dashboard") ||
      url.pathname.startsWith("/login") ||
      url.pathname.startsWith("/auth") ||
      url.pathname.startsWith("/_next/data/")
    ) {
      return { eligible: false, allowOpaque: false };
    }
    if (
      request.destination === "image" ||
      isSameOriginPublicImagePath(url.pathname)
    ) {
      return { eligible: true, allowOpaque: false };
    }
    return { eligible: false, allowOpaque: false };
  }

  // External cross-origin target: must be public HTTPS on default port only
  if (
    url.protocol !== "https:" ||
    (url.port !== "" && url.port !== "443") ||
    isPrivateOrLoopbackHost(url.hostname)
  ) {
    return { eligible: false, allowOpaque: false };
  }

  const isImageRequest = request.destination === "image";

  // Allowlist 1: Public Supabase Storage `menus-media` bucket ONLY (never signed/private/REST/auth)
  if (isTrustedSupabasePublicMediaUrl(url)) {
    if (
      isImageRequest ||
      /\.(?:png|jpe?g|webp|avif|gif|svg)$/i.test(url.pathname)
    ) {
      return { eligible: true, allowOpaque: true };
    }
    return { eligible: false, allowOpaque: false };
  }

  // Allowlist 2: Trusted Public Image Host Allowlist ONLY (never arbitrary HTTPS domains)
  if (isImageRequest && isTrustedAllowlistedExternalImageUrl(url)) {
    return { eligible: true, allowOpaque: true };
  }

  return { eligible: false, allowOpaque: false };
}

function isCacheableImageResponse(response, allowOpaque) {
  if (!response || response.type === "error") {
    return false;
  }

  // Cross-origin `no-cors` <img> requests return `opaque` responses where HTTP status (`0`)
  // and headers (`Cache-Control`, `Content-Type`) are hidden by the Fetch specification.
  // Never claim header visibility on `opaque`; allow caching ONLY for allowlisted public hosts.
  if (response.type === "opaque") {
    return Boolean(allowOpaque && response.status === 0);
  }

  if (response.type !== "basic" && response.type !== "cors") {
    return false;
  }

  if (!response.ok || response.status !== 200) {
    return false;
  }

  const cacheControl =
    (response.headers && response.headers.get("Cache-Control")) || "";
  if (/\b(private|no-store)\b/i.test(cacheControl)) {
    return false;
  }

  const contentType = (
    (response.headers && response.headers.get("Content-Type")) ||
    ""
  ).trim();
  if (!/^image\/[a-z0-9.+-]+/i.test(contentType)) {
    return false;
  }

  return true;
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

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  const isSameOrigin = url.origin === self.location.origin;

  // Never intercept Next.js RSC flight payloads, auth, dashboard, admin
  if (
    isSameOrigin &&
    (url.pathname.startsWith("/admin") ||
      url.pathname.startsWith("/dashboard") ||
      url.pathname.startsWith("/login") ||
      (request.headers && request.headers.get("RSC") === "1"))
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
            event.waitUntil(
              caches
                .open(SHELL_CACHE)
                .then((cache) => cache.put(request, copy))
                .catch(() => {})
            );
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
  if (
    isSameOrigin &&
    url.pathname.startsWith("/api/manifest/") &&
    url.pathname.endsWith("/icon")
  ) {
    const hasVersion = url.searchParams.has("v");
    event.respondWith(
      caches.open(SHARED_IMAGE_CACHE).then(async (cache) => {
        if (hasVersion) {
          const cached = await cache.match(request);
          if (cached) return cached;
        }
        try {
          const response = await fetch(request);
          if (isCacheableImageResponse(response, false)) {
            const copy = response.clone();
            event.waitUntil(
              cache
                .put(request, copy)
                .then(() =>
                  trimCache(SHARED_IMAGE_CACHE, MAX_SHARED_IMAGE_ENTRIES)
                )
                .catch(() => {})
            );
          }
          return response;
        } catch {
          const fallbackCached = await cache.match(request);
          return (
            fallbackCached ||
            (await caches.match("/icons/icon-192.png")) ||
            Response.error()
          );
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
            event.waitUntil(
              caches
                .open(TENANT_HTML_CACHE)
                .then(async (cache) => {
                  await cache.put(normalizedTenantKey, copy);
                  await trimCache(TENANT_HTML_CACHE, MAX_TENANT_HTML_ENTRIES);
                })
                .catch(() => {})
            );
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
          const copy = response.clone();
          event.waitUntil(cache.put(request, copy).catch(() => {}));
        }
        return response;
      })
    );
    return;
  }

  // 5. Public Menu images, branding assets, Supabase public storage & safe external HTTPS images (including `opaque`)
  const imageTarget = classifyPublicImageTarget(request, url, isSameOrigin);
  if (imageTarget.eligible) {
    const bucketName = getImageCacheName(request);
    const maxEntries =
      bucketName === SHARED_IMAGE_CACHE
        ? MAX_SHARED_IMAGE_ENTRIES
        : MAX_TENANT_IMAGE_ENTRIES;

    event.respondWith(
      caches.open(bucketName).then(async (cache) => {
        const cached =
          (await cache.match(request)) || (await caches.match(request));

        const revalidatePromise = fetch(request)
          .then(async (response) => {
            if (isCacheableImageResponse(response, imageTarget.allowOpaque)) {
              try {
                await cache.put(request, response.clone());
                await trimCache(bucketName, maxEntries);
              } catch {
                // Ignore CacheStorage quota / opaque padding limits
              }
            }
            return response;
          })
          .catch(() => cached || Response.error());

        if (cached) {
          event.waitUntil(revalidatePromise.catch(() => {}));
          return cached;
        }

        return revalidatePromise;
      })
    );
  }
});

// Background Sync queue flusher (supported on Chromium/Android PWAs;
// Safari/iOS & Firefox flush via page `online` / `visibilitychange` / reopen listeners)
function openOfflineIdbInSw() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open("menuz_offline_v1");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("indexedDB open failed"));
  });
}

async function fetchWithSyncTimeout(url, init, timeoutMs) {
  const ms =
    typeof self.__MENUZ_SW_SYNC_TIMEOUT_MS === "number"
      ? self.__MENUZ_SW_SYNC_TIMEOUT_MS
      : timeoutMs || SYNC_FETCH_TIMEOUT_MS;
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => {
        controller.abort(new Error("SYNC_FETCH_TIMEOUT"));
      }, ms)
    : null;

  try {
    return await fetch(url, {
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function classifyQueueSyncResponse(res) {
  if (!res || res.type === "error" || res.type === "opaque" || res.status === 0) {
    return "transient";
  }

  const contentType =
    (res.headers && res.headers.get("Content-Type")) || "";

  if (res.status >= 200 && res.status < 300) {
    // Guard against Wi-Fi captive portals returning 200 text/html login pages
    if (contentType.toLowerCase().includes("text/html")) {
      return "transient";
    }
    try {
      const reader = typeof res.clone === "function" ? res.clone() : res;
      if (typeof reader.json === "function") {
        const payload = await reader.json().catch(() => null);
        if (payload && payload.ok === false) {
          return payload.permanent === true ? "permanent_invalid" : "transient";
        }
      }
    } catch {
      // Non-JSON 2xx mock or empty confirmation
    }
    return "confirmed";
  }

  // Explicit permanent payload validation errors ONLY (never 408 timeout or 429 rate-limit)
  if (res.status === 400 || res.status === 413 || res.status === 422) {
    try {
      const reader = typeof res.clone === "function" ? res.clone() : res;
      if (typeof reader.json === "function") {
        const payload = await reader.json().catch(() => null);
        if (payload && payload.permanent === false) {
          return "transient";
        }
      }
    } catch {
      // Treat malformed-payload 400/413/422 as permanent validation rejection
    }
    return "permanent_invalid";
  }

  // 408, 425, 429, 500, 502, 503, 504, 403 captive-portal, etc. -> keep in queue for retry
  return "transient";
}

function readAllFromStore(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => {
      const list = Array.isArray(req.result) ? req.result.slice() : [];
      list.sort((a, b) => Number(a?.createdAt || 0) - Number(b?.createdAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error || new Error(`Failed reading ${storeName}`));
  });
}

function deleteKeyFromStore(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error(`Failed deleting from ${storeName}`));
  });
}

function countStoreItems(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).count();
    req.onsuccess = () => resolve(Number(req.result || 0));
    req.onerror = () => reject(req.error || new Error(`Failed counting ${storeName}`));
  });
}

async function notifyClientsQueueFlushed() {
  try {
    if (!self.clients || typeof self.clients.matchAll !== "function") return;
    const clients = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const client of clients) {
      try {
        client.postMessage({ type: "MENUZ_SW_QUEUE_FLUSHED" });
      } catch {
        // Ignore disconnected client
      }
    }
  } catch {
    // Ignore
  }
}

async function flushOfflineQueuesFromSw(syncEvent) {
  const db = await openOfflineIdbInSw();
  let hadTransientFailure = false;
  let removedAny = false;
  let remainingTotal = 0;

  try {
    if (db.objectStoreNames.contains("pending_events")) {
      const events = await readAllFromStore(db, "pending_events");
      for (const ev of events) {
        try {
          const res = await fetchWithSyncTimeout(
            "/api/analytics/event",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                tenantId: ev.tenantId,
                eventType: ev.eventType,
                eventId: ev.eventId,
                occurredAt: ev.occurredAt,
                metadata: ev.metadata || {},
              }),
            },
            SYNC_FETCH_TIMEOUT_MS
          );
          const outcome = await classifyQueueSyncResponse(res);
          if (outcome === "confirmed" || outcome === "permanent_invalid") {
            await deleteKeyFromStore(db, "pending_events", ev.eventId);
            removedAny = true;
          } else {
            hadTransientFailure = true;
            break;
          }
        } catch {
          hadTransientFailure = true;
          break;
        }
      }
    }

    if (db.objectStoreNames.contains("pending_feedback")) {
      const feedbacks = await readAllFromStore(db, "pending_feedback");
      for (const fb of feedbacks) {
        try {
          const res = await fetchWithSyncTimeout(
            "/api/menu-feedback",
            {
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
            },
            SYNC_FETCH_TIMEOUT_MS
          );
          const outcome = await classifyQueueSyncResponse(res);
          if (outcome === "confirmed" || outcome === "permanent_invalid") {
            await deleteKeyFromStore(
              db,
              "pending_feedback",
              fb.clientSubmissionId
            );
            removedAny = true;
          } else {
            hadTransientFailure = true;
            break;
          }
        } catch {
          hadTransientFailure = true;
          break;
        }
      }
    }

    if (db.objectStoreNames.contains("pending_events")) {
      remainingTotal += await countStoreItems(db, "pending_events");
    }
    if (db.objectStoreNames.contains("pending_feedback")) {
      remainingTotal += await countStoreItems(db, "pending_feedback");
    }
  } finally {
    try {
      db.close();
    } catch {
      // Ignore
    }
  }

  if (removedAny) {
    await notifyClientsQueueFlushed();
  }

  if (hadTransientFailure || remainingTotal > 0) {
    // Re-register Background Sync if the browser marked this attempt as `lastChance`
    if (
      syncEvent &&
      syncEvent.lastChance &&
      self.registration &&
      self.registration.sync &&
      typeof self.registration.sync.register === "function"
    ) {
      await self.registration.sync
        .register("menuz-flush-queues")
        .catch(() => {});
    }
    // Reject `event.waitUntil` promise so Background Sync is NOT marked complete and retries automatically
    throw new Error(`OFFLINE_SYNC_PENDING_RETRY:${remainingTotal}`);
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === "menuz-flush-queues") {
    event.waitUntil(flushOfflineQueuesFromSw(event));
  }
});
