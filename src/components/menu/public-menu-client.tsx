"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  MapPin,
  Phone,
  Instagram,
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  X,
  Copy,
  Check,
  Sparkles,
  Sun,
  Moon,
  ChevronDown,
  ChevronUp,
  Truck,
  Store,
  Wallet as WalletIcon,
  Banknote,
  MessageCircle,
  MessageSquareText,
  Lock,
  PauseCircle,
  UtensilsCrossed,
  Flame,
  CupSoda,
  Sandwich,
  Bell,
  BellRing,
  LayoutGrid,
  List,
  BookOpen,
  Home,
  WifiOff,
  RefreshCw,
  RotateCcw,
  Share2,
  Loader2,
  ImagePlus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/providers/theme-provider";
import { MenuzLogo, SamerzLogo } from "@/components/ui/brand-logo";
import { PwaInstallButton, PwaOnboardingHint } from "@/components/pwa/install-button";
import { EmptyStateCard } from "@/components/ui/skeletons";
import {
  ThankYouFeedbackModal,
  type CompletedOrderSummary,
} from "@/components/menu/thank-you-feedback-modal";
import {
  resolveTenantTheme,
  type ResolvedTenantTheme,
} from "@/lib/theme-colors";
import {
  loadTenantCartSnapshot,
  loadTenantMenuSnapshot,
  loadTenantViewMode,
  prewarmTenantImageCache,
  saveTenantCartSnapshot,
  saveTenantMenuSnapshot,
  saveTenantViewMode,
  type OfflineViewMode,
} from "@/lib/offline-store";
import {
  buildSmsUrl,
  buildWhatsAppUrl,
  cn,
  formatArabicDate,
  formatInvoiceMessage,
  formatPrice,
  generateLocalInvoiceRef,
  isOfferCurrentlyActive,
  normalizePhoneForWhatsApp,
} from "@/lib/utils";
import type {
  Category,
  MenuBadge,
  MenuItem,
  Offer,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";

interface CartLine {
  item: MenuItem;
  quantity: number;
}

interface StoredLastOrder {
  savedAt: number;
  lines: Array<{ id: string; quantity: number }>;
}

const LAST_ORDER_TTL_MS = 15 * 60 * 1000;
const MAX_PROOF_BYTES = 8 * 1024 * 1024;

const BADGE_META: Record<MenuBadge, { label: string; className: string }> = {
  best_seller: {
    label: "🔥 الأكثر طلباً",
    className: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
  new: {
    label: "🆕 جديد",
    className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  },
  limited_offer: {
    label: "⏰ عرض محدود",
    className: "bg-amber-500/20 text-amber-300 border-amber-500/35",
  },
  unavailable: {
    label: "🚫 غير متوفر",
    className: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  },
};

function sanitizeExternalSocialUrl(
  platform: "instagram" | "facebook" | "tiktok",
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return null;

  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    try {
      const u = new URL(trimmed);
      if (u.protocol === "https:" || u.protocol === "http:") return trimmed;
      return null;
    } catch {
      return null;
    }
  }

  const handle = trimmed.replace(/^@+/, "");
  if (!handle) return null;
  if (platform === "instagram")
    return `https://instagram.com/${encodeURIComponent(handle)}`;
  if (platform === "facebook")
    return `https://facebook.com/${encodeURIComponent(handle)}`;
  return `https://tiktok.com/@${encodeURIComponent(handle)}`;
}

function DishArtFallback({
  name,
  themeColors,
  compact = false,
}: {
  name: string;
  themeColors: ResolvedTenantTheme;
  compact?: boolean;
}) {
  const lower = name.toLowerCase();
  const Icon =
    lower.includes("كركديه") ||
    lower.includes("عصير") ||
    lower.includes("مشروب")
      ? CupSoda
      : lower.includes("سندوتش") || lower.includes("برجر")
        ? Sandwich
        : lower.includes("اندوميتو") || lower.includes("نودلز")
          ? Flame
          : UtensilsCrossed;

  return (
    <div
      className="w-full h-full flex items-center justify-center relative overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${themeColors.primary} 0%, ${themeColors.background} 100%)`,
      }}
    >
      <div
        className="absolute -top-6 -right-6 w-16 h-16 rounded-full blur-xl opacity-30"
        style={{ backgroundColor: themeColors.accent }}
      />
      <Icon
        className={cn(
          "relative z-10 drop-shadow",
          compact ? "w-6 h-6" : "w-9 h-9"
        )}
        style={{ color: themeColors.accent }}
      />
    </div>
  );
}

function TenantSocialIcons({
  tenant,
  themeColors,
  inHeader = false,
}: {
  tenant: Tenant;
  themeColors: ResolvedTenantTheme;
  inHeader?: boolean;
}) {
  const whatsappDigits = normalizePhoneForWhatsApp(
    tenant.whatsapp || tenant.phone
  );
  const instagramUrl = sanitizeExternalSocialUrl("instagram", tenant.instagram);
  const facebookUrl = sanitizeExternalSocialUrl("facebook", tenant.facebook);
  const tiktokUrl = sanitizeExternalSocialUrl("tiktok", tenant.tiktok);

  const links: Array<{
    key: string;
    href: string;
    label: string;
    text: string;
    external?: boolean;
  }> = [];

  if (tenant.phone) {
    links.push({
      key: "phone",
      href: `tel:${tenant.phone.trim()}`,
      label: "اتصال هاتفي",
      text: "اتصال",
    });
  }
  if (whatsappDigits) {
    links.push({
      key: "whatsapp",
      href: `https://wa.me/${whatsappDigits}`,
      label: "واتساب",
      text: "واتساب",
      external: true,
    });
  }
  if (instagramUrl) {
    links.push({
      key: "instagram",
      href: instagramUrl,
      label: "إنستغرام",
      text: "إنستغرام",
      external: true,
    });
  }
  if (facebookUrl) {
    links.push({
      key: "facebook",
      href: facebookUrl,
      label: "فيسبوك",
      text: "فيسبوك",
      external: true,
    });
  }
  if (tiktokUrl) {
    links.push({
      key: "tiktok",
      href: tiktokUrl,
      label: "تيك توك",
      text: "تيك توك",
      external: true,
    });
  }

  if (links.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      {links.map((item) => (
        <a
          key={item.key}
          href={item.href}
          target={item.external ? "_blank" : undefined}
          rel={item.external ? "noopener noreferrer" : undefined}
          aria-label={item.label}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition hover:scale-[1.03] min-h-[34px]",
            inHeader
              ? "bg-white/10 border border-white/20 text-white hover:bg-white/20"
              : "border"
          )}
          style={
            inHeader
              ? undefined
              : {
                  backgroundColor: themeColors.card,
                  borderColor: themeColors.border,
                  color: themeColors.text,
                }
          }
        >
          {item.key === "phone" && (
            <Phone className="w-3.5 h-3.5" style={{ color: themeColors.accent }} />
          )}
          {item.key === "whatsapp" && (
            <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
          )}
          {item.key === "instagram" && (
            <Instagram
              className="w-3.5 h-3.5"
              style={{ color: themeColors.accent }}
            />
          )}
          {(item.key === "facebook" || item.key === "tiktok") && (
            <Share2 className="w-3.5 h-3.5" style={{ color: themeColors.accent }} />
          )}
          <span>{item.text}</span>
        </a>
      ))}
    </div>
  );
}

