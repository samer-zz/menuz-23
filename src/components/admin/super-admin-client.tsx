"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  Users,
  MessageSquare,
  ShieldCheck,
  KeyRound,
  Plus,
  QrCode,
  ExternalLink,
  LogOut,
  Power,
  Edit3,
  Trash2,
  Upload,
  X,
  Utensils,
  AlertTriangle,
  Sun,
  Moon,
  FlaskConical,
  Search,
  Star,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  compressImageFile,
  MAX_CLIENT_IMAGE_BYTES,
  validateImageFile,
} from "@/lib/image-compress";
import { useApp } from "@/components/providers/theme-provider";
import { MenuzLogo } from "@/components/ui/brand-logo";
import { AnalyticsCharts } from "@/components/dashboard/analytics-charts";
import { PasswordChangeCard } from "@/components/dashboard/password-change-card";
import { QrGeneratorModal } from "@/components/dashboard/qr-generator-modal";
import { TenantMenuManager } from "@/components/dashboard/tenant-menu-manager";
import { cn, formatArabicDate } from "@/lib/utils";
import type {
  Category,
  ContactMessage,
  FeedbackPaginationMeta,
  FeedbackSummaryStats,
  MenuFeedback,
  MenuItem,
  Offer,
  PlatformAnalyticsSummary,
  Profile,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";

const FEEDBACK_PAGE_SIZE = 25;

interface ActiveFeedbackFilters {
  tenantId: string;
  rating: string;
  channel: string;
  period: string;
  search: string;
}

type AdminTab =
  | "overview"
  | "tenants"
  | "feedback"
  | "accounts"
  | "messages"
  | "security";

export function SuperAdminClient({
  profile,
  tenants: initialTenants,
  profiles: initialProfiles,
  categories: initialCategories = [],
  items: initialItems = [],
  offers: initialOffers = [],
  wallets: initialWallets = [],
  notifications: initialNotifications = [],
  platformSummary,
  messages: initialMessages,
  feedback: initialFeedback = [],
  feedbackSummary: initialFeedbackSummary = null,
  feedbackStatsAvailable: initialFeedbackStatsAvailable,
  feedbackPagination: initialFeedbackPagination,
}: {
  profile: Profile;
  tenants: Tenant[];
  profiles: Profile[];
  categories?: Category[];
  items?: MenuItem[];
  offers?: Offer[];
  wallets?: Wallet[];
  notifications?: TenantNotification[];
  platformSummary: PlatformAnalyticsSummary;
  messages: ContactMessage[];
  feedback?: MenuFeedback[];
  feedbackSummary?: FeedbackSummaryStats | null;
  feedbackStatsAvailable?: boolean;
  feedbackPagination?: FeedbackPaginationMeta;
}) {
  const router = useRouter();
  const { theme, toggleTheme, toast } = useApp();
  const supabase = createClient();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [tenants, setTenants] = useState<Tenant[]>(initialTenants);
  const [profiles, setProfiles] = useState<Profile[]>(initialProfiles);
  const [messages, setMessages] = useState<ContactMessage[]>(initialMessages);
  const [feedbackList, setFeedbackList] =
    useState<MenuFeedback[]>(initialFeedback);
  const resolvedInitialStatsAvailable =
    typeof initialFeedbackStatsAvailable === "boolean"
      ? initialFeedbackStatsAvailable && Boolean(initialFeedbackSummary)
      : Boolean(initialFeedbackSummary);
  const [feedbackStatsAvailable, setFeedbackStatsAvailable] = useState<boolean>(
    resolvedInitialStatsAvailable
  );
  const [serverFeedbackSummary, setServerFeedbackSummary] =
    useState<FeedbackSummaryStats | null>(
      resolvedInitialStatsAvailable ? initialFeedbackSummary : null
    );
  const [feedbackPagination, setFeedbackPagination] =
    useState<FeedbackPaginationMeta>(
      initialFeedbackPagination ?? {
        page: 1,
        pageSize: FEEDBACK_PAGE_SIZE,
        totalCount: resolvedInitialStatsAvailable
          ? (initialFeedbackSummary?.total_count ?? null)
          : null,
        totalPages: null,
        hasMore: initialFeedback.length >= FEEDBACK_PAGE_SIZE,
      }
    );
  const [feedbackTenantFilter, setFeedbackTenantFilter] =
    useState<string>("all");
  const [feedbackRatingFilter, setFeedbackRatingFilter] =
    useState<string>("all");
  const [feedbackChannelFilter, setFeedbackChannelFilter] =
    useState<string>("all");
  const [feedbackPeriodFilter, setFeedbackPeriodFilter] =
    useState<string>("all");
  const [feedbackSearchInput, setFeedbackSearchInput] = useState<string>("");
  const [loadingFeedbackFilters, setLoadingFeedbackFilters] =
    useState<boolean>(false);
  const [loadingMoreFeedback, setLoadingMoreFeedback] =
    useState<boolean>(false);
  const [feedbackFetchError, setFeedbackFetchError] = useState<string | null>(
    null
  );
  const feedbackReqSeqRef = useRef(0);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mustChange, setMustChange] = useState(profile.must_change_password);
  const [qrTenant, setQrTenant] = useState<Tenant | null>(null);
  const [managingTenant, setManagingTenant] = useState<Tenant | null>(null);
  const [loadingTenantMenu, setLoadingTenantMenu] = useState(false);
  const [managedMenu, setManagedMenu] = useState<{
    tenantId: string;
    categories: Category[];
    items: MenuItem[];
    offers: Offer[];
    wallets: Wallet[];
    notifications: TenantNotification[];
  } | null>(null);
  const [tenantSearch, setTenantSearch] = useState("");
  const [tenantPage, setTenantPage] = useState(1);
  const TENANTS_PER_PAGE = 12;

  const openManageTenant = async (t: Tenant) => {
    setManagingTenant(t);
    setLoadingTenantMenu(true);
    setManagedMenu(null);
    try {
      const res = await fetch(
        `/api/admin/tenant-menu?tenantId=${encodeURIComponent(t.id)}`
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setManagedMenu({
          tenantId: t.id,
          categories: data.categories ?? [],
          items: data.items ?? [],
          offers: data.offers ?? [],
          wallets: data.wallets ?? [],
          notifications: data.notifications ?? [],
        });
      }
    } finally {
      setLoadingTenantMenu(false);
    }
  };

  // Tenant Create / Edit modal state
  const [tenantModalOpen, setTenantModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);
  const [tSlug, setTSlug] = useState("");
  const [tNameAr, setTNameAr] = useState("");
  const [tNameEn, setTNameEn] = useState("");
  const [tAddress, setTAddress] = useState("");
  const [tPhone, setTPhone] = useState("");
  const [tWhatsapp, setTWhatsapp] = useState("");
  const [tInstagram, setTInstagram] = useState("");
  const [tStory, setTStory] = useState("");
  const [tLogoUrl, setTLogoUrl] = useState("");
  const [tCoverUrl, setTCoverUrl] = useState("");
  const [tPrimaryColor, setTPrimaryColor] = useState("#0B2D5B");
  const [tAccentColor, setTAccentColor] = useState("#FF7A00");
  const [tBgColor, setTBgColor] = useState("");
  const [tTextColor, setTTextColor] = useState("");
  const [tCardColor, setTCardColor] = useState("");
  const [tCurrency, setTCurrency] = useState("ر.ي");
  const [tTimezone, setTTimezone] = useState("Asia/Aden");
  const [tSuspendedMsg, setTSuspendedMsg] = useState(
    "نعتذر، هذا المنيو متوقف مؤقتاً للصيانة والتحديث."
  );
  const [tSeedDemo, setTSeedDemo] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [savingTenant, setSavingTenant] = useState(false);

  // User creation form
  const [uEmail, setUEmail] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uFullName, setUFullName] = useState("");
  const [uRole, setURole] = useState<"client_admin" | "super_admin">(
    "client_admin"
  );
  const [uTenantId, setUTenantId] = useState(initialTenants[0]?.id || "");
  const [creatingUser, setCreatingUser] = useState(false);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    toast("تم تسجيل الخروج", "info");
    router.push("/login");
    router.refresh();
  };

  const uploadAdminMedia = async (file: File, folder: string) => {
    const check = await validateImageFile(file);
    if (!check.valid) {
      toast(check.error, "error");
      return null;
    }

    setUploadingMedia(true);
    try {
      const compressed = await compressImageFile(file);
      if (compressed.size > MAX_CLIENT_IMAGE_BYTES) {
        toast("حجم الصورة يتجاوز الحد الأقصى المسموح (4 ميجابايت)", "error");
        return null;
      }
      const formData = new FormData();
      formData.append("file", compressed);
      formData.append("folder", folder);
      if (editingTenant?.id) {
        formData.append("tenantId", editingTenant.id);
      }

      const res = await fetch("/api/media/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.url) {
        toast(data?.error || "فشل رفع الصورة", "error");
        return null;
      }
      toast("تم التحقق من الصورة ورفعها بنجاح", "success");
      return data.url as string;
    } catch {
      toast("تعذر الاتصال بخدمة رفع الصور", "error");
      return null;
    } finally {
      setUploadingMedia(false);
    }
  };

  const openNewTenant = () => {
    setEditingTenant(null);
    setTSlug("");
    setTNameAr("");
    setTNameEn("");
    setTAddress("");
    setTPhone("");
    setTWhatsapp("");
    setTInstagram("");
    setTStory("");
    setTLogoUrl("");
    setTCoverUrl("");
    setTPrimaryColor("#0B2D5B");
    setTAccentColor("#FF7A00");
    setTBgColor("");
    setTTextColor("");
    setTCardColor("");
    setTCurrency("ر.ي");
    setTTimezone("Asia/Aden");
    setTSuspendedMsg("نعتذر، هذا المنيو متوقف مؤقتاً للصيانة والتحديث.");
    setTSeedDemo(false);
    setTenantModalOpen(true);
  };

  const openEditTenant = (t: Tenant) => {
    setEditingTenant(t);
    setTSlug(t.slug);
    setTNameAr(t.name_ar);
    setTNameEn(t.name_en || "");
    setTAddress(t.address || "");
    setTPhone(t.phone || "");
    setTWhatsapp(t.whatsapp || "");
    setTInstagram(t.instagram || "");
    setTStory(t.story || "");
    setTLogoUrl(t.logo_url || "");
    setTCoverUrl(t.cover_url || "");
    setTPrimaryColor(t.primary_color || "#0B2D5B");
    setTAccentColor(t.accent_color || "#FF7A00");
    setTBgColor(t.background_color || "");
    setTTextColor(t.text_color || "");
    setTCardColor(t.card_color || "");
    setTCurrency(t.currency || "ر.ي");
    setTTimezone(t.timezone || "Asia/Aden");
    setTSuspendedMsg(t.suspended_message || "");
    setTenantModalOpen(true);
  };

  const saveTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTenant(true);
    try {
      const payload = {
        ...(editingTenant ? { id: editingTenant.id } : {}),
        slug: tSlug.trim().toLowerCase(),
        name_ar: tNameAr.trim(),
        name_en: tNameEn.trim() || null,
        address: tAddress.trim() || null,
        phone: tPhone.trim() || null,
        whatsapp: tWhatsapp.trim() || null,
        instagram: tInstagram.trim() || null,
        story: tStory.trim() || null,
        logo_url: tLogoUrl.trim() || null,
        cover_url: tCoverUrl.trim() || null,
        primary_color: tPrimaryColor,
        accent_color: tAccentColor,
        background_color: /^#[0-9a-fA-F]{6}$/.test(tBgColor.trim())
          ? tBgColor.trim()
          : null,
        text_color: /^#[0-9a-fA-F]{6}$/.test(tTextColor.trim())
          ? tTextColor.trim()
          : null,
        card_color: /^#[0-9a-fA-F]{6}$/.test(tCardColor.trim())
          ? tCardColor.trim()
          : null,
        currency: tCurrency,
        timezone: tTimezone || "Asia/Aden",
        suspended_message: tSuspendedMsg,
        ...(!editingTenant ? { seedDemoTemplate: tSeedDemo } : {}),
      };

      const res = await fetch("/api/admin/tenants", {
        method: editingTenant ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "تعذر حفظ الجهة", "error");
        return;
      }

      if (editingTenant) {
        setTenants((p) =>
          p.map((x) => (x.id === editingTenant.id ? data.tenant : x))
        );
        toast("تم تحديث بيانات الجهة", "success");
      } else {
        setTenants((p) => [data.tenant, ...p]);
        if (data.seedWarning) {
          toast(data.seedWarning, "info");
        } else {
          toast("تم إنشاء الجهة بنجاح!", "success");
        }
      }
      setTenantModalOpen(false);
    } finally {
      setSavingTenant(false);
    }
  };

  const toggleTenantActive = async (t: Tenant) => {
    const res = await fetch("/api/admin/tenants", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: t.id, is_active: !t.is_active }),
    });
    const data = await res.json();
    if (!res.ok) return toast(data.error || "خطأ", "error");
    setTenants((p) => p.map((x) => (x.id === t.id ? data.tenant : x)));
    toast(
      data.tenant.is_active ? "تم تشغيل منيو الجهة" : "تم إيقاف منيو الجهة",
      "info"
    );
  };

  const deleteTenant = async (id: string) => {
    const res = await fetch(`/api/admin/tenants?id=${id}`, {
      method: "DELETE",
    });
    if (!res.ok) return toast("تعذر حذف الجهة", "error");
    setTenants((p) => p.filter((x) => x.id !== id));
    toast("تم حذف الجهة", "info");
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: uEmail,
          password: uPassword,
          fullName: uFullName,
          role: uRole,
          tenantId: uRole === "client_admin" ? uTenantId : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) return toast(data.error || "تعذر إنشاء الحساب", "error");
      toast("تم إنشاء الحساب بنجاح!", "success");
      setUEmail("");
      setUPassword("");
      setUFullName("");
      router.refresh();
    } finally {
      setCreatingUser(false);
    }
  };

  const deleteAccount = async (id: string) => {
    const res = await fetch(`/api/admin/users?id=${id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) return toast(data.error || "تعذر الحذف", "error");
    setProfiles((p) => p.filter((x) => x.id !== id));
    toast("تم حذف الحساب", "info");
  };

  const updateMessageStatus = async (
    id: string,
    status: ContactMessage["status"]
  ) => {
    const { error } = await supabase
      .from("contact_messages")
      .update({ status })
      .eq("id", id);
    if (error) return toast(error.message, "error");
    setMessages((p) => p.map((m) => (m.id === id ? { ...m, status } : m)));
    toast("تم تحديث حالة الرسالة", "success");
  };

  const buildFeedbackParams = useCallback(
    (
      filters: ActiveFeedbackFilters,
      extra?: { page?: number; pageSize?: number }
    ) => {
      const qs = new URLSearchParams();
      if (typeof extra?.page === "number") {
        qs.set("page", String(extra.page));
      }
      if (typeof extra?.pageSize === "number") {
        qs.set("pageSize", String(extra.pageSize));
      }
      if (filters.tenantId && filters.tenantId !== "all") {
        qs.set("tenantId", filters.tenantId);
      }
      if (filters.rating && filters.rating !== "all") {
        qs.set("rating", filters.rating);
      }
      if (filters.channel && filters.channel !== "all") {
        qs.set("channel", filters.channel);
      }
      if (filters.period && filters.period !== "all") {
        qs.set("period", filters.period);
      }
      if (filters.search.trim().length > 0) {
        qs.set("q", filters.search.trim());
      }
      return qs;
    },
    []
  );

  const fetchFeedbackFromServer = useCallback(
    async (opts: {
      page: number;
      append: boolean;
      filters: ActiveFeedbackFilters;
    }) => {
      const reqId = ++feedbackReqSeqRef.current;
      if (opts.append) {
        setLoadingMoreFeedback(true);
      } else {
        setLoadingFeedbackFilters(true);
      }
      setFeedbackFetchError(null);

      try {
        const qs = buildFeedbackParams(opts.filters, {
          page: opts.page,
          pageSize: FEEDBACK_PAGE_SIZE,
        });
        const res = await fetch(`/api/menu-feedback?${qs.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (reqId !== feedbackReqSeqRef.current) return;

        if (!res.ok || !json?.ok) {
          setFeedbackFetchError(
            json?.error || "تعذر جلب التقييمات من الخادم حالياً"
          );
          if (!opts.append) {
            setFeedbackStatsAvailable(false);
            setServerFeedbackSummary(null);
          }
          return;
        }

        const incomingRows = Array.isArray(json.feedback)
          ? (json.feedback as MenuFeedback[])
          : [];

        if (opts.append) {
          setFeedbackList((prev) => {
            const seen = new Set(prev.map((item) => item.id));
            return [
              ...prev,
              ...incomingRows.filter((item) => !seen.has(item.id)),
            ];
          });
        } else {
          setFeedbackList(incomingRows);
        }

        const hasFullStats = Boolean(json.statsAvailable && json.summary);
        setFeedbackStatsAvailable(hasFullStats);
        setServerFeedbackSummary(
          hasFullStats ? (json.summary as FeedbackSummaryStats) : null
        );

        if (json.pagination) {
          setFeedbackPagination(json.pagination as FeedbackPaginationMeta);
        } else {
          setFeedbackPagination({
            page: opts.page,
            pageSize: FEEDBACK_PAGE_SIZE,
            totalCount: hasFullStats
              ? Number(json.summary.total_count ?? 0)
              : null,
            totalPages: null,
            hasMore: incomingRows.length === FEEDBACK_PAGE_SIZE,
          });
        }
      } catch {
        if (reqId !== feedbackReqSeqRef.current) return;
        setFeedbackFetchError("تعذر الاتصال بالخادم لجلب التقييمات");
      } finally {
        if (reqId === feedbackReqSeqRef.current) {
          setLoadingFeedbackFilters(false);
          setLoadingMoreFeedback(false);
        }
      }
    },
    [buildFeedbackParams]
  );

  const applyFeedbackFilterPatch = (patch: Partial<ActiveFeedbackFilters>) => {
    const nextFilters: ActiveFeedbackFilters = {
      tenantId: patch.tenantId ?? feedbackTenantFilter,
      rating: patch.rating ?? feedbackRatingFilter,
      channel: patch.channel ?? feedbackChannelFilter,
      period: patch.period ?? feedbackPeriodFilter,
      search: patch.search ?? feedbackSearchInput,
    };

    if (patch.tenantId !== undefined) setFeedbackTenantFilter(patch.tenantId);
    if (patch.rating !== undefined) setFeedbackRatingFilter(patch.rating);
    if (patch.channel !== undefined) setFeedbackChannelFilter(patch.channel);
    if (patch.period !== undefined) setFeedbackPeriodFilter(patch.period);
    if (patch.search !== undefined) setFeedbackSearchInput(patch.search);

    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    void fetchFeedbackFromServer({
      page: 1,
      append: false,
      filters: nextFilters,
    });
  };

  const handleFeedbackSearchChange = (value: string) => {
    setFeedbackSearchInput(value);
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }
    const snapshotFilters: ActiveFeedbackFilters = {
      tenantId: feedbackTenantFilter,
      rating: feedbackRatingFilter,
      channel: feedbackChannelFilter,
      period: feedbackPeriodFilter,
      search: value,
    };
    searchDebounceRef.current = setTimeout(() => {
      void fetchFeedbackFromServer({
        page: 1,
        append: false,
        filters: snapshotFilters,
      });
    }, 320);
  };

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  const loadNextFeedbackPage = () => {
    if (loadingMoreFeedback || loadingFeedbackFilters || !feedbackPagination.hasMore) {
      return;
    }
    void fetchFeedbackFromServer({
      page: feedbackPagination.page + 1,
      append: true,
      filters: {
        tenantId: feedbackTenantFilter,
        rating: feedbackRatingFilter,
        channel: feedbackChannelFilter,
        period: feedbackPeriodFilter,
        search: feedbackSearchInput,
      },
    });
  };

  const deleteFeedbackItem = async (id: string) => {
    const currentFilters: ActiveFeedbackFilters = {
      tenantId: feedbackTenantFilter,
      rating: feedbackRatingFilter,
      channel: feedbackChannelFilter,
      period: feedbackPeriodFilter,
      search: feedbackSearchInput,
    };
    const delParams = buildFeedbackParams(currentFilters);
    delParams.set("id", id);

    const res = await fetch(`/api/menu-feedback?${delParams.toString()}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toast("تعذر حذف التقييم", "error");
      return;
    }

    const remainingLocal = feedbackList.filter((f) => f.id !== id);
    setFeedbackList(remainingLocal);
    toast("تم حذف التقييم", "info");

    // Always re-fetch exact server stats under active filters after deletion
    try {
      const statsQs = buildFeedbackParams(currentFilters, {
        page: 1,
        pageSize: remainingLocal.length === 0 ? FEEDBACK_PAGE_SIZE : 1,
      });
      const refreshRes = await fetch(
        `/api/menu-feedback?${statsQs.toString()}`,
        { cache: "no-store" }
      );
      const refreshJson = await refreshRes.json().catch(() => null);
      if (refreshRes.ok && refreshJson?.ok) {
        const hasFullStats = Boolean(
          refreshJson.statsAvailable && refreshJson.summary
        );
        setFeedbackStatsAvailable(hasFullStats);
        setServerFeedbackSummary(
          hasFullStats ? (refreshJson.summary as FeedbackSummaryStats) : null
        );
        if (remainingLocal.length === 0 && Array.isArray(refreshJson.feedback)) {
          setFeedbackList(refreshJson.feedback as MenuFeedback[]);
          if (refreshJson.pagination) {
            setFeedbackPagination(
              refreshJson.pagination as FeedbackPaginationMeta
            );
          }
        } else if (refreshJson.pagination) {
          const nextTotal =
            typeof refreshJson.pagination.totalCount === "number"
              ? refreshJson.pagination.totalCount
              : null;
          setFeedbackPagination((prev) => ({
            ...prev,
            totalCount: nextTotal,
            totalPages:
              typeof nextTotal === "number"
                ? Math.max(1, Math.ceil(nextTotal / prev.pageSize))
                : null,
            hasMore:
              typeof nextTotal === "number"
                ? remainingLocal.length < nextTotal
                : prev.hasMore,
          }));
        }
      }
    } catch {
      // Keep local list if offline; mark full stats unavailable if out of sync
      setFeedbackStatsAvailable(false);
      setServerFeedbackSummary(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-navy-700/10 dark:border-white/10 bg-white/85 dark:bg-[#040E21]/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/">
              <MenuzLogo height={38} />
            </Link>
            <div className="hidden sm:flex items-center gap-2 border-r border-white/15 pr-3">
              <ShieldCheck className="w-4 h-4 text-brand-orange" />
              <div>
                <p className="text-[11px] text-brand-orange font-bold">
                  SUPER ADMIN
                </p>
                <p className="font-extrabold text-sm">
                  الإدارة المركزية — سامرز
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl glass-panel"
              aria-label="تبديل المظهر"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4 text-brand-amber" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
            >
              <LogOut className="w-4 h-4" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {mustChange && (
          <div className="rounded-2xl p-4 bg-amber-500/15 border border-amber-500/40 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-bold text-amber-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>
                سياسة الأمان: يرجى تغيير كلمة المرور الأولية لحساب Super Admin
                خلال 72 ساعة.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab("security")}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 text-navy-950"
            >
              تغيير الآن
            </button>
          </div>
        )}

        {/* Navigation */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              {
                key: "overview",
                label: "الإحصائيات والمقارنة",
                icon: BarChart3,
              },
              {
                key: "tenants",
                label: `الجهات (${tenants.length})`,
                icon: Building2,
              },
              {
                key: "feedback",
                label:
                  typeof (
                    serverFeedbackSummary?.total_count ??
                    feedbackPagination.totalCount
                  ) === "number"
                    ? `تقييمات المنيو (${
                        serverFeedbackSummary?.total_count ??
                        feedbackPagination.totalCount
                      })`
                    : "تقييمات المنيو",
                icon: Star,
              },
              {
                key: "accounts",
                label: `الحسابات (${profiles.length})`,
                icon: Users,
              },
              {
                key: "messages",
                label: `رسائل التواصل (${messages.length})`,
                icon: MessageSquare,
              },
              { key: "security", label: "حسابي", icon: KeyRound },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setManagingTenant(null);
                setTab(t.key);
              }}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold border transition",
                tab === t.key
                  ? "bg-orange-gradient text-white border-transparent shadow-orange-glow"
                  : "glass-panel hover:border-brand-orange/50"
              )}
            >
              <t.icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* OVERVIEW */}
        {tab === "overview" && (
          <AnalyticsCharts
            initialSummary={platformSummary}
            scope="platform"
            items={initialItems}
          />
        )}

        {/* SUPER ADMIN EXCLUSIVE: MENU EXPERIENCE FEEDBACK */}
        {tab === "feedback" && (
          <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-extrabold flex items-center gap-2">
                  <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
                  <span>تقييمات ومقترحات تجربة المنيو (MENUZ)</span>
                </h2>
                <p className="text-xs text-slate-400">
                  هذا التبويب سري وحصري لمدير المنصة فقط ولا يظهر إطلاقاً لمدراء
                  الجهات.
                </p>
              </div>

              {/* Server-Side Filters (Tenant, Rating, Channel, Period, Search) */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={feedbackSearchInput}
                    onChange={(e) => handleFeedbackSearchChange(e.target.value)}
                    placeholder="بحث في نص المقترحات..."
                    className="w-full rounded-xl pr-8 pl-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15 focus:outline-none focus:border-brand-orange"
                  />
                </div>

                <select
                  value={feedbackTenantFilter}
                  onChange={(e) =>
                    applyFeedbackFilterPatch({ tenantId: e.target.value })
                  }
                  className="rounded-xl px-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                >
                  <option value="all">جميع الجهات</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name_ar}
                    </option>
                  ))}
                </select>

                <select
                  value={feedbackRatingFilter}
                  onChange={(e) =>
                    applyFeedbackFilterPatch({ rating: e.target.value })
                  }
                  className="rounded-xl px-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                >
                  <option value="all">جميع التقييمات (1★ - 5★)</option>
                  <option value="5">5 نجوم ★★★★★</option>
                  <option value="4">4 نجوم ★★★★</option>
                  <option value="3">3 نجوم ★★★</option>
                  <option value="2">نجمتان ★★</option>
                  <option value="1">نجمة واحدة ★</option>
                </select>

                <select
                  value={feedbackChannelFilter}
                  onChange={(e) =>
                    applyFeedbackFilterPatch({ channel: e.target.value })
                  }
                  className="rounded-xl px-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                >
                  <option value="all">جميع القنوات</option>
                  <option value="whatsapp">عبر واتساب</option>
                  <option value="sms">عبر رسالة SMS</option>
                  <option value="general">مشاركة عامة</option>
                </select>

                <select
                  value={feedbackPeriodFilter}
                  onChange={(e) =>
                    applyFeedbackFilterPatch({ period: e.target.value })
                  }
                  className="rounded-xl px-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                >
                  <option value="all">كل الفترات</option>
                  <option value="24h">آخر 24 ساعة</option>
                  <option value="7d">آخر 7 أيام</option>
                  <option value="30d">آخر 30 يوماً</option>
                </select>
              </div>
            </div>

            {feedbackFetchError && (
              <div
                role="alert"
                className="rounded-2xl p-3.5 bg-rose-500/10 border border-rose-500/30 text-xs font-bold text-rose-400"
              >
                {feedbackFetchError}
              </div>
            )}

            {(!feedbackStatsAvailable || !serverFeedbackSummary) && (
              <div
                role="status"
                data-testid="feedback-stats-unavailable"
                className="rounded-2xl p-4 bg-amber-500/12 border border-amber-500/35 flex items-start gap-2.5 text-xs font-bold text-amber-300"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  الإحصاءات الكاملة غير متاحة حالياً — تعذر جلب التجميع الشامل
                  المطابق للفلاتر من الخادم (أو لم تُطبّق الهجرة 009 بعد). لا يتم
                  عرض أرقام جزئية مضللة، ويمكنك تصفح كافة السجلات عبر الصفحات
                  أدناه.
                </span>
              </div>
            )}

            {/* Feedback KPI Cards (Full-Dataset Server Aggregation Only) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl p-4 glass-panel">
                <p className="text-xs text-slate-400 font-bold">
                  إجمالي التقييمات
                </p>
                <p className="text-2xl font-extrabold mt-1">
                  {feedbackStatsAvailable && serverFeedbackSummary
                    ? serverFeedbackSummary.total_count
                    : "—"}
                </p>
              </div>
              <div className="rounded-2xl p-4 glass-panel">
                <p className="text-xs text-slate-400 font-bold">
                  متوسط التقييم العام
                </p>
                <p className="text-2xl font-extrabold mt-1 text-amber-400">
                  {feedbackStatsAvailable && serverFeedbackSummary
                    ? `${
                        Math.round(
                          Number(serverFeedbackSummary.avg_rating ?? 0) * 10
                        ) / 10
                      } / 5`
                    : "—"}
                </p>
              </div>
              <div className="rounded-2xl p-4 glass-panel">
                <p className="text-xs text-slate-400 font-bold">
                  نسبة الرضا الإيجابي (4★+)
                </p>
                <p className="text-2xl font-extrabold mt-1 text-emerald-500">
                  {feedbackStatsAvailable && serverFeedbackSummary
                    ? `${serverFeedbackSummary.positive_pct ?? 0}%`
                    : "—"}
                </p>
              </div>
              <div className="rounded-2xl p-4 glass-panel">
                <p className="text-xs text-slate-400 font-bold">
                  مقترحات مكتوبة للتطوير
                </p>
                <p className="text-2xl font-extrabold mt-1 text-sky-400">
                  {feedbackStatsAvailable && serverFeedbackSummary
                    ? (serverFeedbackSummary.with_notes_count ?? 0)
                    : "—"}
                </p>
              </div>
            </div>

            {loadingFeedbackFilters && (
              <p className="text-xs text-slate-400 font-bold">
                جاري تحديث نتائج الفلترة من الخادم...
              </p>
            )}

            {/* Feedback List */}
            {feedbackList.length === 0 ? (
              <div className="rounded-3xl p-10 text-center glass-panel text-sm text-slate-400">
                لا توجد تقييمات مطابقة للفلتر المحدد حالياً.
              </div>
            ) : (
              <div className="space-y-3">
                {feedbackList.map((fb) => {
                  const matchedTenant = tenants.find(
                    (t) => t.id === fb.tenant_id
                  );
                  const tName =
                    fb.tenants?.name_ar ||
                    matchedTenant?.name_ar ||
                    "جهة غير معروفة";
                  const tSlugRef =
                    fb.tenants?.slug || matchedTenant?.slug || "";

                  return (
                    <div
                      key={fb.id}
                      className="rounded-2xl p-4 sm:p-5 glass-panel flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          {/* Stars */}
                          <div className="inline-flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={cn(
                                  "w-4 h-4",
                                  s <= fb.rating
                                    ? "text-amber-400 fill-amber-400"
                                    : "text-slate-600"
                                )}
                              />
                            ))}
                          </div>

                          <span className="text-xs font-extrabold text-brand-orange">
                            {tName}
                          </span>
                          {tSlugRef && (
                            <Link
                              href={`/m/${tSlugRef}`}
                              target="_blank"
                              className="text-[11px] font-mono text-slate-400 hover:text-brand-orange"
                              dir="ltr"
                            >
                              /m/{tSlugRef}
                            </Link>
                          )}

                          {fb.share_channel && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/12 text-emerald-400">
                              {fb.share_channel === "whatsapp"
                                ? "عبر واتساب"
                                : fb.share_channel === "sms"
                                  ? "عبر رسالة SMS"
                                  : "مشاركة عامة"}
                            </span>
                          )}
                        </div>

                        {fb.comment ? (
                          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 bg-slate-100/70 dark:bg-white/[0.04] rounded-xl p-3 border border-navy-700/10 dark:border-white/5">
                            {fb.comment}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-400 italic">
                            تقييم بالنجوم بدون ملاحظة نصية
                          </p>
                        )}

                        <p className="text-[11px] text-slate-400">
                          {formatArabicDate(fb.created_at)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => deleteFeedbackItem(fb.id)}
                        className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10 self-end sm:self-start shrink-0"
                        title="حذف التقييم"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}

                {/* Incremental Pagination Footer */}
                <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <p className="text-xs text-slate-400 font-bold">
                    {typeof feedbackPagination.totalCount === "number"
                      ? `عرض ${feedbackList.length} من أصل ${feedbackPagination.totalCount} تقييم`
                      : `عرض ${feedbackList.length} تقييم`}
                  </p>

                  {feedbackPagination.hasMore && (
                    <button
                      type="button"
                      disabled={loadingMoreFeedback || loadingFeedbackFilters}
                      onClick={loadNextFeedbackPage}
                      className="rounded-xl px-5 py-2.5 text-xs font-bold bg-orange-gradient text-white shadow-orange-glow disabled:opacity-50"
                    >
                      {loadingMoreFeedback
                        ? "جاري تحميل الدفعة التالية..."
                        : "تحميل المزيد من التقييمات"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TENANTS CRUD OR SUB-MENU MANAGEMENT */}
        {tab === "tenants" &&
          (managingTenant ? (
            <div className="space-y-5">
              <div className="rounded-2xl p-4 glass-panel flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Utensils className="w-5 h-5 text-brand-orange" />
                  <div>
                    <p className="text-xs text-slate-400">
                      تعديل منيو الجهة بصلاحية Super Admin
                    </p>
                    <h2 className="font-extrabold text-lg">
                      {managingTenant.name_ar} (/m/{managingTenant.slug})
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setManagingTenant(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-white/15 hover:border-brand-orange"
                >
                  العودة لقائمة الجهات
                </button>
              </div>

              {loadingTenantMenu ? (
                <div className="rounded-3xl p-10 text-center glass-panel text-sm text-slate-400">
                  جاري تحميل قائمة الجهة...
                </div>
              ) : (
                <TenantMenuManager
                  key={managingTenant.id + (managedMenu ? "-remote" : "-init")}
                  tenant={managingTenant}
                  isSuperAdmin
                  categories={
                    managedMenu?.tenantId === managingTenant.id
                      ? managedMenu.categories
                      : initialCategories.filter(
                          (c) => c.tenant_id === managingTenant.id
                        )
                  }
                  items={
                    managedMenu?.tenantId === managingTenant.id
                      ? managedMenu.items
                      : initialItems.filter(
                          (i) => i.tenant_id === managingTenant.id
                        )
                  }
                  offers={
                    managedMenu?.tenantId === managingTenant.id
                      ? managedMenu.offers
                      : initialOffers.filter(
                          (o) => o.tenant_id === managingTenant.id
                        )
                  }
                  wallets={
                    managedMenu?.tenantId === managingTenant.id
                      ? managedMenu.wallets
                      : initialWallets.filter(
                          (w) => w.tenant_id === managingTenant.id
                        )
                  }
                  notifications={
                    managedMenu?.tenantId === managingTenant.id
                      ? managedMenu.notifications
                      : initialNotifications.filter(
                          (n) => n.tenant_id === managingTenant.id
                        )
                  }
                  onTenantUpdated={(updated) => {
                    setTenants((p) =>
                      p.map((x) => (x.id === updated.id ? updated : x))
                    );
                    setManagingTenant(updated);
                  }}
                />
              )}
            </div>
          ) : (
            (() => {
              const filteredTenants = tenants.filter((t) => {
                const q = tenantSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  t.name_ar.toLowerCase().includes(q) ||
                  t.slug.toLowerCase().includes(q) ||
                  (t.name_en || "").toLowerCase().includes(q)
                );
              });
              const totalPages = Math.max(
                1,
                Math.ceil(filteredTenants.length / TENANTS_PER_PAGE)
              );
              const safePage = Math.min(tenantPage, totalPages);
              const pagedTenants = filteredTenants.slice(
                (safePage - 1) * TENANTS_PER_PAGE,
                safePage * TENANTS_PER_PAGE
              );
              const demoTenant = tenants.find((t) => t.is_demo);

              return (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-extrabold">
                        إدارة الجهات والمطاعم ({filteredTenants.length})
                      </h2>
                      <p className="text-xs text-slate-400">
                        تحميل مجزّأ جاهز لاستيعاب 150+ جهة بسلاسة
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {demoTenant && (
                        <button
                          type="button"
                          onClick={() => openManageTenant(demoTenant)}
                          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold border border-brand-orange/40 bg-brand-orange/15 text-brand-orange hover:bg-brand-orange/25 transition"
                        >
                          <FlaskConical className="w-4 h-4" />
                          <span>إدارة المنيو التجريبي</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={openNewTenant}
                        className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة جهة جديدة</span>
                      </button>
                    </div>
                  </div>

                  {/* Search Filter */}
                  <div className="relative max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={tenantSearch}
                      onChange={(e) => {
                        setTenantSearch(e.target.value);
                        setTenantPage(1);
                      }}
                      placeholder="ابحث باسم الجهة أو الـ slug..."
                      className="w-full rounded-xl pr-10 pl-4 py-2.5 text-sm bg-slate-100/90 dark:bg-navy-900/70 border border-navy-700/10 dark:border-white/15 focus:outline-none focus:border-brand-orange"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {pagedTenants.map((t) => (
                      <div
                        key={t.id}
                        className={cn(
                          "rounded-3xl p-5 glass-panel space-y-4",
                          t.is_demo && "border-brand-orange/45"
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {t.logo_url ? (
                              <div className="w-14 h-14 rounded-2xl bg-white/95 p-1.5 border border-brand-orange/30 flex items-center justify-center shrink-0 overflow-hidden">
                                <Image
                                  src={t.logo_url}
                                  alt={t.name_ar}
                                  width={54}
                                  height={54}
                                  className="w-full h-full object-contain"
                                />
                              </div>
                            ) : (
                              <div className="w-14 h-14 rounded-2xl bg-navy-700 flex items-center justify-center font-extrabold text-brand-orange text-xl shrink-0">
                                {t.name_ar.slice(0, 1)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-extrabold text-lg truncate">
                                  {t.name_ar}
                                </h3>
                                {t.is_demo && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-orange/20 text-brand-orange border border-brand-orange/35">
                                    <FlaskConical className="w-3 h-3" />
                                    <span>تجريبي</span>
                                  </span>
                                )}
                              </div>
                              <p
                                dir="ltr"
                                className="text-xs font-mono text-brand-orange"
                              >
                                /m/{t.slug}
                              </p>
                            </div>
                          </div>

                          <span
                            className={cn(
                              "px-3 py-1 rounded-full text-xs font-bold shrink-0",
                              t.is_active
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-rose-500/15 text-rose-400"
                            )}
                          >
                            {t.is_active ? "نشط" : "متوقف"}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => openManageTenant(t)}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30"
                          >
                            <Utensils className="w-3.5 h-3.5" />
                            <span>المنيو</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditTenant(t)}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold glass-card"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>الهوية</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrTenant(t)}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold glass-card"
                          >
                            <QrCode className="w-3.5 h-3.5 text-brand-orange" />
                            <span>QR</span>
                          </button>
                          <a
                            href={`/m/${t.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold glass-card"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>فتح</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => toggleTenantActive(t)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border",
                              t.is_active
                                ? "border-amber-500/30 text-amber-400"
                                : "border-emerald-500/30 text-emerald-400"
                            )}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{t.is_active ? "إيقاف" : "تشغيل"}</span>
                          </button>
                          {!t.is_demo && (
                            <button
                              type="button"
                              onClick={() => deleteTenant(t.id)}
                              className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10"
                              title="حذف الجهة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {totalPages > 1 && (
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setTenantPage((p) => Math.max(1, p - 1))}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold glass-panel disabled:opacity-40"
                      >
                        السابق
                      </button>
                      <span className="text-xs font-bold px-3">
                        صفحة {safePage} من {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() =>
                          setTenantPage((p) => Math.min(totalPages, p + 1))
                        }
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold glass-panel disabled:opacity-40"
                      >
                        التالي
                      </button>
                    </div>
                  )}
                </div>
              );
            })()
          ))}

        {/* ACCOUNTS */}
        {tab === "accounts" && (
          <div className="space-y-6">
            <form
              onSubmit={createAccount}
              className="rounded-3xl p-6 glass-panel space-y-4"
            >
              <h2 className="font-extrabold text-lg">
                إنشاء حساب مدير جهة جديد
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  required
                  value={uFullName}
                  onChange={(e) => setUFullName(e.target.value)}
                  placeholder="الاسم الكامل *"
                  className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
                <input
                  required
                  type="email"
                  dir="ltr"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder="email@menuz.app *"
                  className="rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
                <input
                  required
                  type="password"
                  dir="ltr"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder="كلمة مرور قوية *"
                  className="rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
                <select
                  value={uRole}
                  onChange={(e) =>
                    setURole(e.target.value as "client_admin" | "super_admin")
                  }
                  className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
                >
                  <option value="client_admin">Client Admin (مدير جهة)</option>
                  <option value="super_admin">Super Admin</option>
                </select>
                {uRole === "client_admin" && (
                  <select
                    value={uTenantId}
                    onChange={(e) => setUTenantId(e.target.value)}
                    className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name_ar}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <button
                type="submit"
                disabled={creatingUser}
                className="rounded-xl px-5 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
              >
                {creatingUser ? "جاري الإنشاء..." : "إنشاء الحساب"}
              </button>
            </form>

            <div className="space-y-2.5">
              {profiles.map((p) => {
                const t = tenants.find((x) => x.id === p.tenant_id);
                return (
                  <div
                    key={p.id}
                    className="rounded-2xl p-4 glass-panel flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-bold text-sm">
                        {p.full_name || p.email}{" "}
                        <span className="text-xs px-2 py-0.5 rounded-full bg-brand-orange/15 text-brand-orange">
                          {p.role}
                        </span>
                      </p>
                      <p className="text-xs text-slate-400">
                        {p.email}
                        {t ? ` • الجهة: ${t.name_ar}` : ""}
                      </p>
                    </div>
                    {p.id !== profile.id && (
                      <button
                        type="button"
                        onClick={() => deleteAccount(p.id)}
                        className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* CONTACT MESSAGES */}
        {tab === "messages" && (
          <div className="space-y-3">
            <h2 className="text-xl font-extrabold">طلبات الخدمة والاستفسارات</h2>
            {messages.length === 0 ? (
              <div className="rounded-3xl p-10 text-center glass-panel text-slate-400">
                لا توجد رسائل واردة حتى الآن.
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className="rounded-2xl p-5 glass-panel flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-extrabold">{m.name}</h3>
                      {m.business_name && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-brand-orange/15 text-brand-orange">
                          {m.business_name}
                        </span>
                      )}
                    </div>
                    <p
                      dir="ltr"
                      className="text-xs font-mono text-brand-amber w-fit"
                    >
                      {m.phone}
                    </p>
                    <p className="text-sm text-slate-500 dark:text-slate-300">
                      {m.message}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatArabicDate(m.created_at)}
                    </p>
                  </div>

                  <select
                    value={m.status}
                    onChange={(e) =>
                      updateMessageStatus(
                        m.id,
                        e.target.value as ContactMessage["status"]
                      )
                    }
                    className="rounded-xl px-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-white/15"
                  >
                    <option value="new">جديد</option>
                    <option value="reviewed">قيد المتابعة</option>
                    <option value="resolved">مكتمل</option>
                  </select>
                </div>
              ))
            )}
          </div>
        )}

        {/* SECURITY */}
        {tab === "security" && (
          <PasswordChangeCard
            mustChangePassword={mustChange}
            onSuccess={() => setMustChange(false)}
          />
        )}
      </main>

      {/* Tenant Modal */}
      {tenantModalOpen && (
        <div
          onClick={() => setTenantModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        >
          <form
            onSubmit={saveTenant}
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full rounded-3xl p-6 glass-panel bg-white dark:bg-[#071A38] space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-lg">
                {editingTenant
                  ? `تعديل هوية: ${editingTenant.name_ar}`
                  : "إضافة جهة جديدة"}
              </h3>
              <button
                type="button"
                onClick={() => setTenantModalOpen(false)}
                className="p-1.5 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold">المعرف (Slug) *</label>
                <input
                  required
                  dir="ltr"
                  disabled={!!editingTenant}
                  value={tSlug}
                  onChange={(e) => setTSlug(e.target.value)}
                  placeholder="my-cafe"
                  className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15 disabled:opacity-60"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">الاسم بالعربية *</label>
                <input
                  required
                  value={tNameAr}
                  onChange={(e) => setTNameAr(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">الاسم بالإنجليزية</label>
                <input
                  dir="ltr"
                  value={tNameEn}
                  onChange={(e) => setTNameEn(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={tAddress}
                onChange={(e) => setTAddress(e.target.value)}
                placeholder="العنوان"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
              />
              <input
                dir="ltr"
                value={tPhone}
                onChange={(e) => setTPhone(e.target.value)}
                placeholder="رقم الهاتف / SMS"
                className="rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-white/15"
              />
              <input
                dir="ltr"
                value={tWhatsapp}
                onChange={(e) => setTWhatsapp(e.target.value)}
                placeholder="واتساب (9677...)"
                className="rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-white/15"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-center">
              <div className="space-y-1">
                <label className="text-xs font-bold">اللون الأساسي</label>
                <input
                  type="color"
                  value={tPrimaryColor}
                  onChange={(e) => setTPrimaryColor(e.target.value)}
                  className="w-full h-10 rounded-xl cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">اللون المميز</label>
                <input
                  type="color"
                  value={tAccentColor}
                  onChange={(e) => setTAccentColor(e.target.value)}
                  className="w-full h-10 rounded-xl cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">العملة</label>
                <input
                  value={tCurrency}
                  onChange={(e) => setTCurrency(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">المنطقة الزمنية</label>
                <input
                  dir="ltr"
                  value={tTimezone}
                  onChange={(e) => setTTimezone(e.target.value)}
                  placeholder="Asia/Aden"
                  className="w-full rounded-xl px-3 py-2 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">
                  إنستغرام
                </label>
                <input
                  dir="ltr"
                  value={tInstagram}
                  onChange={(e) => setTInstagram(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">
                  لون الخلفية (#hex)
                </label>
                <input
                  dir="ltr"
                  value={tBgColor}
                  onChange={(e) => setTBgColor(e.target.value)}
                  placeholder="تلقائي"
                  className="w-full rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">
                  لون النص (#hex)
                </label>
                <input
                  dir="ltr"
                  value={tTextColor}
                  onChange={(e) => setTTextColor(e.target.value)}
                  placeholder="تلقائي"
                  className="w-full rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">
                  لون البطاقات (#hex)
                </label>
                <input
                  dir="ltr"
                  value={tCardColor}
                  onChange={(e) => setTCardColor(e.target.value)}
                  placeholder="تلقائي"
                  className="w-full rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-white/15"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{tLogoUrl ? "تغيير الشعار ✓" : "رفع شعار الجهة"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const u = await uploadAdminMedia(f, "logo");
                    if (u) setTLogoUrl(u);
                  }}
                />
              </label>

              {tLogoUrl && (
                <div className="w-11 h-11 rounded-xl bg-white p-1 border border-brand-orange/30 flex items-center justify-center">
                  <Image
                    src={tLogoUrl}
                    alt="معاينة الشعار"
                    width={40}
                    height={40}
                    className="w-full h-full object-contain"
                  />
                </div>
              )}

              <label className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{tCoverUrl ? "تغيير الغلاف ✓" : "رفع صورة الغلاف"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const u = await uploadAdminMedia(f, "cover");
                    if (u) setTCoverUrl(u);
                  }}
                />
              </label>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold">رسالة الإيقاف المخصصة</label>
              <input
                value={tSuspendedMsg}
                onChange={(e) => setTSuspendedMsg(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-white/15"
              />
            </div>

            {!editingTenant && (
              <label className="flex items-center gap-2.5 rounded-xl p-3 bg-brand-orange/10 border border-brand-orange/30 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={tSeedDemo}
                  onChange={(e) => setTSeedDemo(e.target.checked)}
                />
                <span>
                  إنشاء منيو تجريبي مبدئي (أقسام وأصناف نموذجية لمعاينة القالب
                  فوراً)
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={savingTenant || uploadingMedia}
              className="w-full rounded-2xl py-3 text-sm font-extrabold bg-orange-gradient text-white shadow-orange-glow"
            >
              {savingTenant ? "جاري الحفظ..." : "حفظ بيانات الجهة"}
            </button>
          </form>
        </div>
      )}

      {qrTenant && (
        <QrGeneratorModal
          tenant={qrTenant}
          onClose={() => setQrTenant(null)}
        />
      )}
    </div>
  );
}
