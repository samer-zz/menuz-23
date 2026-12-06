import type {
  CartItem,
  Category,
  MenuItem,
  MenuViewMode,
  Offer,
  PaymentMethod,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";
import { buildCartLineId } from "@/lib/menu-variants";

export type OfflineViewMode = MenuViewMode;

const DB_NAME = "menuz_offline_v1";
const DB_VERSION = 4;
const STORE_MENUS = "menus";
const STORE_CARTS = "carts";
const STORE_PREFS = "prefs";
const STORE_PENDING_EVENTS = "pending_events";
const STORE_PENDING_FEEDBACK = "pending_feedback";

const MAX_CACHED_MENUS = 10;
const MAX_PENDING_QUEUE_ITEMS = 120;
const MAX_TENANT_IMAGE_ENTRIES = 60;
const RESTORABLE_ORDER_TTL_MS = 30 * 60 * 1000;
export const SYNC_REQUEST_TIMEOUT_MS = 10_000;

const SENSITIVE_IMAGE_QUERY_KEYS = new Set([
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

export const TRUSTED_PUBLIC_IMAGE_HOSTS = new Set([
  "images.unsplash.com",
  "plus.unsplash.com",
]);

const SUPABASE_PUBLIC_MEDIA_PREFIX = "/storage/v1/object/public/menus-media/";

export interface OfflineMenuSnapshot {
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

export type OfflineTenantSnapshot = OfflineMenuSnapshot;

export interface RestorableOrderPayload {
  savedAt: number;
  cart: CartItem[];
  orderType: "pickup" | "delivery";
  deliveryAddress: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
  selectedWalletId: string;
  transactionRef: string;
  notes: string;
}

export interface OfflineCartSnapshot {
  tenantId: string;
  updatedAt: number;
  cart: CartItem[];
  restorableOrder?: RestorableOrderPayload | null;
}

export interface PendingAnalyticsEventRecord {
  eventId: string;
  tenantId: string;
  eventType: "menu_scan" | "order_submit" | "pwa_install";
  metadata: Record<string, string>;
  occurredAt: string;
  createdAt: number;
}

export interface PendingMenuFeedbackRecord {
  clientSubmissionId: string;
  tenantId: string;
  rating: number;
  comment: string | null;
  customerPhone: string | null;
  shareChannel: "whatsapp" | "sms" | null;
  occurredAt: string;
  createdAt: number;
}

export type QueueSyncOutcome = "confirmed" | "permanent_invalid" | "transient";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function isIndexedDbSupported(): boolean {
  return isBrowser() && typeof indexedDB !== "undefined";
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

function lsRemove(key: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

/**
 * Best-effort Service Worker Background Sync registration (Chromium/Android PWAs).
 * Safari/iOS and Firefox flush automatically via `online`, `visibilitychange`, `pageshow`,
 * or next menu page visit.
 */
export function requestBackgroundQueueSync(): void {
  if (!isBrowser() || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.ready
    .then((reg) => {
      const syncReg = reg as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      };
      return syncReg.sync?.register("menuz-flush-queues");
    })
    .catch(() => {
      // Browser does not support Background Sync or permission denied — page online/focus listeners handle flush
    });
}

async function fetchWithSyncTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = SYNC_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => {
        controller.abort(new Error("SYNC_REQUEST_TIMEOUT"));
      }, timeoutMs)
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

/**
 * Distinguishes confirmed server receipt vs permanent payload validation errors
 * vs transient network/rate-limit/server/captive-portal errors.
 */
export async function classifySyncHttpResponse(
  res: Response | null | undefined
): Promise<{ outcome: QueueSyncOutcome; errorMessage?: string }> {
  if (
    !res ||
    res.type === "error" ||
    res.type === "opaque" ||
    res.status === 0
  ) {
    return { outcome: "transient" };
  }

  const contentType = res.headers?.get?.("Content-Type") || "";

  if (res.status >= 200 && res.status < 300) {
    // Guard against Wi-Fi captive portals returning 200 text/html login pages
    if (contentType.toLowerCase().includes("text/html")) {
      return { outcome: "transient" };
    }
    try {
      const reader = typeof res.clone === "function" ? res.clone() : res;
      if (typeof reader.json === "function") {
        const body = (await reader.json().catch(() => null)) as {
          ok?: boolean;
          permanent?: boolean;
          error?: string;
        } | null;
        if (body && body.ok === false) {
          return {
            outcome:
              body.permanent === true ? "permanent_invalid" : "transient",
            errorMessage: body.error,
          };
        }
      }
    } catch {
      // Non-JSON 2xx confirmation
    }
    return { outcome: "confirmed" };
  }

  // Only explicit payload validation errors (400 / 413 / 422) are permanent rejections
  if (res.status === 400 || res.status === 413 || res.status === 422) {
    let errorMessage: string | undefined;
    try {
      const reader = typeof res.clone === "function" ? res.clone() : res;
      if (typeof reader.json === "function") {
        const body = (await reader.json().catch(() => null)) as {
          permanent?: boolean;
          error?: string;
        } | null;
        errorMessage = body?.error;
        if (body && body.permanent === false) {
          return { outcome: "transient", errorMessage };
        }
      }
    } catch {
      // Ignore JSON parse failure
    }
    return { outcome: "permanent_invalid", errorMessage };
  }

  // 408 timeout, 425, 429 rate-limit, 500..599 server errors, 403 proxy/captive-portal -> transient
  return { outcome: "transient" };
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbSupported()) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MENUS)) {
        const menuStore = db.createObjectStore(STORE_MENUS, {
          keyPath: "tenantId",
        });
        menuStore.createIndex("by_slug", "slug", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CARTS)) {
        db.createObjectStore(STORE_CARTS, { keyPath: "tenantId" });
      }
      if (!db.objectStoreNames.contains(STORE_PREFS)) {
        db.createObjectStore(STORE_PREFS, { keyPath: "tenantId" });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_EVENTS)) {
        db.createObjectStore(STORE_PENDING_EVENTS, { keyPath: "eventId" });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_FEEDBACK)) {
        db.createObjectStore(STORE_PENDING_FEEDBACK, {
          keyPath: "clientSubmissionId",
        });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open error"));
  });
}

