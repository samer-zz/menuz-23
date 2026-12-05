import { z } from "zod";
import type {
  CartItem,
  MenuItem,
  MenuItemVariant,
  ModifierGroup,
  ModifierOption,
  SelectedModifierSummary,
} from "@/types/database";

export const menuItemVariantSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, "اسم الحجم مطلوب").max(80),
  price: z.number().finite().min(0, "السعر لا يمكن أن يكون سالباً").max(10_000_000),
  is_available: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(999).default(0),
});

export const modifierOptionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, "اسم الخيار مطلوب").max(80),
  price_delta: z
    .number()
    .finite()
    .min(0, "السعر الإضافي لا يمكن أن يكون سالباً")
    .max(10_000_000)
    .default(0),
  is_available: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(999).default(0),
});

export const modifierGroupSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1, "اسم المجموعة مطلوب").max(100),
    group_kind: z.enum(["flavor", "extra", "custom"]).optional().default("custom"),
    required: z.boolean().default(false),
    selection_type: z.enum(["single", "multiple"]).default("single"),
    min_selection: z.number().int().min(0).max(50).default(0),
    max_selection: z.number().int().min(1).max(50).default(1),
    sort_order: z.number().int().min(0).max(999).default(0),
    options: z.array(modifierOptionSchema).max(60).default([]),
  })
  .transform((grp) => {
    const isSingle = grp.selection_type === "single";
    const maxSel = isSingle ? 1 : Math.max(1, grp.max_selection);
    const minSel = grp.required
      ? Math.max(1, Math.min(grp.min_selection || 1, maxSel))
      : 0;
    return {
      ...grp,
      min_selection: minSel,
      max_selection: maxSel,
    };
  });

export function normalizeVariants(raw: unknown): MenuItemVariant[] {
  if (!Array.isArray(raw)) return [];
  const valid: MenuItemVariant[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    const parsed = menuItemVariantSchema.safeParse({
      id: String(candidate.id || `var-${i + 1}`),
      name: String(candidate.name || "").trim(),
      price: Number(candidate.price),
      is_available: candidate.is_available !== false,
      sort_order:
        typeof candidate.sort_order === "number" ? candidate.sort_order : i + 1,
    });
    if (parsed.success) {
      valid.push(parsed.data);
    }
  }
  return valid.sort((a, b) => a.sort_order - b.sort_order);
}

export function normalizeModifierGroups(raw: unknown): ModifierGroup[] {
  if (!Array.isArray(raw)) return [];
  const valid: ModifierGroup[] = [];
  for (let i = 0; i < raw.length; i++) {
    const grp = raw[i];
    if (!grp || typeof grp !== "object") continue;
    const candidate = grp as Record<string, unknown>;
    const rawOpts = Array.isArray(candidate.options) ? candidate.options : [];
    const options: ModifierOption[] = [];
    for (let j = 0; j < rawOpts.length; j++) {
      const opt = rawOpts[j];
      if (!opt || typeof opt !== "object") continue;
      const oc = opt as Record<string, unknown>;
      const parsedOpt = modifierOptionSchema.safeParse({
        id: String(oc.id || `opt-${i + 1}-${j + 1}`),
        name: String(oc.name || "").trim(),
        price_delta: Number(oc.price_delta ?? 0),
        is_available: oc.is_available !== false,
        sort_order: typeof oc.sort_order === "number" ? oc.sort_order : j + 1,
      });
      if (parsedOpt.success) {
        options.push(parsedOpt.data);
      }
    }
    options.sort((a, b) => a.sort_order - b.sort_order);
    if (options.length === 0) continue;

    const parsedGrp = modifierGroupSchema.safeParse({
      id: String(candidate.id || `grp-${i + 1}`),
      name: String(candidate.name || "").trim(),
      group_kind:
        candidate.group_kind === "flavor" ||
        candidate.group_kind === "extra" ||
        candidate.group_kind === "custom"
          ? candidate.group_kind
          : "custom",
      required: Boolean(candidate.required),
      selection_type:
        candidate.selection_type === "multiple" ? "multiple" : "single",
      min_selection:
        typeof candidate.min_selection === "number"
          ? candidate.min_selection
          : typeof candidate.min_select === "number"
          ? candidate.min_select
          : candidate.required
          ? 1
          : 0,
      max_selection:
        typeof candidate.max_selection === "number"
          ? candidate.max_selection
          : typeof candidate.max_select === "number"
          ? candidate.max_select
          : candidate.selection_type === "multiple"
          ? Math.max(1, options.length)
          : 1,
      sort_order:
        typeof candidate.sort_order === "number" ? candidate.sort_order : i + 1,
      options,
    });
    if (parsedGrp.success) {
      valid.push(parsedGrp.data);
    }
  }
  return valid.sort((a, b) => a.sort_order - b.sort_order);
}

