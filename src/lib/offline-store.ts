import type {
  CartItem,
  Category,
  MenuItem,
  Offer,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";
import { buildCartLineId } from "@/lib/menu-variants";

const DB_NAME = "menuz_offline_v1";
const DB_VERSION = 3;
const STORE_MENUS = "menus";
const STORE_CARTS = "carts";
const STORE_PENDING_EVENTS = "pending_events";
const STORE_PENDING_FEEDBACK = "pending_feedback";

const MAX_CACHED_MENUS = 10;
const MAX_PENDING_QUEUE_ITEMS = 120;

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

export interface OfflineCartSnapshot {
  tenantId: string;
  updatedAt: number;
  cart: CartItem[];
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
  occurredAt: string;
  createdAt: number;
}

function isIndexedDbSupported(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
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

export async function saveOfflineMenuSnapshot(
  snapshot: OfflineMenuSnapshot
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MENUS, "readwrite");
      const store = tx.objectStore(STORE_MENUS);
      store.put(snapshot);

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
    // Non-fatal in private browsing / quota exhaustion
  }
}

export async function loadOfflineMenuSnapshot(
  tenantId: string
): Promise<OfflineMenuSnapshot | null> {
  if (!isIndexedDbSupported()) return null;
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
    return result;
  } catch {
    return null;
  }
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
  if (!isIndexedDbSupported()) return [];
  try {
    const db = await openOfflineDb();
    const all = await new Promise<OfflineMenuSnapshot[]>((resolve, reject) => {
      const tx = db.transaction(STORE_MENUS, "readonly");
      const req = tx.objectStore(STORE_MENUS).getAll();
      req.onsuccess = () => resolve((req.result as OfflineMenuSnapshot[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return all
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => ({
        tenantId: s.tenantId,
        slug: s.slug,
        nameAr: s.tenant.name_ar,
        updatedAt: s.updatedAt,
        itemsCount: s.items.length,
      }));
  } catch {
    return [];
  }
}

export async function saveOfflineCart(
  tenantId: string,
  cart: CartItem[]
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CARTS, "readwrite");
      const store = tx.objectStore(STORE_CARTS);
      if (cart.length === 0) {
        store.delete(tenantId);
      } else {
        const entry: OfflineCartSnapshot = {
          tenantId,
          updatedAt: Date.now(),
          cart,
        };
        store.put(entry);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback to localStorage handled by caller if needed
  }
}

export async function loadOfflineCart(tenantId: string): Promise<CartItem[]> {
  if (!isIndexedDbSupported()) return [];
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
    const rawCart = result?.cart ?? [];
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
  } catch {
    return [];
  }
}

export async function enqueuePendingAnalyticsEvent(
  record: PendingAnalyticsEventRecord
): Promise<void> {
  if (!isIndexedDbSupported()) return;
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
    // Non-fatal
  }
}

export async function flushPendingAnalyticsEvents(): Promise<number> {
  if (!isIndexedDbSupported()) return 0;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
  try {
    const db = await openOfflineDb();
    const pending = await new Promise<PendingAnalyticsEventRecord[]>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_PENDING_EVENTS, "readonly");
        const req = tx.objectStore(STORE_PENDING_EVENTS).getAll();
        req.onsuccess = () =>
          resolve((req.result as PendingAnalyticsEventRecord[]) ?? []);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    if (pending.length === 0) return 0;

    let flushed = 0;
    for (const ev of pending) {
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
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
          const dbDel = await openOfflineDb();
          await new Promise<void>((resolve) => {
            const tx = dbDel.transaction(STORE_PENDING_EVENTS, "readwrite");
            tx.objectStore(STORE_PENDING_EVENTS).delete(ev.eventId);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
          dbDel.close();
          if (res.ok) flushed++;
        }
      } catch {
        break;
      }
    }
    return flushed;
  } catch {
    return 0;
  }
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
  if (!isIndexedDbSupported()) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_FEEDBACK, "readwrite");
      const store = tx.objectStore(STORE_PENDING_FEEDBACK);
      store.put(record);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as PendingMenuFeedbackRecord[]) ?? [];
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
    // Non-fatal
  }
}

export async function flushPendingMenuFeedback(): Promise<number> {
  if (!isIndexedDbSupported()) return 0;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;
  try {
    const db = await openOfflineDb();
    const pending = await new Promise<PendingMenuFeedbackRecord[]>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_PENDING_FEEDBACK, "readonly");
        const req = tx.objectStore(STORE_PENDING_FEEDBACK).getAll();
        req.onsuccess = () =>
          resolve((req.result as PendingMenuFeedbackRecord[]) ?? []);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    if (pending.length === 0) return 0;

    let flushed = 0;
    for (const fb of pending) {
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
            occurredAt: fb.occurredAt,
          }),
        });
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
          const dbDel = await openOfflineDb();
          await new Promise<void>((resolve) => {
            const tx = dbDel.transaction(STORE_PENDING_FEEDBACK, "readwrite");
            tx.objectStore(STORE_PENDING_FEEDBACK).delete(fb.clientSubmissionId);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
          dbDel.close();
          if (res.ok) flushed++;
        }
      } catch {
        break;
      }
    }
    return flushed;
  } catch {
    return 0;
  }
}

export async function submitOrQueueMenuFeedback(payload: {
  clientSubmissionId: string;
  tenantId: string;
  rating: number;
  comment?: string | null;
  customerPhone?: string | null;
}): Promise<{ status: "sent" | "queued" | "error"; error?: string }> {
  const occurredAt = new Date().toISOString();
  const comment = payload.comment?.trim() ? payload.comment.trim() : null;
  const customerPhone = payload.customerPhone?.trim()
    ? payload.customerPhone.trim()
    : null;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    await enqueuePendingMenuFeedback({
      clientSubmissionId: payload.clientSubmissionId,
      tenantId: payload.tenantId,
      rating: payload.rating,
      comment,
      customerPhone,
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
      occurredAt,
      createdAt: Date.now(),
    });
    return { status: "queued" };
  }
}

/**
 * Warms a tenant-scoped Cache Storage bucket with same-origin / Supabase menu images
 * so item cards and logos still render when the customer goes offline.
 */
export async function prewarmTenantImageCache(
  tenantId: string,
  urls: Array<string | null | undefined>
): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  const uniqueUrls = Array.from(
    new Set(
      urls
        .filter((u): u is string => Boolean(u && u.trim()))
        .slice(0, 36)
    )
  );
  if (uniqueUrls.length === 0) return;

  try {
    const cache = await caches.open(`menuz-tenant-media-${tenantId}`);
    await Promise.allSettled(
      uniqueUrls.map(async (rawUrl) => {
        try {
          const existing = await cache.match(rawUrl);
          if (existing) return;
          const res = await fetch(rawUrl, { mode: "cors", credentials: "omit" });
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