function normalizeCartItems(rawCart: CartItem[] | undefined | null): CartItem[] {
  if (!Array.isArray(rawCart)) return [];
  return rawCart
    .filter((entry) => entry && entry.item && entry.quantity > 0)
    .map((entry) => {
      const unitPrice =
        typeof entry.unitPrice === "number" && Number.isFinite(entry.unitPrice)
          ? entry.unitPrice
          : Number(entry.item.price);
      const cartLineId =
        entry.cartLineId ||
        buildCartLineId(
          entry.item.id,
          entry.selectedVariant?.id ?? null,
          (entry.selectedModifiers ?? []).map(
            (m) => `${m.groupId}:${m.optionId}`
          )
        );
      return {
        ...entry,
        cartLineId,
        unitPrice,
      };
    });
}

export async function saveOfflineMenuSnapshot(
  snapshot: OfflineMenuSnapshot
): Promise<void> {
  const clean: OfflineMenuSnapshot = {
    ...snapshot,
    updatedAt: snapshot.updatedAt || Date.now(),
  };

  // Bounded LocalStorage mirror fallback (ensures offline menu works even when IDB is blocked)
  lsSet(`menuz_offline_menu_${clean.tenantId}`, clean);
  const indexList =
    lsGet<
      Array<{
        tenantId: string;
        slug: string;
        nameAr: string;
        updatedAt: number;
        itemsCount: number;
      }>
    >("menuz_offline_menu_index") ?? [];
  const nextIndex = [
    {
      tenantId: clean.tenantId,
      slug: clean.slug,
      nameAr: clean.tenant.name_ar,
      updatedAt: clean.updatedAt,
      itemsCount: clean.items.length,
    },
    ...indexList.filter((x) => x.tenantId !== clean.tenantId),
  ].slice(0, MAX_CACHED_MENUS);
  lsSet("menuz_offline_menu_index", nextIndex);

  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MENUS, "readwrite");
      const store = tx.objectStore(STORE_MENUS);
      store.put(clean);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as OfflineMenuSnapshot[]) ?? [];
        if (all.length > MAX_CACHED_MENUS) {
          all.sort((a, b) => b.updatedAt - a.updatedAt);
          for (const stale of all.slice(MAX_CACHED_MENUS)) {
            store.delete(stale.tenantId);
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // LocalStorage fallback already saved
  }
}

export const saveTenantMenuSnapshot = saveOfflineMenuSnapshot;

