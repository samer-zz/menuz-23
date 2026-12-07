"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  X,
  LayoutGrid,
  List,
  BookOpen,
  Sparkles,
  Flame,
  MapPin,
  Phone,
  MessageCircle,
  MessageSquare,
  Bell,
  BellRing,
  Copy,
  Check,
  Truck,
  Store,
  Wallet as WalletIcon,
  Banknote,
  Sun,
  Moon,
  Instagram,
  Facebook,
  AlertTriangle,
  ChevronLeft,
  UtensilsCrossed,
  ImagePlus,
  RotateCcw,
  Lock,
  Home,
} from "lucide-react";
import type {
  CartItem,
  Category,
  ItemBadge,
  MenuItem,
  MenuItemVariant,
  MenuViewMode,
  Offer,
  PaymentMethod,
  SelectedModifierSummary,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";
import { useApp } from "@/components/providers/theme-provider";
import { MenuzLogo, SamerzLogo } from "@/components/ui/brand-logo";
import {
  PwaInstallButton,
  PwaOnboardingHint,
} from "@/components/pwa/install-button";
import {
  ThankYouFeedbackModal,
  type PostShareSession,
} from "@/components/menu/thank-you-feedback-modal";
import { ItemOptionsSheet } from "@/components/menu/item-options-sheet";
import {
  buildSmsUrl,
  buildWhatsAppUrl,
  cn,
  formatArabicDate,
  formatInvoiceMessage,
  formatPrice,
  generateClientUuid,
} from "@/lib/utils";
import {
  buildCartLineId,
  formatCartItemCustomizations,
  getItemPriceDisplayInfo,
  isItemEffectivelyAvailable,
} from "@/lib/menu-variants";
import { getMenuItemImageUrl } from "@/lib/demo-menu-images";
import {
  buildTenantIconUrl,
  buildTenantManifestUrl,
  computeTenantAssetVersion,
} from "@/lib/pwa-version";
import {
  flushPendingAnalyticsEvents,
  flushPendingMenuFeedback,
  loadOfflineCart,
  loadOfflineMenuSnapshot,
  loadRestorableOrderSnapshot,
  loadTenantViewMode,
  prewarmTenantImageCache,
  reconcileOfflineMirrorsAfterSwSync,
  saveOfflineCart,
  saveOfflineMenuSnapshot,
  saveRestorableOrderSnapshot,
  saveTenantViewMode,
  sendOrQueueAnalyticsEvent,
  type RestorableOrderPayload,
} from "@/lib/offline-store";
import { createClient } from "@/lib/supabase/client";
import { resolveTenantTheme, hexWithAlpha } from "@/lib/theme-colors";
import { copyTextToClipboard } from "@/lib/clipboard";
import { arDictionary } from "@/lib/i18n/ar";

interface PublicMenuProps {
  tenant: Tenant;
  categories: Category[];
  items: MenuItem[];
  offers: Offer[];
  wallets: Wallet[];
  initialNotifications: TenantNotification[];
}

interface RestorableOrderSnapshot {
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

const BADGE_STYLES: Record<ItemBadge, string> = {
  best_seller: "bg-orange-500/90 text-white",
  new: "bg-emerald-500/90 text-white",
  limited_offer: "bg-amber-500/90 text-slate-950",
  unavailable: "bg-rose-600/90 text-white",
};

type SocialPlatform = "instagram" | "facebook" | "tiktok";

const SOCIAL_PLATFORM_LABELS: Record<SocialPlatform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};

/** Build a safe external profile URL from a stored handle or full URL. */
function buildSocialProfileUrl(
  platform: SocialPlatform,
  rawValue: string
): string | null {
  const value = rawValue.trim();
  if (!value) return null;
  if (value.startsWith("http://") || value.startsWith("https://")) {
    try {
      const parsed = new URL(value);
      const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
      const isTrustedHost =
        host === "instagram.com" ||
        host.endsWith(".instagram.com") ||
        host === "facebook.com" ||
        host.endsWith(".facebook.com") ||
        host === "tiktok.com" ||
        host.endsWith(".tiktok.com");
      // Reject unknown hosts — never link to unverified destinations.
      if (!isTrustedHost) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }
  const handle = value.replace(/^@+/, "");
  if (!handle) return null;
  if (platform === "instagram") return `https://instagram.com/${handle}`;
  if (platform === "facebook") return `https://facebook.com/${handle}`;
  return `https://www.tiktok.com/@${handle}`;
}

/** Short date-only label for offer validity (never throws on bad input). */
function formatOfferEndDate(dateStr: string): string | null {
  try {
    return new Intl.DateTimeFormat("ar-YE", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(dateStr));
  } catch {
    return null;
  }
}

/** Display only the stored handle — never invent account names. */
function deriveSocialHandleLabel(rawValue: string): string | null {
  const value = rawValue.trim();
  if (!value) return null;
  if (value.startsWith("http://") || value.startsWith("https://")) {
    try {
      const parsed = new URL(value);
      const lastSegment = parsed.pathname.split("/").filter(Boolean).pop();
      return lastSegment ? decodeURIComponent(lastSegment) : parsed.hostname.replace(/^www\./, "");
    } catch {
      return null;
    }
  }
  return value.replace(/^@+/, "");
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function upsertHeadLink(
  rel: string,
  href: string,
  extraAttrs?: Record<string, string>
) {
  if (typeof document === "undefined") return;
  const selector = extraAttrs?.sizes
    ? `link[rel='${rel}'][sizes='${extraAttrs.sizes}']`
    : `link[rel='${rel}']`;
  let link = document.querySelector<HTMLLinkElement>(selector);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  link.href = href;
  if (extraAttrs) {
    for (const [k, v] of Object.entries(extraAttrs)) {
      link.setAttribute(k, v);
    }
  }
}

export function PublicMenuClient({
  tenant,
  categories,
  items,
  offers,
  wallets,
  initialNotifications,
}: PublicMenuProps) {
  const router = useRouter();
  const { theme, toggleTheme, toast } = useApp();

  // Offline-capable hydrated data states (silent background caching — zero intrusive banners)
  const [liveTenant, setLiveTenant] = useState<Tenant>(tenant);
  const [liveCategories, setLiveCategories] = useState<Category[]>(categories);
  const [liveItems, setLiveItems] = useState<MenuItem[]>(items);
  const [liveOffers, setLiveOffers] = useState<Offer[]>(offers);
  const [liveWallets, setLiveWallets] = useState<Wallet[]>(wallets);
  const [notifications, setNotifications] =
    useState<TenantNotification[]>(initialNotifications);
  const [seenNotifIds, setSeenNotifIds] = useState<Set<string>>(
    () => new Set(initialNotifications.map((n) => n.id))
  );
  const [isOffline, setIsOffline] = useState(false);

  // Welcome splash screen (once per session per tenant)
  const [showSplash, setShowSplash] = useState<boolean>(true);

  // Browsing states
  const [viewMode, setViewMode] = useState<MenuViewMode>("cards");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [badgeFilter, setBadgeFilter] = useState<ItemBadge | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [storyOpen, setStoryOpen] = useState(false);

  // Notifications Portal state
  const [notifOpen, setNotifOpen] = useState(false);
  const notifButtonRef = useRef<HTMLButtonElement | null>(null);
  const notifPopoverRef = useRef<HTMLDivElement | null>(null);
  const [notifAnchor, setNotifAnchor] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 68, left: 16, width: 320, maxHeight: 420 });
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  // Cart & Checkout states
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<"cart" | "details">("cart");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderType, setOrderType] = useState<"pickup" | "delivery">(
    tenant.has_delivery ? "delivery" : "pickup"
  );
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    wallets.length > 0 ? "wallet" : "cash_on_delivery"
  );
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    wallets[0]?.id ?? ""
  );
  const [transactionRef, setTransactionRef] = useState("");
  const [notes, setNotes] = useState("");
  const [copiedAccount, setCopiedAccount] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Local-only payment proof image (never uploaded to server; WhatsApp only)
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const proofInputRef = useRef<HTMLInputElement | null>(null);

  // Post-share confirmation & thank-you modal state
  const [postShareOpen, setPostShareOpen] = useState(false);
  const [postShareSession, setPostShareSession] =
    useState<PostShareSession | null>(null);
  const [restorableOrder, setRestorableOrder] =
    useState<RestorableOrderSnapshot | null>(null);

  // Featured carousel auto-scroll & gesture tracking
  const featuredStripRef = useRef<HTMLDivElement | null>(null);
  const [featuredPaused, setFeaturedPaused] = useState(false);
  const featuredResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const pointerGestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    movedHorizontally: boolean;
  }>({ active: false, startX: 0, startY: 0, movedHorizontally: false });

  useEffect(() => {
    setMounted(true);
    const savedMode = loadTenantViewMode(tenant.id);
    if (savedMode) {
      setViewMode(savedMode);
    }
  }, [tenant.id]);

  // Sync live state whenever fresh server props arrive (e.g. after reconnect refresh), preserving `cart`
  useEffect(() => {
    setLiveTenant(tenant);
    setLiveCategories(categories);
    setLiveItems(items);
    setLiveOffers(offers);
    setLiveWallets(wallets);
    setNotifications(initialNotifications);
    if (
      wallets.length > 0 &&
      !wallets.some((w) => w.id === selectedWalletId)
    ) {
      setSelectedWalletId(wallets[0].id);
    }
  }, [
    tenant,
    categories,
    items,
    offers,
    wallets,
    initialNotifications,
    selectedWalletId,
  ]);

  // Resolve tenant brand palette dynamically with WCAG contrast guarantee
  const palette = useMemo(
    () => resolveTenantTheme(liveTenant, theme),
    [liveTenant, theme]
  );

  // Deterministic cache-busting token tied to tenant logo/colors/name/updated_at
  const assetVersion = useMemo(
    () =>
      computeTenantAssetVersion({
        id: liveTenant.id,
        logo_url: liveTenant.logo_url,
        primary_color: liveTenant.primary_color,
        accent_color: liveTenant.accent_color,
        background_color: liveTenant.background_color ?? null,
        name_ar: liveTenant.name_ar,
        name_en: liveTenant.name_en,
        updated_at: liveTenant.updated_at,
      }),
    [
      liveTenant.id,
      liveTenant.logo_url,
      liveTenant.primary_color,
      liveTenant.accent_color,
      liveTenant.background_color,
      liveTenant.name_ar,
      liveTenant.name_en,
      liveTenant.updated_at,
    ]
  );

  // Sync dynamic <head> manifest + icons (favicon 64, 192, apple-touch-icon 180) with cache-busting ?v=
  useEffect(() => {
    if (typeof document === "undefined" || !liveTenant.is_active) return;

    const manifestHref = buildTenantManifestUrl(liveTenant.slug, assetVersion);
    upsertHeadLink("manifest", manifestHref);
    upsertHeadLink(
      "icon",
      buildTenantIconUrl(liveTenant.slug, 64, assetVersion, "favicon"),
      { sizes: "64x64", type: "image/png" }
    );
    upsertHeadLink(
      "icon",
      buildTenantIconUrl(liveTenant.slug, 192, assetVersion, "any"),
      { sizes: "192x192", type: "image/png" }
    );
    upsertHeadLink(
      "apple-touch-icon",
      buildTenantIconUrl(liveTenant.slug, 180, assetVersion, "apple"),
      { sizes: "180x180" }
    );

    let metaTheme = document.querySelector<HTMLMetaElement>(
      "meta[name='theme-color']"
    );
    if (!metaTheme) {
      metaTheme = document.createElement("meta");
      metaTheme.name = "theme-color";
      document.head.appendChild(metaTheme);
    }
    metaTheme.content = palette.primary;
  }, [liveTenant.slug, liveTenant.is_active, assetVersion, palette.primary]);

  // Welcome Splash once per session per tenant (respects prefers-reduced-motion)
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setShowSplash(false);
      return;
    }
    const key = `menuz_splash_seen_${tenant.id}`;
    try {
      const alreadySeen =
        document.documentElement.dataset.menuzSplashSkip === "1" ||
        sessionStorage.getItem(key) === "1";
      if (alreadySeen) {
        setShowSplash(false);
        return;
      }
      sessionStorage.setItem(key, "1");
    } catch {
      // Private mode
    }
    const timer = setTimeout(() => {
      setShowSplash(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [tenant.id]);

  // Offline/Online listeners + IndexedDB snapshot + Pending Analytics/Feedback queue flush
  useEffect(() => {
    setIsOffline(!navigator.onLine);

    if (navigator.onLine) {
      void flushPendingAnalyticsEvents();
      void flushPendingMenuFeedback();
    }

    const handleOnline = () => {
      setIsOffline(false);
      void flushPendingAnalyticsEvents();
      void flushPendingMenuFeedback();
      router.refresh();
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void flushPendingAnalyticsEvents();
        void flushPendingMenuFeedback();
      }
    };
    const handlePageShow = () => {
      if (navigator.onLine) {
        void flushPendingAnalyticsEvents();
        void flushPendingMenuFeedback();
      }
    };
    const handleSwMessage = (ev: MessageEvent) => {
      if (ev.data && ev.data.type === "MENUZ_SW_QUEUE_FLUSHED") {
        void reconcileOfflineMirrorsAfterSwSync();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibility);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    if (navigator.onLine && items.length > 0) {
      saveOfflineMenuSnapshot({
        tenantId: tenant.id,
        slug: tenant.slug,
        updatedAt: Date.now(),
        tenant,
        categories,
        items,
        offers,
        wallets,
        notifications: initialNotifications,
      }).catch(() => {});

      prewarmTenantImageCache(tenant.slug || tenant.id, [
        tenant.logo_url,
        tenant.cover_url,
        ...items
          .slice(0, 36)
          .map((item) => getMenuItemImageUrl(item, tenant.slug)),
      ]).catch(() => {});
    } else if (!navigator.onLine && items.length === 0) {
      loadOfflineMenuSnapshot(tenant.id)
        .then((snap) => {
          if (snap) {
            setLiveTenant(snap.tenant);
            setLiveCategories(snap.categories);
            setLiveItems(snap.items);
            setLiveOffers(snap.offers);
            setLiveWallets(snap.wallets);
            setNotifications(snap.notifications);
          }
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibility);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [
    tenant,
    categories,
    items,
    offers,
    wallets,
    initialNotifications,
    router,
  ]);

  // Supabase Realtime channel for live tenant notifications (INSERT & DELETE, strictly tenant-scoped)
  useEffect(() => {
    if (!tenant?.id || !liveTenant.is_active) return;
    let supabaseClient: ReturnType<typeof createClient> | null = null;
    try {
      supabaseClient = createClient();
    } catch {
      return;
    }
    if (!supabaseClient) return;

    const channel = supabaseClient
      .channel(`tenant-notifs-${tenant.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `tenant_id=eq.${tenant.id}`,
        },
        (payload) => {
          const incoming = payload.new as TenantNotification;
          if (!incoming?.id) return;
          if (
            incoming.scheduled_for &&
            new Date(incoming.scheduled_for).getTime() > Date.now()
          ) {
            return;
          }
          if (
            incoming.expires_at &&
            new Date(incoming.expires_at).getTime() <= Date.now()
          ) {
            return;
          }
          setNotifications((prev) => {
            if (prev.some((n) => n.id === incoming.id)) return prev;
            return [incoming, ...prev];
          });
          toast(`🔔 ${incoming.title}`, "info");
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "notifications",
          filter: `tenant_id=eq.${tenant.id}`,
        },
        (payload) => {
          const deletedId = (payload.old as { id?: string })?.id;
          if (!deletedId) return;
          setNotifications((prev) => prev.filter((n) => n.id !== deletedId));
        }
      )
      .subscribe();

    return () => {
      void supabaseClient?.removeChannel(channel);
    };
  }, [tenant?.id, liveTenant.is_active, toast]);

  // Hydrate Cart from IndexedDB / localStorage
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const idbCart = await loadOfflineCart(tenant.id);
      if (!cancelled && idbCart.length > 0) {
        setCart(idbCart);
        setCartHydrated(true);
        return;
      }
      try {
        const raw = localStorage.getItem(`menuz_cart_${tenant.id}`);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw) as CartItem[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            setCart(
              parsed.map((entry) => ({
                ...entry,
                unitPrice:
                  typeof entry.unitPrice === "number"
                    ? entry.unitPrice
                    : Number(entry.item.price),
                cartLineId:
                  entry.cartLineId ||
                  buildCartLineId(entry.item.id, null, []),
              }))
            );
          }
        }
      } catch {
        // Ignore
      }
      if (!cancelled) setCartHydrated(true);
    })();
    loadRestorableOrderSnapshot(tenant.id)
      .then((savedSnap) => {
        if (!cancelled && savedSnap) {
          setRestorableOrder({
            cart: savedSnap.cart,
            orderType: savedSnap.orderType,
            deliveryAddress: savedSnap.deliveryAddress,
            customerName: savedSnap.customerName,
            customerPhone: savedSnap.customerPhone,
            paymentMethod: savedSnap.paymentMethod,
            selectedWalletId: savedSnap.selectedWalletId,
            transactionRef: savedSnap.transactionRef,
            notes: savedSnap.notes,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tenant.id]);

  // Persist Cart to IndexedDB + localStorage
  useEffect(() => {
    if (!cartHydrated) return;
    saveOfflineCart(tenant.id, cart).catch(() => {});
    try {
      if (cart.length === 0) {
        localStorage.removeItem(`menuz_cart_${tenant.id}`);
      } else {
        localStorage.setItem(`menuz_cart_${tenant.id}`, JSON.stringify(cart));
      }
    } catch {
      // Ignore quota
    }
  }, [cart, cartHydrated, tenant.id]);

  // Record Menu Scan once per session (offline-queued & deduplicated via eventId)
  useEffect(() => {
    if (!liveTenant.is_active) return;
    const key = `menuz_scanned_${tenant.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      const scanEventId = generateClientUuid();
      sessionStorage.setItem(key, scanEventId);
      const isPwa =
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone ===
          true;
      void sendOrQueueAnalyticsEvent({
        eventId: scanEventId,
        tenantId: tenant.id,
        eventType: "menu_scan",
        metadata: { source: isPwa ? "pwa" : "web" },
      });
    } catch {
      // Ignore private mode
    }
  }, [tenant.id, liveTenant.is_active]);

  // Cleanup local proof object URL
  useEffect(() => {
    return () => {
      if (proofPreviewUrl) {
        URL.revokeObjectURL(proofPreviewUrl);
      }
    };
  }, [proofPreviewUrl]);

  // Check tenant-scoped Web Push subscription status
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      return;
    }
    let cancelled = false;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then(async (sub) => {
        if (!sub || cancelled) {
          if (!cancelled) setPushSubscribed(false);
          return;
        }
        try {
          const res = await fetch(
            `/api/push/subscribe?tenantId=${encodeURIComponent(
              tenant.id
            )}&endpoint=${encodeURIComponent(sub.endpoint)}`
          );
          if (!res.ok) return;
          const data = await res.json();
          if (!cancelled) {
            setPushSubscribed(Boolean(data?.subscribed));
          }
        } catch {
          // Offline — preserve current indicator
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [tenant.id]);

  // Position & dismiss Notifications Portal cleanly inside viewport + safe areas
  const updateNotifPosition = useCallback(() => {
    if (typeof window === "undefined" || !notifButtonRef.current) return;
    const rect = notifButtonRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const desiredWidth = Math.min(340, vw - margin * 2);

    // Anchor near button left edge while staying strictly within [margin, vw - desiredWidth - margin]
    const clampedLeft = Math.max(
      margin,
      Math.min(rect.left, vw - desiredWidth - margin)
    );
    const top = Math.min(rect.bottom + 8, vh - 180);
    const maxHeight = Math.max(200, Math.min(440, vh - top - margin - 8));

    setNotifAnchor({
      top,
      left: clampedLeft,
      width: desiredWidth,
      maxHeight,
    });
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    updateNotifPosition();

    const onResizeOrScroll = () => updateNotifPosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (notifPopoverRef.current?.contains(target)) return;
      if (notifButtonRef.current?.contains(target)) return;
      setNotifOpen(false);
    };

    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown, { passive: true });

    return () => {
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [notifOpen, updateNotifPosition]);

  async function handleToggleWebPush() {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      setPushStatusMsg("متصفحك الحالي لا يدعم إشعارات الدفع (Web Push).");
      return;
    }

    setPushBusy(true);
    setPushStatusMsg(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      if (existing && pushSubscribed) {
        const unsubRes = await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tenantId: tenant.id,
            endpoint: existing.endpoint,
          }),
        });
        const unsubJson = await unsubRes.json().catch(() => null);
        if (unsubJson?.remainingTenantsCount === 0) {
          await existing.unsubscribe().catch(() => {});
        }
        setPushSubscribed(false);
        setPushStatusMsg("تم إيقاف إشعارات العروض لهذا المنيو.");
        return;
      }

      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setPushStatusMsg("يرجى السماح بالإشعارات من إعدادات المتصفح.");
        return;
      }

      const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidKey) {
        setPushStatusMsg(
          "الإشعارات داخل المنيو مفعّلة تلقائياً (دفع الخلفية قيد الإعداد)."
        );
        return;
      }

      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey:
            urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
        }));

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tenant.id,
          subscription: sub.toJSON(),
        }),
      });

      if (res.ok) {
        setPushSubscribed(true);
        setPushStatusMsg("تم تفعيل إشعارات العروض الفورية بنجاح!");
      } else {
        setPushStatusMsg("تعذر تفعيل الإشعارات حالياً، حاول لاحقاً.");
      }
    } catch {
      setPushStatusMsg("تعذر تفعيل الإشعارات حالياً.");
    } finally {
      setPushBusy(false);
    }
  }

  // Active scheduled offers
  const activeOffers = useMemo(() => {
    const now = Date.now();
    return liveOffers.filter((o) => {
      if (!o.is_active) return false;
      if (o.starts_at && new Date(o.starts_at).getTime() > now) return false;
      if (o.ends_at && new Date(o.ends_at).getTime() < now) return false;
      return true;
    });
  }, [liveOffers]);

  // Verified tenant social accounts stored in the tenant record only.
  const footerSocials = useMemo(() => {
    const candidates: [SocialPlatform, string | null][] = [
      ["instagram", liveTenant.instagram],
      ["facebook", liveTenant.facebook],
      ["tiktok", liveTenant.tiktok],
    ];
    const entries: { platform: SocialPlatform; url: string; handle: string }[] =
      [];
    for (const [platform, raw] of candidates) {
      if (!raw) continue;
      const url = buildSocialProfileUrl(platform, raw);
      if (!url) continue;
      const handle = deriveSocialHandleLabel(raw);
      entries.push({
        platform,
        url,
        handle: handle || SOCIAL_PLATFORM_LABELS[platform],
      });
    }
    return entries;
  }, [liveTenant.instagram, liveTenant.facebook, liveTenant.tiktok]);

  // Sorted categories
  const sortedCategories = useMemo(
    () =>
      [...liveCategories].sort(
        (a, b) =>
          (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
          (a.created_at || "").localeCompare(b.created_at || "")
      ),
    [liveCategories]
  );

  // Sorted items (within categories)
  const sortedItems = useMemo(
    () =>
      [...liveItems].sort(
        (a, b) =>
          (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
          (a.created_at || "").localeCompare(b.created_at || "")
      ),
    [liveItems]
  );

  // Featured items sorted independently by featured_sort_order
  const featuredItems = useMemo(
    () =>
      sortedItems
        .filter((i) => i.is_featured && isItemEffectivelyAvailable(i))
        .sort(
          (a, b) =>
            (a.featured_sort_order ?? a.sort_order ?? 0) -
              (b.featured_sort_order ?? b.sort_order ?? 0) ||
            (a.sort_order ?? 0) - (b.sort_order ?? 0)
        ),
    [sortedItems]
  );

  const availableBadges = useMemo(() => {
    const order: ItemBadge[] = ["best_seller", "new", "limited_offer"];
    const present = new Set<ItemBadge>();
    for (const item of sortedItems) {
      for (const b of item.badges || []) {
        if (b !== "unavailable") present.add(b);
      }
    }
    return order.filter((b) => present.has(b));
  }, [sortedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedItems.filter((item) => {
      const matchCat =
        activeCategory === "all" || item.category_id === activeCategory;
      if (!matchCat) return false;
      if (badgeFilter && !(item.badges || []).includes(badgeFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.ingredients ?? "").toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [sortedItems, activeCategory, badgeFilter, searchQuery]);

  const groupedCategoriesForDisplay = useMemo(() => {
    const groups = sortedCategories
      .map((cat) => ({
        cat,
        catItems: filteredItems.filter((i) => i.category_id === cat.id),
      }))
      .filter((g) => g.catItems.length > 0);

    const knownIds = new Set(sortedCategories.map((c) => c.id));
    const uncategorized = filteredItems.filter(
      (i) => !knownIds.has(i.category_id)
    );
    if (uncategorized.length > 0) {
      groups.push({
        cat: {
          id: "other",
          tenant_id: liveTenant.id,
          name: "أصناف أخرى",
          description: null,
          sort_order: 9999,
          is_active: true,
          created_at: "",
        },
        catItems: uncategorized,
      });
    }
    return groups;
  }, [sortedCategories, filteredItems, liveTenant.id]);

  const showCategoryGrouping =
    activeCategory === "all" && !searchQuery.trim() && !badgeFilter;

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !seenNotifIds.has(n.id)).length,
    [notifications, seenNotifIds]
  );

  // Featured Carousel Auto-Scroll:
  // - Respects prefers-reduced-motion
  // - Never blocks vertical page scrolling
  // - Reaches the VERY LAST item completely in RTL & LTR before wrapping back to 0
  const pauseFeaturedBriefly = useCallback((resumeAfterMs?: number) => {
    setFeaturedPaused(true);
    if (featuredResumeTimerRef.current) {
      clearTimeout(featuredResumeTimerRef.current);
      featuredResumeTimerRef.current = null;
    }
    if (resumeAfterMs && resumeAfterMs > 0) {
      featuredResumeTimerRef.current = setTimeout(() => {
        setFeaturedPaused(false);
      }, resumeAfterMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (featuredResumeTimerRef.current) {
        clearTimeout(featuredResumeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (featuredItems.length <= 1 || featuredPaused) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const interval = setInterval(() => {
      const node = featuredStripRef.current;
      if (!node) return;
      const maxScroll = node.scrollWidth - node.clientWidth;
      if (maxScroll <= 6) return;

      const currentAbs = Math.abs(node.scrollLeft);
      // Only loop back to start AFTER we have already reached the end!
      if (currentAbs >= maxScroll - 4) {
        node.scrollTo({ left: 0, behavior: "smooth" });
        return;
      }

      const firstCard = node.firstElementChild as HTMLElement | null;
      const cardStep = firstCard
        ? Math.max(170, firstCard.offsetWidth + 12)
        : 210;
      const nextAbs = Math.min(maxScroll, currentAbs + cardStep);
      const isRtl = getComputedStyle(node).direction === "rtl";
      const targetLeft = isRtl ? -nextAbs : nextAbs;
      node.scrollTo({ left: targetLeft, behavior: "smooth" });
    }, 3400);

    return () => clearInterval(interval);
  }, [featuredItems.length, featuredPaused]);

  // Cart Helpers (supporting multi-size & modifier combinations via cartLineId)
  const addConfiguredToCart = useCallback(
    (payload: {
      item: MenuItem;
      quantity: number;
      unitPrice: number;
      cartLineId: string;
      selectedVariant: MenuItemVariant | null;
      selectedModifiers: SelectedModifierSummary[];
    }) => {
      if (!isItemEffectivelyAvailable(payload.item)) return;
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.cartLineId === payload.cartLineId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            quantity: next[idx].quantity + payload.quantity,
            unitPrice: payload.unitPrice,
          };
          return next;
        }
        return [
          ...prev,
          {
            cartLineId: payload.cartLineId,
            item: payload.item,
            quantity: payload.quantity,
            unitPrice: payload.unitPrice,
            selectedVariant: payload.selectedVariant,
            selectedModifiers: payload.selectedModifiers,
          },
        ];
      });
    },
    []
  );

  const quickAddPlainItem = useCallback(
    (item: MenuItem) => {
      if (!isItemEffectivelyAvailable(item)) return;
      const priceInfo = getItemPriceDisplayInfo(item);
      if (priceInfo.hasOptions) {
        openItemDetail(item);
        return;
      }
      const lineId = buildCartLineId(item.id, null, []);
      addConfiguredToCart({
        item,
        quantity: 1,
        unitPrice: Number(item.price),
        cartLineId: lineId,
        selectedVariant: null,
        selectedModifiers: [],
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addConfiguredToCart]
  );

  const updateCartLineQty = useCallback((cartLineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          c.cartLineId === cartLineId
            ? { ...c, quantity: c.quantity + delta }
            : c
        )
        .filter((c) => c.quantity > 0)
    );
  }, []);

  const getItemTotalQty = useCallback(
    (itemId: string) =>
      cart
        .filter((c) => c.item.id === itemId)
        .reduce((acc, c) => acc + c.quantity, 0),
    [cart]
  );

  const getPlainCartLine = useCallback(
    (itemId: string) => {
      const plainId = buildCartLineId(itemId, null, []);
      return cart.find((c) => c.cartLineId === plainId) ?? null;
    },
    [cart]
  );

  const cartTotal = useMemo(
    () =>
      Math.round(
        cart.reduce((sum, c) => sum + Number(c.unitPrice) * c.quantity, 0) * 100
      ) / 100,
    [cart]
  );

  const cartCount = useMemo(
    () => cart.reduce((sum, c) => sum + c.quantity, 0),
    [cart]
  );

  function openItemDetail(item: MenuItem) {
    setSelectedItem({
      ...item,
      image_url: getMenuItemImageUrl(item, liveTenant.slug),
    });
    if (!isOffline) {
      fetch("/api/analytics/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tenant.id,
          eventType: "item_view",
          itemId: item.id,
        }),
      }).catch(() => {});
    }
  }

  function handleProofSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setOrderError("يرجى اختيار ملف صورة صالح لإشعار التحويل");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setOrderError("حجم صورة الإشعار كبير جداً (الحد الأقصى 10MB)");
      return;
    }
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setProofFile(file);
    setProofPreviewUrl(URL.createObjectURL(file));
    setOrderError(null);
  }

  function clearProofFile() {
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setProofFile(null);
    setProofPreviewUrl(null);
    if (proofInputRef.current) {
      proofInputRef.current.value = "";
    }
  }

  async function copyWalletNumber(num: string) {
    const copied = await copyTextToClipboard(num);
    if (!copied) {
      toast("تعذر النسخ في هذا المتصفح، يمكنك تحديد الرقم ونسخه يدوياً", "error");
      return;
    }
    setCopiedAccount(num);
    window.setTimeout(() => setCopiedAccount(null), 2000);
    toast("تم نسخ رقم الحساب", "success");
  }

  function handleRestorePreviousOrder() {
    if (!restorableOrder) return;
    setCart(restorableOrder.cart);
    setOrderType(restorableOrder.orderType);
    setDeliveryAddress(restorableOrder.deliveryAddress);
    setCustomerName(restorableOrder.customerName);
    setCustomerPhone(restorableOrder.customerPhone);
    setPaymentMethod(restorableOrder.paymentMethod);
    setSelectedWalletId(restorableOrder.selectedWalletId);
    setTransactionRef(restorableOrder.transactionRef);
    setNotes(restorableOrder.notes);
    setRestorableOrder(null);
    void saveRestorableOrderSnapshot(liveTenant.id, null);
    setCheckoutStep("details");
    setCartOpen(true);
  }

  async function handleSendOrder(channel: "whatsapp" | "sms") {
    if (cart.length === 0) return;
    setOrderError(null);

    if (customerPhone.trim()) {
      const digitsOnly = customerPhone.replace(/[^\d]/g, "");
      if (digitsOnly.length < 7) {
        setOrderError("يرجى إدخال رقم جوال صحيح أو ترك الحقل فارغاً");
        return;
      }
    }

    if (orderType === "delivery" && !deliveryAddress.trim()) {
      setOrderError("يرجى كتابة عنوان أو موقع التوصيل أولاً");
      return;
    }

    const selectedWallet = liveWallets.find((w) => w.id === selectedWalletId);
    const hasWhatsAppProof =
      channel === "whatsapp" &&
      paymentMethod === "wallet" &&
      Boolean(proofFile);

    const message = formatInvoiceMessage({
      tenantName: liveTenant.name_ar,
      currency: liveTenant.currency,
      createdAt: new Date(),
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      items: cart.map((c) => ({
        name: c.item.name,
        quantity: c.quantity,
        price: Number(c.unitPrice),
        variantName: c.selectedVariant?.name ?? null,
        modifiersSummary: formatCartItemCustomizations({
          selectedVariant: null,
          selectedModifiers: c.selectedModifiers,
        }),
      })),
      total: cartTotal,
      orderType,
      deliveryAddress:
        orderType === "delivery" ? deliveryAddress.trim() : undefined,
      paymentMethod,
      walletName: selectedWallet?.name,
      walletAccount: selectedWallet?.account_number,
      transactionRef: transactionRef.trim() || undefined,
      hasAttachedProof: hasWhatsAppProof,
      channel,
      notes: notes.trim() || undefined,
    });

    const targetPhone =
      (channel === "whatsapp"
        ? liveTenant.whatsapp || liveTenant.phone
        : liveTenant.phone || liveTenant.whatsapp) || "776951100";

    const isIos =
      typeof navigator !== "undefined" &&
      /iphone|ipad|ipod/i.test(navigator.userAgent);

    const targetUrl =
      channel === "whatsapp"
        ? buildWhatsAppUrl(targetPhone, message)
        : buildSmsUrl(targetPhone, message, isIos);

    let sharedViaNativeFiles = false;

    if (
      hasWhatsAppProof &&
      proofFile &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      try {
        if (navigator.canShare({ files: [proofFile] })) {
          await navigator.share({
            title: `فاتورة طلب — ${liveTenant.name_ar}`,
            text: message,
            files: [proofFile],
          });
          sharedViaNativeFiles = true;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }

    if (!sharedViaNativeFiles) {
      if (channel === "whatsapp") {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      } else {
        window.location.href = targetUrl;
      }
    }

    setCartOpen(false);
    setPostShareSession({
      stage: "confirm_share",
      channel,
      invoiceText: message,
      targetUrl,
      customerPhone: customerPhone.trim() || null,
      hasAttachedProof: hasWhatsAppProof,
      proofSharedNatively: sharedViaNativeFiles,
      proofObjectUrl: hasWhatsAppProof ? proofPreviewUrl : null,
      proofFileName: proofFile?.name ?? null,
    });
    setPostShareOpen(true);
  }

  function handleConfirmShareCompleted() {
    if (!postShareSession) return;

    // 1. Record minimal statistical order_submit event (tenantId + eventId + channel ONLY)
    const orderEventId = generateClientUuid();
    void sendOrQueueAnalyticsEvent({
      eventId: orderEventId,
      tenantId: liveTenant.id,
      eventType: "order_submit",
      metadata: { channel: postShareSession.channel },
    });

    // 2. Save local + persisted restorable snapshot (30-min TTL) & clear active cart
    const snapPayload: RestorableOrderPayload = {
      savedAt: Date.now(),
      cart: [...cart],
      orderType,
      deliveryAddress,
      customerName,
      customerPhone,
      paymentMethod,
      selectedWalletId,
      transactionRef,
      notes,
    };
    setRestorableOrder(snapPayload);
    void saveRestorableOrderSnapshot(liveTenant.id, snapPayload);
    setCart([]);
    setCheckoutStep("cart");

    // 3. Advance modal to Luxury Thank-You + Optional Experience Rating
    setPostShareSession((prev) =>
      prev ? { ...prev, stage: "thank_you" } : null
    );
  }

  function handleCancelBeforeSend() {
    setPostShareOpen(false);
    setPostShareSession(null);
    setCheckoutStep("details");
    setCartOpen(true);
  }

  function handleCloseAfterThankYou() {
    setPostShareOpen(false);
    setPostShareSession(null);
    clearProofFile();
  }

  // ==================== SUSPENDED TENANT VIEW ====================
  if (!liveTenant.is_active) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-4 sm:p-6 bg-slate-50 dark:bg-navy-950 text-slate-900 dark:text-white relative">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="تبديل المظهر"
          className="absolute top-4 left-4 p-2.5 rounded-xl bg-white dark:bg-white/10 border border-slate-200 dark:border-white/10 shadow-sm"
        >
          {theme === "dark" ? (
            <Sun className="w-4 h-4 text-amber-300" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        <div className="max-w-md w-full rounded-3xl p-7 sm:p-8 text-center space-y-5 bg-white dark:bg-navy-900/90 border border-slate-200 dark:border-white/10 shadow-2xl">
          {liveTenant.logo_url ? (
            <div className="w-20 h-20 mx-auto rounded-2xl p-2 bg-white/95 border border-slate-200 dark:border-white/20 flex items-center justify-center shadow-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={liveTenant.logo_url}
                alt={liveTenant.name_ar}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-amber-400" />
            </div>
          )}
          <h1 className="text-2xl font-extrabold">{liveTenant.name_ar}</h1>
          <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
            {liveTenant.suspended_message ||
              "نعتذر، هذا المنيو متوقف مؤقتاً للصيانة والتحديث. يرجى المحاولة لاحقاً."}
          </p>
          {liveTenant.phone && (
            <a
              href={`tel:${liveTenant.phone}`}
              dir="ltr"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-orange-gradient text-white text-xs font-extrabold shadow"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{liveTenant.phone}</span>
            </a>
          )}
          <div className="pt-4 border-t border-slate-200 dark:border-white/10 flex flex-col items-center gap-2">
            <MenuzLogo height={32} />
            <Link
              href="/"
              className="text-xs text-brand-orange hover:underline font-semibold"
            >
              العودة إلى منصة مينوز الرئيسية
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ==================== NOTIFICATIONS PORTAL POPOVER ====================
  const notificationsPortal =
    mounted && notifOpen
      ? createPortal(
          <div
            ref={notifPopoverRef}
            style={{
              position: "fixed",
              top: `${notifAnchor.top}px`,
              left: `${notifAnchor.left}px`,
              width: `${notifAnchor.width}px`,
              maxHeight: `${notifAnchor.maxHeight}px`,
              backgroundColor: palette.card,
              color: palette.text,
              borderColor: palette.border,
            }}
            className="z-[75] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
            role="dialog"
            aria-label="الإشعارات والعروض"
          >
            <div
              className="p-3.5 border-b flex items-center justify-between gap-2 shrink-0"
              style={{ borderColor: palette.border }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <BellRing
                  className="w-4 h-4 shrink-0"
                  style={{ color: palette.accent }}
                />
                <span className="font-extrabold text-xs sm:text-sm truncate">
                  إشعارات {liveTenant.name_ar}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                aria-label="إغلاق الإشعارات"
                className="p-1.5 rounded-lg hover:opacity-75 transition shrink-0"
                style={{ backgroundColor: palette.surface }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              className="p-3 border-b space-y-1.5 shrink-0"
              style={{
                borderColor: palette.border,
                backgroundColor: palette.surface,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold">
                  تنبيهات العروض الفورية (Web Push)
                </span>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={handleToggleWebPush}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition shrink-0"
                  style={{
                    backgroundColor: pushSubscribed
                      ? "rgba(16,185,129,0.16)"
                      : palette.accent,
                    color: pushSubscribed ? "#10B981" : palette.buttonText,
                  }}
                >
                  {pushBusy
                    ? "..."
                    : pushSubscribed
                    ? "مفعّلة ✓"
                    : "تفعيل التنبيهات"}
                </button>
              </div>
              {pushStatusMsg && (
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: palette.mutedText }}
                >
                  {pushStatusMsg}
                </p>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {notifications.length === 0 ? (
                <p
                  className="text-xs text-center py-6"
                  style={{ color: palette.mutedText }}
                >
                  لا توجد إشعارات جديدة حالياً
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-xl border space-y-1"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    }}
                  >
                    <p className="text-xs font-extrabold">{n.title}</p>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: palette.mutedText }}
                    >
                      {n.body}
                    </p>
                    <p className="text-[10px] opacity-65 pt-0.5">
                      {formatArabicDate(n.created_at)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      className="min-h-[100dvh] flex flex-col transition-colors duration-300 overflow-x-hidden"
      style={
        {
          backgroundColor: palette.background,
          color: palette.text,
          "--tenant-primary": palette.primary,
          "--tenant-accent": palette.accent,
          "--tenant-bg": palette.background,
          "--tenant-card": palette.card,
          "--tenant-surface": palette.surface,
          "--tenant-text": palette.text,
          "--tenant-muted": palette.mutedText,
          "--tenant-border": palette.border,
          "--tenant-btn-text": palette.buttonText,
        } as React.CSSProperties
      }
    >
      {/* Pre-paint inline check to avoid splash flash on revisits */}
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){try{if(sessionStorage.getItem("menuz_splash_seen_${tenant.id}")==="1"){document.documentElement.dataset.menuzSplashSkip="1";}}catch(_){}})();`,
        }}
      />

      {/* ==================== WELCOME SPLASH SCREEN ==================== */}
      <AnimatePresence>
        {showSplash && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            onClick={() => setShowSplash(false)}
            className="menuz-splash-gate fixed inset-0 z-[100] flex flex-col items-center justify-center p-6 text-white cursor-pointer"
            style={{
              background: `radial-gradient(circle at 50% 30%, ${hexWithAlpha(
                palette.accent,
                0.32
              )}, transparent 65%), linear-gradient(160deg, ${
                palette.primary
              } 0%, #050914 100%)`,
            }}
          >
            <button
              type="button"
              onClick={() => setShowSplash(false)}
              className="absolute top-5 left-5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white"
            >
              تخطي ✕
            </button>
            <motion.div
              initial={{ scale: 0.88, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.4, ease: "easeOut" }}
              className="flex flex-col items-center text-center space-y-4 max-w-sm"
            >
              {liveTenant.logo_url ? (
                <div className="w-24 h-24 rounded-3xl p-2.5 bg-white/95 shadow-2xl border-2 border-white/30 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={liveTenant.logo_url}
                    alt={liveTenant.name_ar}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div
                  className="w-20 h-20 rounded-3xl flex items-center justify-center text-3xl font-extrabold shadow-2xl"
                  style={{
                    backgroundColor: palette.accent,
                    color: palette.buttonText,
                  }}
                >
                  {liveTenant.name_ar.slice(0, 1)}
                </div>
              )}
              <div className="space-y-1">
                <p className="text-xs font-bold tracking-wider uppercase text-white/75">
                  أهلاً وسهلاً بك في
                </p>
                <h2 className="text-2xl sm:text-3xl font-extrabold">
                  {liveTenant.name_ar}
                </h2>
                {liveTenant.name_en && (
                  <p className="text-xs font-semibold text-white/70">
                    {liveTenant.name_en}
                  </p>
                )}
              </div>
              <div className="w-28 h-1 rounded-full bg-white/15 overflow-hidden">
                <motion.div
                  initial={{ x: "100%" }}
                  animate={{ x: "-100%" }}
                  transition={{ duration: 1.35, ease: "easeInOut" }}
                  className="w-full h-full rounded-full"
                  style={{ backgroundColor: palette.accent }}
                />
              </div>
              <div className="pt-3 flex items-center gap-2 opacity-85">
                <span className="text-[11px] text-white/70">مشغّل بواسطة</span>
                <MenuzLogo forceTheme="dark" height={22} />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* First-visit PWA Install Hint */}
      <PwaOnboardingHint
        tenantSlug={liveTenant.slug}
        tenantName={liveTenant.name_ar}
        tenantId={liveTenant.id}
        accentColor={palette.accent}
      />

      {/* Portal Notifications Popover (Never clipped by header overflow) */}
      {notificationsPortal}

      {/* ==================== HERO / COVER HEADER ==================== */}
      <header
        className="relative overflow-hidden border-b"
        style={{
          borderColor: palette.border,
          background: liveTenant.cover_url
            ? undefined
            : `linear-gradient(135deg, ${palette.primary} 0%, #071122 100%)`,
        }}
      >
        {liveTenant.cover_url && (
          <div className="absolute inset-0 z-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={liveTenant.cover_url}
              alt={liveTenant.name_ar}
              className="w-full h-full object-cover"
            />
            {/* Top subtle vignette for bar controls + smooth bottom-to-top gradient keeping cover colors vibrant */}
            <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/55 via-black/20 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
          </div>
        )}

        {!liveTenant.cover_url && (
          <div
            className="absolute inset-0 z-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at 80% 15%, ${hexWithAlpha(
                palette.accent,
                0.24
              )}, transparent 55%), linear-gradient(to top, rgba(3,8,18,0.65), transparent)`,
            }}
          />
        )}

        <div className="relative z-10 max-w-6xl mx-auto px-3.5 sm:px-6 pt-3.5 pb-6 sm:pb-9 text-white">
          {/* Top Utility Bar — Clean Mobile Spacing */}
          <div className="flex items-center justify-between gap-2 mb-5 sm:mb-7">
            <Link
              href="/"
              aria-label="العودة إلى منصة مينوز"
              className="inline-flex items-center gap-2 rounded-full px-3 sm:px-3.5 py-2 bg-black/45 hover:bg-black/60 backdrop-blur-md border border-white/20 transition shrink-0 min-h-[40px]"
              title="العودة إلى منصة مينوز"
            >
              <MenuzLogo forceTheme="dark" height={26} />
              <ChevronLeft className="w-4 h-4 text-white/80" aria-hidden="true" />
            </Link>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {/* Notifications Bell Trigger */}
              <button
                ref={notifButtonRef}
                type="button"
                onClick={() => {
                  updateNotifPosition();
                  setSeenNotifIds(new Set(notifications.map((n) => n.id)));
                  setNotifOpen((prev) => !prev);
                }}
                className="relative p-2 rounded-full bg-black/40 hover:bg-black/55 border border-white/15 backdrop-blur-md transition"
                aria-label="الإشعارات"
                aria-expanded={notifOpen}
              >
                {pushSubscribed ? (
                  <BellRing className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Bell className="w-4 h-4" />
                )}
                {notifications.length > 0 && (
                  <span
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center"
                    style={{
                      backgroundColor: palette.accent,
                      color: palette.buttonText,
                    }}
                  >
                    {unreadNotifCount > 0 ? unreadNotifCount : notifications.length}
                  </span>
                )}
              </button>

              {/* Per-Tenant PWA Install Button */}
              <PwaInstallButton
                tenantName={liveTenant.name_ar}
                tenantId={liveTenant.id}
                tenantSlug={liveTenant.slug}
                accentColor={palette.accent}
                compact
              />

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="تبديل المظهر"
                className="p-2 rounded-full bg-black/40 hover:bg-black/55 border border-white/15 backdrop-blur-md transition"
              >
                {theme === "dark" ? (
                  <Sun className="w-4 h-4 text-amber-300" />
                ) : (
                  <Moon className="w-4 h-4 text-white" />
                )}
              </button>
            </div>
          </div>

          {/* Restaurant Identity — Uncropped Logo + Clear Contrast */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 sm:gap-5">
            <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
              {liveTenant.logo_url ? (
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl p-1.5 bg-white/95 shadow-2xl border-2 border-white/30 shrink-0 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={liveTenant.logo_url}
                    alt={liveTenant.name_ar}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center text-2xl sm:text-3xl font-extrabold shadow-2xl border-2 border-white/25 shrink-0"
                  style={{
                    backgroundColor: palette.accent,
                    color: palette.buttonText,
                  }}
                >
                  {liveTenant.name_ar.slice(0, 1)}
                </div>
              )}

              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]">
                    {liveTenant.name_ar}
                  </h1>
                  {liveTenant.name_en && (
                    <span className="text-[11px] sm:text-xs font-bold px-2.5 py-0.5 rounded-full bg-black/40 border border-white/15 backdrop-blur-sm">
                      {liveTenant.name_en}
                    </span>
                  )}
                </div>
                {liveTenant.description && (
                  <p className="text-xs sm:text-sm text-white/90 max-w-xl leading-relaxed drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)] line-clamp-2">
                    {liveTenant.description}
                  </p>
                )}
              </div>
            </div>

            {/* Story & Social Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {liveTenant.story && (
                <button
                  type="button"
                  onClick={() => setStoryOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold bg-black/40 hover:bg-black/55 border border-white/20 backdrop-blur-md transition"
                >
                  <Sparkles
                    className="w-3.5 h-3.5"
                    style={{ color: palette.accent }}
                  />
                  <span>قصتنا</span>
                </button>
              )}
              {liveTenant.instagram && (
                <a
                  href={
                    liveTenant.instagram.startsWith("http")
                      ? liveTenant.instagram
                      : `https://instagram.com/${liveTenant.instagram.replace(
                          "@",
                          ""
                        )}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="p-2 rounded-xl bg-black/40 hover:bg-black/55 border border-white/20 backdrop-blur-md transition"
                >
                  <Instagram className="w-4 h-4" />
                </a>
              )}
              {liveTenant.facebook && (
                <a
                  href={
                    liveTenant.facebook.startsWith("http")
                      ? liveTenant.facebook
                      : `https://facebook.com/${liveTenant.facebook}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="p-2 rounded-xl bg-black/40 hover:bg-black/55 border border-white/20 backdrop-blur-md transition"
                >
                  <Facebook className="w-4 h-4" />
                </a>
              )}
              {liveTenant.tiktok && (
                <a
                  href={
                    liveTenant.tiktok.startsWith("http")
                      ? liveTenant.tiktok
                      : `https://tiktok.com/@${liveTenant.tiktok.replace(
                          "@",
                          ""
                        )}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TikTok"
                  className="px-2.5 py-2 rounded-xl bg-black/40 hover:bg-black/55 border border-white/20 backdrop-blur-md transition text-xs font-extrabold"
                >
                  TikTok
                </a>
              )}
            </div>
          </div>

          {/* Info Chips */}
          <div className="flex flex-wrap items-center gap-2 mt-4 pt-3.5 border-t border-white/15 text-[11px] sm:text-xs text-white/90">
            {liveTenant.address && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-sm">
                <MapPin
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: palette.accent }}
                />
                <span className="truncate max-w-[230px] sm:max-w-none">
                  {liveTenant.address}
                </span>
              </span>
            )}
            {liveTenant.phone && (
              <a
                href={`tel:${liveTenant.phone}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/35 hover:bg-black/50 backdrop-blur-sm transition"
              >
                <Phone
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: palette.accent }}
                />
                <span dir="ltr">{liveTenant.phone}</span>
              </a>
            )}
            {liveTenant.whatsapp && (
              <a
                href={buildWhatsAppUrl(
                  liveTenant.whatsapp,
                  `مرحباً ${liveTenant.name_ar}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/30 backdrop-blur-sm transition"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>واتساب مباشر</span>
              </a>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-sm">
              {liveTenant.has_delivery ? (
                <>
                  <Truck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{liveTenant.delivery_note || "خدمة التوصيل متاحة"}</span>
                </>
              ) : (
                <>
                  <Store className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>استلام من الفرع</span>
                </>
              )}
            </span>
          </div>
        </div>
      </header>

      {/* ==================== SCHEDULED OFFERS STRIP ==================== */}
      {activeOffers.length > 0 && (
        <section
          className="border-b"
          style={{
            backgroundColor: palette.accentSoft,
            borderColor: palette.border,
          }}
        >
          <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-3">
            <div
              role="region"
              aria-label="عروض المنيو النشطة"
              tabIndex={0}
              className="flex items-center gap-3 overflow-x-auto no-scrollbar focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-orange rounded-xl"
            >
              {activeOffers.map((offer) => (
                <div
                  key={offer.id}
                  style={{
                    backgroundColor: palette.card,
                    borderColor: hexWithAlpha(palette.accent, 0.35),
                  }}
                  className="shrink-0 w-[280px] sm:w-[340px] flex items-start gap-3 rounded-2xl px-4 py-2.5 border shadow-sm"
                >
                  <span
                    className="px-2.5 py-1 rounded-lg text-xs font-extrabold shrink-0"
                    style={{
                      backgroundColor: palette.accent,
                      color: palette.buttonText,
                    }}
                  >
                    {offer.badge_text ||
                      offer.discount_text ||
                      (offer.discount_percentage
                        ? `خصم ${offer.discount_percentage}%`
                        : "عرض خاص")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-extrabold leading-snug">
                      {offer.title}
                    </p>
                    {offer.description && (
                      <p
                        className="text-[11px] leading-relaxed line-clamp-2"
                        style={{ color: palette.mutedText }}
                      >
                        {offer.description}
                      </p>
                    )}
                    {offer.ends_at && formatOfferEndDate(offer.ends_at) && (
                      <p
                        className="text-[10px] font-semibold mt-0.5"
                        style={{ color: palette.mutedText }}
                      >
                        ساري حتى {formatOfferEndDate(offer.ends_at)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ==================== FEATURED ITEMS CAROUSEL ==================== */}
      {featuredItems.length > 0 && !searchQuery && (
        <section className="max-w-6xl w-full mx-auto px-3.5 sm:px-6 pt-5 sm:pt-6">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5" style={{ color: palette.accent }} />
              <h2 className="text-base sm:text-lg font-extrabold">
                الأصناف المميزة
              </h2>
            </div>
            <span
              className="text-[11px] font-semibold"
              style={{ color: palette.mutedText }}
            >
              اسحب لاستعراض المختارات
            </span>
          </div>

          <div
            ref={featuredStripRef}
            onMouseEnter={() => pauseFeaturedBriefly()}
            onMouseLeave={() => pauseFeaturedBriefly(1500)}
            onFocusCapture={() => pauseFeaturedBriefly()}
            onBlurCapture={() => pauseFeaturedBriefly(1500)}
            onTouchStart={(e) => {
              const t = e.touches[0];
              pointerGestureRef.current = {
                active: true,
                startX: t ? t.clientX : 0,
                startY: t ? t.clientY : 0,
                movedHorizontally: false,
              };
              pauseFeaturedBriefly();
            }}
            onTouchMove={(e) => {
              const t = e.touches[0];
              if (!t || !pointerGestureRef.current.active) return;
              const dx = Math.abs(t.clientX - pointerGestureRef.current.startX);
              const dy = Math.abs(t.clientY - pointerGestureRef.current.startY);
              if (dx > 10 && dx > dy) {
                pointerGestureRef.current.movedHorizontally = true;
              }
            }}
            onTouchEnd={() => {
              pointerGestureRef.current.active = false;
              pauseFeaturedBriefly(2800);
            }}
            onTouchCancel={() => {
              pointerGestureRef.current.active = false;
              pauseFeaturedBriefly(2800);
            }}
            onPointerDown={(e) => {
              pointerGestureRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                movedHorizontally: false,
              };
              pauseFeaturedBriefly();
            }}
            onPointerMove={(e) => {
              if (!pointerGestureRef.current.active) return;
              const dx = Math.abs(e.clientX - pointerGestureRef.current.startX);
              const dy = Math.abs(e.clientY - pointerGestureRef.current.startY);
              if (dx > 10 && dx > dy) {
                pointerGestureRef.current.movedHorizontally = true;
              }
            }}
            onPointerUp={() => {
              pointerGestureRef.current.active = false;
              pauseFeaturedBriefly(2800);
            }}
            onPointerCancel={() => {
              pointerGestureRef.current.active = false;
              pauseFeaturedBriefly(2800);
            }}
            className="flex gap-2.5 sm:gap-3.5 overflow-x-auto no-scrollbar pb-1.5 touch-manipulation"
          >
            {featuredItems.map((item) => {
              const priceInfo = getItemPriceDisplayInfo(item);
              const totalQty = getItemTotalQty(item.id);
              const imageUrl = getMenuItemImageUrl(item, liveTenant.slug);

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (pointerGestureRef.current.movedHorizontally) {
                      pointerGestureRef.current.movedHorizontally = false;
                      return;
                    }
                    openItemDetail(item);
                  }}
                  style={{
                    backgroundColor: palette.card,
                    borderColor: palette.border,
                  }}
                  className="shrink-0 w-44 sm:w-64 cursor-pointer group rounded-2xl overflow-hidden border shadow-sm hover:shadow-xl transition-all"
                >
                  <div className="relative h-28 sm:h-36 bg-slate-200 dark:bg-navy-900 overflow-hidden">
                    {imageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={imageUrl}
                        alt={item.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                        <UtensilsCrossed className="w-8 h-8 opacity-50" />
                      </div>
                    )}
                    <span
                      className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-extrabold shadow"
                      style={{
                        backgroundColor: palette.accent,
                        color: palette.buttonText,
                      }}
                    >
                      مميز
                    </span>
                    {totalQty > 0 && (
                      <span
                        className="absolute top-2 left-2 min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-black shadow flex items-center justify-center"
                        style={{
                          backgroundColor: palette.primary,
                          color: palette.primaryButtonText,
                        }}
                      >
                        {totalQty}
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 sm:p-3.5 space-y-1.5">
                    <h3 className="font-extrabold text-xs sm:text-sm truncate">
                      {item.name}
                    </h3>
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="min-w-0">
                        {priceInfo.startingFrom && (
                          <span
                            className="block text-[10px] font-bold leading-tight"
                            style={{ color: palette.mutedText }}
                          >
                            يبدأ من
                          </span>
                        )}
                        <span
                          className="font-extrabold text-xs sm:text-sm"
                          style={{ color: palette.accent }}
                        >
                          {formatPrice(
                            priceInfo.displayPrice,
                            liveTenant.currency
                          )}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (priceInfo.hasOptions) {
                            openItemDetail(item);
                          } else {
                            quickAddPlainItem(item);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition hover:scale-105 shrink-0 flex items-center gap-1"
                        style={{
                          backgroundColor: palette.accent,
                          color: palette.buttonText,
                        }}
                      >
                        {priceInfo.hasOptions ? (
                          <span>{priceInfo.ctaLabel}</span>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>أضف</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== STICKY SEARCH, VIEW SWITCHER & CATEGORIES ==================== */}
      <div
        className="sticky top-0 z-30 backdrop-blur-xl border-b mt-4"
        style={{
          backgroundColor: hexWithAlpha(palette.background, 0.9),
          borderColor: palette.border,
        }}
      >
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2"
                style={{ color: palette.mutedText }}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={arDictionary.menu.searchPlaceholder}
                style={{
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  color: palette.text,
                }}
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border text-xs sm:text-sm focus:outline-none"
              />
            </div>

            <div
              className="inline-flex items-center rounded-xl p-1 border shrink-0"
              style={{
                backgroundColor: palette.surface,
                borderColor: palette.border,
              }}
            >
              {(
                [
                  { id: "cards", icon: LayoutGrid, label: "بطاقات" },
                  { id: "list", icon: List, label: "قائمة" },
                  { id: "classic", icon: BookOpen, label: "كلاسيكي" },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = viewMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setViewMode(m.id);
                      void saveTenantViewMode(liveTenant.id, m.id);
                    }}
                    title={m.label}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all"
                    style={
                      active
                        ? {
                            backgroundColor: palette.accent,
                            color: palette.buttonText,
                          }
                        : { color: palette.mutedText }
                    }
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setActiveCategory("all")}
              className="shrink-0 px-4 py-1.5 rounded-full text-xs font-extrabold transition-all border"
              style={
                activeCategory === "all"
                  ? {
                      backgroundColor: palette.accent,
                      color: palette.buttonText,
                      borderColor: palette.accent,
                    }
                  : {
                      backgroundColor: palette.surface,
                      color: palette.mutedText,
                      borderColor: palette.border,
                    }
              }
            >
              الكل ({sortedItems.length})
            </button>

            {sortedCategories.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className="shrink-0 px-4 py-1.5 rounded-full text-xs font-extrabold transition-all border"
                  style={
                    active
                      ? {
                          backgroundColor: palette.accent,
                          color: palette.buttonText,
                          borderColor: palette.accent,
                        }
                      : {
                          backgroundColor: palette.surface,
                          color: palette.mutedText,
                          borderColor: palette.border,
                        }
                  }
                >
                  {cat.name}
                </button>
              );
            })}
          </div>

          {availableBadges.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              {availableBadges.map((b) => {
                const selected = badgeFilter === b;
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBadgeFilter(selected ? null : b)}
                    className={cn(
                      "shrink-0 px-3 py-1 rounded-full text-[11px] font-bold transition border",
                      selected && BADGE_STYLES[b] + " border-transparent shadow-sm"
                    )}
                    style={
                      !selected
                        ? {
                            backgroundColor: palette.surface,
                            color: palette.mutedText,
                            borderColor: palette.border,
                          }
                        : undefined
                    }
                  >
                    {arDictionary.badges[b]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ==================== MENU ITEMS CONTENT ==================== */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-7">
        {filteredItems.length === 0 ? (
          <div className="text-center py-14 space-y-3">
            <UtensilsCrossed
              className="w-12 h-12 mx-auto opacity-40"
              style={{ color: palette.mutedText }}
            />
            <p
              className="font-bold text-sm"
              style={{ color: palette.mutedText }}
            >
              لا توجد أصناف مطابقة لبحثك حالياً
            </p>
            {(searchQuery.trim() || badgeFilter || activeCategory !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setBadgeFilter(null);
                  setActiveCategory("all");
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold shadow"
                style={{
                  backgroundColor: palette.accent,
                  color: palette.buttonText,
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>إعادة ضبط الفلاتر وعرض الكل</span>
              </button>
            )}
          </div>
        ) : viewMode === "cards" ? (
          /* ---------- MODE 1: CARDS GRID ---------- */
          <div className="space-y-8">
            {(showCategoryGrouping
              ? groupedCategoriesForDisplay
              : [{ cat: null, catItems: filteredItems }]
            ).map((group, gIdx) => (
              <section
                key={group.cat ? group.cat.id : `flat-${gIdx}`}
                id={group.cat ? `cat-${group.cat.id}` : undefined}
                className="space-y-3.5 scroll-mt-36"
              >
                {group.cat && (
                  <div
                    className="flex items-center justify-between pb-2 border-b"
                    style={{ borderColor: palette.border }}
                  >
                    <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                      <span
                        className="w-1.5 h-5 rounded-full inline-block"
                        style={{ backgroundColor: palette.accent }}
                      />
                      <span>{group.cat.name}</span>
                    </h2>
                    <span
                      className="text-xs font-bold"
                      style={{ color: palette.mutedText }}
                    >
                      {group.catItems.length} صنف
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {group.catItems.map((item) => {
              const available = isItemEffectivelyAvailable(item);
              const priceInfo = getItemPriceDisplayInfo(item);
              const plainLine = !priceInfo.hasOptions
                ? getPlainCartLine(item.id)
                : null;
              const totalQty = getItemTotalQty(item.id);
              const imageUrl = getMenuItemImageUrl(item, liveTenant.slug);

              return (
                <div
                  key={item.id}
                  onClick={() => openItemDetail(item)}
                  style={{
                    backgroundColor: palette.card,
                    borderColor: palette.border,
                  }}
                  className={cn(
                    "group cursor-pointer rounded-2xl overflow-hidden border shadow-sm hover:shadow-xl transition-all flex flex-col",
                    !available && "opacity-65"
                  )}
                >
                  <div className="relative h-48 bg-slate-200 dark:bg-navy-900 overflow-hidden">
                    {imageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={imageUrl}
                        alt={item.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                        <UtensilsCrossed className="w-10 h-10 opacity-40" />
                      </div>
                    )}

                    {item.badges?.length > 0 && (
                      <div className="absolute top-3 right-3 flex flex-wrap gap-1.5">
                        {item.badges.map((b) => (
                          <span
                            key={b}
                            className={cn(
                              "px-2.5 py-0.5 rounded-full text-[11px] font-extrabold shadow",
                              BADGE_STYLES[b]
                            )}
                          >
                            {arDictionary.badges[b]}
                          </span>
                        ))}
                      </div>
                    )}

                    {totalQty > 0 && (
                      <span
                        className="absolute top-3 left-3 min-w-[24px] h-[24px] px-1.5 rounded-full text-xs font-black shadow flex items-center justify-center"
                        style={{
                          backgroundColor: palette.accent,
                          color: palette.buttonText,
                        }}
                      >
                        {totalQty}
                      </span>
                    )}
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
                    <div className="space-y-1">
                      <h3 className="font-extrabold text-base leading-snug">
                        {item.name}
                      </h3>
                      {(item.ingredients || item.description) && (
                        <p
                          className="text-xs line-clamp-2 leading-relaxed"
                          style={{ color: palette.mutedText }}
                        >
                          {item.ingredients || item.description}
                        </p>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-2.5 border-t"
                      style={{ borderColor: palette.border }}
                    >
                      <div>
                        {priceInfo.startingFrom && (
                          <span
                            className="block text-[11px] font-bold leading-tight"
                            style={{ color: palette.mutedText }}
                          >
                            يبدأ من
                          </span>
                        )}
                        <span
                          className="text-base sm:text-lg font-extrabold"
                          style={{ color: palette.accent }}
                        >
                          {formatPrice(
                            priceInfo.displayPrice,
                            liveTenant.currency
                          )}
                        </span>
                        {priceInfo.originalPrice && (
                          <span
                            className="text-xs line-through mr-2"
                            style={{ color: palette.mutedText }}
                          >
                            {formatPrice(
                              priceInfo.originalPrice,
                              liveTenant.currency
                            )}
                          </span>
                        )}
                      </div>

                      {!available ? (
                        <span className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-500 text-xs font-bold">
                          غير متوفر
                        </span>
                      ) : plainLine ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-2 rounded-xl p-1"
                          style={{ backgroundColor: palette.surface }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateCartLineQty(plainLine.cartLineId, -1)
                            }
                            aria-label="إنقاص"
                            className="p-1.5 rounded-lg shadow-sm"
                            style={{ backgroundColor: palette.card }}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-extrabold min-w-[1.25rem] text-center">
                            {plainLine.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateCartLineQty(plainLine.cartLineId, 1)
                            }
                            aria-label="زيادة"
                            className="p-1.5 rounded-lg"
                            style={{
                              backgroundColor: palette.accent,
                              color: palette.buttonText,
                            }}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (priceInfo.hasOptions) {
                              openItemDetail(item);
                            } else {
                              quickAddPlainItem(item);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold shadow transition hover:opacity-95 active:scale-[0.98]"
                          style={{
                            backgroundColor: palette.accent,
                            color: palette.buttonText,
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{priceInfo.ctaLabel}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : viewMode === "list" ? (
          /* ---------- MODE 2: COMPACT LIST ---------- */
          <div className="space-y-7">
            {(showCategoryGrouping
              ? groupedCategoriesForDisplay
              : [{ cat: null, catItems: filteredItems }]
            ).map((group, gIdx) => (
              <section
                key={group.cat ? group.cat.id : `list-flat-${gIdx}`}
                id={group.cat ? `cat-${group.cat.id}` : undefined}
                className="space-y-3 scroll-mt-36"
              >
                {group.cat && (
                  <div
                    className="flex items-center justify-between pb-1.5 border-b"
                    style={{ borderColor: palette.border }}
                  >
                    <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
                      <span
                        className="w-1.5 h-4 rounded-full inline-block"
                        style={{ backgroundColor: palette.accent }}
                      />
                      <span>{group.cat.name}</span>
                    </h2>
                    <span
                      className="text-xs font-bold"
                      style={{ color: palette.mutedText }}
                    >
                      {group.catItems.length} صنف
                    </span>
                  </div>
                )}
                <div className="space-y-3">
                  {group.catItems.map((item) => {
              const available = isItemEffectivelyAvailable(item);
              const priceInfo = getItemPriceDisplayInfo(item);
              const plainLine = !priceInfo.hasOptions
                ? getPlainCartLine(item.id)
                : null;
              const imageUrl = getMenuItemImageUrl(item, liveTenant.slug);

              return (
                <div
                  key={item.id}
                  onClick={() => openItemDetail(item)}
                  style={{
                    backgroundColor: palette.card,
                    borderColor: palette.border,
                  }}
                  className={cn(
                    "cursor-pointer flex items-center gap-3.5 p-3 rounded-2xl border transition hover:shadow-md",
                    !available && "opacity-65"
                  )}
                >
                  <div className="w-20 h-20 rounded-xl overflow-hidden bg-slate-200 dark:bg-navy-900 shrink-0">
                    {imageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={imageUrl}
                        alt={item.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-400">
                        <UtensilsCrossed className="w-6 h-6 opacity-40" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-extrabold text-sm sm:text-base truncate">
                        {item.name}
                      </h3>
                      {item.badges?.map((b) => (
                        <span
                          key={b}
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-bold",
                            BADGE_STYLES[b]
                          )}
                        >
                          {arDictionary.badges[b]}
                        </span>
                      ))}
                    </div>
                    {(item.ingredients || item.description) && (
                      <p
                        className="text-xs truncate"
                        style={{ color: palette.mutedText }}
                      >
                        {item.ingredients || item.description}
                      </p>
                    )}
                    <div className="flex items-baseline gap-1.5">
                      {priceInfo.startingFrom && (
                        <span
                          className="text-[11px] font-bold"
                          style={{ color: palette.mutedText }}
                        >
                          يبدأ من
                        </span>
                      )}
                      <span
                        className="font-extrabold text-sm"
                        style={{ color: palette.accent }}
                      >
                        {formatPrice(
                          priceInfo.displayPrice,
                          liveTenant.currency
                        )}
                      </span>
                      {priceInfo.originalPrice && (
                        <span
                          className="text-xs line-through"
                          style={{ color: palette.mutedText }}
                        >
                          {formatPrice(
                            priceInfo.originalPrice,
                            liveTenant.currency
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {available && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="shrink-0"
                    >
                      {plainLine ? (
                        <div
                          className="inline-flex items-center gap-1.5 rounded-xl p-1"
                          style={{ backgroundColor: palette.surface }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateCartLineQty(plainLine.cartLineId, -1)
                            }
                            className="p-1.5 rounded-lg"
                            style={{ backgroundColor: palette.card }}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-extrabold px-1">
                            {plainLine.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateCartLineQty(plainLine.cartLineId, 1)
                            }
                            className="p-1.5 rounded-lg"
                            style={{
                              backgroundColor: palette.accent,
                              color: palette.buttonText,
                            }}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (priceInfo.hasOptions) {
                              openItemDetail(item);
                            } else {
                              quickAddPlainItem(item);
                            }
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-extrabold transition hover:scale-105 flex items-center gap-1"
                          style={{
                            backgroundColor: palette.accent,
                            color: palette.buttonText,
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{priceInfo.ctaLabel}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          /* ---------- MODE 3: CLASSIC TEXT MENU ---------- */
          <div
            className="rounded-3xl p-5 sm:p-8 border shadow-sm space-y-7"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border,
            }}
          >
            {(activeCategory === "all"
              ? sortedCategories
              : sortedCategories.filter((c) => c.id === activeCategory)
            ).map((cat) => {
              const catItems = filteredItems.filter(
                (i) => i.category_id === cat.id
              );
              if (catItems.length === 0) return null;
              return (
                <div key={cat.id} className="space-y-3.5">
                  <div
                    className="border-b-2 pb-2 flex items-center justify-between"
                    style={{ borderColor: palette.accent }}
                  >
                    <h3 className="text-lg font-extrabold">{cat.name}</h3>
                    {cat.description && (
                      <span
                        className="text-xs"
                        style={{ color: palette.mutedText }}
                      >
                        {cat.description}
                      </span>
                    )}
                  </div>
                  <div className="space-y-3">
                    {catItems.map((item) => {
                      const available = isItemEffectivelyAvailable(item);
                      const priceInfo = getItemPriceDisplayInfo(item);
                      return (
                        <div
                          key={item.id}
                          onClick={() => openItemDetail(item)}
                          className={cn(
                            "cursor-pointer py-2 flex items-start justify-between gap-3 group",
                            !available && "opacity-55"
                          )}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="font-extrabold text-sm sm:text-base">
                                {item.name}
                              </span>
                              <span
                                className="flex-1 border-b border-dotted"
                                style={{ borderColor: palette.border }}
                              />
                            </div>
                            {(item.ingredients || item.description) && (
                              <p
                                className="text-xs mt-0.5"
                                style={{ color: palette.mutedText }}
                              >
                                {item.ingredients || item.description}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span
                              className="font-extrabold text-xs sm:text-sm"
                              style={{ color: palette.accent }}
                            >
                              {priceInfo.startingFrom ? "يبدأ من " : ""}
                              {formatPrice(
                                priceInfo.displayPrice,
                                liveTenant.currency
                              )}
                            </span>
                            {available && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (priceInfo.hasOptions) {
                                    openItemDetail(item);
                                  } else {
                                    quickAddPlainItem(item);
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold"
                                style={{
                                  backgroundColor: palette.accent,
                                  color: palette.buttonText,
                                }}
                              >
                                {priceInfo.hasOptions
                                  ? priceInfo.ctaLabel
                                  : "+"}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* ==================== BOTTOM FOOTER: WALLETS · TENANT INFO · SOCIAL · INSTALL · MENUZ ==================== */}
      <footer
        className={cn(
          "border-t pt-6 sm:pt-8 transition-all",
          cartCount > 0 || restorableOrder
            ? "pb-[calc(5.75rem+env(safe-area-inset-bottom))]"
            : "pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
        )}
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.border,
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-4">
          {/* ---- أ. المحافظ الإلكترونية ---- */}
          {liveWallets.length > 0 && (
            <section
              aria-labelledby="menu-footer-wallets-heading"
              className="rounded-3xl border p-4 sm:p-5 space-y-3"
              style={{
                backgroundColor: palette.card,
                borderColor: palette.border,
              }}
            >
              <div className="space-y-1">
                <h2
                  id="menu-footer-wallets-heading"
                  className="text-sm font-extrabold flex items-center gap-2"
                >
                  <WalletIcon
                    className="w-4 h-4 shrink-0"
                    style={{ color: palette.accent }}
                    aria-hidden="true"
                  />
                  <span>المحافظ الإلكترونية المعتمدة</span>
                </h2>
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: palette.mutedText }}
                >
                  انسخ رقم الحساب وحوّل المبلغ، ثم أرفق صورة التحويل مع طلبك عبر
                  واتساب.
                </p>
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {liveWallets.map((w) => (
                  <li
                    key={`footer-wallet-${w.id}`}
                    className="flex items-center gap-3 rounded-2xl border p-3"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    }}
                  >
                    {w.logo_url ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={w.logo_url}
                        alt=""
                        aria-hidden="true"
                        className="w-9 h-9 rounded-xl object-contain bg-white shrink-0 border"
                        style={{ borderColor: palette.border }}
                      />
                    ) : (
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: palette.accentSoft,
                          color: palette.accent,
                        }}
                        aria-hidden="true"
                      >
                        <WalletIcon className="w-4 h-4" />
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold truncate">{w.name}</p>
                      {w.account_name && (
                        <p
                          className="text-[11px] truncate"
                          style={{ color: palette.mutedText }}
                        >
                          باسم: {w.account_name}
                        </p>
                      )}
                      <p
                        dir="ltr"
                        className="font-mono text-sm font-bold text-right break-all"
                        style={{ color: palette.accent }}
                      >
                        {w.account_number}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => copyWalletNumber(w.account_number)}
                      aria-label={`نسخ رقم محفظة ${w.name}`}
                      title="نسخ رقم الحساب"
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] px-2.5 rounded-xl border text-[11px] font-extrabold transition hover:opacity-85"
                      style={{
                        backgroundColor: palette.accentSoft,
                        borderColor: palette.border,
                        color: palette.accent,
                      }}
                    >
                      {copiedAccount === w.account_number ? (
                        <>
                          <Check className="w-4 h-4" aria-hidden="true" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" aria-hidden="true" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* ---- ب. بيانات الجهة ---- */}
          <section
            aria-labelledby="menu-footer-tenant-heading"
            className="rounded-3xl border p-4 sm:p-5 space-y-3"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border,
            }}
          >
            <div className="flex items-start gap-3 min-w-0">
              {liveTenant.logo_url ? (
                <span className="w-12 h-12 rounded-2xl p-1 bg-white border flex items-center justify-center shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={liveTenant.logo_url}
                    alt={`شعار ${liveTenant.name_ar}`}
                    className="w-full h-full object-contain"
                  />
                </span>
              ) : (
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center text-lg font-extrabold shrink-0"
                  style={{
                    backgroundColor: palette.accentSoft,
                    color: palette.accent,
                  }}
                  aria-hidden="true"
                >
                  {liveTenant.name_ar.slice(0, 1)}
                </span>
              )}
              <div className="min-w-0 space-y-0.5">
                <h2
                  id="menu-footer-tenant-heading"
                  className="text-sm sm:text-base font-extrabold leading-snug"
                >
                  {liveTenant.name_ar}
                </h2>
                {liveTenant.name_en && (
                  <p
                    className="text-[11px] font-semibold"
                    style={{ color: palette.mutedText }}
                  >
                    {liveTenant.name_en}
                  </p>
                )}
                {liveTenant.description && (
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: palette.mutedText }}
                  >
                    {liveTenant.description}
                  </p>
                )}
                <p
                  className="text-[11px]"
                  style={{ color: palette.mutedText }}
                >
                  نتمنى لكم وجبة شهية وتجربة ممتعة
                </p>
              </div>
            </div>

            <dl className="space-y-2 text-xs border-t pt-3" style={{ borderColor: palette.border }}>
              {liveTenant.address && (
                <div className="flex items-start gap-2.5 min-w-0">
                  <MapPin
                    className="w-4 h-4 shrink-0 mt-0.5"
                    style={{ color: palette.accent }}
                    aria-hidden="true"
                  />
                  <dd className="min-w-0 leading-relaxed break-words">
                    {liveTenant.address}
                  </dd>
                </div>
              )}
              {liveTenant.phone && (
                <div className="flex items-center gap-2.5 min-w-0">
                  <Phone
                    className="w-4 h-4 shrink-0"
                    style={{ color: palette.accent }}
                    aria-hidden="true"
                  />
                  <dd className="min-w-0">
                    <a
                      href={`tel:${liveTenant.phone}`}
                      dir="ltr"
                      className="font-mono font-bold hover:underline"
                    >
                      {liveTenant.phone}
                    </a>
                  </dd>
                </div>
              )}
              {liveTenant.whatsapp && (
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageCircle
                    className="w-4 h-4 shrink-0 text-emerald-500"
                    aria-hidden="true"
                  />
                  <dd className="min-w-0">
                    <a
                      href={buildWhatsAppUrl(
                        liveTenant.whatsapp,
                        `مرحباً ${liveTenant.name_ar}`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold hover:underline"
                    >
                      تواصل عبر واتساب
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* ---- ج. حسابات السوشيال ميديا ---- */}
          {footerSocials.length > 0 && (
            <section aria-labelledby="menu-footer-social-heading">
              <h2
                id="menu-footer-social-heading"
                className="text-xs font-extrabold mb-2"
              >
                تابعنا على
              </h2>
              <div className="flex flex-wrap gap-2">
                {footerSocials.map((social) => {
                  const Icon =
                    social.platform === "instagram"
                      ? Instagram
                      : social.platform === "facebook"
                        ? Facebook
                        : null;
                  return (
                    <a
                      key={social.platform}
                      href={social.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 max-w-full min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition hover:opacity-85"
                      style={{
                        backgroundColor: palette.card,
                        borderColor: palette.border,
                        color: palette.text,
                      }}
                      aria-label={`حساب ${liveTenant.name_ar} على ${SOCIAL_PLATFORM_LABELS[social.platform]}`}
                    >
                      {Icon ? (
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <span
                          className="text-[10px] font-black shrink-0"
                          aria-hidden="true"
                        >
                          TT
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate">
                          {SOCIAL_PLATFORM_LABELS[social.platform]}
                        </span>
                        <span
                          className="block truncate text-[10px] font-semibold"
                          style={{ color: palette.mutedText }}
                          dir="ltr"
                        >
                          {social.handle}
                        </span>
                      </span>
                    </a>
                  );
                })}
              </div>
            </section>
          )}

          {/* ---- د. تثبيت التطبيق ---- */}
          <section
            aria-labelledby="menu-footer-install-heading"
            className="rounded-3xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border,
            }}
          >
            <div className="min-w-0 text-center sm:text-right">
              <h2
                id="menu-footer-install-heading"
                className="text-sm font-extrabold"
              >
                ثبّت تطبيق {liveTenant.name_ar}
              </h2>
              <p
                className="text-[11px] leading-relaxed"
                style={{ color: palette.mutedText }}
              >
                افتح المنيو مباشرة من شاشة هاتفك حتى دون اتصال بالإنترنت.
              </p>
            </div>
            <PwaInstallButton
              tenantName={liveTenant.name_ar}
              tenantId={liveTenant.id}
              tenantSlug={liveTenant.slug}
              accentColor={palette.accent}
              variant="outline"
              label="تثبيت التطبيق"
              className="w-full justify-center sm:w-auto shrink-0"
            />
          </section>

          {/* ---- هـ. توقيع منيوز ---- */}
          <section
            aria-label="منصة مينوز"
            className="rounded-3xl border p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border,
            }}
          >
            <div className="flex flex-col sm:flex-row items-center gap-3.5 min-w-0 text-center sm:text-right">
              <Link
                href="/"
                className="shrink-0 hover:opacity-85 transition"
                aria-label="الصفحة الرئيسية لمنصة مينوز"
              >
                <MenuzLogo height={34} />
              </Link>
              <div className="min-w-0 space-y-0.5">
                <p
                  className="text-xs font-extrabold"
                  style={{ color: palette.accent }}
                >
                  امسح.. اطلب.. واستمتع
                </p>
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: palette.mutedText }}
                >
                  القائمة الرقمية الذكية — تصفح فوري وسلة طلبات ذكية من جوالك.
                </p>
              </div>
            </div>
            <Link
              href="/"
              className="shrink-0 inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl px-4 py-2.5 text-xs font-extrabold transition hover:brightness-110"
              style={{
                backgroundColor: palette.primary,
                color: palette.primaryButtonText,
              }}
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>الصفحة الرئيسية</span>
            </Link>
          </section>

          {/* ---- و. سامرز + الحقوق + دخول الإدارة ---- */}
          <div
            className="pt-4 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-center sm:text-right"
            style={{ borderColor: palette.border, color: palette.mutedText }}
          >
            <div className="flex flex-col sm:flex-row items-center gap-2.5 min-w-0">
              <Link
                href="/about"
                className="shrink-0 hover:opacity-85 transition"
                aria-label="الصفحة التعريفية بشركة سامرز للحلول الذكية"
              >
                <SamerzLogo size={30} />
              </Link>
              <p className="leading-relaxed">
                فكرة وتصميم وبرمجة شركة سامرز للحلول الذكية — جميع الحقوق
                محفوظة © {new Date().getFullYear()}
              </p>
            </div>

            <Link
              href="/login"
              aria-label="دخول لوحة الإدارة"
              title="دخول لوحة الإدارة"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2.5 min-h-[44px] font-bold opacity-80 hover:opacity-100 transition shrink-0"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>الإدارة</span>
            </Link>
          </div>
        </div>
      </footer>

      {/* ==================== FLOATING CART / REORDER BAR ==================== */}
      {cartCount > 0 ? (
        <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] inset-x-3.5 z-40 max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => {
              setCheckoutStep("cart");
              setCartOpen(true);
            }}
            className="w-full flex items-center justify-between gap-3 rounded-2xl px-4 sm:px-5 py-3.5 shadow-2xl font-extrabold transition hover:scale-[1.01] active:scale-[0.99]"
            style={{
              backgroundColor: palette.accent,
              color: palette.buttonText,
            }}
          >
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-xl bg-black/20 flex items-center justify-center text-xs font-black">
                {cartCount}
              </span>
              <span className="text-sm">عرض سلة الطلبات</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base">
                {formatPrice(cartTotal, liveTenant.currency)}
              </span>
              <ShoppingBag className="w-4 h-4" />
            </div>
          </button>
        </div>
      ) : restorableOrder ? (
        <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] inset-x-3.5 z-40 max-w-md mx-auto">
          <div
            className="flex items-center justify-between gap-2 rounded-2xl px-4 py-2.5 shadow-xl border backdrop-blur-md"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border,
              color: palette.text,
            }}
          >
            <button
              type="button"
              onClick={handleRestorePreviousOrder}
              className="flex-1 inline-flex items-center gap-2 text-xs font-extrabold text-right"
            >
              <RotateCcw
                className="w-4 h-4 shrink-0"
                style={{ color: palette.accent }}
              />
              <span>استعادة السلة السابقة للتعديل أو إعادة الإرسال</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRestorableOrder(null);
                void saveRestorableOrderSnapshot(liveTenant.id, null);
              }}
              aria-label="إخفاء"
              className="p-1 rounded-lg opacity-60 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* ==================== ITEM CUSTOMIZATION / DETAIL BOTTOM SHEET ==================== */}
      <ItemOptionsSheet
        item={selectedItem}
        currency={liveTenant.currency}
        palette={palette}
        onClose={() => setSelectedItem(null)}
        onAddConfiguredItem={addConfiguredToCart}
      />

      {/* ==================== STORY MODAL ==================== */}
      <AnimatePresence>
        {storyOpen && liveTenant.story && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setStoryOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              style={{
                backgroundColor: palette.card,
                color: palette.text,
                borderColor: palette.border,
              }}
              className="relative w-full max-w-lg rounded-3xl p-6 sm:p-8 border shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="w-5 h-5"
                    style={{ color: palette.accent }}
                  />
                  <h3 className="text-xl font-extrabold">
                    قصة {liveTenant.name_ar}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setStoryOpen(false)}
                  className="p-2 rounded-xl hover:opacity-75"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p
                className="text-sm leading-loose whitespace-pre-line"
                style={{ color: palette.mutedText }}
              >
                {liveTenant.story}
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ==================== CART & CHECKOUT DRAWER ==================== */}
      <AnimatePresence>
        {cartOpen && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCartOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 260 }}
              style={{
                backgroundColor: palette.card,
                color: palette.text,
              }}
              className="relative w-full max-w-md h-full flex flex-col shadow-2xl"
            >
              {/* Drawer Header */}
              <div
                className="p-4 sm:p-5 border-b flex items-center justify-between"
                style={{ borderColor: palette.border }}
              >
                <div className="flex items-center gap-2.5">
                  <ShoppingBag
                    className="w-5 h-5"
                    style={{ color: palette.accent }}
                  />
                  <h3 className="text-lg font-extrabold">
                    {checkoutStep === "cart"
                      ? "سلة الطلبات"
                      : "تفاصيل الفاتورة والإرسال"}
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  {cart.length > 0 && checkoutStep === "cart" && (
                    <button
                      type="button"
                      onClick={() => {
                        setCart([]);
                        toast("تم إفراغ السلة", "info");
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-500/10 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>إفراغ السلة</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCartOpen(false)}
                    className="p-2 rounded-xl hover:opacity-75"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {cart.length === 0 ? (
                  <div className="text-center py-16 space-y-3">
                    <ShoppingBag className="w-12 h-12 mx-auto opacity-30" />
                    <p
                      className="text-sm font-semibold"
                      style={{ color: palette.mutedText }}
                    >
                      {arDictionary.menu.emptyCart}
                    </p>
                  </div>
                ) : checkoutStep === "cart" ? (
                  <div className="space-y-3">
                    {cart.map((c) => {
                      const customChips = formatCartItemCustomizations(c);
                      return (
                        <div
                          key={c.cartLineId}
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                          }}
                          className="p-3 rounded-2xl border space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="font-extrabold text-sm leading-snug">
                                {c.item.name}
                              </p>
                              {customChips.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {customChips.map((chip) => (
                                    <span
                                      key={chip}
                                      className="px-2 py-0.5 rounded-md text-[10px] font-bold"
                                      style={{
                                        backgroundColor: palette.accentSoft,
                                        color: palette.accent,
                                      }}
                                    >
                                      {chip}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                updateCartLineQty(c.cartLineId, -c.quantity)
                              }
                              aria-label="حذف الصنف"
                              className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <span
                              className="text-xs font-extrabold"
                              style={{ color: palette.accent }}
                            >
                              {formatPrice(
                                Number(c.unitPrice) * c.quantity,
                                liveTenant.currency
                              )}
                              {c.quantity > 1 && (
                                <span
                                  className="text-[10px] font-normal mr-1"
                                  style={{ color: palette.mutedText }}
                                >
                                  ({formatPrice(c.unitPrice, liveTenant.currency)}{" "}
                                  للوحدة)
                                </span>
                              )}
                            </span>

                            <div
                              className="inline-flex items-center gap-2 rounded-xl p-1 border"
                              style={{
                                backgroundColor: palette.card,
                                borderColor: palette.border,
                              }}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartLineQty(c.cartLineId, -1)
                                }
                                className="p-1 rounded-lg hover:opacity-75"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-xs font-extrabold min-w-[1.25rem] text-center">
                                {c.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartLineQty(c.cartLineId, 1)
                                }
                                className="p-1 rounded-lg hover:opacity-75"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  /* ---------- CHECKOUT DETAILS STEP ---------- */
                  <div className="space-y-4">
                    {/* Order Type */}
                    {liveTenant.has_delivery && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-extrabold">
                          طريقة الاستلام
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setOrderType("delivery")}
                            className="p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition"
                            style={
                              orderType === "delivery"
                                ? {
                                    borderColor: palette.accent,
                                    backgroundColor: palette.accentSoft,
                                    color: palette.accent,
                                  }
                                : { borderColor: palette.border }
                            }
                          >
                            <Truck className="w-4 h-4" />
                            <span>توصيل للموقع</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderType("pickup")}
                            className="p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition"
                            style={
                              orderType === "pickup"
                                ? {
                                    borderColor: palette.accent,
                                    backgroundColor: palette.accentSoft,
                                    color: palette.accent,
                                  }
                                : { borderColor: palette.border }
                            }
                          >
                            <Store className="w-4 h-4" />
                            <span>استلام من الفرع</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Optional Customer Info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-bold">
                          الاسم{" "}
                          <span
                            className="font-normal text-[11px]"
                            style={{ color: palette.mutedText }}
                          >
                            (اختياري)
                          </span>
                        </label>
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="مثال: أحمد"
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                            color: palette.text,
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold">
                          رقم الجوال{" "}
                          <span
                            className="font-normal text-[11px]"
                            style={{ color: palette.mutedText }}
                          >
                            (اختياري)
                          </span>
                        </label>
                        <input
                          type="tel"
                          dir="ltr"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="77XXXXXXX"
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                            color: palette.text,
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border text-sm text-right focus:outline-none"
                        />
                      </div>
                    </div>

                    {orderType === "delivery" && (
                      <div className="space-y-1">
                        <label className="text-xs font-extrabold">
                          عنوان التوصيل بالتفصيل{" "}
                          <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={deliveryAddress}
                          onChange={(e) => {
                            setDeliveryAddress(e.target.value);
                            if (orderError) setOrderError(null);
                          }}
                          placeholder="الحي، الشارع، أقرب معلم..."
                          style={{
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                            color: palette.text,
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border text-sm focus:outline-none"
                        />
                      </div>
                    )}

                    {/* Payment Method */}
                    <div className="space-y-2">
                      <label className="text-xs font-extrabold">
                        طريقة الدفع
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("cash_on_delivery")}
                          className="p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition"
                          style={
                            paymentMethod === "cash_on_delivery"
                              ? {
                                  borderColor: palette.accent,
                                  backgroundColor: palette.accentSoft,
                                  color: palette.accent,
                                }
                              : { borderColor: palette.border }
                          }
                        >
                          <Banknote className="w-4 h-4" />
                          <span>نقداً عند الاستلام</span>
                        </button>
                        {liveWallets.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setPaymentMethod("wallet")}
                            className="p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition"
                            style={
                              paymentMethod === "wallet"
                                ? {
                                    borderColor: palette.accent,
                                    backgroundColor: palette.accentSoft,
                                    color: palette.accent,
                                  }
                                : { borderColor: palette.border }
                            }
                          >
                            <WalletIcon className="w-4 h-4" />
                            <span>محفظة إلكترونية</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Electronic Wallets Selector (Account visible + copyable here before sharing) */}
                    {paymentMethod === "wallet" && liveWallets.length > 0 && (
                      <div
                        className="space-y-3 rounded-2xl p-3.5 border"
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        }}
                      >
                        <p className="text-xs font-extrabold">
                          اختر المحفظة وانسخ رقم الحساب للتحويل:
                        </p>
                        <div className="space-y-2">
                          {liveWallets.map((w) => {
                            const selected = selectedWalletId === w.id;
                            return (
                              <div
                                key={w.id}
                                onClick={() => setSelectedWalletId(w.id)}
                                className="cursor-pointer p-3 rounded-xl border transition"
                                style={{
                                  backgroundColor: palette.card,
                                  borderColor: selected
                                    ? palette.accent
                                    : palette.border,
                                }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {w.logo_url && (
                                      /* eslint-disable-next-line @next/next/no-img-element */
                                      <img
                                        src={w.logo_url}
                                        alt={w.name}
                                        className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 border border-slate-200/60 shrink-0"
                                      />
                                    )}
                                    <div className="min-w-0">
                                      <p className="text-xs font-extrabold truncate">
                                        {w.name}
                                      </p>
                                      {w.account_name && (
                                        <p
                                          className="text-[11px] truncate"
                                          style={{ color: palette.mutedText }}
                                        >
                                          باسم: {w.account_name}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      copyWalletNumber(w.account_number);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-extrabold shrink-0"
                                    style={{
                                      backgroundColor: palette.accentSoft,
                                      color: palette.accent,
                                    }}
                                  >
                                    <span dir="ltr">{w.account_number}</span>
                                    {copiedAccount === w.account_number ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold">
                            رقم العملية المرجعي{" "}
                            <span
                              className="font-normal"
                              style={{ color: palette.mutedText }}
                            >
                              (اختياري)
                            </span>
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            value={transactionRef}
                            onChange={(e) => setTransactionRef(e.target.value)}
                            placeholder="رقم الحوالة / الإشعار إن وُجد"
                            style={{
                              backgroundColor: palette.card,
                              borderColor: palette.border,
                              color: palette.text,
                            }}
                            className="w-full px-3 py-2 rounded-xl border text-xs text-right focus:outline-none"
                          />
                        </div>

                        {/* Optional Local Proof Image (WhatsApp Only) */}
                        <div
                          className="space-y-2 pt-2 border-t"
                          style={{ borderColor: palette.border }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-bold">
                              صورة إشعار التحويل عبر واتساب{" "}
                              <span
                                className="font-normal"
                                style={{ color: palette.mutedText }}
                              >
                                (اختياري)
                              </span>
                            </label>
                            {proofFile && (
                              <button
                                type="button"
                                onClick={clearProofFile}
                                className="text-[11px] font-bold text-rose-500 hover:underline"
                              >
                                إزالة الصورة
                              </button>
                            )}
                          </div>

                          <input
                            ref={proofInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleProofSelect}
                            className="hidden"
                          />

                          {proofPreviewUrl ? (
                            <div className="flex items-center gap-3 p-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={proofPreviewUrl}
                                alt="معاينة الإشعار"
                                className="w-12 h-12 rounded-lg object-cover border border-white/15 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-emerald-500 truncate">
                                  تم إرفاق الإشعار لمحادثة واتساب
                                </p>
                                <p
                                  className="text-[10px]"
                                  style={{ color: palette.mutedText }}
                                >
                                  (الرسائل النصية SMS تُرسل الفاتورة كنص فقط دون
                                  صور)
                                </p>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => proofInputRef.current?.click()}
                              className="w-full py-2.5 px-3 rounded-xl border border-dashed text-xs font-bold flex items-center justify-center gap-2 hover:opacity-85 transition"
                              style={{
                                borderColor: palette.border,
                                color: palette.mutedText,
                              }}
                            >
                              <ImagePlus
                                className="w-4 h-4"
                                style={{ color: palette.accent }}
                              />
                              <span>إرفاق صورة إشعار التحويل (واتساب)</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Notes */}
                    <div className="space-y-1">
                      <label className="text-xs font-bold">
                        ملاحظات إضافية{" "}
                        <span
                          className="font-normal text-[11px]"
                          style={{ color: palette.mutedText }}
                        >
                          (اختياري)
                        </span>
                      </label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="بدون بصل، زيادة صوص..."
                        style={{
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                          color: palette.text,
                        }}
                        className="w-full px-3.5 py-2 rounded-xl border text-xs focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Drawer Footer */}
              {cart.length > 0 && (
                <div
                  className="p-4 sm:p-5 border-t space-y-3 pb-[calc(1rem+env(safe-area-inset-bottom))]"
                  style={{
                    borderColor: palette.border,
                    backgroundColor: palette.surface,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-sm font-bold"
                      style={{ color: palette.mutedText }}
                    >
                      الإجمالي الكلي
                    </span>
                    <span
                      className="text-xl font-extrabold"
                      style={{ color: palette.accent }}
                    >
                      {formatPrice(cartTotal, liveTenant.currency)}
                    </span>
                  </div>

                  {orderError && (
                    <p className="text-xs font-bold text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
                      {orderError}
                    </p>
                  )}

                  {checkoutStep === "cart" ? (
                    <button
                      type="button"
                      onClick={() => setCheckoutStep("details")}
                      className="w-full py-3.5 rounded-xl font-extrabold text-sm shadow-lg"
                      style={{
                        backgroundColor: palette.accent,
                        color: palette.buttonText,
                      }}
                    >
                      متابعة لإرسال الفاتورة
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => handleSendOrder("whatsapp")}
                        className="w-full py-3.5 rounded-xl font-extrabold text-white text-sm bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center gap-2 shadow-lg transition"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>إرسال الفاتورة عبر واتساب</span>
                      </button>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSendOrder("sms")}
                          className="flex-1 py-2.5 rounded-xl font-bold text-xs border flex items-center justify-center gap-1.5"
                          style={{ borderColor: palette.border }}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>رسالة نصية (SMS)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCheckoutStep("cart")}
                          className="px-4 py-2.5 rounded-xl font-bold text-xs border"
                          style={{ borderColor: palette.border }}
                        >
                          رجوع للسلة
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ==================== POST-SHARE CONFIRMATION + THANK YOU & EXPERIENCE RATING ==================== */}
      <ThankYouFeedbackModal
        open={postShareOpen}
        session={postShareSession}
        tenantId={liveTenant.id}
        tenantName={liveTenant.name_ar}
        accentColor={palette.accent}
        buttonTextColor={palette.buttonText}
        onConfirmShareCompleted={handleConfirmShareCompleted}
        onCancelBeforeSend={handleCancelBeforeSend}
        onCloseAfterThankYou={handleCloseAfterThankYou}
        onRestoreOrder={
          restorableOrder ? handleRestorePreviousOrder : undefined
        }
      />
    </div>
  );
}
