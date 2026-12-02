import type {
  Category,
  MenuItem,
  Offer,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";

export type OfflineViewMode = "cards" | "list" | "classic";

export interface OfflineTenantSnapshot {
  tenantId: string;
  slug: string;
  updatedAt: number;
  tenant: Tenant;
  categories: Category[];
  items: MenuItem[];
  offers: Offer[];
  wallets: Wallet[];
  notifications: TenantNotification[];
}

export interface OfflineCartSnapshot {
  tenantId: string;
  slug: string;
  updatedAt: number;
  lines: Array<{
    itemId: string;
    quantity: number;
    item?: MenuItem;
  }>;
  restorableLines?: Array<{ itemId: string; quantity: number }>;
  restorableSavedAt?: number;
}

const DB_NAME = "menuz_offline_v1";
const DB_VERSION = 1;
const STORE_MENUS = "tenant_menus";
const STORE_CARTS = "tenant_carts";
const STORE_PREFS = "tenant_prefs";
const IMAGE_CACHE_PREFIX = "menuz-tenant-images-v6-";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isBrowser() || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MENUS)) {
          db.createObjectStore(STORE_MENUS, { keyPath: "tenantId" });
        }
        if (!db.objectStoreNames.contains(STORE_CARTS)) {
          db.createObjectStore(STORE_CARTS, { keyPath: "tenantId" });
        }
        if (!db.objectStoreNames.contains(STORE_PREFS)) {
          db.createObjectStore(STORE_PREFS, { keyPath: "tenantId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function lsGet<T>(key: string): T | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function lsSet(key: string, value: unknown): boolean {
  if (!isBrowser()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export async function saveTenantMenuSnapshot(
  snapshot: OfflineTenantSnapshot
): Promise<{ ok: boolean; storage: "idb" | "localStorage" | "none" }> {
  const clean: OfflineTenantSnapshot = {
    ...snapshot,
    updatedAt: snapshot.updatedAt || Date.now(),
  };

  // Fallback mirror in localStorage (safe bounded backup if IDB fails)
  lsSet(`menuz_offline_menu_${clean.tenantId}`, clean);

  const db = await openOfflineDb();
  if (!db) {
    return { ok: true, storage: "localStorage" };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MENUS, "readwrite");
      tx.objectStore(STORE_MENUS).put(clean);
      tx.oncomplete = () => {
        db.close();
        resolve({ ok: true, storage: "idb" });
      };
      tx.onerror = () => {
        db.close();
        resolve({ ok: true, storage: "localStorage" });
      };
      tx.onabort = () => {
        db.close();
        resolve({ ok: true, storage: "localStorage" });
      };
    } catch {
      db.close();
      resolve({ ok: true, storage: "localStorage" });
    }
  });
}

export async function loadTenantMenuSnapshot(
  tenantId: string
): Promise<OfflineTenantSnapshot | null> {
  const db = await openOfflineDb();
  if (db) {
    const idbResult = await new Promise<OfflineTenantSnapshot | null>(
      (resolve) => {
        try {
          const tx = db.transaction(STORE_MENUS, "readonly");
          const req = tx.objectStore(STORE_MENUS).get(tenantId);
          req.onsuccess = () => {
            resolve((req.result as OfflineTenantSnapshot) || null);
          };
          req.onerror = () => resolve(null);
          tx.oncomplete = () => db.close();
          tx.onerror = () => db.close();
        } catch {
          db.close();
          resolve(null);
        }
      }
    );
    if (idbResult) return idbResult;
  }

  return lsGet<OfflineTenantSnapshot>(`menuz_offline_menu_${tenantId}`);
}

export async function listCachedTenantMenus(): Promise<
  Array<{
    tenantId: string;
    slug: string;
    nameAr: string;
    updatedAt: number;
    itemsCount: number;
  }>
> {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MENUS, "readonly");
      const req = tx.objectStore(STORE_MENUS).getAll();
      req.onsuccess = () => {
        const list = (req.result as OfflineTenantSnapshot[]) || [];
        resolve(
          list.map((snap) => ({
            tenantId: snap.tenantId,
            slug: snap.slug,
            nameAr: snap.tenant.name_ar,
            updatedAt: snap.updatedAt,
            itemsCount: snap.items.length,
          }))
        );
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function saveTenantCartSnapshot(
  cartSnap: OfflineCartSnapshot
): Promise<void> {
  lsSet(`menuz_offline_cart_${cartSnap.tenantId}`, cartSnap);
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_CARTS, "readwrite");
      tx.objectStore(STORE_CARTS).put(cartSnap);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadTenantCartSnapshot(
  tenantId: string
): Promise<OfflineCartSnapshot | null> {
  const db = await openOfflineDb();
  if (db) {
    const fromIdb = await new Promise<OfflineCartSnapshot | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_CARTS, "readonly");
        const req = tx.objectStore(STORE_CARTS).get(tenantId);
        req.onsuccess = () =>
          resolve((req.result as OfflineCartSnapshot) || null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      } catch {
        db.close();
        resolve(null);
      }
    });
    if (fromIdb) return fromIdb;
  }

  return lsGet<OfflineCartSnapshot>(`menuz_offline_cart_${tenantId}`);
}

export function loadTenantViewMode(tenantId: string): OfflineViewMode | null {
  if (!isBrowser()) return null;
  try {
    const val = window.localStorage.getItem(`menuz-view-mode-${tenantId}`);
    if (val === "cards" || val === "list" || val === "classic") return val;
  } catch {
    // ignore
  }
  return null;
}

export async function saveTenantViewMode(
  tenantId: string,
  viewMode: OfflineViewMode
): Promise<void> {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(`menuz-view-mode-${tenantId}`, viewMode);
  } catch {
    // ignore
  }
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_PREFS, "readwrite");
      tx.objectStore(STORE_PREFS).put({ tenantId, viewMode });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Best-effort warm-up of public menu/logo/cover images into the tenant-isolated
 * Cache Storage bucket so offline browsing displays product images smoothly.
 * Never caches private/API/auth endpoints and gracefully ignores failures.
 */
export async function prewarmTenantImageCache(
  slug: string,
  urls: Array<string | null | undefined>
): Promise<void> {
  if (!isBrowser() || !("caches" in window) || !navigator.onLine) return;
  const cleanSlug = slug.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (!cleanSlug) return;

  const uniqueUrls = Array.from(
    new Set(
      urls
        .map((u) => (u || "").trim())
        .filter(
          (u) =>
            u.length > 0 &&
            (u.startsWith("https://") || u.startsWith("/")) &&
            !u.startsWith("/api/admin") &&
            !u.startsWith("/api/auth")
        )
    )
  ).slice(0, 60);

  if (uniqueUrls.length === 0) return;

  try {
    const cache = await window.caches.open(`${IMAGE_CACHE_PREFIX}${cleanSlug}`);
    await Promise.allSettled(
      uniqueUrls.map(async (url) => {
        const existing = await cache.match(url);
        if (existing) return;
        const res = await fetch(url, { mode: "cors" }).catch(() => null);
        if (res && res.ok) {
          await cache.put(url, res);
        }
      })
    );
  } catch {
    // Quota or opaque error — ignore cleanly
  }
}