export async function loadOfflineMenuSnapshot(
  tenantId: string
): Promise<OfflineMenuSnapshot | null> {
  if (isIndexedDbSupported()) {
    try {
      const db = await openOfflineDb();
      const result = await new Promise<OfflineMenuSnapshot | null>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_MENUS, "readonly");
          const req = tx.objectStore(STORE_MENUS).get(tenantId);
          req.onsuccess = () =>
            resolve((req.result as OfflineMenuSnapshot) ?? null);
          req.onerror = () => reject(req.error);
        }
      );
      db.close();
      if (result) return result;
    } catch {
      // Fall through to LocalStorage backup
    }
  }
  return lsGet<OfflineMenuSnapshot>(`menuz_offline_menu_${tenantId}`);
}

export const loadTenantMenuSnapshot = loadOfflineMenuSnapshot;

export async function listCachedTenantMenus(): Promise<
  Array<{
    tenantId: string;
    slug: string;
    nameAr: string;
    updatedAt: number;
    itemsCount: number;
  }>
> {
  if (isIndexedDbSupported()) {
    try {
      const db = await openOfflineDb();
      const all = await new Promise<OfflineMenuSnapshot[]>((resolve, reject) => {
        const tx = db.transaction(STORE_MENUS, "readonly");
        const req = tx.objectStore(STORE_MENUS).getAll();
        req.onsuccess = () =>
          resolve((req.result as OfflineMenuSnapshot[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (all.length > 0) {
        return all
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((s) => ({
            tenantId: s.tenantId,
            slug: s.slug,
            nameAr: s.tenant.name_ar,
            updatedAt: s.updatedAt,
            itemsCount: s.items.length,
          }));
      }
    } catch {
      // Fall through to LocalStorage index
    }
  }
  return (
    lsGet<
      Array<{
        tenantId: string;
        slug: string;
        nameAr: string;
        updatedAt: number;
        itemsCount: number;
      }>
    >("menuz_offline_menu_index") ?? []
  );
}

export async function saveOfflineCart(
  tenantId: string,
  cart: CartItem[]
): Promise<void> {
  if (cart.length === 0) {
    lsRemove(`menuz_cart_${tenantId}`);
  } else {
    lsSet(`menuz_cart_${tenantId}`, cart);
  }

  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CARTS, "readwrite");
      const store = tx.objectStore(STORE_CARTS);
      const getReq = store.get(tenantId);
      getReq.onsuccess = () => {
        const existing = getReq.result as OfflineCartSnapshot | undefined;
        if (cart.length === 0 && !existing?.restorableOrder) {
          store.delete(tenantId);
        } else {
          store.put({
            tenantId,
            updatedAt: Date.now(),
            cart,
            restorableOrder: existing?.restorableOrder ?? null,
          } satisfies OfflineCartSnapshot);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // LocalStorage fallback already saved
  }
}

export async function loadOfflineCart(tenantId: string): Promise<CartItem[]> {
  if (isIndexedDbSupported()) {
    try {
      const db = await openOfflineDb();
      const result = await new Promise<OfflineCartSnapshot | null>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_CARTS, "readonly");
          const req = tx.objectStore(STORE_CARTS).get(tenantId);
          req.onsuccess = () =>
            resolve((req.result as OfflineCartSnapshot) ?? null);
          req.onerror = () => reject(req.error);
        }
      );
      db.close();
      const normalized = normalizeCartItems(result?.cart);
      if (normalized.length > 0) return normalized;
    } catch {
      // Fall through to LocalStorage backup
    }
  }
  return normalizeCartItems(lsGet<CartItem[]>(`menuz_cart_${tenantId}`));
}

export async function saveRestorableOrderSnapshot(
  tenantId: string,
  snapshot: RestorableOrderPayload | null
): Promise<void> {
  if (!snapshot || snapshot.cart.length === 0) {
    lsRemove(`menuz_restorable_order_${tenantId}`);
  } else {
    lsSet(`menuz_restorable_order_${tenantId}`, snapshot);
  }

  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CARTS, "readwrite");
      const store = tx.objectStore(STORE_CARTS);
      const getReq = store.get(tenantId);
      getReq.onsuccess = () => {
        const existing = getReq.result as OfflineCartSnapshot | undefined;
        const currentCart = existing?.cart ?? [];
        if (
          currentCart.length === 0 &&
          (!snapshot || snapshot.cart.length === 0)
        ) {
          store.delete(tenantId);
        } else {
          store.put({
            tenantId,
            updatedAt: Date.now(),
            cart: currentCart,
            restorableOrder: snapshot,
          } satisfies OfflineCartSnapshot);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // LocalStorage fallback already saved
  }
}

export async function loadRestorableOrderSnapshot(
  tenantId: string
): Promise<RestorableOrderPayload | null> {
  let candidate: RestorableOrderPayload | null = null;
  if (isIndexedDbSupported()) {
    try {
      const db = await openOfflineDb();
      const result = await new Promise<OfflineCartSnapshot | null>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_CARTS, "readonly");
          const req = tx.objectStore(STORE_CARTS).get(tenantId);
          req.onsuccess = () =>
            resolve((req.result as OfflineCartSnapshot) ?? null);
          req.onerror = () => reject(req.error);
        }
      );
      db.close();
      if (result?.restorableOrder) {
        candidate = result.restorableOrder;
      }
    } catch {
      // Fall through
    }
  }
  if (!candidate) {
    candidate = lsGet<RestorableOrderPayload>(
      `menuz_restorable_order_${tenantId}`
    );
  }
  if (
    !candidate ||
    !Array.isArray(candidate.cart) ||
    candidate.cart.length === 0
  ) {
    return null;
  }
  if (Date.now() - Number(candidate.savedAt || 0) > RESTORABLE_ORDER_TTL_MS) {
    void saveRestorableOrderSnapshot(tenantId, null);
    return null;
  }
  return {
    ...candidate,
    cart: normalizeCartItems(candidate.cart),
  };
}