export function getAllVariants(item: Pick<MenuItem, "variants">): MenuItemVariant[] {
  return normalizeVariants(item.variants);
}

export function getAvailableVariants(
  item: Pick<MenuItem, "variants">
): MenuItemVariant[] {
  return getAllVariants(item).filter((v) => v.is_available);
}

export function hasActiveVariants(item: Pick<MenuItem, "variants">): boolean {
  return getAvailableVariants(item).length > 0;
}

export function hasRequiredModifiers(
  item: Pick<MenuItem, "modifier_groups">
): boolean {
  return getActiveModifierGroups(item).some((g) => g.required);
}

export function getItemStartingPrice(
  item: Pick<MenuItem, "price" | "variants">
): number {
  const allVars = getAllVariants(item);
  if (allVars.length === 0) return Number(item.price) || 0;
  const availVars = allVars.filter((v) => v.is_available);
  const pool = availVars.length > 0 ? availVars : allVars;
  return Math.min(...pool.map((v) => Number(v.price) || 0));
}

export function getAllModifierGroups(
  item: Pick<MenuItem, "modifier_groups">
): ModifierGroup[] {
  return normalizeModifierGroups(item.modifier_groups);
}

export function getActiveModifierGroups(
  item: Pick<MenuItem, "modifier_groups">
): ModifierGroup[] {
  return getAllModifierGroups(item).filter((g) =>
    g.options.some((o) => o.is_available)
  );
}

export function hasAnyItemOptions(
  item: Pick<MenuItem, "variants" | "modifier_groups">
): boolean {
  const allVars = getAllVariants(item);
  const activeGroups = getActiveModifierGroups(item);
  return allVars.length > 0 || activeGroups.length > 0;
}

export function hasRequiredItemOptions(
  item: Pick<MenuItem, "variants" | "modifier_groups">
): boolean {
  const allVars = getAllVariants(item);
  if (allVars.length > 0) return true;
  return getActiveModifierGroups(item).some((g) => g.required);
}

export function isItemEffectivelyAvailable(item: MenuItem): boolean {
  if (!item.is_available || item.badges?.includes("unavailable")) return false;
  const allVars = getAllVariants(item);
  if (allVars.length > 0 && allVars.every((v) => !v.is_available)) {
    return false;
  }
  for (const grp of getAllModifierGroups(item)) {
    if (grp.required) {
      const availCount = grp.options.filter((o) => o.is_available).length;
      if (availCount < Math.max(1, grp.min_selection)) {
        return false;
      }
    }
  }
  return true;
}

export interface ItemPriceDisplayInfo {
  startingFrom: boolean;
  displayPrice: number;
  originalPrice: number | null;
  hasOptions: boolean;
  hasRequiredOptions: boolean;
  ctaLabel: string;
}

export function getItemPriceDisplayInfo(item: MenuItem): ItemPriceDisplayInfo {
  const allVars = getAllVariants(item);
  const availVars = allVars.filter((v) => v.is_available);
  const activeGroups = getActiveModifierGroups(item);
  const requiredGroups = activeGroups.filter((g) => g.required);

  if (allVars.length > 0) {
    const prices = (availVars.length > 0 ? availVars : allVars).map((v) =>
      Number(v.price)
    );
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    return {
      startingFrom: maxPrice > minPrice || allVars.length > 1,
      displayPrice: Number.isFinite(minPrice) ? minPrice : Number(item.price),
      originalPrice:
        item.original_price && Number(item.original_price) > minPrice
          ? Number(item.original_price)
          : null,
      hasOptions: true,
      hasRequiredOptions: true,
      ctaLabel: "اختر الحجم",
    };
  }

  const basePrice = Number(item.price);
  if (requiredGroups.length > 0) {
    const firstGroup = requiredGroups[0];
    const isFlavor =
      firstGroup.group_kind === "flavor" ||
      firstGroup.name.includes("نكه") ||
      firstGroup.name.includes("طعم");
    return {
      startingFrom: false,
      displayPrice: basePrice,
      originalPrice:
        item.original_price && Number(item.original_price) > basePrice
          ? Number(item.original_price)
          : null,
      hasOptions: true,
      hasRequiredOptions: true,
      ctaLabel: isFlavor ? "اختر النكهة" : "اختر الخيارات",
    };
  }

  if (activeGroups.length > 0) {
    return {
      startingFrom: false,
      displayPrice: basePrice,
      originalPrice:
        item.original_price && Number(item.original_price) > basePrice
          ? Number(item.original_price)
          : null,
      hasOptions: true,
      hasRequiredOptions: false,
      ctaLabel: "أضف",
    };
  }

  return {
    startingFrom: false,
    displayPrice: basePrice,
    originalPrice:
      item.original_price && Number(item.original_price) > basePrice
        ? Number(item.original_price)
        : null,
    hasOptions: false,
    hasRequiredOptions: false,
    ctaLabel: "أضف",
  };
}

