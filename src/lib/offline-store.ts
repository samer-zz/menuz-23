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
const RESTORABLE_ORDER_TTL_MS = 30 * 60 * 1000;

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
 * Note: Safari/iOS and Firefox do not implement the Web Background Sync API; on those
 * browsers, queued analytics & feedback flush automatically on `online`, `visibilitychange`,
 * or next menu page visit.
 */
function requestBackgroundQueueSync(): void {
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
        if (currentCart.length === 0 && (!snapshot || snapshot.cart.length === 0)) {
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
  if (!candidate || !Array.isArray(candidate.cart) || candidate.cart.length === 0) {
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
  // Mirror pending queue in LocalStorage as fallback when IDB is unavailable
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

export async function flushPendingAnalyticsEvents(): Promise<number> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;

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
  const allPending = Array.from(mergedMap.values());
  if (allPending.length === 0) return 0;

  let flushed = 0;
  const remainingLs = [...lsPending];

  for (const ev of allPending) {
    try {
      const res = await fetch("/api/analytics/event", {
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
      });
      if (
        res.ok ||
        (res.status >= 400 && res.status < 500 && res.status !== 429)
      ) {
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
        const idx = remainingLs.findIndex((x) => x.eventId === ev.eventId);
        if (idx >= 0) remainingLs.splice(idx, 1);
        if (res.ok) flushed++;
      }
    } catch {
      break;
    }
  }

  if (remainingLs.length === 0) {
    lsRemove("menuz_pending_events_ls");
  } else {
    lsSet("menuz_pending_events_ls", remainingLs);
  }

  return flushed;
}

export async function sendOrQueueAnalyticsEvent(payload: {
  eventId: string;
  tenantId: string;
  eventType: "menu_scan" | "order_submit" | "pwa_install";
  metadata?: Record<string, string>;
  occurredAt?: string;
}): Promise<boolean> {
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
    const res = await fetch("/api/analytics/event", {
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
    });
    if (res.ok) return true;
    if (res.status >= 500 || res.status === 429) {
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

export async function flushPendingMenuFeedback(): Promise<number> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;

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
  const allPending = Array.from(mergedMap.values());
  if (allPending.length === 0) return 0;

  let flushed = 0;
  const remainingLs = [...lsPending];

  for (const fb of allPending) {
    try {
      const res = await fetch("/api/menu-feedback", {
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
      });
      if (
        res.ok ||
        (res.status >= 400 && res.status < 500 && res.status !== 429)
      ) {
        if (isIndexedDbSupported()) {
          try {
            const dbDel = await openOfflineDb();
            await new Promise<void>((resolve) => {
              const tx = dbDel.transaction(STORE_PENDING_FEEDBACK, "readwrite");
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
        const idx = remainingLs.findIndex(
          (x) => x.clientSubmissionId === fb.clientSubmissionId
        );
        if (idx >= 0) remainingLs.splice(idx, 1);
        if (res.ok) flushed++;
      }
    } catch {
      break;
    }
  }

  if (remainingLs.length === 0) {
    lsRemove("menuz_pending_feedback_ls");
  } else {
    lsSet("menuz_pending_feedback_ls", remainingLs);
  }

  return flushed;
}

export async function submitOrQueueMenuFeedback(payload: {
  clientSubmissionId: string;
  tenantId: string;
  rating: number;
  comment?: string | null;
  customerPhone?: string | null;
  shareChannel?: "whatsapp" | "sms" | null;
}): Promise<{ status: "sent" | "queued" | "error"; error?: string }> {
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
    const res = await fetch("/api/menu-feedback", {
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
    });
    if (res.ok) {
      return { status: "sent" };
    }
    if (res.status >= 500 || res.status === 429) {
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
    const data = await res.json().catch(() => null);
    return {
      status: "error",
      error: data?.error || "تعذر إرسال التقييم حالياً",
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

/**
 * Warms a tenant-scoped Cache Storage bucket with same-origin / Supabase / menu images
 * so item cards, logos, and covers render smoothly when offline.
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
        .filter(
          (u) =>
            u.length > 0 &&
            (u.startsWith("https://") || u.startsWith("/")) &&
            !u.startsWith("/api/admin") &&
            !u.startsWith("/api/auth")
        )
        .slice(0, 48)
    )
  );
  if (uniqueUrls.length === 0) return;

  try {
    const cache = await caches.open(`menuz-tenant-media-${safeKey}`);
    await Promise.allSettled(
      uniqueUrls.map(async (rawUrl) => {
        try {
          const existing = await cache.match(rawUrl);
          if (existing) return;
          const res = await fetch(rawUrl, {
            mode: "cors",
            credentials: "omit",
          });
          if (res.ok) {
            await cache.put(rawUrl, res.clone());
          }
        } catch {
          // Ignore CORS-blocked third-party URLs silently
        }
      })
    );
  } catch {
    // Ignore CacheStorage quota errors
  }
}