export function loadTenantViewMode(tenantId: string): OfflineViewMode | null {
  if (!isBrowser()) return null;
  try {
    const val = window.localStorage.getItem(`menuz-view-mode-${tenantId}`);
    if (val === "cards" || val === "list" || val === "classic") return val;
  } catch {
    // Ignore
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
    // Ignore
  }
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_PREFS, "readwrite");
      tx.objectStore(STORE_PREFS).put({ tenantId, viewMode });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function enqueuePendingAnalyticsEvent(
  record: PendingAnalyticsEventRecord
): Promise<void> {
  const lsQueue =
    lsGet<PendingAnalyticsEventRecord[]>("menuz_pending_events_ls") ?? [];
  const nextLs = [
    record,
    ...lsQueue.filter((x) => x.eventId !== record.eventId),
  ].slice(0, MAX_PENDING_QUEUE_ITEMS);
  lsSet("menuz_pending_events_ls", nextLs);

  if (isIndexedDbSupported()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_PENDING_EVENTS, "readwrite");
        const store = tx.objectStore(STORE_PENDING_EVENTS);
        store.put(record);
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const all = (getAllReq.result as PendingAnalyticsEventRecord[]) ?? [];
          if (all.length > MAX_PENDING_QUEUE_ITEMS) {
            all.sort((a, b) => b.createdAt - a.createdAt);
            for (const stale of all.slice(MAX_PENDING_QUEUE_ITEMS)) {
              store.delete(stale.eventId);
            }
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // LocalStorage fallback queue retains record
    }
  }

  requestBackgroundQueueSync();
}

let activeEventsFlush: Promise<number> | null = null;

export async function flushPendingAnalyticsEvents(options?: {
  timeoutMs?: number;
}): Promise<number> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
  if (activeEventsFlush) return activeEventsFlush;

  activeEventsFlush = (async () => {
    let pending: PendingAnalyticsEventRecord[] = [];
    if (isIndexedDbSupported()) {
      try {
        const db = await openOfflineDb();
        pending = await new Promise<PendingAnalyticsEventRecord[]>(
          (resolve, reject) => {
            const tx = db.transaction(STORE_PENDING_EVENTS, "readonly");
            const req = tx.objectStore(STORE_PENDING_EVENTS).getAll();
            req.onsuccess = () =>
              resolve((req.result as PendingAnalyticsEventRecord[]) ?? []);
            req.onerror = () => reject(req.error);
          }
        );
        db.close();
      } catch {
        pending = [];
      }
    }

    const lsPending =
      lsGet<PendingAnalyticsEventRecord[]>("menuz_pending_events_ls") ?? [];
    const mergedMap = new Map<string, PendingAnalyticsEventRecord>();
    for (const item of [...pending, ...lsPending]) {
      if (item?.eventId) mergedMap.set(item.eventId, item);
    }
    const allPending = Array.from(mergedMap.values()).sort(
      (a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)
    );
    if (allPending.length === 0) return 0;

    let flushed = 0;
    let hadTransientFailure = false;
    const remainingMap = new Map(mergedMap);
    const timeoutMs = options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS;

    for (const ev of allPending) {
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
              metadata: ev.metadata,
            }),
            keepalive: true,
          },
          timeoutMs
        );
        const { outcome } = await classifySyncHttpResponse(res);

        if (outcome === "confirmed" || outcome === "permanent_invalid") {
          if (isIndexedDbSupported()) {
            try {
              const dbDel = await openOfflineDb();
              await new Promise<void>((resolve) => {
                const tx = dbDel.transaction(STORE_PENDING_EVENTS, "readwrite");
                tx.objectStore(STORE_PENDING_EVENTS).delete(ev.eventId);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
              });
              dbDel.close();
            } catch {
              // Ignore
            }
          }
          remainingMap.delete(ev.eventId);
          if (outcome === "confirmed") flushed++;
        } else {
          hadTransientFailure = true;
          break;
        }
      } catch {
        hadTransientFailure = true;
        break;
      }
    }

    const remainingList = Array.from(remainingMap.values());
    if (remainingList.length === 0) {
      lsRemove("menuz_pending_events_ls");
    } else {
      lsSet("menuz_pending_events_ls", remainingList);
      if (hadTransientFailure) {
        requestBackgroundQueueSync();
      }
    }

    return flushed;
  })();

  try {
    return await activeEventsFlush;
  } finally {
    activeEventsFlush = null;
  }
}

