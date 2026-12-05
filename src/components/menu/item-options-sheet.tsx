"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  Minus,
  Plus,
  ShoppingBag,
  UtensilsCrossed,
  X,
} from "lucide-react";
import type {
  ItemBadge,
  MenuItem,
  MenuItemVariant,
  SelectedModifierSummary,
} from "@/types/database";
import type { ResolvedTenantTheme } from "@/lib/theme-colors";
import {
  evaluateItemSelection,
  getActiveModifierGroups,
  getAllVariants,
  isItemEffectivelyAvailable,
} from "@/lib/menu-variants";
import { formatPrice } from "@/lib/utils";
import { arDictionary } from "@/lib/i18n/ar";

const BADGE_STYLES: Record<ItemBadge, string> = {
  best_seller: "bg-orange-500 text-white",
  new: "bg-emerald-500 text-white",
  limited_offer: "bg-amber-500 text-slate-950",
  unavailable: "bg-rose-600 text-white",
};

export function ItemOptionsSheet({
  item,
  currency,
  palette,
  onClose,
  onAddConfiguredItem,
}: {
  item: MenuItem | null;
  currency: string;
  palette: ResolvedTenantTheme;
  onClose: () => void;
  onAddConfiguredItem: (payload: {
    item: MenuItem;
    quantity: number;
    unitPrice: number;
    cartLineId: string;
    selectedVariant: MenuItemVariant | null;
    selectedModifiers: SelectedModifierSummary[];
  }) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    null
  );
  const [selectedOptionsByGroup, setSelectedOptionsByGroup] = useState<
    Record<string, string[]>
  >({});
  const [quantity, setQuantity] = useState(1);
  const [showValidationHint, setShowValidationHint] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!item) return;
    const vars = getAllVariants(item);
    const firstAvail = vars.find((v) => v.is_available);
    // Do NOT preselect when there are multiple sizes — let customer explicitly pick size!
    // Only auto-select if there is literally 1 available size.
    const availList = vars.filter((v) => v.is_available);
    setSelectedVariantId(availList.length === 1 ? firstAvail?.id ?? null : null);
    setSelectedOptionsByGroup({});
    setQuantity(1);
    setShowValidationHint(false);
  }, [item]);

  const variants = useMemo(
    () => (item ? getAllVariants(item) : []),
    [item]
  );
  const modifierGroups = useMemo(
    () => (item ? getActiveModifierGroups(item) : []),
    [item]
  );

  const evaluation = useMemo(() => {
    if (!item) {
      return {
        valid: false,
        errors: {},
        unitPrice: 0,
        selectedVariant: null,
        selectedModifiers: [],
        cartLineId: "",
      };
    }
    return evaluateItemSelection(item, selectedVariantId, selectedOptionsByGroup);
  }, [item, selectedVariantId, selectedOptionsByGroup]);

  if (!item || !mounted) return null;

  const available = isItemEffectivelyAvailable(item);
  const totalForQty = Math.round(evaluation.unitPrice * quantity * 100) / 100;
  const firstErrorMessage = Object.values(evaluation.errors)[0] ?? null;

  function toggleModifierOption(
    groupId: string,
    optionId: string,
    selectionType: "single" | "multiple",
    maxSelection: number
  ) {
    setSelectedOptionsByGroup((prev) => {
      const current = prev[groupId] ?? [];
      if (selectionType === "single") {
        // If optional, clicking again deselects; if required or new option, selects it
        const grp = modifierGroups.find((g) => g.id === groupId);
        if (current.includes(optionId) && !grp?.required) {
          return { ...prev, [groupId]: [] };
        }
        return { ...prev, [groupId]: [optionId] };
      }

      if (current.includes(optionId)) {
        return {
          ...prev,
          [groupId]: current.filter((id) => id !== optionId),
        };
      }
      if (current.length >= maxSelection) {
        return prev;
      }
      return {
        ...prev,
        [groupId]: [...current, optionId],
      };
    });
  }

  function handleConfirmAdd() {
    if (!item || !available) return;
    if (!evaluation.valid) {
      setShowValidationHint(true);
      return;
    }
    onAddConfiguredItem({
      item,
      quantity,
      unitPrice: evaluation.unitPrice,
      cartLineId: evaluation.cartLineId,
      selectedVariant: evaluation.selectedVariant,
      selectedModifiers: evaluation.selectedModifiers,
    });
    onClose();
  }

  const sheet = (
    <AnimatePresence>
      <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm"
        />

        <motion.div
          initial={{ y: "100%", opacity: 0.6 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "100%", opacity: 0 }}
          transition={{ type: "spring", damping: 28, stiffness: 280 }}
          style={{
            backgroundColor: palette.card,
            color: palette.text,
            borderColor: palette.border,
          }}
          className="relative w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-[2rem] sm:rounded-3xl border shadow-2xl overflow-hidden"
        >
          {/* Drag handle on mobile */}
          <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
            <span
              className="w-11 h-1.5 rounded-full opacity-30"
              style={{ backgroundColor: palette.text }}
            />
          </div>

          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto">
            {/* Hero Dish Image */}
            <div className="relative h-48 sm:h-56 bg-slate-200 dark:bg-navy-900">
              {item.image_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={item.image_url}
                  alt={item.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-400">
                  <UtensilsCrossed className="w-12 h-12 opacity-40" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/25 pointer-events-none" />

              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="absolute top-3 left-3 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-md hover:bg-black/75 transition"
              >
                <X className="w-4 h-4" />
              </button>

              {item.badges?.length > 0 && (
                <div className="absolute bottom-3 right-3 flex flex-wrap gap-1.5">
                  {item.badges.map((b) => (
                    <span
                      key={b}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold shadow ${BADGE_STYLES[b]}`}
                    >
                      {arDictionary.badges[b]}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 sm:p-5 space-y-5">
              {/* Item Title, Description & Ingredients */}
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg sm:text-xl font-extrabold leading-snug">
                    {item.name}
                  </h3>
                  <div className="text-left shrink-0">
                    <span
                      className="text-base sm:text-lg font-extrabold"
                      style={{ color: palette.accent }}
                    >
                      {formatPrice(evaluation.unitPrice, currency)}
                    </span>
                    {variants.length > 1 && !selectedVariantId && (
                      <p
                        className="text-[10px] font-bold"
                        style={{ color: palette.mutedText }}
                      >
                        يبدأ من
                      </p>
                    )}
                  </div>
                </div>

                {item.description && (
                  <p
                    className="text-xs sm:text-sm leading-relaxed"
                    style={{ color: palette.mutedText }}
                  >
                    {item.description}
                  </p>
                )}

                {item.ingredients && (
                  <div
                    className="rounded-xl p-3 border text-xs leading-relaxed"
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    }}
                  >
                    <span
                      className="font-extrabold ml-1"
                      style={{ color: palette.accent }}
                    >
                      المكونات:
                    </span>
                    <span style={{ color: palette.mutedText }}>
                      {item.ingredients}
                    </span>
                  </div>
                )}
              </div>

              {/* ==================== VARIANTS (SIZES) ==================== */}
              {variants.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-extrabold">اختر الحجم</h4>
                    <span
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold"
                      style={{
                        backgroundColor: evaluation.errors.__variant
                          ? "rgba(244, 63, 94, 0.14)"
                          : palette.accentSoft,
                        color: evaluation.errors.__variant
                          ? "#F43F5E"
                          : palette.accent,
                      }}
                    >
                      مطلوب • اختر 1
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {variants.map((v) => {
                      const isSelected = selectedVariantId === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          disabled={!v.is_available}
                          onClick={() => {
                            setSelectedVariantId(v.id);
                            setShowValidationHint(false);
                          }}
                          className="flex sm:flex-col items-center justify-between sm:justify-center gap-1.5 p-3 rounded-2xl border text-right sm:text-center transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{
                            borderColor: isSelected
                              ? palette.accent
                              : palette.border,
                            backgroundColor: isSelected
                              ? palette.accentSoft
                              : palette.surface,
                          }}
                        >
                          <div className="flex items-center gap-2 sm:justify-center">
                            <span
                              className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0"
                              style={{
                                borderColor: isSelected
                                  ? palette.accent
                                  : palette.mutedText,
                                backgroundColor: isSelected
                                  ? palette.accent
                                  : "transparent",
                              }}
                            >
                              {isSelected && (
                                <span className="w-1.5 h-1.5 rounded-full bg-white" />
                              )}
                            </span>
                            <span className="text-xs sm:text-sm font-extrabold">
                              {v.name}
                            </span>
                          </div>
                          <span
                            className="text-xs font-extrabold"
                            style={{ color: palette.accent }}
                          >
                            {v.is_available
                              ? formatPrice(v.price, currency)
                              : "غير متوفر"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ==================== MODIFIER GROUPS (FLAVORS & EXTRAS) ==================== */}
              {modifierGroups.map((grp) => {
                const chosenIds = selectedOptionsByGroup[grp.id] ?? [];
                const isSingle = grp.selection_type === "single";
                const maxSel = isSingle ? 1 : Math.max(1, grp.max_selection);
                const hasGroupError = Boolean(evaluation.errors[grp.id]);

                const ruleLabel = grp.required
                  ? isSingle
                    ? "إجباري • اختر 1"
                    : grp.min_selection === maxSel
                    ? `إجباري • اختر ${maxSel}`
                    : `إجباري • اختر من ${grp.min_selection} إلى ${maxSel}`
                  : isSingle
                  ? "اختياري • خيار واحد"
                  : `اختياري • حتى ${maxSel}`;

                return (
                  <div key={grp.id} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-extrabold">{grp.name}</h4>
                      <span
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold"
                        style={{
                          backgroundColor:
                            hasGroupError && showValidationHint
                              ? "rgba(244, 63, 94, 0.14)"
                              : grp.required
                              ? palette.accentSoft
                              : palette.surface,
                          color:
                            hasGroupError && showValidationHint
                              ? "#F43F5E"
                              : grp.required
                              ? palette.accent
                              : palette.mutedText,
                          border: grp.required
                            ? "none"
                            : `1px solid ${palette.border}`,
                        }}
                      >
                        {ruleLabel}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {grp.options.map((opt) => {
                        const isChecked = chosenIds.includes(opt.id);
                        const reachedMax =
                          !isSingle &&
                          !isChecked &&
                          chosenIds.length >= maxSel;
                        const disabled = !opt.is_available || reachedMax;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              toggleModifierOption(
                                grp.id,
                                opt.id,
                                grp.selection_type,
                                maxSel
                              );
                              setShowValidationHint(false);
                            }}
                            className="w-full flex items-center justify-between gap-3 p-3 rounded-2xl border text-right transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                            style={{
                              borderColor: isChecked
                                ? palette.accent
                                : palette.border,
                              backgroundColor: isChecked
                                ? palette.accentSoft
                                : palette.surface,
                            }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-5 h-5 ${
                                  isSingle ? "rounded-full" : "rounded-md"
                                } border flex items-center justify-center shrink-0 transition`}
                                style={{
                                  borderColor: isChecked
                                    ? palette.accent
                                    : palette.mutedText,
                                  backgroundColor: isChecked
                                    ? palette.accent
                                    : "transparent",
                                  color: palette.buttonText,
                                }}
                              >
                                {isChecked && <Check className="w-3.5 h-3.5" />}
                              </span>
                              <span className="text-xs sm:text-sm font-bold truncate">
                                {opt.name}
                              </span>
                            </div>

                            <span
                              className="text-xs font-extrabold shrink-0"
                              style={{
                                color:
                                  opt.price_delta > 0
                                    ? palette.accent
                                    : palette.mutedText,
                              }}
                            >
                              {!opt.is_available
                                ? "غير متوفر"
                                : opt.price_delta > 0
                                ? `+ ${formatPrice(opt.price_delta, currency)}`
                                : "مجاني"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sticky Footer with Quantity Stepper & Live Total */}
          <div
            className="p-4 sm:p-5 border-t space-y-2.5 shrink-0 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            style={{
              backgroundColor: palette.card,
              borderColor: palette.border,
            }}
          >
            {showValidationHint && firstErrorMessage && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-500 text-xs font-extrabold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{firstErrorMessage}</span>
              </div>
            )}

            {available ? (
              <div className="flex items-center gap-3">
                {/* Quantity Stepper */}
                <div
                  className="inline-flex items-center gap-2 rounded-2xl p-1.5 border shrink-0"
                  style={{
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="إنقاص الكمية"
                    className="w-9 h-9 rounded-xl flex items-center justify-center hover:opacity-80 transition"
                    style={{
                      backgroundColor: palette.card,
                      color: palette.text,
                    }}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="min-w-[1.5rem] text-center font-extrabold text-sm">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(99, q + 1))}
                    aria-label="زيادة الكمية"
                    className="w-9 h-9 rounded-xl flex items-center justify-center transition"
                    style={{
                      backgroundColor: palette.accent,
                      color: palette.buttonText,
                    }}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {/* Add to Cart Button */}
                <button
                  type="button"
                  onClick={handleConfirmAdd}
                  className="flex-1 py-3.5 px-4 rounded-2xl font-extrabold text-xs sm:text-sm shadow-lg flex items-center justify-between gap-2 transition active:scale-[0.99]"
                  style={{
                    backgroundColor: evaluation.valid
                      ? palette.accent
                      : palette.primary,
                    color: evaluation.valid
                      ? palette.buttonText
                      : palette.primaryButtonText,
                    opacity: evaluation.valid ? 1 : 0.88,
                  }}
                >
                  <span className="inline-flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 shrink-0" />
                    <span>
                      {evaluation.valid
                        ? "إضافة إلى السلة"
                        : firstErrorMessage || "أكمل الخيارات المطلوبة"}
                    </span>
                  </span>
                  <span className="font-black">
                    {formatPrice(totalForQty, currency)}
                  </span>
                </button>
              </div>
            ) : (
              <div className="py-3 rounded-2xl bg-rose-500/10 text-rose-500 text-center text-sm font-bold">
                هذا الصنف غير متوفر حالياً
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );

  return createPortal(sheet, document.body);
}