export function buildCartLineId(
  itemId: string,
  variantId?: string | null,
  modifierOptionIds?: string[]
): string {
  const vPart = variantId ? variantId.trim() : "base";
  const mPart = (modifierOptionIds ?? [])
    .map((x) => x.trim())
    .filter(Boolean)
    .sort()
    .join(",");
  return `${itemId}::v=${vPart}::m=${mPart}`;
}

export interface OptionValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  unitPrice: number;
  selectedVariant: MenuItemVariant | null;
  selectedModifiers: SelectedModifierSummary[];
  cartLineId: string;
}

export function evaluateItemSelection(
  item: MenuItem,
  selectedVariantId: string | null | undefined,
  selectedOptionsByGroup: Record<string, string[]>
): OptionValidationResult {
  const errors: Record<string, string> = {};
  const allVars = getAllVariants(item);
  let selectedVariant: MenuItemVariant | null = null;

  if (allVars.length > 0) {
    const found = allVars.find(
      (v) => v.id === selectedVariantId && v.is_available
    );
    if (!found) {
      errors.__variant = "يرجى اختيار الحجم أولاً";
    } else {
      selectedVariant = found;
    }
  }

  let basePrice = selectedVariant
    ? Number(selectedVariant.price)
    : allVars.length > 0
    ? Math.min(
        ...(allVars.filter((v) => v.is_available).length > 0
          ? allVars.filter((v) => v.is_available)
          : allVars
        ).map((v) => Number(v.price))
      )
    : Number(item.price);

  if (!Number.isFinite(basePrice) || basePrice < 0) basePrice = 0;

  let modifiersTotal = 0;
  const selectedModifiers: SelectedModifierSummary[] = [];
  const activeGroups = getActiveModifierGroups(item);

  for (const grp of activeGroups) {
    const chosenIds = Array.from(new Set(selectedOptionsByGroup[grp.id] ?? []));
    const chosenValidOptions = grp.options.filter(
      (opt) => opt.is_available && chosenIds.includes(opt.id)
    );

    const minReq = grp.required ? Math.max(1, grp.min_selection) : 0;
    const maxAllowed =
      grp.selection_type === "single" ? 1 : Math.max(1, grp.max_selection);

    if (chosenValidOptions.length < minReq) {
      errors[grp.id] =
        minReq === 1
          ? `يرجى الاختيار من «${grp.name}»`
          : `يرجى اختيار ${minReq} على الأقل من «${grp.name}»`;
    } else if (chosenValidOptions.length > maxAllowed) {
      errors[grp.id] = `الحد الأقصى للاختيار في «${grp.name}» هو ${maxAllowed}`;
    }

    for (const opt of chosenValidOptions) {
      const delta = Math.max(0, Number(opt.price_delta) || 0);
      modifiersTotal += delta;
      selectedModifiers.push({
        groupId: grp.id,
        groupName: grp.name,
        groupKind: grp.group_kind,
        optionId: opt.id,
        optionName: opt.name,
        priceDelta: delta,
      });
    }
  }

  const unitPrice = Math.round((basePrice + modifiersTotal) * 100) / 100;
  const cartLineId = buildCartLineId(
    item.id,
    selectedVariant?.id ?? null,
    selectedModifiers.map((m) => `${m.groupId}:${m.optionId}`)
  );

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    unitPrice,
    selectedVariant,
    selectedModifiers,
    cartLineId,
  };
}

export function formatCartItemCustomizations(
  cartItem: Pick<CartItem, "selectedVariant" | "selectedModifiers">
): string[] {
  const chips: string[] = [];
  if (cartItem.selectedVariant?.name) {
    chips.push(`الحجم: ${cartItem.selectedVariant.name}`);
  }
  if (cartItem.selectedModifiers && cartItem.selectedModifiers.length > 0) {
    const grouped = new Map<string, string[]>();
    for (const mod of cartItem.selectedModifiers) {
      const list = grouped.get(mod.groupName) ?? [];
      list.push(mod.optionName);
      grouped.set(mod.groupName, list);
    }
    for (const [grpName, names] of grouped.entries()) {
      const cleanGrp = grpName
        .replace(/^اختر\s+/, "")
        .replace(/^إضافات\s+اختيارية.*$/, "إضافات")
        .trim();
      chips.push(`${cleanGrp}: ${names.join("، ")}`);
    }
  }
  return chips;
}