export async function sendOrQueueAnalyticsEvent(
  payload: {
    eventId: string;
    tenantId: string;
    eventType: "menu_scan" | "order_submit" | "pwa_install";
    metadata?: Record<string, string>;
    occurredAt?: string;
  },
  options?: { timeoutMs?: number }
): Promise<boolean> {
  const occurredAt = payload.occurredAt ?? new Date().toISOString();
  const metadata = payload.metadata ?? {};

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    await enqueuePendingAnalyticsEvent({
      eventId: payload.eventId,
      tenantId: payload.tenantId,
      eventType: payload.eventType,
      metadata,
      occurredAt,
      createdAt: Date.now(),
    });
    return false;
  }

  try {
    const res = await fetchWithSyncTimeout(
      "/api/analytics/event",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: payload.tenantId,
          eventType: payload.eventType,
          eventId: payload.eventId,
          occurredAt,
          metadata,
        }),
        keepalive: true,
      },
      options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS
    );
    const { outcome } = await classifySyncHttpResponse(res);
    if (outcome === "confirmed") return true;
    if (outcome === "transient") {
      await enqueuePendingAnalyticsEvent({
        eventId: payload.eventId,
        tenantId: payload.tenantId,
        eventType: payload.eventType,
        metadata,
        occurredAt,
        createdAt: Date.now(),
      });
    }
    return false;
  } catch {
    await enqueuePendingAnalyticsEvent({
      eventId: payload.eventId,
      tenantId: payload.tenantId,
      eventType: payload.eventType,
      metadata,
      occurredAt,
      createdAt: Date.now(),
    });
    return false;
  }
}

export async function enqueuePendingMenuFeedback(
  record: PendingMenuFeedbackRecord
): Promise<void> {
  const lsQueue =
    lsGet<PendingMenuFeedbackRecord[]>("menuz_pending_feedback_ls") ?? [];
  const nextLs = [
    record,
    ...lsQueue.filter(
      (x) => x.clientSubmissionId !== record.clientSubmissionId
    ),
  ].slice(0, MAX_PENDING_QUEUE_ITEMS);
  lsSet("menuz_pending_feedback_ls", nextLs);

  if (isIndexedDbSupported()) {
    try {
      const db = await openOfflineDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_PENDING_FEEDBACK, "readwrite");
        const store = tx.objectStore(STORE_PENDING_FEEDBACK);
        store.put(record);
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          const all =
            (getAllReq.result as PendingMenuFeedbackRecord[]) ?? [];
          if (all.length > MAX_PENDING_QUEUE_ITEMS) {
            all.sort((a, b) => b.createdAt - a.createdAt);
            for (const stale of all.slice(MAX_PENDING_QUEUE_ITEMS)) {
              store.delete(stale.clientSubmissionId);
            }
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // LocalStorage fallback retains record
    }
  }

  requestBackgroundQueueSync();
}

let activeFeedbackFlush: Promise<number> | null = null;

