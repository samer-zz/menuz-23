"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Copy,
  Check,
  Download,
  AlertCircle,
  MessageSquareText,
} from "lucide-react";
import { MenuzLogo } from "@/components/ui/brand-logo";
import { formatPrice } from "@/lib/utils";
import type { ResolvedTenantTheme } from "@/lib/theme-colors";

export interface CompletedOrderSummary {
  invoiceRef: string;
  items: Array<{
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  computedTotal: number;
  currency: string;
  invoiceText: string;
  whatsappUrl: string;
  smsUrl: string;
  channel: "whatsapp" | "sms";
  hasProofFile?: boolean;
  proofDownloadUrl?: string | null;
  proofFileName?: string | null;
  sharedWithWebShare?: boolean;
}

export function ThankYouFeedbackModal({
  tenantName,
  themeColors,
  summary,
  onClose,
  onRestoreOrder,
  onToast,
}: {
  tenantName: string;
  themeColors: ResolvedTenantTheme;
  summary: CompletedOrderSummary;
  onClose: () => void;
  onRestoreOrder: () => void;
  onToast: (msg: string, type?: "success" | "error" | "info") => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyInvoice = async () => {
    try {
      await navigator.clipboard.writeText(summary.invoiceText);
      setCopied(true);
      onToast("تم نسخ نص الفاتورة بنجاح", "success");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast("تعذر النسخ التلقائي", "error");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.96 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0, scale: 0.96 }}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl border max-h-[92dvh] overflow-y-auto space-y-4"
        style={{
          backgroundColor: themeColors.card,
          color: themeColors.text,
          borderColor: themeColors.border,
        }}
      >
        <div className="flex items-center justify-between">
          <MenuzLogo height={32} />
          <span
            className="text-xs font-mono font-bold px-3 py-1 rounded-full"
            style={{
              backgroundColor: themeColors.accentSoft,
              color: themeColors.accent,
            }}
          >
            #{summary.invoiceRef}
          </span>
        </div>

        {/* Hero */}
        <div className="text-center space-y-1.5 py-1">
          <div
            className="w-12 h-12 mx-auto rounded-2xl flex items-center justify-center shadow-lg"
            style={{
              backgroundColor: themeColors.accent,
              color: themeColors.buttonText,
            }}
          >
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-black">
            تم تجهيز الفاتورة المحلية! 🧾
          </h2>
          <p className="text-xs sm:text-sm" style={{ color: themeColors.mutedText }}>
            أُنشئت الفاتورة على جهازك لـ <strong>{tenantName}</strong> دون تخزينها
            على خوادمنا.
          </p>
        </div>

        {/* Honest local invoice notice */}
        <div
          className="rounded-2xl p-3 border flex items-start gap-2 text-xs"
          style={{
            backgroundColor: themeColors.surface,
            borderColor: themeColors.border,
            color: themeColors.mutedText,
          }}
        >
          <AlertCircle
            className="w-4 h-4 shrink-0 mt-0.5"
            style={{ color: themeColors.accent }}
          />
          <span>
            هذه فاتورة محلية غير مؤكدة من المطعم حتى يتم استلام رسالتك والرد
            عليك عبر واتساب أو الرسائل القصيرة.
          </span>
        </div>

        {/* Summary */}
        <div
          className="rounded-2xl p-4 border space-y-2 text-xs"
          style={{
            backgroundColor: themeColors.surface,
            borderColor: themeColors.border,
          }}
        >
          <div
            className="flex items-center justify-between font-bold pb-1.5 border-b"
            style={{ borderColor: themeColors.border }}
          >
            <span>ملخص الأصناف</span>
            <span style={{ color: themeColors.accent }}>
              {formatPrice(summary.computedTotal, summary.currency)}
            </span>
          </div>
          {summary.items.map((it, idx) => (
            <div key={idx} className="flex justify-between gap-2">
              <span className="truncate">
                {it.name} × {it.quantity}
              </span>
              <span className="font-bold shrink-0">
                {formatPrice(it.line_total, summary.currency)}
              </span>
            </div>
          ))}
        </div>

        {/* Optional proof download hint if Web Share files wasn't used */}
        {summary.hasProofFile &&
          summary.proofDownloadUrl &&
          !summary.sharedWithWebShare && (
            <div
              className="rounded-2xl p-3 border flex items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: themeColors.accentSoft,
                borderColor: themeColors.accent,
              }}
            >
              <span className="font-bold">
                لإرفاق صورة إثبات التحويل داخل واتساب، نزّلها ثم أرفقها بالمحادثة:
              </span>
              <a
                href={summary.proofDownloadUrl}
                download={summary.proofFileName || "transfer-proof.jpg"}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-extrabold"
                style={{
                  backgroundColor: themeColors.accent,
                  color: themeColors.buttonText,
                }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل الإثبات</span>
              </a>
            </div>
          )}

        {/* Sharing & utility actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <a
            href={summary.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl py-2.5 px-3 text-xs font-extrabold flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>فتح الفاتورة في واتساب</span>
          </a>

          <a
            href={summary.smsUrl}
            className="rounded-xl py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 border transition"
            style={{ borderColor: themeColors.border }}
          >
            <MessageSquareText
              className="w-3.5 h-3.5"
              style={{ color: themeColors.accent }}
            />
            <span>إرسال نصي عبر SMS</span>
          </a>

          <button
            type="button"
            onClick={handleCopyInvoice}
            className="rounded-xl py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 border transition"
            style={{ borderColor: themeColors.border }}
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" style={{ color: themeColors.accent }} />
            )}
            <span>{copied ? "تم نسخ الفاتورة" : "نسخ نص الفاتورة"}</span>
          </button>

          <button
            type="button"
            onClick={onRestoreOrder}
            className="rounded-xl py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 border transition"
            style={{ borderColor: themeColors.border }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة للسلة</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-2xl py-3.5 text-sm font-extrabold transition hover:brightness-110"
          style={{
            backgroundColor: themeColors.accent,
            color: themeColors.buttonText,
          }}
        >
          العودة إلى المنيو
        </button>
      </motion.div>
    </motion.div>
  );
}