export function PublicMenuClient({
  tenant: initialTenant,
  categories: initialCategories,
  items: initialItems,
  offers: initialOffers,
  wallets: initialWallets,
  initialNotifications = [],
}: {
  tenant: Tenant;
  categories: Category[];
  items: MenuItem[];
  offers: Offer[];
  wallets: Wallet[];
  initialNotifications?: TenantNotification[];
}) {
  const router = useRouter();
  const { theme, toggleTheme, toast } = useApp();

  // Live vs Offline-hydrated tenant menu state (keyed off tenant.id)
  const [tenant, setTenant] = useState<Tenant>(initialTenant);
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [items, setItems] = useState<MenuItem[]>(initialItems);
  const [offers, setOffers] = useState<Offer[]>(initialOffers);
  const [wallets, setWallets] = useState<Wallet[]>(initialWallets);
  const [notifications, setNotifications] = useState<TenantNotification[]>(
    initialNotifications
  );

  // Sync props when Next.js refreshes server data after reconnect
  useEffect(() => {
    setTenant(initialTenant);
    setCategories(initialCategories);
    setItems(initialItems);
    setOffers(initialOffers);
    setWallets(initialWallets);
    setNotifications(initialNotifications);
  }, [
    initialTenant,
    initialCategories,
    initialItems,
    initialOffers,
    initialWallets,
    initialNotifications,
  ]);

  const themeColors = useMemo(
    () => resolveTenantTheme(tenant, theme),
    [tenant, theme]
  );

  const [search, setSearch] = useState("");
  const [badgeFilter, setBadgeFilter] = useState<MenuBadge | "all">("all");
  const [activeCategoryId, setActiveCategoryId] = useState<string>(
    initialCategories[0]?.id || ""
  );
  const [viewMode, setViewMode] = useState<OfflineViewMode>("cards");

  // Pre-paint splash gate: hidden immediately via HTML data attr if already seen or reduced-motion
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Featured carousel auto-scroll pause state
  const featuredStripRef = useRef<HTMLDivElement | null>(null);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [featuredPaused, setFeaturedPaused] = useState(false);

  // Notifications & per-tenant Web Push state
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(initialNotifications.length);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [subscribingPush, setSubscribingPush] = useState(false);

  const [storyOpen, setStoryOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [invoiceStep, setInvoiceStep] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Checkout state (ALL customer/payment fields optional except delivery address when delivery)
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderType, setOrderType] = useState<"delivery" | "pickup">(
    initialTenant.has_delivery ? "delivery" : "pickup"
  );
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "wallet">("cash");
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    initialWallets[0]?.id || ""
  );
  const [transactionRef, setTransactionRef] = useState("");
  const [orderNotes, setOrderNotes] = useState("");

  // Optional local-only transfer proof image (NEVER uploaded to Supabase/API)
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const proofInputRef = useRef<HTMLInputElement | null>(null);

  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [completedOrder, setCompletedOrder] =
    useState<CompletedOrderSummary | null>(null);
  const [restorableOrder, setRestorableOrder] = useState<StoredLastOrder | null>(
    null
  );

  // Clean up object URL on unmount / change
  useEffect(() => {
    return () => {
      if (proofPreviewUrl) {
        URL.revokeObjectURL(proofPreviewUrl);
      }
    };
  }, [proofPreviewUrl]);

  const activeOffers = useMemo(
    () => offers.filter((o) => isOfferCurrentlyActive(o)),
    [offers]
  );

  // 1. Dynamic PWA manifest link sync for current tenant
  useEffect(() => {
    const manifestHref = `/api/manifest/${encodeURIComponent(tenant.slug)}`;
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      document.head.appendChild(link);
    }
    link.href = manifestHref;
  }, [tenant.slug]);

  // 2. Offline-first IndexedDB hydration & sync + per-tenant Push status check
  useEffect(() => {
    if (typeof window === "undefined") return;

    const offlineNow = !window.navigator.onLine;
    setIsOffline(offlineNow);

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onMq);

    // Sync offline snapshot: save fresh server data when online, or hydrate from IDB when offline
    if (tenant.is_active) {
      if (!offlineNow && (initialItems.length > 0 || initialCategories.length > 0)) {
        const now = Date.now();
        setLastSyncedAt(now);
        setUsingOfflineCopy(false);
        saveTenantMenuSnapshot({
          tenantId: tenant.id,
          slug: tenant.slug,
          updatedAt: now,
          tenant: initialTenant,
          categories: initialCategories,
          items: initialItems,
          offers: initialOffers,
          wallets: initialWallets,
          notifications: initialNotifications,
        }).catch(() => {});

        const imageUrls = [
          initialTenant.logo_url,
          initialTenant.cover_url,
          ...initialItems.map((i) => i.image_url),
          ...initialWallets.map((w) => w.logo_url),
        ];
        prewarmTenantImageCache(tenant.slug, imageUrls).catch(() => {});
      } else {
        loadTenantMenuSnapshot(tenant.id)
          .then((snap) => {
            if (!snap) return;
            setLastSyncedAt(snap.updatedAt);
            if (offlineNow || initialItems.length === 0) {
              setTenant(snap.tenant);
              setCategories(snap.categories);
              setItems(snap.items);
              setOffers(snap.offers);
              setWallets(snap.wallets);
              setNotifications(snap.notifications);
              setUsingOfflineCopy(true);
            }
          })
          .catch(() => {});
      }
    }

    const goOffline = () => {
      setIsOffline(true);
      setUsingOfflineCopy(true);
    };
    const goOnline = () => {
      setIsOffline(false);
      setUsingOfflineCopy(false);
      setSyncingOffline(true);
      router.refresh();
      setTimeout(() => setSyncingOffline(false), 1200);
      toast("عاد الاتصال بالإنترنت — جاري مزامنة المنيو دون تغيير سلتك", "info");
    };
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);

    // Check per-tenant push subscription status (never assumes global browser subscription == this tenant)
    if (
      "Notification" in window &&
      "serviceWorker" in navigator &&
      "PushManager" in window
    ) {
      setPushSupported(true);
      navigator.serviceWorker.ready
        .then(async (reg) => {
          const sub = await reg.pushManager.getSubscription();
          if (!sub?.endpoint) {
            setPushSubscribed(false);
            return;
          }
          const res = await fetch(
            `/api/push/subscribe?tenantId=${encodeURIComponent(
              tenant.id
            )}&endpoint=${encodeURIComponent(sub.endpoint)}`
          );
          if (res.ok) {
            const data = await res.json().catch(() => null);
            setPushSubscribed(Boolean(data?.subscribed));
          } else {
            setPushSubscribed(false);
          }
        })
        .catch(() => setPushSubscribed(false));
    }

    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
      mq.removeEventListener?.("change", onMq);
    };
  }, [
    tenant.id,
    tenant.slug,
    tenant.is_active,
    initialTenant,
    initialCategories,
    initialItems,
    initialOffers,
    initialWallets,
    initialNotifications,
    router,
    toast,
  ]);

  // 3. Pre-paint splash dismissal timer (marks once-per-session per tenant.id)
  const dismissSplash = useCallback(() => {
    setSplashDismissed(true);
    try {
      sessionStorage.setItem(`menuz-splash-v5-${tenant.id}`, "1");
      document.documentElement.dataset.menuzSplashSkip = "1";
    } catch {
      // ignore
    }
  }, [tenant.id]);

  useEffect(() => {
    if (!tenant.is_active) {
      setSplashDismissed(true);
      return;
    }
    const key = `menuz-splash-v5-${tenant.id}`;
    try {
      if (
        document.documentElement.dataset.menuzSplashSkip === "1" ||
        sessionStorage.getItem(key) ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        setSplashDismissed(true);
        return;
      }
    } catch {
      // ignore
    }

    const timer = setTimeout(() => {
      dismissSplash();
    }, 2400);
    return () => clearTimeout(timer);
  }, [tenant.id, tenant.is_active, dismissSplash]);

  // 4. Load & persist ViewMode PER TENANT (tenant.id)
  useEffect(() => {
    const saved = loadTenantViewMode(tenant.id);
    if (saved) {
      setViewMode(saved);
    }
  }, [tenant.id]);

  const changeViewMode = (mode: OfflineViewMode) => {
    setViewMode(mode);
    saveTenantViewMode(tenant.id, mode).catch(() => {});
  };

  // 5. Record 1 menu_scan per browser session (when online)
  useEffect(() => {
    if (!tenant.is_active || isOffline) return;
    try {
      const key = `menuz-scanned-${tenant.id}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // ignore
    }

    fetch("/api/analytics/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: tenant.id,
        eventType: "menu_scan",
      }),
    }).catch(() => {});
  }, [tenant.id, tenant.is_active, isOffline]);

  // 6. Subscribe to Supabase Realtime strictly isolated by tenant_id
  useEffect(() => {
    if (!tenant.is_active) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`notifications-${tenant.id}`)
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
          if (incoming.tenant_id !== tenant.id) return;
          if (new Date(incoming.expires_at).getTime() <= Date.now()) return;
          if (
            incoming.scheduled_for &&
            new Date(incoming.scheduled_for).getTime() > Date.now()
          ) {
            return;
          }
          setNotifications((prev) => [incoming, ...prev]);
          setUnreadCount((c) => c + 1);
          toast(`🔔 ${incoming.title}: ${incoming.body}`, "info");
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
          if (deletedId) {
            setNotifications((prev) => prev.filter((n) => n.id !== deletedId));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tenant.id, tenant.is_active, toast]);

  // 7. Load & persist cart per tenant.id (IndexedDB + localStorage fallback)
  useEffect(() => {
    let active = true;
    loadTenantCartSnapshot(tenant.id)
      .then((snap) => {
        if (!active) return;
        if (snap && Array.isArray(snap.lines)) {
          const restored: CartLine[] = [];
          for (const row of snap.lines) {
            const found =
              items.find((i) => i.id === row.itemId && i.is_available) ||
              (row.item && row.item.is_available ? row.item : undefined);
            if (found && row.quantity > 0) {
              restored.push({ item: found, quantity: row.quantity });
            }
          }
          setCart(restored);
        }
        if (
          snap?.restorableSavedAt &&
          Date.now() - snap.restorableSavedAt < LAST_ORDER_TTL_MS &&
          Array.isArray(snap.restorableLines) &&
          snap.restorableLines.length > 0
        ) {
          setRestorableOrder({
            savedAt: snap.restorableSavedAt,
            lines: snap.restorableLines.map((l) => ({
              id: l.itemId,
              quantity: l.quantity,
            })),
          });
        }
      })
      .finally(() => {
        if (active) setCartHydrated(true);
      });

    return () => {
      active = false;
    };
  }, [tenant.id, items]);

  useEffect(() => {
    if (!cartHydrated) return;
    saveTenantCartSnapshot({
      tenantId: tenant.id,
      slug: tenant.slug,
      updatedAt: Date.now(),
      lines: cart.map((c) => ({
        itemId: c.item.id,
        quantity: c.quantity,
        item: c.item,
      })),
      restorableLines: restorableOrder?.lines.map((l) => ({
        itemId: l.id,
        quantity: l.quantity,
      })),
      restorableSavedAt: restorableOrder?.savedAt,
    }).catch(() => {});
  }, [cart, restorableOrder, cartHydrated, tenant.id, tenant.slug]);

  const featuredItems = useMemo(
    () => items.filter((i) => i.is_featured && i.is_available),
    [items]
  );

  // 8. Smooth, slightly faster featured carousel with instant pause & reliable auto-resume
  const pauseFeaturedCarousel = useCallback(() => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    setFeaturedPaused(true);
  }, []);

  const resumeFeaturedCarousel = useCallback((delayMs = 450) => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = setTimeout(() => {
      setFeaturedPaused(false);
    }, delayMs);
  }, []);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion || featuredPaused || featuredItems.length < 2) return;
    const el = featuredStripRef.current;
    if (!el) return;

    const timer = setInterval(() => {
      const node = featuredStripRef.current;
      if (!node) return;
      const maxScroll = node.scrollWidth - node.clientWidth;
      if (maxScroll <= 10) return;

      const step = 200;
      const currentAbs = Math.abs(node.scrollLeft);
      if (currentAbs + step >= maxScroll - 8) {
        node.scrollTo({ left: 0, behavior: "smooth" });
      } else {
        const dir = getComputedStyle(node).direction === "rtl" ? -1 : 1;
        node.scrollBy({ left: dir * step, behavior: "smooth" });
      }
    }, 2000);

    return () => clearInterval(timer);
  }, [reducedMotion, featuredPaused, featuredItems.length]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.ingredients || "").toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q);
      const matchBadge =
        badgeFilter === "all" || item.badges.includes(badgeFilter);
      return matchSearch && matchBadge;
    });
  }, [items, search, badgeFilter]);

  const cartCount = useMemo(
    () => cart.reduce((acc, c) => acc + c.quantity, 0),
    [cart]
  );

  const cartTotal = useMemo(
    () => cart.reduce((acc, c) => acc + Number(c.item.price) * c.quantity, 0),
    [cart]
  );

  const getQty = (id: string) =>
    cart.find((c) => c.item.id === id)?.quantity || 0;

  const addToCart = useCallback(
    (item: MenuItem) => {
      if (!item.is_available || item.badges.includes("unavailable")) return;
      setCart((prev) => {
        const existing = prev.find((c) => c.item.id === item.id);
        if (existing) {
          return prev.map((c) =>
            c.item.id === item.id ? { ...c, quantity: c.quantity + 1 } : c
          );
        }
        return [...prev, { item, quantity: 1 }];
      });
      toast(`تمت إضافة «${item.name}» للسلة`, "success");
    },
    [toast]
  );

  const updateQty = useCallback((itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          c.item.id === itemId ? { ...c, quantity: c.quantity + delta } : c
        )
        .filter((c) => c.quantity > 0)
    );
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    toast("تم إفراغ السلة", "info");
  }, [toast]);

  const restoreLastOrder = useCallback(() => {
    if (!restorableOrder) return;
    const restored: CartLine[] = [];
    for (const row of restorableOrder.lines) {
      const found = items.find((i) => i.id === row.id && i.is_available);
      if (found && row.quantity > 0) {
        restored.push({ item: found, quantity: row.quantity });
      }
    }
    if (restored.length === 0) {
      toast("أصناف الطلب السابق لم تعد متوفرة", "error");
      return;
    }
    setCart(restored);
    setCompletedOrder(null);
    setInvoiceStep(false);
    setCartOpen(true);
    toast("تمت استعادة أصناف طلبك السابق", "success");
  }, [restorableOrder, items, toast]);

  const openItemDetail = (item: MenuItem) => {
    setSelectedItem(item);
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
  };

  const copyText = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast(`تم نسخ ${label}`, "success");
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast("تعذر النسخ التلقائي", "error");
    }
  };

  const scrollToCategory = (catId: string) => {
    setActiveCategoryId(catId);
    const el = document.getElementById(`cat-${catId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const selectedWallet =
    wallets.find((w) => w.id === selectedWalletId) || wallets[0];

  const handleToggleWebPush = async () => {
    if (!pushSupported || subscribingPush) return;
    if (isOffline) {
      toast("يتطلب تفعيل أو إلغاء إشعارات الدفع اتصالاً بالإنترنت", "info");
      return;
    }
    setSubscribingPush(true);
    try {
      const reg = await navigator.serviceWorker.ready;

      if (pushSubscribed) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          const delRes = await fetch("/api/push/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tenantId: tenant.id,
              endpoint: sub.endpoint,
            }),
          });
          const delJson = await delRes.json().catch(() => null);
          // Only unsubscribe the browser endpoint when NO other tenant still relies on it
          if (delRes.ok && delJson?.remainingTenantsCount === 0) {
            await sub.unsubscribe();
          }
        }
        setPushSubscribed(false);
        toast(`تم إلغاء الاشتراك في إشعارات ${tenant.name_ar}`, "info");
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("لم يتم منح صلاحية الإشعارات من المتصفح", "info");
        return;
      }

      const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidKey) {
        toast(
          "تم تفعيل تنبيهات الإشعارات داخل المنيو (مفتاح Web Push الخارجي غير مضاف بعد)",
          "info"
        );
        return;
      }

      const urlBase64ToUint8Array = (base64String: string) => {
        const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding)
          .replace(/-/g, "+")
          .replace(/_/g, "/");
        const rawData = window.atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) {
          outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
      };

      // Reuse existing browser subscription if already present (preserves other tenants)
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        });
      }

      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        const res = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tenantId: tenant.id,
            subscription: {
              endpoint: json.endpoint,
              keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
            },
          }),
        });
        if (res.ok) {
          setPushSubscribed(true);
          toast(`تم الاشتراك في إشعارات ${tenant.name_ar} بنجاح!`, "success");
        } else {
          toast("تعذر حفظ الاشتراك لإشعارات هذه الجهة", "error");
        }
      }
    } catch {
      toast("تعذر تفعيل إشعارات المتصفح على هذا الجهاز", "info");
    } finally {
      setSubscribingPush(false);
    }
  };

  const handleSelectProofImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("يرجى اختيار ملف صورة صالح (JPG / PNG / WebP)", "error");
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      toast("حجم صورة الإثبات كبير جداً (الحد الأقصى 8 ميجابايت)", "error");
      return;
    }
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setProofFile(file);
    setProofPreviewUrl(URL.createObjectURL(file));
  };

  const clearProofImage = () => {
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setProofFile(null);
    setProofPreviewUrl(null);
    if (proofInputRef.current) {
      proofInputRef.current.value = "";
    }
  };

  // Validate ONLY delivery address when delivery is chosen (everything else is optional)
  const validateCheckout = (): boolean => {
    if (cart.length === 0) {
      toast("السلة فارغة", "error");
      return false;
    }
    if (orderType === "delivery" && !deliveryAddress.trim()) {
      toast("يرجى إدخال عنوان التوصيل", "error");
      return false;
    }
    if (
      customerPhone.trim() &&
      !/^[+0-9\s()-]{6,25}$/.test(customerPhone.trim())
    ) {
      toast("يرجى التأكد من صيغة رقم الجوال أو تركه فارغاً", "error");
      return false;
    }
    return true;
  };

  // Pure local browser invoice generation & WhatsApp/SMS sharing (ZERO server persistence)
  const handleSendOrder = async (channel: "whatsapp" | "sms") => {
    if (submittingOrder) return;
    if (!validateCheckout()) return;

    setSubmittingOrder(true);
    try {
      const invoiceRef = generateLocalInvoiceRef();
      const useProofForWhatsapp =
        channel === "whatsapp" && paymentMethod === "wallet" && Boolean(proofFile);

      const invoiceText = formatInvoiceMessage({
        tenantName: tenant.name_ar,
        currency: tenant.currency || "ر.ي",
        invoiceRef,
        createdAt: Date.now(),
        items: cart.map((c) => ({
          name: c.item.name,
          quantity: c.quantity,
          price: Number(c.item.price),
        })),
        total: cartTotal,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        orderType,
        deliveryAddress:
          orderType === "delivery" ? deliveryAddress.trim() : undefined,
        paymentMethod,
        walletName:
          paymentMethod === "wallet" ? selectedWallet?.name : undefined,
        walletAccount:
          paymentMethod === "wallet"
            ? selectedWallet?.account_number
            : undefined,
        transactionRef:
          paymentMethod === "wallet"
            ? transactionRef.trim() || undefined
            : undefined,
        notes: orderNotes.trim() || undefined,
        isOffline,
        hasAttachedProof: useProofForWhatsapp,
      });

      const whatsappUrl = buildWhatsAppUrl(
        tenant.whatsapp || tenant.phone,
        invoiceText
      );
      const smsUrl = buildSmsUrl(tenant.phone, invoiceText);

      let sharedWithWebShare = false;
      if (
        useProofForWhatsapp &&
        proofFile &&
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        typeof navigator.share === "function"
      ) {
        try {
          if (navigator.canShare({ files: [proofFile] })) {
            await navigator.share({
              title: `فاتورة طلب — ${tenant.name_ar}`,
              text: invoiceText,
              files: [proofFile],
            });
            sharedWithWebShare = true;
          }
        } catch (err: unknown) {
          if (err instanceof Error && err.name === "AbortError") {
            // User cancelled share sheet — preserve cart & stay on checkout
            toast("تم إلغاء المشاركة — سلتك محفوظة كما هي", "info");
            return;
          }
          // Fall back smoothly to wa.me text + proof download button on modal
        }
      }

      if (!sharedWithWebShare) {
        const targetUrl = channel === "whatsapp" ? whatsappUrl : smsUrl;
        if (channel === "sms") {
          window.location.href = targetUrl;
        } else {
          window.open(targetUrl, "_blank", "noopener,noreferrer");
        }
      }

      const itemsSummary = cart.map((c) => ({
        name: c.item.name,
        quantity: c.quantity,
        unit_price: Number(c.item.price),
        line_total: Math.round(Number(c.item.price) * c.quantity * 100) / 100,
      }));

      const backup: StoredLastOrder = {
        savedAt: Date.now(),
        lines: cart.map((c) => ({ id: c.item.id, quantity: c.quantity })),
      };
      setRestorableOrder(backup);

      const modalProofUrl =
        useProofForWhatsapp && proofFile ? URL.createObjectURL(proofFile) : null;

      setCompletedOrder({
        invoiceRef,
        items: itemsSummary,
        computedTotal: cartTotal,
        currency: tenant.currency || "ر.ي",
        invoiceText,
        whatsappUrl,
        smsUrl,
        channel,
        hasProofFile: useProofForWhatsapp,
        proofDownloadUrl: modalProofUrl,
        proofFileName: proofFile?.name || null,
        sharedWithWebShare,
      });

      setCart([]);
      setCartOpen(false);
      setInvoiceStep(false);
      clearProofImage();
    } finally {
      setSubmittingOrder(false);
    }
  };

  // Pre-paint inline script that runs synchronously before React paint
  const prePaintSplashScript = `(function(){try{var k="menuz-splash-v5-"+${JSON.stringify(
    tenant.id
  )};if(sessionStorage.getItem(k)||(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)){document.documentElement.dataset.menuzSplashSkip="1";}}catch(e){}})();`;

  // SUSPENDED TENANT SCREEN
  if (!tenant.is_active) {
    return (
      <main
        className="min-h-[100dvh] flex items-center justify-center p-4 sm:p-6"
        style={{ backgroundColor: themeColors.background, color: themeColors.text }}
      >
        <div
          className="max-w-md w-full rounded-3xl p-6 sm:p-8 text-center space-y-6 border shadow-2xl"
          style={{
            backgroundColor: themeColors.card,
            borderColor: themeColors.border,
          }}
        >
          <div className="flex items-center justify-between">
            <MenuzLogo height={34} />
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2.5 rounded-xl border"
              style={{ borderColor: themeColors.border }}
              aria-label="تبديل المظهر"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4" style={{ color: themeColors.accent }} />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>

          {tenant.logo_url && (
            <div
              className="w-24 h-24 mx-auto rounded-full overflow-hidden border-2 shadow-xl"
              style={{ borderColor: themeColors.accent }}
            >
              <Image
                src={tenant.logo_url}
                alt={tenant.name_ar}
                width={96}
                height={96}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 text-amber-400 text-xs font-bold">
              <PauseCircle className="w-4 h-4" />
              <span>المنيو متوقف مؤقتاً</span>
            </div>
            <h1 className="text-2xl font-black">{tenant.name_ar}</h1>
            <p className="text-sm leading-relaxed" style={{ color: themeColors.mutedText }}>
              {tenant.suspended_message}
            </p>
          </div>

          {tenant.phone && (
            <a
              href={`tel:${tenant.phone}`}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold shadow-lg"
              style={{
                backgroundColor: themeColors.accent,
                color: themeColors.buttonText,
              }}
            >
              <Phone className="w-4 h-4" />
              <span>تواصل مع المطعم: {tenant.phone}</span>
            </a>
          )}

          <div className="pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
              style={{ color: themeColors.accent }}
            >
              <Home className="w-3.5 h-3.5" />
              <span>الصفحة الرئيسية العامة</span>
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div
      className="min-h-[100dvh] flex flex-col pb-[calc(6.5rem+env(safe-area-inset-bottom))] transition-colors duration-300 overflow-x-hidden"
      style={{
        backgroundColor: themeColors.background,
        color: themeColors.text,
      }}
    >
      {/* PRE-PAINT WELCOME SPLASH GATE (renders before menu content on first visit, never flashes menu) */}
      <script dangerouslySetInnerHTML={{ __html: prePaintSplashScript }} />
      {!splashDismissed && (
        <div
          className="menuz-splash-gate fixed inset-0 z-[90] flex flex-col items-center justify-center gap-5 px-6"
          style={{
            background: `linear-gradient(135deg, ${themeColors.primary} 0%, ${themeColors.background} 100%)`,
            color: themeColors.primaryButtonText,
          }}
        >
          <button
            type="button"
            onClick={dismissSplash}
            className="absolute top-[calc(1.25rem+env(safe-area-inset-top))] left-5 px-3.5 py-2 rounded-full text-xs font-bold bg-white/15 hover:bg-white/25 text-white backdrop-blur-md transition min-h-[36px]"
          >
            تخطي ✕
          </button>

          {tenant.logo_url && (
            <div
              className="w-20 h-20 rounded-3xl overflow-hidden border-2 shadow-2xl"
              style={{ borderColor: themeColors.accent }}
            >
              <Image
                src={tenant.logo_url}
                alt={tenant.name_ar}
                width={80}
                height={80}
                priority
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <MenuzLogo forceTheme="dark" height={42} />

          <div className="text-center space-y-1">
            <p
              className="text-xs tracking-widest font-bold"
              style={{ color: themeColors.accent }}
            >
              أهلاً بكم في
            </p>
            <p className="font-display text-2xl font-black text-white">
              {tenant.name_ar}
            </p>
            <p className="text-xs text-white/75">امسح.. اطلب.. واستمتع</p>
          </div>

          <div className="w-44 h-1 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full animate-menuz-splash-bar"
              style={{ backgroundColor: themeColors.accent }}
            />
          </div>
        </div>
      )}

      {/* OFFLINE / CACHED STATUS BANNER */}
      {(isOffline || usingOfflineCopy) && (
        <div className="bg-amber-600 text-white py-2 px-3 sm:px-4 text-xs font-bold">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span className="truncate">
                تصفح دون اتصال{" "}
                {lastSyncedAt
                  ? `• آخر مزامنة: ${formatArabicDate(lastSyncedAt)}`
                  : "• نسخة محفوظة قد لا تعكس أحدث تعديل"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (navigator.onLine) {
                  setSyncingOffline(true);
                  router.refresh();
                  setTimeout(() => setSyncingOffline(false), 1000);
                } else {
                  toast("لا يزال الجهاز غير متصل بالإنترنت", "info");
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/25 hover:bg-black/40 shrink-0"
            >
              <RefreshCw
                className={cn("w-3.5 h-3.5", syncingOffline && "animate-spin")}
              />
              <span>تحديث</span>
            </button>
          </div>
        </div>
      )}

      {/* HERO / COVER HEADER (Mobile-first safe-area & clean hierarchy) */}
      <header
        className="relative overflow-hidden border-b pt-[env(safe-area-inset-top)]"
        style={{ borderColor: themeColors.border }}
      >
        <div
          className="absolute inset-0"
          style={{
            background: tenant.cover_url
              ? undefined
              : `radial-gradient(circle at top right, ${themeColors.accent}36, transparent 58%), linear-gradient(135deg, ${themeColors.primary} 0%, ${themeColors.background} 100%)`,
          }}
        >
          {tenant.cover_url && (
            <>
              <Image
                src={tenant.cover_url}
                alt={tenant.name_ar}
                fill
                priority
                className="object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/62 to-black/35" />
            </>
          )}
        </div>

        <div className="relative max-w-5xl mx-auto px-3.5 sm:px-6 pt-4 pb-6 sm:pb-8 text-white space-y-4 sm:space-y-5">
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-2xl px-2.5 py-1.5 bg-white/10 backdrop-blur-md border border-white/15 hover:bg-white/15 transition shrink-0"
            >
              <MenuzLogo forceTheme="dark" height={26} />
            </Link>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {/* Notifications Bell + Per-Tenant Web Push */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((v) => !v);
                    setUnreadCount(0);
                  }}
                  className="relative p-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 hover:bg-white/20 transition min-h-[40px] min-w-[40px] flex items-center justify-center"
                  aria-label="الإشعارات"
                  title="الإشعارات"
                >
                  <Bell className="w-4 h-4" style={{ color: themeColors.accent }} />
                  {unreadCount > 0 && (
                    <span
                      className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center shadow"
                      style={{
                        backgroundColor: themeColors.accent,
                        color: themeColors.buttonText,
                      }}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.96 }}
                      className="absolute left-0 mt-2 w-80 max-w-[calc(100vw-1.75rem)] rounded-2xl p-4 border shadow-2xl z-50 space-y-3"
                      style={{
                        backgroundColor: themeColors.card,
                        color: themeColors.text,
                        borderColor: themeColors.border,
                      }}
                    >
                      <div
                        className="flex items-center justify-between border-b pb-2"
                        style={{ borderColor: themeColors.border }}
                      >
                        <span
                          className="font-extrabold text-xs flex items-center gap-1.5"
                          style={{ color: themeColors.accent }}
                        >
                          <Bell className="w-3.5 h-3.5" />
                          <span>إشعارات {tenant.name_ar}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setNotifOpen(false)}
                          className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {pushSupported && (
                        <button
                          type="button"
                          disabled={subscribingPush}
                          onClick={handleToggleWebPush}
                          className="w-full rounded-xl py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 border transition"
                          style={{
                            borderColor: themeColors.accent,
                            backgroundColor: pushSubscribed
                              ? themeColors.accentSoft
                              : "transparent",
                            color: themeColors.accent,
                          }}
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>
                            {pushSubscribed
                              ? `إشعارات ${tenant.name_ar} مفعّلة (إلغاء)`
                              : `اشترك في إشعارات ${tenant.name_ar}`}
                          </span>
                        </button>
                      )}

                      {notifications.length === 0 ? (
                        <p
                          className="text-xs text-center py-4"
                          style={{ color: themeColors.mutedText }}
                        >
                          لا توجد إشعارات حالياً.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-60 overflow-y-auto">
                          {notifications.map((n) => (
                            <div
                              key={n.id}
                              className="rounded-xl p-3 border space-y-1"
                              style={{
                                backgroundColor: themeColors.surface,
                                borderColor: themeColors.border,
                              }}
                            >
                              <p
                                className="font-bold text-xs"
                                style={{ color: themeColors.accent }}
                              >
                                {n.title}
                              </p>
                              <p className="text-xs leading-relaxed">{n.body}</p>
                              <p
                                className="text-[10px]"
                                style={{ color: themeColors.mutedText }}
                              >
                                {formatArabicDate(n.created_at)}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <PwaInstallButton
                variant="outline"
                appTitle={tenant.name_ar}
                tenantId={tenant.id}
                tenantSlug={tenant.slug}
                label="تثبيت"
                className="bg-white/10 border-white/20 text-white hover:bg-white/20"
              />

              <button
                type="button"
                onClick={toggleTheme}
                className="p-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 hover:bg-white/20 transition min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="تبديل الوضع الليلي"
              >
                {theme === "dark" ? (
                  <Sun className="w-4 h-4" style={{ color: themeColors.accent }} />
                ) : (
                  <Moon className="w-4 h-4 text-white" />
                )}
              </button>
            </div>
          </div>

          {/* Tenant Identity */}
          <div className="flex flex-row sm:items-center gap-3.5 sm:gap-5">
            <div
              className="w-20 h-20 sm:w-28 sm:h-28 rounded-2xl sm:rounded-3xl overflow-hidden border-2 shadow-2xl shrink-0"
              style={{
                borderColor: themeColors.accent,
                backgroundColor: themeColors.primary,
              }}
            >
              {tenant.logo_url ? (
                <Image
                  src={tenant.logo_url}
                  alt={tenant.name_ar}
                  width={112}
                  height={112}
                  priority
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex items-center justify-center text-2xl sm:text-3xl font-black"
                  style={{ color: themeColors.accent }}
                >
                  {tenant.name_ar.slice(0, 1)}
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl sm:text-4xl font-black text-white leading-tight">
                  {tenant.name_ar}
                </h1>
                {tenant.name_en && (
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider bg-white/10 border border-white/15"
                    style={{ color: themeColors.accent }}
                  >
                    {tenant.name_en}
                  </span>
                )}
              </div>

              {tenant.description && (
                <p className="text-xs sm:text-sm text-slate-200 max-w-2xl leading-relaxed line-clamp-2 sm:line-clamp-none">
                  {tenant.description}
                </p>
              )}
            </div>
          </div>

          {/* Location, delivery & story badges */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-200">
            {tenant.address && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/10">
                <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: themeColors.accent }} />
                <span>{tenant.address}</span>
              </span>
            )}
            {tenant.has_delivery && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 font-semibold">
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>{tenant.delivery_note || "خدمة التوصيل متوفرة"}</span>
              </span>
            )}
            {tenant.story && (
              <button
                type="button"
                onClick={() => setStoryOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-bold transition"
                style={{
                  backgroundColor: themeColors.accentSoft,
                  borderColor: themeColors.accent,
                  color: "#FFFFFF",
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>قصتنا</span>
                {storyOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          <TenantSocialIcons tenant={tenant} themeColors={themeColors} inHeader />

          <AnimatePresence>
            {storyOpen && tenant.story && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="rounded-2xl p-4 bg-white/10 backdrop-blur-md border border-white/15 text-xs sm:text-sm leading-relaxed text-slate-100">
                  {tenant.story}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* ANIMATED OFFERS MARQUEE */}
      {activeOffers.length > 0 && (
        <div
          className="py-2 overflow-hidden border-b shadow-md"
          style={{
            backgroundColor: themeColors.accent,
            color: themeColors.buttonText,
            borderColor: themeColors.border,
          }}
        >
          <div className="flex w-max animate-marquee-rtl gap-8 px-4">
            {[...activeOffers, ...activeOffers].map((offer, i) => (
              <div
                key={`${offer.id}-${i}`}
                className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold shrink-0"
              >
                <span className="px-2 py-0.5 rounded-full bg-black/25 text-white text-[11px]">
                  {offer.badge_text}
                </span>
                <span>{offer.title}</span>
                {offer.discount_text && (
                  <span className="px-2 py-0.5 rounded-md bg-white text-slate-900 text-[11px] font-black">
                    {offer.discount_text}
                  </span>
                )}
                {offer.description && (
                  <span className="opacity-90 font-normal text-xs">
                    — {offer.description}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FIRST-VISIT PER-TENANT PWA ONBOARDING HINT */}
      <PwaOnboardingHint
        tenantId={tenant.id}
        slug={tenant.slug}
        appTitle={tenant.name_ar}
        accentColor={themeColors.accent}
        buttonTextColor={themeColors.buttonText}
      />

      {/* SLEEK FEATURED ITEMS CAROUSEL (Compact, Faster, Instant Pause & Auto-Resume) */}
      {featuredItems.length > 0 && (
        <section className="max-w-5xl w-full mx-auto px-3.5 sm:px-6 pt-5">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="font-display text-base sm:text-lg font-black flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" style={{ color: themeColors.accent }} />
              <span>الأصناف المميزة</span>
            </h2>
            {featuredItems.length > 1 && !reducedMotion && (
              <span
                className="text-[11px] font-semibold"
                style={{ color: themeColors.mutedText }}
              >
                {featuredPaused ? "متوقف مؤقتاً" : "يتحرك تلقائياً"}
              </span>
            )}
          </div>

          <div
            ref={featuredStripRef}
            onPointerDown={pauseFeaturedCarousel}
            onPointerUp={() => resumeFeaturedCarousel(700)}
            onPointerCancel={() => resumeFeaturedCarousel(700)}
            onTouchStart={pauseFeaturedCarousel}
            onTouchEnd={() => resumeFeaturedCarousel(700)}
            onMouseEnter={pauseFeaturedCarousel}
            onMouseLeave={() => resumeFeaturedCarousel(250)}
            onFocusCapture={pauseFeaturedCarousel}
            onBlurCapture={() => resumeFeaturedCarousel(350)}
            className="flex gap-2.5 sm:gap-3.5 overflow-x-auto no-scrollbar pb-1.5 snap-x touch-pan-x"
          >
            {featuredItems.map((item) => {
              const qty = getQty(item.id);
              return (
                <div
                  key={item.id}
                  className="snap-start shrink-0 w-40 sm:w-48 rounded-2xl overflow-hidden border flex flex-col shadow-sm transition hover:-translate-y-0.5"
                  style={{
                    backgroundColor: themeColors.card,
                    borderColor: themeColors.border,
                  }}
                >
                  <div
                    onClick={() => openItemDetail(item)}
                    className="aspect-[4/3] w-full relative cursor-pointer"
                  >
                    {item.image_url ? (
                      <Image
                        src={item.image_url}
                        alt={item.name}
                        fill
                        loading="lazy"
                        className="object-cover"
                      />
                    ) : (
                      <DishArtFallback name={item.name} themeColors={themeColors} compact />
                    )}
                    <span
                      className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold backdrop-blur-md"
                      style={{
                        backgroundColor: themeColors.primary,
                        color: themeColors.primaryButtonText,
                      }}
                    >
                      ⭐ مميز
                    </span>
                  </div>

                  <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-2">
                    <div
                      onClick={() => openItemDetail(item)}
                      className="cursor-pointer"
                    >
                      <h3 className="font-extrabold text-xs sm:text-sm line-clamp-1">
                        {item.name}
                      </h3>
                      {(item.ingredients || item.description) && (
                        <p
                          className="text-[11px] line-clamp-1 mt-0.5"
                          style={{ color: themeColors.mutedText }}
                        >
                          {item.ingredients || item.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="font-black text-xs sm:text-sm truncate"
                        style={{ color: themeColors.accent }}
                      >
                        {formatPrice(item.price, tenant.currency)}
                      </span>
                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => addToCart(item)}
                          className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition hover:brightness-110 shrink-0"
                          style={{
                            backgroundColor: themeColors.accent,
                            color: themeColors.buttonText,
                          }}
                        >
                          <Plus className="w-3 h-3" />
                          <span>أضف</span>
                        </button>
                      ) : (
                        <div
                          className="inline-flex items-center gap-1.5 rounded-xl px-1.5 py-1 border shrink-0"
                          style={{
                            backgroundColor: themeColors.accentSoft,
                            borderColor: themeColors.accent,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, -1)}
                            className="p-0.5"
                            style={{ color: themeColors.accent }}
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-[11px] font-black min-w-[14px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, 1)}
                            className="p-0.5"
                            style={{ color: themeColors.accent }}
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* STICKY CATEGORIES + SEARCH + VIEW MODE SWITCHER */}
      <div
        className="sticky top-0 z-30 mt-4 backdrop-blur-xl border-y"
        style={{
          backgroundColor: `${themeColors.background}EB`,
          borderColor: themeColors.border,
        }}
      >
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-3 space-y-2.5">
          {/* Categories Strip + View Switcher */}
          <div className="flex items-center justify-between gap-2">
            {categories.length > 0 ? (
              <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar flex-1">
                {categories.map((cat) => {
                  const active = activeCategoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => scrollToCategory(cat.id)}
                      className="shrink-0 px-3.5 py-2 rounded-full text-xs sm:text-sm font-bold transition-all border min-h-[38px]"
                      style={
                        active
                          ? {
                              backgroundColor: themeColors.accent,
                              color: themeColors.buttonText,
                              borderColor: themeColors.accent,
                            }
                          : {
                              backgroundColor: themeColors.card,
                              color: themeColors.text,
                              borderColor: themeColors.border,
                            }
                      }
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex-1" />
            )}

            {/* Distinct View Mode Switcher (persisted per tenant.id) */}
            <div
              className="shrink-0 inline-flex items-center gap-0.5 rounded-xl p-1 border"
              style={{
                backgroundColor: themeColors.card,
                borderColor: themeColors.border,
              }}
              role="group"
              aria-label="تبديل طريقة العرض"
            >
              {(
                [
                  { key: "cards", icon: LayoutGrid, label: "بطاقات" },
                  { key: "list", icon: List, label: "قائمة" },
                  { key: "classic", icon: BookOpen, label: "كلاسيكي" },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => changeViewMode(m.key)}
                  title={m.label}
                  aria-label={m.label}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition min-h-[34px]"
                  style={
                    viewMode === m.key
                      ? {
                          backgroundColor: themeColors.accent,
                          color: themeColors.buttonText,
                        }
                      : { color: themeColors.mutedText }
                  }
                >
                  <m.icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{m.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Search & Badge Filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2"
                style={{ color: themeColors.mutedText }}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث عن صنف أو مكوّن..."
                className="w-full rounded-xl pr-10 pl-4 py-2 text-sm border focus:outline-none min-h-[42px]"
                style={{
                  backgroundColor: themeColors.card,
                  borderColor: themeColors.border,
                  color: themeColors.text,
                }}
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { key: "all", label: "الكل" },
                  { key: "best_seller", label: "🔥 الأكثر طلباً" },
                  { key: "new", label: "🆕 جديد" },
                  { key: "limited_offer", label: "⏰ عرض محدود" },
                ] as const
              ).map((chip) => {
                const active = badgeFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setBadgeFilter(chip.key)}
                    className="shrink-0 px-3 py-2 rounded-xl text-xs font-bold border transition min-h-[38px]"
                    style={
                      active
                        ? {
                            backgroundColor: themeColors.accentSoft,
                            borderColor: themeColors.accent,
                            color: themeColors.accent,
                          }
                        : {
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                            color: themeColors.mutedText,
                          }
                    }
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* RESTORE LAST ORDER BANNER */}
      {cart.length === 0 && restorableOrder && (
        <div className="max-w-5xl w-full mx-auto px-3.5 sm:px-6 pt-4">
          <div
            className="rounded-2xl p-3 border flex items-center justify-between gap-3"
            style={{
              backgroundColor: themeColors.card,
              borderColor: themeColors.border,
            }}
          >
            <span className="text-xs font-bold">
              هل ترغب في إعادة تعبئة أصناف فاتورتك السابقة؟
            </span>
            <button
              type="button"
              onClick={restoreLastOrder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition shrink-0"
              style={{
                backgroundColor: themeColors.accentSoft,
                color: themeColors.accent,
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة السلة</span>
            </button>
          </div>
        </div>
      )}

      {/* MENU CATEGORIES & ITEMS */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3.5 sm:px-6 py-6 sm:py-8 space-y-8">
        {categories.length === 0 ? (
          <EmptyStateCard
            icon={UtensilsCrossed}
            title="القائمة قيد التحديث"
            description="لم تتم إضافة أصناف في هذا المنيو بعد. تفضل بالعودة قريباً."
          />
        ) : (
          categories.map((cat) => {
            const catItems = filteredItems.filter(
              (i) => i.category_id === cat.id
            );
            if (catItems.length === 0) return null;

            return (
              <section
                key={cat.id}
                id={`cat-${cat.id}`}
                className="scroll-mt-40 space-y-3.5"
              >
                <div
                  className="flex items-baseline justify-between border-b pb-2"
                  style={{ borderColor: themeColors.border }}
                >
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-black">
                      {cat.name}
                    </h2>
                    {cat.description && (
                      <p
                        className="text-xs mt-0.5"
                        style={{ color: themeColors.mutedText }}
                      >
                        {cat.description}
                      </p>
                    )}
                  </div>
                  <span
                    className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
                    style={{
                      backgroundColor: themeColors.accentSoft,
                      color: themeColors.accent,
                    }}
                  >
                    {catItems.length} أصناف
                  </span>
                </div>

                {/* VIEW MODE: CARDS (True 1:1 square product cards, 2 cols on mobile, 3 on desktop) */}
                {viewMode === "cards" && (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-4">
                    {catItems.map((item) => {
                      const unavailable =
                        !item.is_available ||
                        item.badges.includes("unavailable");
                      const qty = getQty(item.id);

                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "group rounded-2xl overflow-hidden border flex flex-col shadow-sm transition",
                            unavailable && "opacity-65 grayscale-[40%]"
                          )}
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                          }}
                        >
                          {/* True 1:1 Square Product Image */}
                          <div
                            onClick={() => openItemDetail(item)}
                            className="aspect-square w-full relative cursor-pointer overflow-hidden"
                          >
                            {item.image_url ? (
                              <Image
                                src={item.image_url}
                                alt={item.name}
                                fill
                                loading="lazy"
                                className="object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <DishArtFallback
                                name={item.name}
                                themeColors={themeColors}
                              />
                            )}
                            {unavailable ? (
                              <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600/90 text-white backdrop-blur-sm">
                                🚫 غير متوفر
                              </span>
                            ) : (
                              item.badges.length > 0 && (
                                <span
                                  className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold backdrop-blur-md"
                                  style={{
                                    backgroundColor: themeColors.primary,
                                    color: themeColors.primaryButtonText,
                                  }}
                                >
                                  {BADGE_META[item.badges[0]]?.label ||
                                    item.badges[0]}
                                </span>
                              )
                            )}
                          </div>

                          <div className="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                            <div
                              onClick={() => openItemDetail(item)}
                              className="cursor-pointer space-y-1 min-w-0"
                            >
                              <h3 className="font-extrabold text-xs sm:text-base leading-snug line-clamp-2">
                                {item.name}
                              </h3>
                              {(item.ingredients || item.description) && (
                                <p
                                  className="text-[11px] sm:text-xs line-clamp-2 leading-relaxed"
                                  style={{ color: themeColors.mutedText }}
                                >
                                  {item.ingredients || item.description}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                              <div className="flex flex-col min-w-0">
                                <span
                                  className="font-black text-xs sm:text-base truncate"
                                  style={{ color: themeColors.accent }}
                                >
                                  {formatPrice(item.price, tenant.currency)}
                                </span>
                                {item.original_price &&
                                  item.original_price > item.price && (
                                    <span className="text-[10px] line-through opacity-55">
                                      {formatPrice(
                                        item.original_price,
                                        tenant.currency
                                      )}
                                    </span>
                                  )}
                              </div>

                              {!unavailable &&
                                (qty === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => addToCart(item)}
                                    className="inline-flex items-center justify-center gap-1 rounded-xl px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition hover:brightness-110 min-h-[36px]"
                                    style={{
                                      backgroundColor: themeColors.accent,
                                      color: themeColors.buttonText,
                                    }}
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>أضف</span>
                                  </button>
                                ) : (
                                  <div
                                    className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl px-2 py-1 border min-h-[36px]"
                                    style={{
                                      backgroundColor: themeColors.accentSoft,
                                      borderColor: themeColors.accent,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => updateQty(item.id, -1)}
                                      className="p-1"
                                      style={{ color: themeColors.accent }}
                                      aria-label="إنقاص الكمية"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="text-xs font-black min-w-[14px] text-center">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => updateQty(item.id, 1)}
                                      className="p-1"
                                      style={{ color: themeColors.accent }}
                                      aria-label="زيادة الكمية"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* VIEW MODE: HORIZONTAL LIST WITH LARGE PRODUCT IMAGE */}
                {viewMode === "list" && (
                  <div className="space-y-3">
                    {catItems.map((item) => {
                      const unavailable =
                        !item.is_available ||
                        item.badges.includes("unavailable");
                      const qty = getQty(item.id);
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "group rounded-2xl p-3 sm:p-3.5 border flex items-stretch gap-3 sm:gap-4 shadow-sm transition",
                            unavailable && "opacity-65 grayscale-[40%]"
                          )}
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                          }}
                        >
                          {/* Significantly Larger List Image (96px -> 128px) */}
                          <div
                            onClick={() => openItemDetail(item)}
                            className="w-24 h-24 sm:w-32 sm:h-32 rounded-2xl overflow-hidden shrink-0 relative cursor-pointer"
                          >
                            {item.image_url ? (
                              <Image
                                src={item.image_url}
                                alt={item.name}
                                fill
                                loading="lazy"
                                className="object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <DishArtFallback
                                name={item.name}
                                themeColors={themeColors}
                              />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                            <div
                              onClick={() => openItemDetail(item)}
                              className="cursor-pointer space-y-1"
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                {unavailable && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-500/15 text-rose-400 border-rose-500/30">
                                    🚫 غير متوفر
                                  </span>
                                )}
                                {item.badges
                                  .filter((b) => b !== "unavailable")
                                  .map((b) => (
                                    <span
                                      key={b}
                                      className={cn(
                                        "px-2 py-0.5 rounded-full text-[10px] font-bold border",
                                        BADGE_META[b]?.className
                                      )}
                                    >
                                      {BADGE_META[b]?.label || b}
                                    </span>
                                  ))}
                              </div>

                              <h3 className="font-extrabold text-sm sm:text-base leading-snug">
                                {item.name}
                              </h3>

                              {(item.ingredients || item.description) && (
                                <p
                                  className="text-xs line-clamp-2 leading-relaxed"
                                  style={{ color: themeColors.mutedText }}
                                >
                                  {item.ingredients || item.description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <div className="flex items-baseline gap-2">
                                <span
                                  className="font-black text-sm sm:text-base"
                                  style={{ color: themeColors.accent }}
                                >
                                  {formatPrice(item.price, tenant.currency)}
                                </span>
                                {item.original_price &&
                                  item.original_price > item.price && (
                                    <span className="text-xs line-through opacity-55">
                                      {formatPrice(
                                        item.original_price,
                                        tenant.currency
                                      )}
                                    </span>
                                  )}
                              </div>

                              {!unavailable &&
                                (qty === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => addToCart(item)}
                                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition hover:brightness-110 min-h-[38px]"
                                    style={{
                                      backgroundColor: themeColors.accent,
                                      color: themeColors.buttonText,
                                    }}
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>أضف</span>
                                  </button>
                                ) : (
                                  <div
                                    className="inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 border min-h-[38px]"
                                    style={{
                                      backgroundColor: themeColors.accentSoft,
                                      borderColor: themeColors.accent,
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => updateQty(item.id, -1)}
                                      className="p-0.5"
                                      style={{ color: themeColors.accent }}
                                      aria-label="إنقاص الكمية"
                                    >
                                      <Minus className="w-4 h-4" />
                                    </button>
                                    <span className="text-xs sm:text-sm font-black min-w-[16px] text-center">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => updateQty(item.id, 1)}
                                      className="p-0.5"
                                      style={{ color: themeColors.accent }}
                                      aria-label="زيادة الكمية"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                  </div>
                                ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* VIEW MODE: CLASSIC PAPER-INSPIRED MENU */}
                {viewMode === "classic" && (
                  <div
                    className="rounded-3xl p-4 sm:p-6 border divide-y"
                    style={{
                      backgroundColor: themeColors.card,
                      borderColor: themeColors.border,
                    }}
                  >
                    {catItems.map((item) => {
                      const unavailable =
                        !item.is_available ||
                        item.badges.includes("unavailable");
                      const qty = getQty(item.id);
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3",
                            unavailable && "opacity-60"
                          )}
                          style={{ borderColor: themeColors.border }}
                        >
                          <div
                            onClick={() => openItemDetail(item)}
                            className="cursor-pointer min-w-0 flex-1 space-y-0.5"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-black text-sm sm:text-base">
                                {item.name}
                              </h3>
                              {unavailable && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-bold">
                                  غير متوفر
                                </span>
                              )}
                            </div>
                            {(item.ingredients || item.description) && (
                              <p
                                className="text-xs"
                                style={{ color: themeColors.mutedText }}
                              >
                                {item.ingredients || item.description}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <span
                              className="font-black text-sm sm:text-base"
                              style={{ color: themeColors.accent }}
                            >
                              {formatPrice(item.price, tenant.currency)}
                            </span>
                            {!unavailable &&
                              (qty === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => addToCart(item)}
                                  className="px-3 py-2 rounded-xl text-xs font-bold border transition min-h-[38px]"
                                  style={{
                                    borderColor: themeColors.accent,
                                    color: themeColors.accent,
                                  }}
                                >
                                  + أضف
                                </button>
                              ) : (
                                <div
                                  className="inline-flex items-center gap-2 rounded-xl px-2 py-1 border min-h-[38px]"
                                  style={{
                                    backgroundColor: themeColors.accentSoft,
                                    borderColor: themeColors.accent,
                                  }}
                                >
                                  <button
                                    type="button"
                                    onClick={() => updateQty(item.id, -1)}
                                    className="p-0.5"
                                    style={{ color: themeColors.accent }}
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="text-xs font-black">{qty}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateQty(item.id, 1)}
                                    className="p-0.5"
                                    style={{ color: themeColors.accent }}
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })
        )}

        {filteredItems.length === 0 && items.length > 0 && (
          <EmptyStateCard
            icon={Search}
            title="لا توجد نتائج مطابقة لبحثك"
            description="جرّب البحث بكلمة أخرى أو إعادة ضبط الفلتر لعرض كامل القائمة."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setBadgeFilter("all");
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold"
                style={{
                  backgroundColor: themeColors.accent,
                  color: themeColors.buttonText,
                }}
              >
                إعادة ضبط الفلترة
              </button>
            }
          />
        )}
      </main>

      {/* PROFESSIONAL TENANT & MENUZ BRANDED FOOTER */}
      <footer
        className="border-t mt-8"
        style={{
          backgroundColor: themeColors.surface,
          borderColor: themeColors.border,
        }}
      >
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-8 sm:py-10 space-y-6 sm:space-y-8">
          {/* Electronic Wallets Strip */}
          {wallets.length > 0 && (
            <div
              className="rounded-3xl p-4 sm:p-6 border space-y-4"
              style={{
                backgroundColor: themeColors.card,
                borderColor: themeColors.border,
              }}
            >
              <div className="flex items-center gap-2">
                <WalletIcon
                  className="w-5 h-5"
                  style={{ color: themeColors.accent }}
                />
                <h3 className="font-extrabold text-sm sm:text-base">
                  المحافظ الإلكترونية المتاحة للدفع
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {wallets.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-3 rounded-2xl p-3 border"
                    style={{
                      backgroundColor: themeColors.surface,
                      borderColor: themeColors.border,
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {w.logo_url ? (
                        <Image
                          src={w.logo_url}
                          alt={w.name}
                          width={36}
                          height={36}
                          className="rounded-xl object-contain shrink-0"
                        />
                      ) : (
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: themeColors.accentSoft,
                            color: themeColors.accent,
                          }}
                        >
                          <WalletIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{w.name}</p>
                        <p
                          dir="ltr"
                          className="text-xs font-mono truncate"
                          style={{ color: themeColors.accent }}
                        >
                          {w.account_number}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(w.account_number, w.id, `رقم محفظة ${w.name}`)
                      }
                      className="p-2 rounded-xl transition shrink-0"
                      style={{
                        backgroundColor: themeColors.accentSoft,
                        color: themeColors.accent,
                      }}
                      title="نسخ رقم المحفظة"
                    >
                      {copiedId === w.id ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tenant info + Bottom Social Icons */}
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="flex items-center gap-3.5">
              {tenant.logo_url && (
                <Image
                  src={tenant.logo_url}
                  alt={tenant.name_ar}
                  width={50}
                  height={50}
                  className="rounded-2xl object-cover border"
                  style={{ borderColor: themeColors.accent }}
                />
              )}
              <div>
                <h4 className="font-black text-base sm:text-lg">{tenant.name_ar}</h4>
                {tenant.address && (
                  <p className="text-xs" style={{ color: themeColors.mutedText }}>
                    {tenant.address}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <TenantSocialIcons tenant={tenant} themeColors={themeColors} />
              <PwaInstallButton
                variant="outline"
                appTitle={tenant.name_ar}
                tenantId={tenant.id}
                tenantSlug={tenant.slug}
                label="تثبيت التطبيق"
              />
            </div>
          </div>

          {/* MENUZ Branded Signature Block */}
          <div
            className="rounded-3xl p-4 sm:p-5 border flex flex-col sm:flex-row items-center justify-between gap-4"
            style={{
              backgroundColor: themeColors.card,
              borderColor: themeColors.border,
            }}
          >
            <div className="flex flex-col sm:flex-row items-center gap-3.5 text-center sm:text-right">
              <MenuzLogo height={36} />
              <div className="space-y-0.5">
                <p
                  className="font-display font-black text-sm"
                  style={{ color: themeColors.accent }}
                >
                  امسح.. اطلب.. واستمتع
                </p>
                <p className="text-xs font-bold">
                  القائمة الرقمية الذكية.. لتجربة فريدة
                </p>
                <p className="text-[11px]" style={{ color: themeColors.mutedText }}>
                  تصفح فوري وسهل من جوالك، مع سلة طلبات ذكية وتجربة ضيافة عصرية.
                </p>
              </div>
            </div>

            <Link
              href="/"
              className="shrink-0 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition hover:brightness-110"
              style={{
                backgroundColor: themeColors.primary,
                color: themeColors.primaryButtonText,
              }}
            >
              <Home className="w-3.5 h-3.5" />
              <span>منصة مينوز</span>
            </Link>
          </div>

          <div
            className="pt-4 border-t flex flex-col sm:flex-row items-center justify-between gap-4 text-xs"
            style={{
              borderColor: themeColors.border,
              color: themeColors.mutedText,
            }}
          >
            <div className="flex items-center gap-3 text-center sm:text-right">
              <SamerzLogo size={28} className="shrink-0" />
              <p className="font-semibold">
                فكرة وتصميم وبرمجة شركة سامرز للحلول الذكية 776951100 - جميع
                الحقوق محفوظة © 2027
              </p>
            </div>

            <Link
              href="/login"
              className="inline-flex items-center gap-1 opacity-70 hover:opacity-100 transition shrink-0"
              title="دخول لوحة الإدارة"
            >
              <Lock className="w-3 h-3" />
              <span>الإدارة</span>
            </Link>
          </div>
        </div>
      </footer>

      {/* FLOATING LIVE CART BAR (Safe-area aware) */}
      <AnimatePresence>
        {cartCount > 0 && !cartOpen && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="fixed bottom-[calc(0.85rem+env(safe-area-inset-bottom))] inset-x-3.5 sm:inset-x-4 z-40 max-w-xl mx-auto"
          >
            <button
              type="button"
              onClick={() => {
                setInvoiceStep(false);
                setCartOpen(true);
              }}
              className="w-full rounded-2xl px-4 sm:px-5 py-3.5 sm:py-4 shadow-2xl flex items-center justify-between gap-3 hover:brightness-110 transition"
              style={{
                backgroundColor: themeColors.accent,
                color: themeColors.buttonText,
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-black/20 text-white flex items-center justify-center font-black text-sm shrink-0">
                  {cartCount}
                </span>
                <div className="text-right min-w-0">
                  <p className="font-extrabold text-sm truncate">عرض سلة الطلبات</p>
                  <p className="text-[11px] opacity-85 truncate">
                    اضغط لمراجعة الطلب وتجهيز الفاتورة
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 font-black text-sm sm:text-base shrink-0">
                <span>{formatPrice(cartTotal, tenant.currency)}</span>
                <ShoppingBag className="w-5 h-5" />
              </div>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ITEM DETAIL BOTTOM SHEET / MODAL */}
      <AnimatePresence>
        {selectedItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedItem(null)}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ y: 50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 50, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border max-h-[90dvh] overflow-y-auto pb-[env(safe-area-inset-bottom)]"
              style={{
                backgroundColor: themeColors.card,
                color: themeColors.text,
                borderColor: themeColors.border,
              }}
            >
              <div className="relative h-56 sm:h-64 w-full">
                {selectedItem.image_url ? (
                  <Image
                    src={selectedItem.image_url}
                    alt={selectedItem.name}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <DishArtFallback
                    name={selectedItem.name}
                    themeColors={themeColors}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="absolute top-4 left-4 p-2 rounded-full bg-black/50 text-white hover:bg-black/70"
                  aria-label="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl sm:text-2xl font-black">
                      {selectedItem.name}
                    </h3>
                    {selectedItem.ingredients && (
                      <p
                        className="text-sm mt-1"
                        style={{ color: themeColors.mutedText }}
                      >
                        {selectedItem.ingredients}
                      </p>
                    )}
                  </div>
                  <span
                    className="text-lg sm:text-xl font-black shrink-0"
                    style={{ color: themeColors.accent }}
                  >
                    {formatPrice(selectedItem.price, tenant.currency)}
                  </span>
                </div>
                {selectedItem.description && (
                  <p
                    className="text-sm leading-relaxed"
                    style={{ color: themeColors.mutedText }}
                  >
                    {selectedItem.description}
                  </p>
                )}

                {selectedItem.is_available &&
                !selectedItem.badges.includes("unavailable") ? (
                  <button
                    type="button"
                    onClick={() => {
                      addToCart(selectedItem);
                      setSelectedItem(null);
                    }}
                    className="w-full rounded-2xl py-3.5 text-sm font-extrabold transition hover:brightness-110"
                    style={{
                      backgroundColor: themeColors.accent,
                      color: themeColors.buttonText,
                    }}
                  >
                    أضف للسلة — {formatPrice(selectedItem.price, tenant.currency)}
                  </button>
                ) : (
                  <div className="rounded-2xl py-3 text-center text-sm font-bold bg-rose-500/15 text-rose-400">
                    🚫 هذا الصنف غير متوفر حالياً
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SLIDE-OVER CART & LOCAL INVOICE DRAWER */}
      <AnimatePresence>
        {cartOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCartOpen(false)}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
          >
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 280 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md h-[100dvh] border-r flex flex-col shadow-2xl"
              style={{
                backgroundColor: themeColors.background,
                color: themeColors.text,
                borderColor: themeColors.border,
              }}
            >
              {/* Cart Header */}
              <div
                className="p-4 sm:p-5 pt-[calc(1rem+env(safe-area-inset-top))] border-b flex items-center justify-between gap-2"
                style={{ borderColor: themeColors.border }}
              >
                <div className="flex items-center gap-3">
                  <MenuzLogo height={28} />
                  <h2 className="text-base sm:text-lg font-black">
                    {invoiceStep ? "تجهيز الفاتورة" : "سلة الطلبات"}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={clearCart}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-rose-500 hover:bg-rose-500/10"
                    >
                      إفراغ السلة
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCartOpen(false)}
                    className="p-2 rounded-xl hover:bg-black/10 dark:hover:bg-white/10"
                    aria-label="إغلاق السلة"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {cart.length === 0 ? (
                  <div className="py-16 text-center space-y-4">
                    <ShoppingBag className="w-12 h-12 mx-auto opacity-45" />
                    <p
                      className="font-bold"
                      style={{ color: themeColors.mutedText }}
                    >
                      سلتك فارغة حالياً
                    </p>
                    {restorableOrder && (
                      <button
                        type="button"
                        onClick={restoreLastOrder}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border"
                        style={{
                          borderColor: themeColors.accent,
                          color: themeColors.accent,
                        }}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>استعادة السلة السابقة</span>
                      </button>
                    )}
                    <div>
                      <button
                        type="button"
                        onClick={() => setCartOpen(false)}
                        className="text-xs font-bold underline"
                        style={{ color: themeColors.accent }}
                      >
                        العودة إلى المنيو
                      </button>
                    </div>
                  </div>
                ) : !invoiceStep ? (
                  <>
                    <div className="space-y-3">
                      {cart.map((line) => (
                        <div
                          key={line.item.id}
                          className="rounded-2xl p-3 border flex items-center justify-between gap-3"
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                          }}
                        >
                          {/* Cart item thumbnail + name + unit & line price */}
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 relative border" style={{ borderColor: themeColors.border }}>
                              {line.item.image_url ? (
                                <Image
                                  src={line.item.image_url}
                                  alt={line.item.name}
                                  fill
                                  className="object-cover"
                                />
                              ) : (
                                <DishArtFallback
                                  name={line.item.name}
                                  themeColors={themeColors}
                                  compact
                                />
                              )}
                            </div>

                            <div className="min-w-0">
                              <p className="font-bold text-sm truncate">
                                {line.item.name}
                              </p>
                              <p
                                className="text-[11px]"
                                style={{ color: themeColors.mutedText }}
                              >
                                سعر الوحدة:{" "}
                                {formatPrice(line.item.price, tenant.currency)}
                              </p>
                              <p
                                className="text-xs font-extrabold mt-0.5"
                                style={{ color: themeColors.accent }}
                              >
                                {formatPrice(
                                  Number(line.item.price) * line.quantity,
                                  tenant.currency
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateQty(line.item.id, -1)}
                              className="w-8 h-8 rounded-lg border flex items-center justify-center"
                              style={{ borderColor: themeColors.border }}
                              aria-label="إنقاص"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-black text-sm w-5 text-center">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQty(line.item.id, 1)}
                              className="w-8 h-8 rounded-lg border flex items-center justify-center"
                              style={{ borderColor: themeColors.border }}
                              aria-label="زيادة"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCart((p) =>
                                  p.filter((x) => x.item.id !== line.item.id)
                                )
                              }
                              className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg"
                              title="حذف"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div
                      className="rounded-2xl p-4 border flex items-center justify-between"
                      style={{
                        backgroundColor: themeColors.card,
                        borderColor: themeColors.border,
                      }}
                    >
                      <span className="font-bold text-sm">الإجمالي</span>
                      <span
                        className="font-black text-xl"
                        style={{ color: themeColors.accent }}
                      >
                        {formatPrice(cartTotal, tenant.currency)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="space-y-4">
                    <div
                      className="rounded-2xl p-3.5 border space-y-2"
                      style={{
                        backgroundColor: themeColors.card,
                        borderColor: themeColors.border,
                      }}
                    >
                      <div
                        className="flex items-center justify-between text-xs font-bold"
                        style={{ color: themeColors.mutedText }}
                      >
                        <span>الأصناف ({cartCount})</span>
                        <button
                          type="button"
                          onClick={() => setInvoiceStep(false)}
                          className="hover:underline"
                          style={{ color: themeColors.accent }}
                        >
                          تعديل السلة
                        </button>
                      </div>
                      {cart.map((c) => (
                        <div
                          key={c.item.id}
                          className="flex justify-between text-xs font-semibold gap-2"
                        >
                          <span className="truncate">
                            {c.item.name} × {c.quantity}
                          </span>
                          <span className="shrink-0">
                            {formatPrice(
                              Number(c.item.price) * c.quantity,
                              tenant.currency
                            )}
                          </span>
                        </div>
                      ))}
                      <div
                        className="pt-2 border-t flex justify-between font-black text-sm"
                        style={{ borderColor: themeColors.border }}
                      >
                        <span>الإجمالي</span>
                        <span style={{ color: themeColors.accent }}>
                          {formatPrice(cartTotal, tenant.currency)}
                        </span>
                      </div>
                    </div>

                    {/* Optional Name & Optional Phone */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-xs font-bold">الاسم (اختياري)</label>
                        <input
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="اختياري"
                          className="w-full rounded-xl px-3 py-2.5 text-sm border"
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold">الجوال (اختياري)</label>
                        <input
                          dir="ltr"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="اختياري"
                          className="w-full rounded-xl px-3 py-2.5 text-sm text-right border"
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {tenant.has_delivery && (
                        <button
                          type="button"
                          onClick={() => setOrderType("delivery")}
                          className="rounded-xl py-2.5 px-3 text-xs font-bold border flex items-center justify-center gap-1.5 transition"
                          style={
                            orderType === "delivery"
                              ? {
                                  backgroundColor: themeColors.accentSoft,
                                  borderColor: themeColors.accent,
                                  color: themeColors.accent,
                                }
                              : { borderColor: themeColors.border }
                          }
                        >
                          <Truck className="w-4 h-4" />
                          <span>توصيل للموقع</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setOrderType("pickup")}
                        className={cn(
                          "rounded-xl py-2.5 px-3 text-xs font-bold border flex items-center justify-center gap-1.5 transition",
                          !tenant.has_delivery && "col-span-2"
                        )}
                        style={
                          orderType === "pickup"
                            ? {
                                backgroundColor: themeColors.accentSoft,
                                borderColor: themeColors.accent,
                                color: themeColors.accent,
                              }
                            : { borderColor: themeColors.border }
                        }
                      >
                        <Store className="w-4 h-4" />
                        <span>استلام من الفرع</span>
                      </button>
                    </div>

                    {orderType === "delivery" && (
                      <div className="space-y-1">
                        <label className="text-xs font-bold">
                          عنوان التوصيل *
                        </label>
                        <input
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="الحي، الشارع، أقرب معلم..."
                          className="w-full rounded-xl px-3 py-2.5 text-sm border"
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.border,
                          }}
                        />
                      </div>
                    )}

                    <div className="space-y-2.5">
                      <label className="text-xs font-bold block">طريقة الدفع</label>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("cash")}
                          className="rounded-xl py-2.5 px-3 text-xs font-bold border flex items-center justify-center gap-1.5 transition"
                          style={
                            paymentMethod === "cash"
                              ? {
                                  backgroundColor: themeColors.accentSoft,
                                  borderColor: themeColors.accent,
                                  color: themeColors.accent,
                                }
                              : { borderColor: themeColors.border }
                          }
                        >
                          <Banknote className="w-4 h-4" />
                          <span>نقداً عند الاستلام</span>
                        </button>

                        <button
                          type="button"
                          disabled={wallets.length === 0}
                          onClick={() => setPaymentMethod("wallet")}
                          className="rounded-xl py-2.5 px-3 text-xs font-bold border flex items-center justify-center gap-1.5 disabled:opacity-45 transition"
                          style={
                            paymentMethod === "wallet"
                              ? {
                                  backgroundColor: themeColors.accentSoft,
                                  borderColor: themeColors.accent,
                                  color: themeColors.accent,
                                }
                              : { borderColor: themeColors.border }
                          }
                        >
                          <WalletIcon className="w-4 h-4" />
                          <span>محفظة إلكترونية</span>
                        </button>
                      </div>

                      {paymentMethod === "wallet" && wallets.length > 0 && (
                        <div
                          className="rounded-2xl p-3.5 border space-y-3"
                          style={{
                            backgroundColor: themeColors.card,
                            borderColor: themeColors.accent,
                          }}
                        >
                          <div className="space-y-2">
                            {wallets.map((w) => (
                              <div
                                key={w.id}
                                onClick={() => setSelectedWalletId(w.id)}
                                className="cursor-pointer rounded-xl p-2.5 border flex items-center justify-between gap-2 transition"
                                style={{
                                  borderColor:
                                    selectedWallet?.id === w.id
                                      ? themeColors.accent
                                      : themeColors.border,
                                  backgroundColor:
                                    selectedWallet?.id === w.id
                                      ? themeColors.accentSoft
                                      : "transparent",
                                }}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {w.logo_url ? (
                                    <Image
                                      src={w.logo_url}
                                      alt={w.name}
                                      width={28}
                                      height={28}
                                      className="rounded-lg object-contain"
                                    />
                                  ) : (
                                    <WalletIcon
                                      className="w-4 h-4 shrink-0"
                                      style={{ color: themeColors.accent }}
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold truncate">
                                      {w.name}
                                      {w.account_name ? ` (${w.account_name})` : ""}
                                    </p>
                                    <p
                                      dir="ltr"
                                      className="text-xs font-mono"
                                      style={{ color: themeColors.accent }}
                                    >
                                      {w.account_number}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    copyText(
                                      w.account_number,
                                      `drawer-${w.id}`,
                                      w.name
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold"
                                  style={{
                                    backgroundColor: themeColors.accentSoft,
                                    color: themeColors.accent,
                                  }}
                                >
                                  نسخ
                                </button>
                              </div>
                            ))}
                          </div>

                          {/* Optional Transaction Ref */}
                          <div className="space-y-1">
                            <label className="text-xs font-bold">
                              رقم العملية / المرجع (اختياري)
                            </label>
                            <input
                              dir="ltr"
                              value={transactionRef}
                              onChange={(e) => setTransactionRef(e.target.value)}
                              placeholder="اختياري — رقم إشعار التحويل"
                              className="w-full rounded-xl px-3 py-2 text-sm text-right border"
                              style={{
                                backgroundColor: themeColors.surface,
                                borderColor: themeColors.border,
                              }}
                            />
                          </div>

                          {/* Optional Local Transfer Proof Image (WhatsApp only, never uploaded) */}
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-xs font-bold">
                                صورة إثبات التحويل (اختياري — للواتساب فقط)
                              </label>
                            </div>
                            <input
                              ref={proofInputRef}
                              type="file"
                              accept="image/*"
                              onChange={handleSelectProofImage}
                              className="hidden"
                            />
                            {!proofPreviewUrl ? (
                              <button
                                type="button"
                                onClick={() => proofInputRef.current?.click()}
                                className="w-full rounded-xl py-2.5 px-3 text-xs font-bold border border-dashed flex items-center justify-center gap-2 transition hover:brightness-110"
                                style={{
                                  borderColor: themeColors.accent,
                                  color: themeColors.accent,
                                }}
                              >
                                <ImagePlus className="w-4 h-4" />
                                <span>إرفاق صورة إشعار التحويل من جهازك</span>
                              </button>
                            ) : (
                              <div
                                className="rounded-xl p-2 border flex items-center justify-between gap-3"
                                style={{
                                  borderColor: themeColors.border,
                                  backgroundColor: themeColors.surface,
                                }}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={proofPreviewUrl}
                                    alt="معاينة إثبات التحويل"
                                    className="w-12 h-12 rounded-lg object-cover shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold truncate">
                                      {proofFile?.name || "صورة التحويل"}
                                    </p>
                                    <p
                                      className="text-[10px]"
                                      style={{ color: themeColors.mutedText }}
                                    >
                                      محفوظة محلياً فقط — لا تُرفع للخادم ولا تُرسل عبر SMS
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={clearProofImage}
                                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 shrink-0"
                                  aria-label="إزالة صورة الإثبات"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold">
                        ملاحظات إضافية (اختياري)
                      </label>
                      <input
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        placeholder="بدون شطة، زيادة جبن..."
                        className="w-full rounded-xl px-3 py-2.5 text-sm border"
                        style={{
                          backgroundColor: themeColors.card,
                          borderColor: themeColors.border,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {cart.length > 0 && (
                <div
                  className="p-4 sm:p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] border-t space-y-2.5"
                  style={{ borderColor: themeColors.border }}
                >
                  {!invoiceStep ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setCartOpen(false)}
                        className="rounded-2xl px-4 py-3.5 text-xs font-bold border"
                        style={{ borderColor: themeColors.border }}
                      >
                        العودة للمنيو
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvoiceStep(true)}
                        className="flex-1 rounded-2xl py-3.5 text-sm font-extrabold transition hover:brightness-110"
                        style={{
                          backgroundColor: themeColors.accent,
                          color: themeColors.buttonText,
                        }}
                      >
                        متابعة الطلب ({formatPrice(cartTotal, tenant.currency)})
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={submittingOrder}
                        onClick={() => handleSendOrder("whatsapp")}
                        className="w-full rounded-2xl py-3.5 text-sm font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-2 shadow-lg transition disabled:opacity-65"
                      >
                        {submittingOrder ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <MessageCircle className="w-4 h-4" />
                        )}
                        <span>
                          {submittingOrder
                            ? "جاري تجهيز الفاتورة..."
                            : "إرسال الفاتورة عبر واتساب"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={submittingOrder}
                        onClick={() => handleSendOrder("sms")}
                        className="w-full rounded-2xl py-3 text-xs font-bold border flex items-center justify-center gap-2 transition disabled:opacity-65"
                        style={{ borderColor: themeColors.border }}
                      >
                        <MessageSquareText
                          className="w-4 h-4"
                          style={{ color: themeColors.accent }}
                        />
                        <span>
                          إرسال عبر رسالة نصية (SMS بدون مرفق صور)
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* LOCAL INVOICE SUMMARY & SHARE MODAL */}
      <AnimatePresence>
        {completedOrder && (
          <ThankYouFeedbackModal
            tenantName={tenant.name_ar}
            themeColors={themeColors}
            summary={completedOrder}
            onClose={() => {
              if (completedOrder.proofDownloadUrl) {
                URL.revokeObjectURL(completedOrder.proofDownloadUrl);
              }
              setCompletedOrder(null);
            }}
            onRestoreOrder={restoreLastOrder}
            onToast={toast}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