export async function flushPendingMenuFeedback(options?: {
  timeoutMs?: number;
}): Promise<number> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
  if (activeFeedbackFlush) return activeFeedbackFlush;

  activeFeedbackFlush = (async () => {
    let pending: PendingMenuFeedbackRecord[] = [];
    if (isIndexedDbSupported()) {
      try {
        const db = await openOfflineDb();
        pending = await new Promise<PendingMenuFeedbackRecord[]>(
          (resolve, reject) => {
            const tx = db.transaction(STORE_PENDING_FEEDBACK, "readonly");
            const req = tx.objectStore(STORE_PENDING_FEEDBACK).getAll();
            req.onsuccess = () =>
              resolve((req.result as PendingMenuFeedbackRecord[]) ?? []);
            req.onerror = () => reject(req.error);
          }
        );
        db.close();
      } catch {
        pending = [];
      }
    }

    const lsPending =
      lsGet<PendingMenuFeedbackRecord[]>("menuz_pending_feedback_ls") ?? [];
    const mergedMap = new Map<string, PendingMenuFeedbackRecord>();
    for (const item of [...pending, ...lsPending]) {
      if (item?.clientSubmissionId) {
        mergedMap.set(item.clientSubmissionId, item);
      }
    }
    const allPending = Array.from(mergedMap.values()).sort(
      (a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)
    );
    if (allPending.length === 0) return 0;

    let flushed = 0;
    let hadTransientFailure = false;
    const remainingMap = new Map(mergedMap);
    const timeoutMs = options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS;

    for (const fb of allPending) {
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
              comment: fb.comment,
              customerPhone: fb.customerPhone,
              shareChannel: fb.shareChannel ?? null,
              occurredAt: fb.occurredAt,
            }),
          },
          timeoutMs
        );
        const { outcome } = await classifySyncHttpResponse(res);

        if (outcome === "confirmed" || outcome === "permanent_invalid") {
          if (isIndexedDbSupported()) {
            try {
              const dbDel = await openOfflineDb();
              await new Promise<void>((resolve) => {
                const tx = dbDel.transaction(
                  STORE_PENDING_FEEDBACK,
                  "readwrite"
                );
                tx.objectStore(STORE_PENDING_FEEDBACK).delete(
                  fb.clientSubmissionId
                );
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
              });
              dbDel.close();
            } catch {
              // Ignore
            }
          }
          remainingMap.delete(fb.clientSubmissionId);
          if (outcome === "confirmed") flushed++;
        } else {
          hadTransientFailure = true;
          break;
        }
      } catch {
        hadTransientFailure = true;
        break;
      }
    }

    const remainingList = Array.from(remainingMap.values());
    if (remainingList.length === 0) {
      lsRemove("menuz_pending_feedback_ls");
    } else {
      lsSet("menuz_pending_feedback_ls", remainingList);
      if (hadTransientFailure) {
        requestBackgroundQueueSync();
      }
    }

    return flushed;
  })();

  try {
    return await activeFeedbackFlush;
  } finally {
    activeFeedbackFlush = null;
  }
}

/**
 * Reconciles LocalStorage mirrors after Service Worker Background Sync flushes IndexedDB.
 */
export async function reconcileOfflineMirrorsAfterSwSync(): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    const [idbEvents, idbFeedback] = await Promise.all([
      new Promise<PendingAnalyticsEventRecord[]>((resolve) => {
        const tx = db.transaction(STORE_PENDING_EVENTS, "readonly");
        const req = tx.objectStore(STORE_PENDING_EVENTS).getAll();
        req.onsuccess = () =>
          resolve((req.result as PendingAnalyticsEventRecord[]) ?? []);
        req.onerror = () => resolve([]);
      }),
      new Promise<PendingMenuFeedbackRecord[]>((resolve) => {
        const tx = db.transaction(STORE_PENDING_FEEDBACK, "readonly");
        const req = tx.objectStore(STORE_PENDING_FEEDBACK).getAll();
        req.onsuccess = () =>
          resolve((req.result as PendingMenuFeedbackRecord[]) ?? []);
        req.onerror = () => resolve([]);
      }),
    ]);
    db.close();

    if (idbEvents.length === 0) {
      lsRemove("menuz_pending_events_ls");
    } else {
      lsSet("menuz_pending_events_ls", idbEvents);
    }

    if (idbFeedback.length === 0) {
      lsRemove("menuz_pending_feedback_ls");
    } else {
      lsSet("menuz_pending_feedback_ls", idbFeedback);
    }
  } catch {
    // Preserve existing LocalStorage backup on IDB read error
  }
}

