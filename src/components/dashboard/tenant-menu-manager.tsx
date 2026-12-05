"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import {
  Plus,
  Trash2,
  Edit3,
  Upload,
  Layers,
  Utensils,
  Tag,
  Wallet as WalletIcon,
  Settings,
  Check,
  X,
  Bell,
  Palette,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  Sparkles,
  SlidersHorizontal,
  Copy,
  ChevronDown,
  ChevronUp,
  Eye,
  Clock,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { contrastRatio, normalizeHexColor } from "@/lib/theme-colors";
import {
  compressImageFile,
  MAX_CLIENT_IMAGE_BYTES,
  validateImageFile,
} from "@/lib/image-compress";
import { useApp } from "@/components/providers/theme-provider";
import { EmptyStateCard } from "@/components/ui/skeletons";
import { cn, formatArabicDate, formatPrice } from "@/lib/utils";
import {
  getItemStartingPrice,
  hasActiveVariants,
  hasRequiredModifiers,
  normalizeModifierGroups,
  normalizeVariants,
} from "@/lib/menu-variants";
import type {
  Category,
  MenuBadge,
  MenuItem,
  MenuItemVariant,
  MenuModifierGroup,
  MenuModifierOption,
  Offer,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";

type SubTab =
  | "items"
  | "categories"
  | "offers"
  | "notifications"
  | "wallets"
  | "settings";

const ALL_BADGES: Array<{ key: MenuBadge; label: string }> = [
  { key: "best_seller", label: "الأكثر طلباً" },
  { key: "new", label: "جديد" },
  { key: "limited_offer", label: "عرض محدود" },
  { key: "unavailable", label: "غير متوفر" },
];

const COMMON_TIMEZONES = [
  { value: "Asia/Aden", label: "اليمن — عدن / صنعاء (Asia/Aden)" },
  { value: "Asia/Riyadh", label: "السعودية — الرياض (Asia/Riyadh)" },
  { value: "Asia/Dubai", label: "الإمارات — دبي (Asia/Dubai)" },
  { value: "Asia/Muscat", label: "عُمان — مسقط (Asia/Muscat)" },
  { value: "Asia/Qatar", label: "قطر — الدوحة (Asia/Qatar)" },
  { value: "Asia/Kuwait", label: "الكويت (Asia/Kuwait)" },
  { value: "Asia/Bahrain", label: "البحرين (Asia/Bahrain)" },
  { value: "Africa/Cairo", label: "مصر — القاهرة (Africa/Cairo)" },
  { value: "Asia/Amman", label: "الأردن — عمّان (Asia/Amman)" },
  { value: "Europe/Istanbul", label: "تركيا — إسطنبول (Europe/Istanbul)" },
  { value: "UTC", label: "التوقيت العالمي المنسق (UTC)" },
];

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function TenantMenuManager({
  tenant,
  categories: initialCats,
  items: initialItems,
  offers: initialOffers,
  wallets: initialWallets,
  notifications: initialNotifications = [],
  isSuperAdmin = false,
  onTenantUpdated,
}: {
  tenant: Tenant;
  categories: Category[];
  items: MenuItem[];
  offers: Offer[];
  wallets: Wallet[];
  notifications?: TenantNotification[];
  isSuperAdmin?: boolean;
  onTenantUpdated?: (t: Tenant) => void;
}) {
  const { toast } = useApp();
  const supabase = createClient();

  const [subTab, setSubTab] = useState<SubTab>("items");
  const [categories, setCategories] = useState<Category[]>(
    [...initialCats].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  );
  const [items, setItems] = useState<MenuItem[]>(
    [...initialItems].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  );
  const [offers, setOffers] = useState<Offer[]>(initialOffers);
  const [wallets, setWallets] = useState<Wallet[]>(initialWallets);
  const [notifications, setNotifications] =
    useState<TenantNotification[]>(initialNotifications);

  // Reordering state
  const [reordering, setReordering] = useState(false);
  const [filterCatId, setFilterCatId] = useState<string>("all");
  const [featuredOrderOpen, setFeaturedOrderOpen] = useState(false);

  // Category Form
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [editingCatId, setEditingCatId] = useState<string | null>(null);

  // Item Form
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemName, setItemName] = useState("");
  const [itemCatId, setItemCatId] = useState(initialCats[0]?.id || "");
  const [itemPrice, setItemPrice] = useState("");
  const [itemOrigPrice, setItemOrigPrice] = useState("");
  const [itemIngredients, setItemIngredients] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemImageUrl, setItemImageUrl] = useState("");
  const [itemBadges, setItemBadges] = useState<MenuBadge[]>([]);
  const [itemFeatured, setItemFeatured] = useState(false);
  const [itemAvailable, setItemAvailable] = useState(true);
  const [itemVariants, setItemVariants] = useState<MenuItemVariant[]>([]);
  const [itemModGroups, setItemModGroups] = useState<MenuModifierGroup[]>([]);
  const [variantsSectionOpen, setVariantsSectionOpen] = useState(false);
  const [modifiersSectionOpen, setModifiersSectionOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Offer Form
  const [offerTitle, setOfferTitle] = useState("");
  const [offerDesc, setOfferDesc] = useState("");
  const [offerBadge, setOfferBadge] = useState("عرض خاص");
  const [offerDiscount, setOfferDiscount] = useState("");
  const [offerStarts, setOfferStarts] = useState("");
  const [offerEnds, setOfferEnds] = useState("");

  // Wallet Form
  const [walletName, setWalletName] = useState("");
  const [walletNumber, setWalletNumber] = useState("");
  const [walletAccountName, setWalletAccountName] = useState("");
  const [walletLogo, setWalletLogo] = useState("");

  // Notification Form
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifDays, setNotifDays] = useState("7");
  const [notifSchedule, setNotifSchedule] = useState("");
  const [savingNotif, setSavingNotif] = useState(false);

  // Appearance Colors Form
  const [primaryColor, setPrimaryColor] = useState(
    normalizeHexColor(tenant.primary_color, "#0B2D5B")
  );
  const [accentColor, setAccentColor] = useState(
    normalizeHexColor(tenant.accent_color, "#FF7A00")
  );
  const [backgroundColor, setBackgroundColor] = useState(
    tenant.background_color || ""
  );
  const [cardColor, setCardColor] = useState(tenant.card_color || "");
  const [textColor, setTextColor] = useState(tenant.text_color || "");
  const [buttonTextColor, setButtonTextColor] = useState(
    tenant.button_text_color || ""
  );
  const [savingAppearance, setSavingAppearance] = useState(false);

  // Client Settings Form
  const [story, setStory] = useState(tenant.story || "");
  const [description, setDescription] = useState(tenant.description || "");
  const [address, setAddress] = useState(tenant.address || "");
  const [phone, setPhone] = useState(tenant.phone || "");
  const [whatsapp, setWhatsapp] = useState(tenant.whatsapp || "");
  const [instagram, setInstagram] = useState(tenant.instagram || "");
  const [facebook, setFacebook] = useState(tenant.facebook || "");
  const [tiktok, setTiktok] = useState(tenant.tiktok || "");
  const [hasDelivery, setHasDelivery] = useState(tenant.has_delivery);
  const [deliveryNote, setDeliveryNote] = useState(tenant.delivery_note || "");
  const [timezone, setTimezone] = useState(tenant.timezone || "Asia/Aden");
  const [savingSettings, setSavingSettings] = useState(false);

  // Reusable modifier group presets extracted from existing tenant items
  const existingGroupPresets = useMemo(() => {
    const seen = new Map<
      string,
      { label: string; group: MenuModifierGroup }
    >();
    for (const it of items) {
      for (const g of normalizeModifierGroups(it.modifier_groups)) {
        const key = `${g.name}::${g.options.map((o) => o.name).join(",")}`;
        if (!seen.has(key)) {
          seen.set(key, {
            label: `${g.name} (من: ${it.name})`,
            group: g,
          });
        }
      }
    }
    return Array.from(seen.values());
  }, [items]);

  const featuredItems = useMemo(
    () =>
      items
        .filter((i) => i.is_featured)
        .sort((a, b) => {
          const fa = a.featured_sort_order ?? 999999;
          const fb = b.featured_sort_order ?? 999999;
          if (fa !== fb) return fa - fb;
          return (a.sort_order ?? 0) - (b.sort_order ?? 0);
        }),
    [items]
  );

  const visibleItems = useMemo(() => {
    const filtered =
      filterCatId === "all"
        ? items
        : items.filter((i) => i.category_id === filterCatId);
    return [...filtered].sort((a, b) => {
      if (a.category_id !== b.category_id && filterCatId === "all") {
        const catIdxA = categories.findIndex((c) => c.id === a.category_id);
        const catIdxB = categories.findIndex((c) => c.id === b.category_id);
        if (catIdxA !== catIdxB) return catIdxA - catIdxB;
      }
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });
  }, [items, filterCatId, categories]);

  const uploadMedia = async (
    file: File,
    folder: string
  ): Promise<string | null> => {
    const check = await validateImageFile(file);
    if (!check.valid) {
      toast(check.error, "error");
      return null;
    }

    setUploading(true);
    try {
      const compressed = await compressImageFile(file);
      if (compressed.size > MAX_CLIENT_IMAGE_BYTES) {
        toast("حجم الصورة يتجاوز الحد الأقصى المسموح (4 ميجابايت)", "error");
        return null;
      }
      const formData = new FormData();
      formData.append("file", compressed);
      formData.append("folder", folder);
      formData.append("tenantId", tenant.id);

      const res = await fetch("/api/media/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.url) {
        toast(data?.error || "فشل رفع الصورة", "error");
        return null;
      }

      toast("تم ضغط الصورة والتحقق منها ورفعها بنجاح!", "success");
      return data.url as string;
    } catch {
      toast("تعذر الاتصال بخدمة رفع الصور", "error");
      return null;
    } finally {
      setUploading(false);
    }
  };

  // --- ATOMIC REORDERING HELPERS ---
  async function persistReorder(
    entityType: "categories" | "category_items" | "featured_items",
    orderedIds: string[],
    categoryId?: string
  ): Promise<boolean> {
    setReordering(true);
    try {
      const res = await fetch("/api/menu/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tenant.id,
          entityType,
          categoryId: categoryId || null,
          orderedIds,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(json.error || "تعذر حفظ الترتيب الجديد", "error");
        return false;
      }
      return true;
    } catch {
      toast("تعذر الاتصال لحفظ الترتيب", "error");
      return false;
    } finally {
      setReordering(false);
    }
  }

  async function moveCategory(catId: string, direction: "up" | "down" | "top") {
    const idx = categories.findIndex((c) => c.id === catId);
    if (idx === -1) return;
    const targetIdx =
      direction === "top" ? 0 : direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= categories.length || targetIdx === idx)
      return;

    const previous = categories;
    const next = [...categories];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    const reindexed = next.map((c, i) => ({ ...c, sort_order: i + 1 }));
    setCategories(reindexed);

    const ok = await persistReorder(
      "categories",
      reindexed.map((c) => c.id)
    );
    if (!ok) {
      setCategories(previous);
    } else {
      toast("تم تحديث ترتيب الأقسام", "success");
    }
  }

  async function moveCategoryItem(item: MenuItem, direction: "up" | "down") {
    const catItems = items
      .filter((i) => i.category_id === item.category_id)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const idx = catItems.findIndex((i) => i.id === item.id);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= catItems.length) return;

    const previous = items;
    const reorderedCat = [...catItems];
    const [moved] = reorderedCat.splice(idx, 1);
    reorderedCat.splice(targetIdx, 0, moved);

    const sortMap = new Map<string, number>();
    reorderedCat.forEach((it, i) => sortMap.set(it.id, i + 1));

    setItems((prev) =>
      prev.map((it) =>
        sortMap.has(it.id) ? { ...it, sort_order: sortMap.get(it.id)! } : it
      )
    );

    const ok = await persistReorder(
      "category_items",
      reorderedCat.map((it) => it.id),
      item.category_id
    );
    if (!ok) {
      setItems(previous);
    } else {
      toast("تم تحديث ترتيب الصنف داخل القسم", "success");
    }
  }

  async function moveFeaturedItem(itemId: string, direction: "up" | "down") {
    const idx = featuredItems.findIndex((i) => i.id === itemId);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= featuredItems.length) return;

    const previous = items;
    const reorderedFeat = [...featuredItems];
    const [moved] = reorderedFeat.splice(idx, 1);
    reorderedFeat.splice(targetIdx, 0, moved);

    const featMap = new Map<string, number>();
    reorderedFeat.forEach((it, i) => featMap.set(it.id, i + 1));

    setItems((prev) =>
      prev.map((it) =>
        featMap.has(it.id)
          ? { ...it, featured_sort_order: featMap.get(it.id)! }
          : it
      )
    );

    const ok = await persistReorder(
      "featured_items",
      reorderedFeat.map((it) => it.id)
    );
    if (!ok) {
      setItems(previous);
    } else {
      toast("تم تحديث ترتيب الأصناف المميزة", "success");
    }
  }

  // --- CATEGORIES ---
  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;

    if (editingCatId) {
      const { data, error } = await supabase
        .from("categories")
        .update({ name: catName.trim(), description: catDesc.trim() || null })
        .eq("id", editingCatId)
        .select()
        .single();
      if (error) return toast(error.message, "error");
      setCategories((p) => p.map((c) => (c.id === editingCatId ? data : c)));
      setEditingCatId(null);
      toast("تم تحديث القسم", "success");
    } else {
      const nextSort =
        categories.reduce((m, c) => Math.max(m, c.sort_order ?? 0), 0) + 1;
      const { data, error } = await supabase
        .from("categories")
        .insert({
          tenant_id: tenant.id,
          name: catName.trim(),
          description: catDesc.trim() || null,
          sort_order: nextSort,
        })
        .select()
        .single();
      if (error) return toast(error.message, "error");
      setCategories((p) => [...p, data]);
      if (!itemCatId) setItemCatId(data.id);
      toast("تمت إضافة القسم", "success");
    }
    setCatName("");
    setCatDesc("");
  };

  const deleteCategory = async (id: string) => {
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) return toast(error.message, "error");
    setCategories((p) => p.filter((c) => c.id !== id));
    setItems((p) => p.filter((i) => i.category_id !== id));
    toast("تم حذف القسم وأصنافه", "info");
  };

  // --- MENU ITEMS & VARIANTS/MODIFIERS BUILDER ---
  const openCreateItem = () => {
    setEditingItem(null);
    setItemName("");
    setItemCatId(
      filterCatId !== "all" ? filterCatId : categories[0]?.id || ""
    );
    setItemPrice("");
    setItemOrigPrice("");
    setItemIngredients("");
    setItemDesc("");
    setItemImageUrl("");
    setItemBadges([]);
    setItemFeatured(false);
    setItemAvailable(true);
    setItemVariants([]);
    setItemModGroups([]);
    setVariantsSectionOpen(false);
    setModifiersSectionOpen(false);
    setItemFormOpen(true);
  };

  const openEditItem = (item: MenuItem) => {
    const normVars = normalizeVariants(item.variants);
    const normGroups = normalizeModifierGroups(item.modifier_groups);
    setEditingItem(item);
    setItemName(item.name);
    setItemCatId(item.category_id);
    setItemPrice(String(item.price));
    setItemOrigPrice(item.original_price ? String(item.original_price) : "");
    setItemIngredients(item.ingredients || "");
    setItemDesc(item.description || "");
    setItemImageUrl(item.image_url || "");
    setItemBadges(item.badges || []);
    setItemFeatured(item.is_featured);
    setItemAvailable(item.is_available);
    setItemVariants(normVars);
    setItemModGroups(normGroups);
    setVariantsSectionOpen(normVars.length > 0);
    setModifiersSectionOpen(normGroups.length > 0);
    setItemFormOpen(true);
  };

  // Variant helpers
  const addThreeSizePreset = () => {
    const base = Math.max(0, Number(itemPrice) || 500);
    setItemVariants([
      {
        id: makeId("var"),
        name: "صغير",
        price: base,
        is_available: true,
        sort_order: 1,
      },
      {
        id: makeId("var"),
        name: "وسط",
        price: base + 200,
        is_available: true,
        sort_order: 2,
      },
      {
        id: makeId("var"),
        name: "كبير",
        price: base + 500,
        is_available: true,
        sort_order: 3,
      },
    ]);
    setVariantsSectionOpen(true);
  };

  const addSingleVariant = () => {
    setItemVariants((prev) => [
      ...prev,
      {
        id: makeId("var"),
        name: "",
        price: Math.max(0, Number(itemPrice) || 0),
        is_available: true,
        sort_order: prev.length + 1,
      },
    ]);
    setVariantsSectionOpen(true);
  };

  const addFlavorPresetGroup = () => {
    setItemModGroups((prev) => [
      ...prev,
      {
        id: makeId("grp"),
        name: "اختر النكهة",
        group_kind: "flavor",
        required: true,
        selection_type: "single",
        min_selection: 1,
        max_selection: 1,
        sort_order: prev.length + 1,
        options: [
          {
            id: makeId("opt"),
            name: "كلاسيك",
            price_delta: 0,
            is_available: true,
            sort_order: 1,
          },
          {
            id: makeId("opt"),
            name: "فراولة",
            price_delta: 0,
            is_available: true,
            sort_order: 2,
          },
        ],
      },
    ]);
    setModifiersSectionOpen(true);
  };

  const addExtrasPresetGroup = () => {
    setItemModGroups((prev) => [
      ...prev,
      {
        id: makeId("grp"),
        name: "إضافات اختيارية",
        group_kind: "extra",
        required: false,
        selection_type: "multiple",
        min_selection: 0,
        max_selection: 3,
        sort_order: prev.length + 1,
        options: [
          {
            id: makeId("opt"),
            name: "جبن إضافي",
            price_delta: 300,
            is_available: true,
            sort_order: 1,
          },
        ],
      },
    ]);
    setModifiersSectionOpen(true);
  };

  const cloneModifierGroup = (source: MenuModifierGroup) => {
    setItemModGroups((prev) => [
      ...prev,
      {
        ...source,
        id: makeId("grp"),
        sort_order: prev.length + 1,
        options: source.options.map((o, idx) => ({
          ...o,
          id: makeId("opt"),
          sort_order: idx + 1,
        })),
      },
    ]);
    setModifiersSectionOpen(true);
    toast(`تم نسخ مجموعة «${source.name}» بنجاح`, "info");
  };

  const saveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemCatId) return toast("أضف قسماً أولاً قبل إضافة الأصناف", "error");
    if (!itemName.trim()) return toast("أدخل اسم الصنف", "error");

    // Clean & validate variants
    const cleanedVariants: MenuItemVariant[] = itemVariants
      .map((v, idx) => ({
        id: v.id || makeId("var"),
        name: v.name.trim(),
        price: Math.max(0, Number(v.price) || 0),
        is_available: v.is_available !== false,
        sort_order: idx + 1,
      }))
      .filter((v) => v.name.length > 0);

    if (itemVariants.length > 0 && cleanedVariants.length === 0) {
      return toast("أدخل أسماء الأحجام المضافة أو احذف الصفوف الفارغة", "error");
    }

    // Clean & validate modifier groups
    const cleanedGroups: MenuModifierGroup[] = [];
    for (let gIdx = 0; gIdx < itemModGroups.length; gIdx++) {
      const g = itemModGroups[gIdx];
      const gName = g.name.trim();
      const opts: MenuModifierOption[] = g.options
        .map((o, oIdx) => ({
          id: o.id || makeId("opt"),
          name: o.name.trim(),
          price_delta: Math.max(0, Number(o.price_delta) || 0),
          is_available: o.is_available !== false,
          sort_order: oIdx + 1,
        }))
        .filter((o) => o.name.length > 0);

      if (!gName || opts.length === 0) {
        return toast(
          "تأكد من إدخال اسم لكل مجموعة إضافات/نكهات وخيار واحد على الأقل داخلها",
          "error"
        );
      }
      const isSingle = g.selection_type === "single";
      const minSelect = g.required ? 1 : 0;
      const maxSelect = isSingle
        ? 1
        : Math.max(
            minSelect || 1,
            Math.min(opts.length, Number(g.max_selection) || opts.length)
          );

      cleanedGroups.push({
        id: g.id || makeId("grp"),
        name: gName,
        group_kind: g.group_kind || "custom",
        required: Boolean(g.required),
        selection_type: isSingle ? "single" : "multiple",
        min_selection: minSelect,
        max_selection: maxSelect,
        sort_order: gIdx + 1,
        options: opts,
      });
    }

    // Effective base price: if variants exist, sync to lowest available variant price
    const availVars = cleanedVariants.filter((v) => v.is_available);
    const effectiveBasePrice =
      cleanedVariants.length > 0
        ? Math.min(
            ...(availVars.length > 0 ? availVars : cleanedVariants).map(
              (v) => v.price
            )
          )
        : Math.max(0, Number(itemPrice) || 0);

    // Compute featured_sort_order
    let featuredSortOrder: number | null = editingItem?.featured_sort_order ?? null;
    if (itemFeatured && featuredSortOrder == null) {
      featuredSortOrder =
        featuredItems.reduce(
          (m, f) => Math.max(m, f.featured_sort_order ?? 0),
          0
        ) + 1;
    } else if (!itemFeatured) {
      featuredSortOrder = null;
    }

    const payload = {
      tenant_id: tenant.id,
      category_id: itemCatId,
      name: itemName.trim(),
      price: effectiveBasePrice,
      original_price: itemOrigPrice ? Number(itemOrigPrice) : null,
      ingredients: itemIngredients.trim() || null,
      description: itemDesc.trim() || null,
      image_url: itemImageUrl.trim() || null,
      badges: itemBadges,
      is_featured: itemFeatured,
      featured_sort_order: featuredSortOrder,
      is_available: itemAvailable,
      variants: cleanedVariants,
      modifier_groups: cleanedGroups,
    };

    if (editingItem) {
      const { data, error } = await supabase
        .from("menu_items")
        .update(payload)
        .eq("id", editingItem.id)
        .select()
        .single();
      if (error) return toast(error.message, "error");
      setItems((p) => p.map((i) => (i.id === editingItem.id ? data : i)));
      toast("تم تحديث الصنف وخياراته بنجاح", "success");
    } else {
      const nextCatSort =
        items
          .filter((i) => i.category_id === itemCatId)
          .reduce((m, i) => Math.max(m, i.sort_order ?? 0), 0) + 1;
      const { data, error } = await supabase
        .from("menu_items")
        .insert({ ...payload, sort_order: nextCatSort })
        .select()
        .single();
      if (error) return toast(error.message, "error");
      setItems((p) => [...p, data]);
      toast("تمت إضافة الصنف بنجاح", "success");
    }
    setItemFormOpen(false);
  };

  const toggleItemAvail = async (item: MenuItem) => {
    const { data, error } = await supabase
      .from("menu_items")
      .update({ is_available: !item.is_available })
      .eq("id", item.id)
      .select()
      .single();
    if (error) return toast(error.message, "error");
    setItems((p) => p.map((i) => (i.id === item.id ? data : i)));
    toast(
      data.is_available ? "تم تفعيل الصنف" : "تم تمييز الصنف كغير متوفر",
      "info"
    );
  };

  const deleteItem = async (id: string) => {
    const { error } = await supabase.from("menu_items").delete().eq("id", id);
    if (error) return toast(error.message, "error");
    setItems((p) => p.filter((i) => i.id !== id));
    toast("تم حذف الصنف", "info");
  };

  // --- OFFERS ---
  const addOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error } = await supabase
      .from("offers")
      .insert({
        tenant_id: tenant.id,
        title: offerTitle.trim(),
        description: offerDesc.trim() || null,
        badge_text: offerBadge.trim() || "عرض خاص",
        discount_text: offerDiscount.trim() || null,
        starts_at: offerStarts ? new Date(offerStarts).toISOString() : null,
        ends_at: offerEnds ? new Date(offerEnds).toISOString() : null,
        is_active: true,
      })
      .select()
      .single();
    if (error) return toast(error.message, "error");
    setOffers((p) => [data, ...p]);
    setOfferTitle("");
    setOfferDesc("");
    setOfferDiscount("");
    setOfferStarts("");
    setOfferEnds("");
    toast("تمت إضافة العرض المجدول", "success");
  };

  const deleteOffer = async (id: string) => {
    const { error } = await supabase.from("offers").delete().eq("id", id);
    if (error) return toast(error.message, "error");
    setOffers((p) => p.filter((o) => o.id !== id));
    toast("تم حذف العرض", "info");
  };

  // --- WALLETS ---
  const addWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error } = await supabase
      .from("wallets")
      .insert({
        tenant_id: tenant.id,
        name: walletName.trim(),
        account_number: walletNumber.trim(),
        account_name: walletAccountName.trim() || null,
        logo_url: walletLogo.trim() || null,
        sort_order: wallets.length + 1,
        is_active: true,
      })
      .select()
      .single();
    if (error) return toast(error.message, "error");
    setWallets((p) => [...p, data]);
    setWalletName("");
    setWalletNumber("");
    setWalletAccountName("");
    setWalletLogo("");
    toast("تمت إضافة المحفظة الإلكترونية", "success");
  };

  const deleteWallet = async (id: string) => {
    const { error } = await supabase.from("wallets").delete().eq("id", id);
    if (error) return toast(error.message, "error");
    setWallets((p) => p.filter((w) => w.id !== id));
    toast("تم حذف المحفظة", "info");
  };

  // --- IN-APP NOTIFICATIONS ---
  const addNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifBody.trim()) return;
    setSavingNotif(true);
    try {
      const days = Math.min(30, Math.max(1, Number(notifDays) || 7));
      const scheduledFor = notifSchedule
        ? new Date(notifSchedule).toISOString()
        : null;
      const res = await fetch("/api/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: tenant.id,
          title: notifTitle.trim(),
          body: notifBody.trim(),
          daysValid: days,
          scheduledFor,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.notification) {
        return toast(payload.error || "تعذر إرسال الإشعار", "error");
      }

      setNotifications((p) => [payload.notification, ...p]);
      setNotifTitle("");
      setNotifBody("");
      setNotifDays("7");
      setNotifSchedule("");
      const extra =
        payload.pushMode === "scheduled"
          ? " (تمت الجدولة للإرسال في الموعد المحدد)"
          : payload.pushMode === "web_push_sent"
          ? ` (تم دفع التنبيه لـ ${payload.pushSent} جهاز مشترك)`
          : payload.pushMode === "web_push_partial"
          ? ` (وصل لـ ${payload.pushSent} جهاز وتعذر ${payload.pushFailed})`
          : payload.pushMode === "web_push_failed"
          ? " (حُفظ داخل المنيو وتعذر الدفع الخارجي حالياً)"
          : "";
      toast(`تم حفظ الإشعار${extra}!`, "success");
    } finally {
      setSavingNotif(false);
    }
  };

  const deleteNotification = async (id: string) => {
    const { error } = await supabase
      .from("notifications")
      .delete()
      .eq("id", id);
    if (error) return toast(error.message, "error");
    setNotifications((p) => p.filter((n) => n.id !== id));
    toast("تم حذف الإشعار", "info");
  };

  // --- CONTACT, DELIVERY & TIMEZONE SETTINGS ---
  const saveClientSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      if (isSuperAdmin) {
        const { data, error } = await supabase
          .from("tenants")
          .update({
            story: story || null,
            description: description || null,
            address: address || null,
            phone: phone || null,
            whatsapp: whatsapp || null,
            instagram: instagram || null,
            facebook: facebook || null,
            tiktok: tiktok || null,
            has_delivery: hasDelivery,
            delivery_note: deliveryNote || null,
            timezone: timezone || "Asia/Aden",
          })
          .eq("id", tenant.id)
          .select()
          .single();
        if (error) return toast(error.message, "error");
        onTenantUpdated?.(data);
      } else {
        const { error } = await supabase.rpc("update_client_tenant_settings", {
          p_story: story || null,
          p_description: description || null,
          p_address: address || null,
          p_phone: phone || null,
          p_whatsapp: whatsapp || null,
          p_instagram: instagram || null,
          p_facebook: facebook || null,
          p_tiktok: tiktok || null,
          p_has_delivery: hasDelivery,
          p_delivery_note: deliveryNote || null,
        });
        if (error) return toast(error.message, "error");

        if (timezone && timezone !== tenant.timezone) {
          const tzRes = await fetch("/api/tenant/timezone", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tenantId: tenant.id, timezone }),
          });
          const tzJson = await tzRes.json().catch(() => null);
          if (tzRes.ok && tzJson?.tenant) {
            onTenantUpdated?.(tzJson.tenant);
          }
        }
      }
      toast("تم حفظ بيانات التواصل والتوصيل والمنطقة الزمنية بنجاح!", "success");
    } finally {
      setSavingSettings(false);
    }
  };

  const saveAppearance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAppearance(true);
    try {
      const cleanHex = (v: string) =>
        /^#[0-9A-Fa-f]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : null;

      if (isSuperAdmin) {
        const { data, error } = await supabase
          .from("tenants")
          .update({
            primary_color: primaryColor.toUpperCase(),
            accent_color: accentColor.toUpperCase(),
            background_color: cleanHex(backgroundColor),
            card_color: cleanHex(cardColor),
            text_color: cleanHex(textColor),
            button_text_color: cleanHex(buttonTextColor),
          })
          .eq("id", tenant.id)
          .select()
          .single();
        if (error) return toast(error.message, "error");
        onTenantUpdated?.(data);
      } else {
        const { error } = await supabase.rpc(
          "update_client_tenant_appearance",
          {
            p_primary_color: primaryColor.toUpperCase(),
            p_accent_color: accentColor.toUpperCase(),
            p_background_color: cleanHex(backgroundColor),
            p_card_color: cleanHex(cardColor),
            p_text_color: cleanHex(textColor),
            p_button_text_color: cleanHex(buttonTextColor),
          }
        );
        if (error) return toast(error.message, "error");
      }
      toast("تم حفظ ألوان مظهر المنيو بنجاح!", "success");
    } finally {
      setSavingAppearance(false);
    }
  };

  // Live preview computed values for Item Form
  const previewDraftItem = useMemo<MenuItem>(
    () => ({
      id: "preview",
      tenant_id: tenant.id,
      category_id: itemCatId,
      name: itemName.trim() || "اسم الصنف التجريبي",
      description: itemDesc || null,
      ingredients: itemIngredients || null,
      price: Math.max(0, Number(itemPrice) || 0),
      original_price: itemOrigPrice ? Number(itemOrigPrice) : null,
      image_url: itemImageUrl || null,
      badges: itemBadges,
      is_featured: itemFeatured,
      featured_sort_order: null,
      is_available: itemAvailable,
      sort_order: 1,
      views_count: 0,
      variants: itemVariants.filter((v) => v.name.trim().length > 0),
      modifier_groups: itemModGroups.filter(
        (g) => g.name.trim().length > 0 && g.options.some((o) => o.name.trim())
      ),
      created_at: new Date().toISOString(),
    }),
    [
      tenant.id,
      itemCatId,
      itemName,
      itemDesc,
      itemIngredients,
      itemPrice,
      itemOrigPrice,
      itemImageUrl,
      itemBadges,
      itemFeatured,
      itemAvailable,
      itemVariants,
      itemModGroups,
    ]
  );

  const previewHasVars = hasActiveVariants(previewDraftItem);
  const previewReqMods = hasRequiredModifiers(previewDraftItem);
  const previewStartPrice = getItemStartingPrice(previewDraftItem);

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              key: "items",
              label: `الأصناف (${items.length})`,
              icon: Utensils,
            },
            {
              key: "categories",
              label: `الأقسام (${categories.length})`,
              icon: Layers,
            },
            { key: "offers", label: `العروض (${offers.length})`, icon: Tag },
            {
              key: "notifications",
              label: `الإشعارات (${notifications.length})`,
              icon: Bell,
            },
            {
              key: "wallets",
              label: `المحافظ (${wallets.length})`,
              icon: WalletIcon,
            },
            { key: "settings", label: "التواصل والتوصيل", icon: Settings },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSubTab(t.key)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold border transition",
              subTab === t.key
                ? "bg-orange-gradient text-white border-transparent shadow-orange-glow"
                : "glass-panel hover:border-brand-orange/50"
            )}
          >
            <t.icon className="w-4 h-4" />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ================= ITEMS TAB ================= */}
      {subTab === "items" && (
        <div className="space-y-5">
          {/* Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-extrabold text-lg">
                إدارة الأصناف والأحجام والنكهات
              </h3>
              <p className="text-xs text-slate-400">
                يمكنك إضافة أصناف بسعر ثابت أو متعددة الأحجام والنكهات وترتيبها
                مباشرة.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {featuredItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFeaturedOrderOpen((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-extrabold border transition",
                    featuredOrderOpen
                      ? "bg-amber-500/20 border-amber-500/40 text-amber-400"
                      : "glass-panel hover:border-amber-500/40 text-amber-500"
                  )}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>ترتيب المميزة ({featuredItems.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={openCreateItem}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة صنف جديد</span>
              </button>
            </div>
          </div>

          {/* Independent Featured Items Order Panel */}
          {featuredOrderOpen && featuredItems.length > 0 && (
            <div className="rounded-3xl p-4 sm:p-5 glass-panel border-amber-500/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-extrabold text-sm flex items-center gap-1.5 text-amber-500">
                    <Sparkles className="w-4 h-4" />
                    <span>ترتيب شريط «الأصناف المميزة» في أعلى المنيو</span>
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    ترتيب هذا الشريط مستقل تماماً ولا يغير ترتيب الصنف داخل قسمه
                    الأصلي.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFeaturedOrderOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {featuredItems.map((fi, idx) => (
                  <div
                    key={fi.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100/70 dark:bg-white/5 border border-navy-700/10 dark:border-white/10"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-500 font-extrabold text-xs flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-xs sm:text-sm truncate">
                        {fi.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0 || reordering}
                        onClick={() => moveFeaturedItem(fi.id, "up")}
                        className="p-1.5 rounded-lg bg-slate-200/70 dark:bg-white/10 disabled:opacity-30 hover:text-brand-orange"
                        title="تقديم"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          idx === featuredItems.length - 1 || reordering
                        }
                        onClick={() => moveFeaturedItem(fi.id, "down")}
                        className="p-1.5 rounded-lg bg-slate-200/70 dark:bg-white/10 disabled:opacity-30 hover:text-brand-orange"
                        title="تأخير"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Category Filter Pills for Easy Per-Category Reordering */}
          {categories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setFilterCatId("all")}
                className={cn(
                  "shrink-0 px-3.5 py-1.5 rounded-full text-xs font-extrabold border transition",
                  filterCatId === "all"
                    ? "bg-brand-orange text-white border-transparent"
                    : "glass-panel text-slate-500 dark:text-slate-300"
                )}
              >
                جميع الأقسام ({items.length})
              </button>
              {categories.map((c) => {
                const count = items.filter((i) => i.category_id === c.id).length;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setFilterCatId(c.id)}
                    className={cn(
                      "shrink-0 px-3.5 py-1.5 rounded-full text-xs font-extrabold border transition",
                      filterCatId === c.id
                        ? "bg-brand-orange text-white border-transparent"
                        : "glass-panel text-slate-500 dark:text-slate-300"
                    )}
                  >
                    {c.name} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {/* ================= ITEM CREATE / EDIT FORM ================= */}
          {itemFormOpen && (
            <form
              onSubmit={saveItem}
              className="rounded-3xl p-4 sm:p-6 glass-panel space-y-5 border-brand-orange/40"
            >
              <div className="flex items-center justify-between border-b border-navy-700/10 dark:border-white/10 pb-3">
                <h4 className="font-extrabold text-base sm:text-lg">
                  {editingItem
                    ? `تعديل الصنف: ${editingItem.name}`
                    : "إضافة صنف جديد للمنيو"}
                </h4>
                <button
                  type="button"
                  onClick={() => setItemFormOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* SECTION 1: BASIC ITEM DATA */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold">اسم الصنف *</label>
                    <input
                      required
                      value={itemName}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder="مثال: عصير مانجو طازج"
                      className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold">القسم *</label>
                    <select
                      required
                      value={itemCatId}
                      onChange={(e) => setItemCatId(e.target.value)}
                      className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-bold">
                        {itemVariants.length > 0
                          ? "السعر المبدئي"
                          : "السعر الثابت *"}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required={itemVariants.length === 0}
                        value={
                          itemVariants.length > 0
                            ? String(previewStartPrice)
                            : itemPrice
                        }
                        readOnly={itemVariants.length > 0}
                        onChange={(e) => setItemPrice(e.target.value)}
                        className={cn(
                          "w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15",
                          itemVariants.length > 0 && "opacity-75 cursor-not-allowed"
                        )}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold">السعر السابق</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={itemOrigPrice}
                        onChange={(e) => setItemOrigPrice(e.target.value)}
                        placeholder="اختياري"
                        className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold">
                      المكونات / الوصف المختصر
                    </label>
                    <input
                      value={itemIngredients}
                      onChange={(e) => setItemIngredients(e.target.value)}
                      placeholder="خبز طازج، جبن شيدر، صوص خاص..."
                      className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold">
                      صورة الصنف (ضغط تلقائي WebP)
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30 cursor-pointer">
                        <Upload className="w-4 h-4" />
                        <span>{uploading ? "جاري الرفع..." : "رفع صورة"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const url = await uploadMedia(f, "item");
                            if (url) setItemImageUrl(url);
                          }}
                        />
                      </label>
                      {itemImageUrl && (
                        <span className="text-xs text-emerald-500 font-bold">
                          ✓ جاهزة
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {ALL_BADGES.map((b) => {
                    const active = itemBadges.includes(b.key);
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() =>
                          setItemBadges((p) =>
                            active
                              ? p.filter((x) => x !== b.key)
                              : [...p, b.key]
                          )
                        }
                        className={cn(
                          "px-3 py-1.5 rounded-full text-xs font-bold border transition",
                          active
                            ? "bg-brand-orange/20 border-brand-orange text-brand-orange"
                            : "border-navy-700/15 dark:border-white/15"
                        )}
                      >
                        {b.label}
                      </button>
                    );
                  })}

                  <label className="inline-flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-full border border-navy-700/15 dark:border-white/15 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemFeatured}
                      onChange={(e) => setItemFeatured(e.target.checked)}
                    />
                    <span>صنف مميز (أعلى المنيو)</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-full border border-navy-700/15 dark:border-white/15 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemAvailable}
                      onChange={(e) => setItemAvailable(e.target.checked)}
                    />
                    <span>متوفر للطلب</span>
                  </label>
                </div>
              </div>

              {/* SECTION 2: SIZES / VARIANTS ACCORDION */}
              <div className="rounded-2xl border border-navy-700/15 dark:border-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setVariantsSectionOpen((v) => !v)}
                  className="w-full px-4 py-3 bg-slate-100/70 dark:bg-white/[0.04] flex items-center justify-between gap-2 text-right"
                >
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-brand-orange" />
                    <span className="text-xs sm:text-sm font-extrabold">
                      الأحجام والأسعار المتعددة (اختياري)
                    </span>
                    {itemVariants.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-brand-orange/20 text-brand-orange">
                        {itemVariants.length} أحجام
                      </span>
                    )}
                  </div>
                  {variantsSectionOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {variantsSectionOpen && (
                  <div className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-400">
                        اترك هذا القسم فارغاً إذا كان للصنف سعر واحد ثابت، أو أضف
                        الأحجام مثل (صغير / وسط / كبير).
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {itemVariants.length === 0 && (
                          <button
                            type="button"
                            onClick={addThreeSizePreset}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30"
                          >
                            + قالب (صغير / وسط / كبير)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={addSingleVariant}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold glass-panel hover:border-brand-orange/40"
                        >
                          + إضافة حجم
                        </button>
                      </div>
                    </div>

                    {itemVariants.length > 0 && (
                      <div className="space-y-2">
                        {itemVariants.map((v, vIdx) => (
                          <div
                            key={v.id}
                            className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-100/60 dark:bg-navy-900/70 border border-navy-700/10 dark:border-white/10"
                          >
                            <input
                              placeholder="اسم الحجم (مثال: وسط)"
                              value={v.name}
                              onChange={(e) =>
                                setItemVariants((prev) =>
                                  prev.map((x, i) =>
                                    i === vIdx
                                      ? { ...x, name: e.target.value }
                                      : x
                                  )
                                )
                              }
                              className="col-span-5 sm:col-span-5 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                            />
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="السعر"
                              value={v.price}
                              onChange={(e) =>
                                setItemVariants((prev) =>
                                  prev.map((x, i) =>
                                    i === vIdx
                                      ? {
                                          ...x,
                                          price: Math.max(
                                            0,
                                            Number(e.target.value) || 0
                                          ),
                                        }
                                      : x
                                  )
                                )
                              }
                              className="col-span-3 sm:col-span-3 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                            />
                            <label className="col-span-2 flex items-center gap-1 text-[11px] font-bold cursor-pointer justify-center">
                              <input
                                type="checkbox"
                                checked={v.is_available}
                                onChange={(e) =>
                                  setItemVariants((prev) =>
                                    prev.map((x, i) =>
                                      i === vIdx
                                        ? {
                                            ...x,
                                            is_available: e.target.checked,
                                          }
                                        : x
                                    )
                                  )
                                }
                              />
                              <span className="hidden sm:inline">متوفر</span>
                            </label>
                            <div className="col-span-2 flex items-center justify-end gap-1">
                              <button
                                type="button"
                                disabled={vIdx === 0}
                                onClick={() =>
                                  setItemVariants((prev) => {
                                    const copy = [...prev];
                                    [copy[vIdx - 1], copy[vIdx]] = [
                                      copy[vIdx],
                                      copy[vIdx - 1],
                                    ];
                                    return copy;
                                  })
                                }
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setItemVariants((prev) =>
                                    prev.filter((_, i) => i !== vIdx)
                                  )
                                }
                                className="p-1 rounded text-rose-500 hover:bg-rose-500/15"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* SECTION 3: MODIFIER GROUPS (FLAVORS & EXTRAS) ACCORDION */}
              <div className="rounded-2xl border border-navy-700/15 dark:border-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setModifiersSectionOpen((v) => !v)}
                  className="w-full px-4 py-3 bg-slate-100/70 dark:bg-white/[0.04] flex items-center justify-between gap-2 text-right"
                >
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-brand-orange" />
                    <span className="text-xs sm:text-sm font-extrabold">
                      النكهات والإضافات الاختيارية / الإجبارية
                    </span>
                    {itemModGroups.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-500">
                        {itemModGroups.length} مجموعات
                      </span>
                    )}
                  </div>
                  {modifiersSectionOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {modifiersSectionOpen && (
                  <div className="p-4 space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={addFlavorPresetGroup}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30"
                      >
                        + مجموعة نكهات (إجباري • خيار واحد)
                      </button>
                      <button
                        type="button"
                        onClick={addExtrasPresetGroup}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                      >
                        + مجموعة إضافات (اختياري • متعدد)
                      </button>

                      {existingGroupPresets.length > 0 && (
                        <div className="inline-flex items-center gap-1.5">
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              const idx = Number(e.target.value);
                              if (
                                !Number.isNaN(idx) &&
                                existingGroupPresets[idx]
                              ) {
                                cloneModifierGroup(
                                  existingGroupPresets[idx].group
                                );
                                e.target.value = "";
                              }
                            }}
                            className="rounded-xl px-2.5 py-1.5 text-xs font-bold bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                          >
                            <option value="">نسخ مجموعة من صنف آخر...</option>
                            {existingGroupPresets.map((p, idx) => (
                              <option key={p.label} value={idx}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    {itemModGroups.map((group, gIdx) => (
                      <div
                        key={group.id}
                        className="rounded-2xl p-3.5 bg-slate-100/60 dark:bg-navy-900/70 border border-navy-700/15 dark:border-white/10 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            placeholder="اسم المجموعة (مثال: اختر النكهة)"
                            value={group.name}
                            onChange={(e) =>
                              setItemModGroups((prev) =>
                                prev.map((g, i) =>
                                  i === gIdx
                                    ? { ...g, name: e.target.value }
                                    : g
                                )
                              )
                            }
                            className="flex-1 min-w-[180px] rounded-xl px-3 py-2 text-xs font-extrabold bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                          />

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={group.required ? "req" : "opt"}
                              onChange={(e) => {
                                const req = e.target.value === "req";
                                setItemModGroups((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? {
                                          ...g,
                                          required: req,
                                          min_selection: req ? 1 : 0,
                                        }
                                      : g
                                  )
                                );
                              }}
                              className="rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                            >
                              <option value="req">إجباري</option>
                              <option value="opt">اختياري</option>
                            </select>

                            <select
                              value={group.selection_type}
                              onChange={(e) => {
                                const st =
                                  e.target.value === "single"
                                    ? "single"
                                    : "multiple";
                                setItemModGroups((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? {
                                          ...g,
                                          selection_type: st,
                                          max_selection:
                                            st === "single"
                                              ? 1
                                              : Math.max(2, g.options.length),
                                        }
                                      : g
                                  )
                                );
                              }}
                              className="rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                            >
                              <option value="single">خيار واحد فقط</option>
                              <option value="multiple">متعدد الخيارات</option>
                            </select>

                            <button
                              type="button"
                              onClick={() =>
                                setItemModGroups((prev) =>
                                  prev.filter((_, i) => i !== gIdx)
                                )
                              }
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15"
                              title="حذف المجموعة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Options inside group */}
                        <div className="space-y-2">
                          {group.options.map((opt, oIdx) => (
                            <div
                              key={opt.id}
                              className="grid grid-cols-12 gap-2 items-center"
                            >
                              <input
                                placeholder="اسم الخيار (مثال: فراولة)"
                                value={opt.name}
                                onChange={(e) =>
                                  setItemModGroups((prev) =>
                                    prev.map((g, gi) =>
                                      gi !== gIdx
                                        ? g
                                        : {
                                            ...g,
                                            options: g.options.map((o, oi) =>
                                              oi === oIdx
                                                ? { ...o, name: e.target.value }
                                                : o
                                            ),
                                          }
                                    )
                                  )
                                }
                                className="col-span-6 rounded-lg px-2.5 py-1.5 text-xs bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                              />
                              <input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="+ السعر الإضافي (0 للمجاني)"
                                value={opt.price_delta}
                                onChange={(e) =>
                                  setItemModGroups((prev) =>
                                    prev.map((g, gi) =>
                                      gi !== gIdx
                                        ? g
                                        : {
                                            ...g,
                                            options: g.options.map((o, oi) =>
                                              oi === oIdx
                                                ? {
                                                    ...o,
                                                    price_delta: Math.max(
                                                      0,
                                                      Number(e.target.value) ||
                                                        0
                                                    ),
                                                  }
                                                : o
                                            ),
                                          }
                                    )
                                  )
                                }
                                className="col-span-3 rounded-lg px-2.5 py-1.5 text-xs bg-white dark:bg-navy-950 border border-navy-700/15 dark:border-white/15"
                              />
                              <label className="col-span-2 flex items-center justify-center gap-1 text-[11px] font-bold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={opt.is_available}
                                  onChange={(e) =>
                                    setItemModGroups((prev) =>
                                      prev.map((g, gi) =>
                                        gi !== gIdx
                                          ? g
                                          : {
                                              ...g,
                                              options: g.options.map((o, oi) =>
                                                oi === oIdx
                                                  ? {
                                                      ...o,
                                                      is_available:
                                                        e.target.checked,
                                                    }
                                                  : o
                                              ),
                                            }
                                      )
                                    )
                                  }
                                />
                                <span className="hidden sm:inline">متوفر</span>
                              </label>
                              <div className="col-span-1 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setItemModGroups((prev) =>
                                      prev.map((g, gi) =>
                                        gi !== gIdx
                                          ? g
                                          : {
                                              ...g,
                                              options: g.options.filter(
                                                (_, oi) => oi !== oIdx
                                              ),
                                            }
                                      )
                                    )
                                  }
                                  className="p-1 rounded text-rose-500 hover:bg-rose-500/15"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}

                          <button
                            type="button"
                            onClick={() =>
                              setItemModGroups((prev) =>
                                prev.map((g, gi) =>
                                  gi !== gIdx
                                    ? g
                                    : {
                                        ...g,
                                        options: [
                                          ...g.options,
                                          {
                                            id: makeId("opt"),
                                            name: "",
                                            price_delta: 0,
                                            is_available: true,
                                            sort_order: g.options.length + 1,
                                          },
                                        ],
                                      }
                                )
                              )
                            }
                            className="text-xs font-bold text-brand-orange hover:underline"
                          >
                            + إضافة خيار داخل «{group.name || "المجموعة"}»
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SECTION 4: LIVE CUSTOMER CARD PREVIEW */}
              <div className="rounded-2xl p-3.5 bg-slate-100/70 dark:bg-white/[0.03] border border-dashed border-brand-orange/30 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Eye className="w-4 h-4 text-brand-orange shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-400 font-bold">
                      معاينة ظهور الصنف للعميل:
                    </p>
                    <p className="text-xs sm:text-sm font-extrabold truncate">
                      {previewDraftItem.name} •{" "}
                      <span className="text-brand-orange">
                        {previewHasVars ? "يبدأ من " : ""}
                        {formatPrice(previewStartPrice, tenant.currency)}
                      </span>
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-orange-gradient text-white">
                  {previewHasVars
                    ? "اختر الحجم"
                    : previewReqMods
                    ? "اختر الخيارات"
                    : "+ أضف للسلة"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={uploading}
                  className="inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingItem ? "حفظ التعديلات" : "إضافة الصنف"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setItemFormOpen(false)}
                  className="rounded-xl px-4 py-2.5 text-xs font-bold border border-navy-700/15 dark:border-white/15"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          {/* ITEMS LIST WITH PER-CATEGORY REORDER CONTROLS */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {visibleItems.map((item) => {
              const cat = categories.find((c) => c.id === item.category_id);
              const siblings = items
                .filter((i) => i.category_id === item.category_id)
                .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
              const sibIdx = siblings.findIndex((s) => s.id === item.id);
              const itemVarsCount = normalizeVariants(item.variants).length;
              const itemGroupsCount = normalizeModifierGroups(
                item.modifier_groups
              ).length;

              return (
                <div
                  key={item.id}
                  className="rounded-2xl p-3.5 sm:p-4 glass-panel flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {item.image_url ? (
                      <Image
                        src={item.image_url}
                        alt={item.name}
                        width={54}
                        height={54}
                        className="w-14 h-14 rounded-xl object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-navy-700/20 flex items-center justify-center shrink-0">
                        <Utensils className="w-5 h-5 text-brand-orange" />
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <p className="font-bold text-sm truncate">{item.name}</p>
                        {item.is_featured && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-bold shrink-0">
                            مميز
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        {cat?.name || "-"} •{" "}
                        <strong className="text-brand-orange">
                          {itemVarsCount > 0 ? "من " : ""}
                          {formatPrice(
                            getItemStartingPrice(item),
                            tenant.currency
                          )}
                        </strong>
                      </p>
                      {(itemVarsCount > 0 || itemGroupsCount > 0) && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {itemVarsCount > 0 && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-orange/12 text-brand-orange font-bold">
                              {itemVarsCount} أحجام
                            </span>
                          )}
                          {itemGroupsCount > 0 && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-500 font-bold">
                              {itemGroupsCount} مجموعات خيارات
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <div className="flex flex-col gap-0.5 me-1">
                      <button
                        type="button"
                        disabled={sibIdx <= 0 || reordering}
                        onClick={() => moveCategoryItem(item, "up")}
                        className="p-1 rounded bg-slate-200/60 dark:bg-white/5 disabled:opacity-25 hover:text-brand-orange"
                        title="تحريك لأعلى داخل القسم"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          sibIdx === -1 ||
                          sibIdx >= siblings.length - 1 ||
                          reordering
                        }
                        onClick={() => moveCategoryItem(item, "down")}
                        className="p-1 rounded bg-slate-200/60 dark:bg-white/5 disabled:opacity-25 hover:text-brand-orange"
                        title="تحريك لأسفل داخل القسم"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleItemAvail(item)}
                      className={cn(
                        "px-2 py-1 rounded-lg text-[11px] font-bold",
                        item.is_available
                          ? "bg-emerald-500/15 text-emerald-500"
                          : "bg-rose-500/15 text-rose-400"
                      )}
                    >
                      {item.is_available ? "متوفر" : "مخفي"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditItem(item)}
                      className="p-2 rounded-lg hover:bg-white/10 text-slate-500 dark:text-slate-300"
                      title="تعديل"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem(item.id)}
                      className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-500"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= CATEGORIES TAB (WITH REORDERING) ================= */}
      {subTab === "categories" && (
        <div className="space-y-6">
          <form
            onSubmit={saveCategory}
            className="rounded-3xl p-5 glass-panel grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-4 space-y-1">
              <label className="text-xs font-bold">اسم القسم *</label>
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="مثال: المشروبات الباردة"
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>
            <div className="sm:col-span-5 space-y-1">
              <label className="text-xs font-bold">وصف قصير (اختياري)</label>
              <input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <button
                type="submit"
                className="flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
              >
                {editingCatId ? "حفظ" : "إضافة قسم"}
              </button>
              {editingCatId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatName("");
                    setCatDesc("");
                  }}
                  className="px-3 rounded-xl border border-white/15 text-xs"
                >
                  إلغاء
                </button>
              )}
            </div>
          </form>

          <div className="space-y-2.5">
            {categories.map((c, idx) => {
              const catItemsCount = items.filter(
                (i) => i.category_id === c.id
              ).length;
              return (
                <div
                  key={c.id}
                  className="rounded-2xl p-4 glass-panel flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-brand-orange/15 text-brand-orange font-extrabold text-xs flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm sm:text-base truncate">
                        {c.name}{" "}
                        <span className="text-xs font-normal text-slate-400">
                          ({catItemsCount} صنف)
                        </span>
                      </h4>
                      {c.description && (
                        <p className="text-xs text-slate-400 truncate">
                          {c.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || reordering}
                      onClick={() => moveCategory(c.id, "top")}
                      className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-25 text-slate-400 hover:text-brand-orange"
                      title="نقل للمقدمة"
                    >
                      <ChevronsUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0 || reordering}
                      onClick={() => moveCategory(c.id, "up")}
                      className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-25"
                      title="تحريك لأعلى"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === categories.length - 1 || reordering}
                      onClick={() => moveCategory(c.id, "down")}
                      className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-25"
                      title="تحريك لأسفل"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(c.id);
                        setCatName(c.name);
                        setCatDesc(c.description || "");
                      }}
                      className="p-2 rounded-lg hover:bg-white/10"
                      title="تعديل"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCategory(c.id)}
                      className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-500"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= SCHEDULED OFFERS TAB ================= */}
      {subTab === "offers" && (
        <div className="space-y-6">
          <form
            onSubmit={addOffer}
            className="rounded-3xl p-6 glass-panel space-y-4"
          >
            <h3 className="font-extrabold text-base">
              جدولة عرض جديد (يختفي تلقائياً عند انتهاء التاريخ)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={offerTitle}
                onChange={(e) => setOfferTitle(e.target.value)}
                placeholder="عنوان العرض *"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
              <input
                value={offerDiscount}
                onChange={(e) => setOfferDiscount(e.target.value)}
                placeholder="الخصم (مثال: خصم 20%)"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
              <input
                value={offerBadge}
                onChange={(e) => setOfferBadge(e.target.value)}
                placeholder="نص الشارة (عرض اليوم)"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={offerDesc}
                onChange={(e) => setOfferDesc(e.target.value)}
                placeholder="وصف العرض"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">
                  يبدأ في (اختياري)
                </label>
                <input
                  type="datetime-local"
                  value={offerStarts}
                  onChange={(e) => setOfferStarts(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">
                  ينتهي في (اختياري)
                </label>
                <input
                  type="datetime-local"
                  value={offerEnds}
                  onChange={(e) => setOfferEnds(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-xl px-5 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
            >
              إضافة العرض
            </button>
          </form>

          <div className="space-y-3">
            {offers.map((o) => (
              <div
                key={o.id}
                className="rounded-2xl p-4 glass-panel flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-sm">
                    {o.title}{" "}
                    {o.discount_text && (
                      <span className="text-brand-orange">
                        ({o.discount_text})
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-400">
                    {o.description || "بدون وصف"}
                    {o.ends_at
                      ? ` • ينتهي: ${new Date(o.ends_at).toLocaleDateString("ar-YE")}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteOffer(o.id)}
                  className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= NOTIFICATIONS TAB ================= */}
      {subTab === "notifications" && (
        <div className="space-y-6">
          <form
            onSubmit={addNotification}
            className="rounded-3xl p-6 glass-panel space-y-4"
          >
            <div className="space-y-1">
              <h3 className="font-extrabold text-base flex items-center gap-2">
                <Bell className="w-4 h-4 text-brand-orange" />
                <span>إرسال إشعار فوري لزوار المنيو</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يظهر الإشعار لحظياً داخل أيقونة الجرس في المنيو العام ويصل كإشعار
                متصفح للمشتركين. يُحذف الإشعار تلقائياً بعد انتهاء مدته.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="عنوان الإشعار *"
                className="sm:col-span-3 rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
              <div className="space-y-1">
                <select
                  value={notifDays}
                  onChange={(e) => setNotifDays(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                >
                  <option value="1">ينتهي خلال يوم واحد</option>
                  <option value="3">ينتهي خلال 3 أيام</option>
                  <option value="7">ينتهي خلال 7 أيام (افتراضي)</option>
                  <option value="14">ينتهي خلال 14 يوماً</option>
                  <option value="30">ينتهي خلال 30 يوماً</option>
                </select>
              </div>
            </div>

            <textarea
              required
              rows={2}
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              placeholder="نص الإشعار أو التنبيه للعملاء *"
              className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
            />

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-slate-400">
                  جدولة لاحقة (اختياري):
                </span>
                <input
                  type="datetime-local"
                  value={notifSchedule}
                  onChange={(e) => setNotifSchedule(e.target.value)}
                  className="rounded-xl px-3 py-2 text-xs bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>

              <button
                type="submit"
                disabled={savingNotif}
                className="rounded-xl px-5 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow disabled:opacity-60"
              >
                {savingNotif
                  ? "جاري الإرسال..."
                  : notifSchedule
                  ? "جدولة الإشعار"
                  : "نشر الإشعار الآن"}
              </button>
            </div>
          </form>

          {notifications.length === 0 ? (
            <EmptyStateCard
              icon={Bell}
              title="لا توجد إشعارات منشورة"
              description="أرسل أول إشعار ترحيبي أو تنبيه بعرض خاص ليصل فوراً لزوار المنيو."
            />
          ) : (
            <div className="space-y-3">
              {notifications.map((n) => {
                const expired = new Date(n.expires_at).getTime() <= Date.now();
                return (
                  <div
                    key={n.id}
                    className="rounded-2xl p-4 glass-panel flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-sm">{n.title}</p>
                        <span
                          className={cn(
                            "text-[10px] px-2 py-0.5 rounded-full font-bold",
                            expired
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-emerald-500/15 text-emerald-500"
                          )}
                        >
                          {expired ? "منتهي" : "نشط"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-300">
                        {n.body}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        ينتهي في: {formatArabicDate(n.expires_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteNotification(n.id)}
                      className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-500 shrink-0"
                      title="حذف الإشعار"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= WALLETS TAB ================= */}
      {subTab === "wallets" && (
        <div className="space-y-6">
          <form
            onSubmit={addWallet}
            className="rounded-3xl p-6 glass-panel space-y-4"
          >
            <h3 className="font-extrabold text-base">
              إضافة محفظة إلكترونية (جيب، جوالي، ون كاش، فلوسك...)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={walletName}
                onChange={(e) => setWalletName(e.target.value)}
                placeholder="اسم المحفظة (مثال: جيب) *"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
              <input
                required
                dir="ltr"
                value={walletNumber}
                onChange={(e) => setWalletNumber(e.target.value)}
                placeholder="رقم المحفظة / الحساب *"
                className="rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
              <input
                value={walletAccountName}
                onChange={(e) => setWalletAccountName(e.target.value)}
                placeholder="اسم صاحب الحساب (اختياري)"
                className="rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/30 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>شعار المحفظة (اختياري)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const url = await uploadMedia(f, "wallet");
                    if (url) setWalletLogo(url);
                  }}
                />
              </label>

              <button
                type="submit"
                disabled={uploading}
                className="rounded-xl px-5 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
              >
                حفظ المحفظة
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {wallets.map((w) => (
              <div
                key={w.id}
                className="rounded-2xl p-4 glass-panel flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-sm">{w.name}</p>
                  <p dir="ltr" className="text-xs font-mono text-brand-orange">
                    {w.account_number}
                  </p>
                  {w.account_name && (
                    <p className="text-xs text-slate-400">{w.account_name}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => deleteWallet(w.id)}
                  className="p-2 rounded-lg hover:bg-rose-500/15 text-rose-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= SETTINGS TAB ================= */}
      {subTab === "settings" && (
        <div className="space-y-6 max-w-3xl">
          <form
            onSubmit={saveClientSettings}
            className="rounded-3xl p-6 glass-panel space-y-4"
          >
            <div className="space-y-1">
              <h3 className="font-extrabold text-lg">
                إعدادات التواصل والتوصيل والمنطقة الزمنية
              </h3>
              {!isSuperAdmin && (
                <p className="text-xs text-slate-400">
                  ملاحظة: تعديل اسم الجهة أو الشعار أو الغلاف يتم حصرياً عبر مدير
                  النظام لضمان جودة الهوية.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  رقم الطلبات / الرسائل النصية SMS
                </label>
                <input
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  رقم الواتساب للطلبات (مع مفتاح الدولة مثل 967)
                </label>
                <input
                  dir="ltr"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">العنوان</label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-brand-orange" />
                  <span>المنطقة الزمنية (لحساب أوقات الذروة بدقة)</span>
                </label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-xs sm:text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">حساب إنستغرام</label>
                <input
                  dir="ltr"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">فيسبوك (اختياري)</label>
                <input
                  dir="ltr"
                  value={facebook}
                  onChange={(e) => setFacebook(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-bold">تيك توك (اختياري)</label>
                <input
                  dir="ltr"
                  value={tiktok}
                  onChange={(e) => setTiktok(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-sm text-right bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold">وصف مختصر للمنشأة</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold">
                قصتنا (تظهر في ترويسة المنيو)
              </label>
              <textarea
                rows={3}
                value={story}
                onChange={(e) => setStory(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-sm font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasDelivery}
                  onChange={(e) => setHasDelivery(e.target.checked)}
                />
                <span>خدمة التوصيل متوفرة</span>
              </label>
              <input
                value={deliveryNote}
                onChange={(e) => setDeliveryNote(e.target.value)}
                placeholder="ملاحظة التوصيل"
                className="flex-1 rounded-xl px-3 py-2 text-sm bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-xl px-6 py-3 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
            >
              {savingSettings ? "جاري الحفظ..." : "حفظ الإعدادات"}
            </button>
          </form>

          {/* APPEARANCE COLORS CUSTOMIZATION */}
          <form
            onSubmit={saveAppearance}
            className="rounded-3xl p-6 glass-panel space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-extrabold text-base flex items-center gap-2">
                  <Palette className="w-4 h-4 text-brand-orange" />
                  <span>ألوان مظهر المنيو وهوية العلامة</span>
                </h3>
                <p className="text-xs text-slate-400">
                  تتحكم هذه الألوان بمظهر المنيو العام مع حماية تلقائية لتباين
                  القراءة WCAG.
                </p>
              </div>
              {(() => {
                const btnBg = normalizeHexColor(accentColor, "#FF7A00");
                const btnFg = /^#[0-9A-Fa-f]{6}$/.test(buttonTextColor.trim())
                  ? buttonTextColor.trim().toUpperCase()
                  : "#FFFFFF";
                const ratio = contrastRatio(btnBg, btnFg);
                return (
                  <span
                    className={cn(
                      "text-[11px] font-bold px-3 py-1 rounded-full",
                      ratio >= 4.5
                        ? "bg-emerald-500/15 text-emerald-500"
                        : "bg-amber-500/15 text-amber-500"
                    )}
                  >
                    تباين الزر: {ratio.toFixed(1)}:1{" "}
                    {ratio >= 4.5 ? "✓ مريح" : "— يُضبط تلقائياً"}
                  </span>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-bold">اللون الأساسي</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) =>
                      setPrimaryColor(e.target.value.toUpperCase())
                    }
                    className="w-10 h-10 rounded-lg cursor-pointer bg-transparent"
                  />
                  <input
                    dir="ltr"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="flex-1 rounded-xl px-3 py-2 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  اللون المميز (الأزرار)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) =>
                      setAccentColor(e.target.value.toUpperCase())
                    }
                    className="w-10 h-10 rounded-lg cursor-pointer bg-transparent"
                  />
                  <input
                    dir="ltr"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="flex-1 rounded-xl px-3 py-2 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  خلفية المنيو (اختياري)
                </label>
                <input
                  dir="ltr"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                  placeholder="#0B1324 أو فارغ للتلقائي"
                  className="w-full rounded-xl px-3 py-2.5 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  خلفية البطاقات (اختياري)
                </label>
                <input
                  dir="ltr"
                  value={cardColor}
                  onChange={(e) => setCardColor(e.target.value)}
                  placeholder="#111C33 أو فارغ للتلقائي"
                  className="w-full rounded-xl px-3 py-2.5 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  لون النصوص (اختياري)
                </label>
                <input
                  dir="ltr"
                  value={textColor}
                  onChange={(e) => setTextColor(e.target.value)}
                  placeholder="#FFFFFF أو فارغ للتلقائي"
                  className="w-full rounded-xl px-3 py-2.5 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold">
                  نص الأزرار (اختياري)
                </label>
                <input
                  dir="ltr"
                  value={buttonTextColor}
                  onChange={(e) => setButtonTextColor(e.target.value)}
                  placeholder="#FFFFFF أو فارغ للتلقائي"
                  className="w-full rounded-xl px-3 py-2.5 text-xs font-mono bg-slate-100 dark:bg-navy-900 border border-navy-700/15 dark:border-white/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingAppearance}
              className="rounded-xl px-6 py-2.5 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow disabled:opacity-60"
            >
              {savingAppearance ? "جاري الحفظ..." : "حفظ ألوان المظهر"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