export async function submitOrQueueMenuFeedback(
  payload: {
    clientSubmissionId: string;
    tenantId: string;
    rating: number;
    comment?: string | null;
    customerPhone?: string | null;
    shareChannel?: "whatsapp" | "sms" | null;
  },
  options?: { timeoutMs?: number }
): Promise<{ status: "sent" | "queued" | "error"; error?: string }> {
  const occurredAt = new Date().toISOString();
  const comment = payload.comment?.trim() ? payload.comment.trim() : null;
  const customerPhone = payload.customerPhone?.trim()
    ? payload.customerPhone.trim()
    : null;
  const shareChannel =
    payload.shareChannel === "whatsapp" || payload.shareChannel === "sms"
      ? payload.shareChannel
      : null;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    await enqueuePendingMenuFeedback({
      clientSubmissionId: payload.clientSubmissionId,
      tenantId: payload.tenantId,
      rating: payload.rating,
      comment,
      customerPhone,
      shareChannel,
      occurredAt,
      createdAt: Date.now(),
    });
    return { status: "queued" };
  }

  try {
    const res = await fetchWithSyncTimeout(
      "/api/menu-feedback",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: payload.tenantId,
          clientSubmissionId: payload.clientSubmissionId,
          rating: payload.rating,
          comment,
          customerPhone,
          shareChannel,
          occurredAt,
        }),
      },
      options?.timeoutMs ?? SYNC_REQUEST_TIMEOUT_MS
    );

    const { outcome, errorMessage } = await classifySyncHttpResponse(res);
    if (outcome === "confirmed") {
      return { status: "sent" };
    }
    if (outcome === "transient") {
      await enqueuePendingMenuFeedback({
        clientSubmissionId: payload.clientSubmissionId,
        tenantId: payload.tenantId,
        rating: payload.rating,
        comment,
        customerPhone,
        shareChannel,
        occurredAt,
        createdAt: Date.now(),
      });
      return { status: "queued" };
    }

    return {
      status: "error",
      error: errorMessage || "تعذر إرسال التقييم حالياً",
    };
  } catch {
    await enqueuePendingMenuFeedback({
      clientSubmissionId: payload.clientSubmissionId,
      tenantId: payload.tenantId,
      rating: payload.rating,
      comment,
      customerPhone,
      shareChannel,
      occurredAt,
      createdAt: Date.now(),
    });
    return { status: "queued" };
  }
}

function hasImagePathTraversal(pathname: string): boolean {
  return /(?:^|\/)\.\.(?:\/|$)/.test(pathname) || /%2e%2e/i.test(pathname);
}

function isPrivateOrLoopbackImageHost(hostname: string): boolean {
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

function isSameOriginPublicImagePath(pathname: string): boolean {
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

function hasNonImageDocumentExtension(pathname: string): boolean {
  return /\.(?:html?|xhtml|js|mjs|cjs|css|json|xml|txt|csv|pdf|zip|tar|gz|wasm|map|php|asp|aspx|jsp)$/i.test(
    pathname || ""
  );
}

function isTrustedSupabasePublicMediaUrl(url: URL): boolean {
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
  return /\.(?:png|jpe?g|webp|avif|gif|svg)$/i.test(lowerPath);
}

function isTrustedAllowlistedExternalImageUrl(url: URL): boolean {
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

/**
 * Mirrors `classifyPublicImageTarget` in `public/sw.js` with identical allowlist rules:
 * - Same-origin public image paths: eligible for visible `basic` caching (`allowOpaque: false`).
 * - Supabase public `menus-media` bucket & `TRUSTED_PUBLIC_IMAGE_HOSTS` over default HTTPS:
 *   eligible for `cors` or `opaque` caching (`allowOpaque: true`).
 * - Arbitrary untrusted HTTPS hosts, signed URLs, private routes, or URLs with sensitive tokens:
 *   strictly rejected (`safe: false, allowOpaque: false`).
 */
export function isSafePrewarmImageUrl(rawUrl: string): {
  safe: boolean;
  allowOpaque: boolean;
  isExternalHttps: boolean;
} {
  try {
    const base =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://menuz.local";
    const parsed = new URL(rawUrl, base);
    if (parsed.username || parsed.password) {
      return { safe: false, allowOpaque: false, isExternalHttps: false };
    }
    for (const [k] of parsed.searchParams.entries()) {
      if (SENSITIVE_IMAGE_QUERY_KEYS.has(k.toLowerCase())) {
        return { safe: false, allowOpaque: false, isExternalHttps: false };
      }
    }
    if (hasImagePathTraversal(parsed.pathname)) {
      return { safe: false, allowOpaque: false, isExternalHttps: false };
    }

    const isSameOrigin = parsed.origin === base;
    if (isSameOrigin) {
      if (!isSameOriginPublicImagePath(parsed.pathname)) {
        return { safe: false, allowOpaque: false, isExternalHttps: false };
      }
      return { safe: true, allowOpaque: false, isExternalHttps: false };
    }

    if (
      parsed.protocol !== "https:" ||
      (parsed.port !== "" && parsed.port !== "443") ||
      isPrivateOrLoopbackImageHost(parsed.hostname)
    ) {
      return { safe: false, allowOpaque: false, isExternalHttps: false };
    }

    if (
      isTrustedSupabasePublicMediaUrl(parsed) ||
      isTrustedAllowlistedExternalImageUrl(parsed)
    ) {
      return { safe: true, allowOpaque: true, isExternalHttps: true };
    }

    return { safe: false, allowOpaque: false, isExternalHttps: false };
  } catch {
    return { safe: false, allowOpaque: false, isExternalHttps: false };
  }
}

export function isCacheablePrewarmResponse(
  response: Response | null | undefined,
  allowOpaque: boolean
): boolean {
  if (!response || response.type === "error") return false;
  if (response.type === "opaque") {
    return Boolean(allowOpaque && response.status === 0);
  }
  if (response.type !== "basic" && response.type !== "cors") {
    return false;
  }
  if (!response.ok || response.status !== 200) return false;
  const cc = response.headers?.get?.("Cache-Control") || "";
  if (/\b(private|no-store)\b/i.test(cc)) return false;
  const ct = (response.headers?.get?.("Content-Type") || "").trim();
  if (!/^image\/[a-z0-9.+-]+/i.test(ct)) return false;
  return true;
}

/**
 * Warms a tenant-scoped Cache Storage bucket with same-origin, Supabase public media,
 * and allowlisted trusted public HTTPS menu images (including `opaque` responses ONLY
 * for allowlisted trusted hosts when CORS is absent) so item cards, logos, and covers
 * render smoothly when offline.
 */
export async function prewarmTenantImageCache(
  tenantKey: string,
  urls: Array<string | null | undefined>
): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;

  const safeKey = tenantKey.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeKey) return;

  const uniqueUrls = Array.from(
    new Set(
      urls
        .map((u) => (u || "").trim())
        .filter((u) => u.length > 0 && isSafePrewarmImageUrl(u).safe)
        .slice(0, 48)
    )
  );
  if (uniqueUrls.length === 0) return;

  try {
    const cacheName = `menuz-tenant-media-${safeKey}`;
    const cache = await caches.open(cacheName);
    await Promise.allSettled(
      uniqueUrls.map(async (rawUrl) => {
        const meta = isSafePrewarmImageUrl(rawUrl);
        if (!meta.safe) return;
        const existing = await cache.match(rawUrl);
        if (existing) return;

        let shouldFallbackToNoCors = false;
        try {
          const res = await fetch(rawUrl, {
            mode: "cors",
            credentials: "omit",
          });
          if (isCacheablePrewarmResponse(res, meta.allowOpaque)) {
            await cache.put(rawUrl, res.clone());
            return;
          }
          // Never bypass a visible response that failed status, MIME, or Cache-Control checks
          if (!res || res.type === "error") {
            shouldFallbackToNoCors = true;
          }
        } catch {
          // If an allowlisted external public HTTPS image lacks CORS headers, fall back to `no-cors`
          shouldFallbackToNoCors = true;
        }

        if (shouldFallbackToNoCors && meta.allowOpaque) {
          try {
            const opaqueRes = await fetch(rawUrl, {
              mode: "no-cors",
              credentials: "omit",
            });
            if (isCacheablePrewarmResponse(opaqueRes, true)) {
              await cache.put(rawUrl, opaqueRes.clone());
            }
          } catch {
            // Ignore unreachable image silently
          }
        }
      })
    );

    const keys = await cache.keys();
    if (keys.length > MAX_TENANT_IMAGE_ENTRIES) {
      const excess = keys.slice(0, keys.length - MAX_TENANT_IMAGE_ENTRIES);
      await Promise.all(excess.map((req) => cache.delete(req)));
    }
  } catch {
    // Ignore CacheStorage quota errors
  }
}
