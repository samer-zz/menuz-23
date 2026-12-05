"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Copy,
  Check,
  Download,
  ExternalLink,
  MessageCircle,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Utensils,
  X,
} from "lucide-react";
import { MenuzLogo } from "@/components/ui/brand-logo";
import { submitOrQueueMenuFeedback } from "@/lib/offline-store";
import { generateClientUuid } from "@/lib/utils";

export interface PostShareSession {
  stage: "confirm_share" | "thank_you";
  channel: "whatsapp" | "sms";
  invoiceText: string;
  targetUrl: string;
  customerPhone?: string | null;
  hasAttachedProof?: boolean;
  proofSharedNatively?: boolean;
  proofObjectUrl?: string | null;
  proofFileName?: string | null;
}

const RATING_LEVELS: Record<
  number,
  { emoji: string; label: string; color: string; bgSoft: string }
> = {
  1: {
    emoji: "😞",
    label: "غير راضٍ جدًا",
    color: "#EF4444",
    bgSoft: "rgba(239, 68, 68, 0.14)",
  },
  2: {
    emoji: "🙁",
    label: "غير راضٍ",
    color: "#F97316",
    bgSoft: "rgba(249, 115, 22, 0.14)",
  },
  3: {
    emoji: "😐",
    label: "متوسط",
    color: "#F59E0B",
    bgSoft: "rgba(245, 158, 11, 0.14)",
  },
  4: {
    emoji: "🙂",
    label: "راضٍ",
    color: "#14B8A6",
    bgSoft: "rgba(20, 184, 166, 0.14)",
  },
  5: {
    emoji: "🤩",
    label: "ممتاز",
    color: "#10B981",
    bgSoft: "rgba(16, 185, 129, 0.15)",
  },
};

export function ThankYouFeedbackModal({
  open,
  session,
  tenantId,
  tenantName,
  accentColor,
  buttonTextColor = "#FFFFFF",
  onConfirmShareCompleted,
  onCancelBeforeSend,
  onCloseAfterThankYou,
  onRestoreOrder,
}: {
  open: boolean;
  session: PostShareSession | null;
  tenantId: string;
  tenantName: string;
  accentColor: string;
  buttonTextColor?: string;
  onConfirmShareCompleted: () => void;
  onCancelBeforeSend: () => void;
  onCloseAfterThankYou: () => void;
  onRestoreOrder?: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [copiedInvoice, setCopiedInvoice] = useState(false);
  const [rating, setRating] = useState<number>(5);
  const [ratingTouched, setRatingTouched] = useState<boolean>(false);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedbackResult, setFeedbackResult] = useState<
    "idle" | "sent" | "queued"
  >("idle");
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string>("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (open && session) {
      setCopiedInvoice(false);
      setRating(5);
      setRatingTouched(false);
      setComment("");
      setSubmitting(false);
      setFeedbackResult("idle");
      setFeedbackError(null);
      setSubmissionId(generateClientUuid());
    }
  }, [open, session]);

  const currentRatingMeta = useMemo(
    () => RATING_LEVELS[rating] || RATING_LEVELS[5],
    [rating]
  );

  if (!open || !session || !mounted) return null;

  const isWhatsApp = session.channel === "whatsapp";
  const channelLabel = isWhatsApp ? "واتساب" : "الرسائل النصية (SMS)";

  async function handleCopyInvoice() {
    if (!session?.invoiceText) return;
    try {
      await navigator.clipboard.writeText(session.invoiceText);
      setCopiedInvoice(true);
      setTimeout(() => setCopiedInvoice(false), 2400);
    } catch {
      // Clipboard fallback ignored
    }
  }

  function handleReopenChannel() {
    if (!session?.targetUrl) return;
    if (session.channel === "whatsapp") {
      window.open(session.targetUrl, "_blank", "noopener,noreferrer");
    } else {
      window.location.href = session.targetUrl;
    }
  }

  async function handleSubmitRating() {
    if (submitting || feedbackResult !== "idle") return;
    setSubmitting(true);
    setFeedbackError(null);

    const res = await submitOrQueueMenuFeedback({
      clientSubmissionId: submissionId || generateClientUuid(),
      tenantId,
      rating,
      comment: comment.trim() || null,
      customerPhone: session?.customerPhone || null,
      shareChannel: session?.channel ?? null,
    });

    setSubmitting(false);
    if (res.status === "sent") {
      setFeedbackResult("sent");
    } else if (res.status === "queued") {
      setFeedbackResult("queued");
    } else {
      setFeedbackError(res.error || "تعذر إرسال التقييم حالياً");
    }
  }

  const content = (
    <AnimatePresence>
      <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (session.stage === "confirm_share") {
              onCancelBeforeSend();
            } else {
              onCloseAfterThankYou();
            }
          }}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm"
        />

        <motion.div
          initial={{ y: 40, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 40, opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.24, ease: "easeOut" }}
          className="relative w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-t-[2rem] sm:rounded-3xl bg-white dark:bg-navy-950 text-slate-900 dark:text-white border border-navy-700/15 dark:border-white/10 shadow-2xl p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        >
          {/* Top Brand Bar */}
          <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/80 dark:border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <MenuzLogo height={26} />
              <span className="text-slate-300 dark:text-white/20">|</span>
              <span className="text-xs font-extrabold truncate text-slate-700 dark:text-slate-200">
                {tenantName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (session.stage === "confirm_share") {
                  onCancelBeforeSend();
                } else {
                  onCloseAfterThankYou();
                }
              }}
              aria-label="إغلاق"
              className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {session.stage === "confirm_share" ? (
            /* ==================== STAGE 1: CONFIRM COMPLETION ==================== */
            <div className="pt-5 space-y-5 text-center">
              <div
                className="w-16 h-16 mx-auto rounded-2xl flex items-center justify-center shadow-lg"
                style={{
                  backgroundColor: isWhatsApp ? "#16A34A" : accentColor,
                  color: isWhatsApp ? "#FFFFFF" : buttonTextColor,
                }}
              >
                {isWhatsApp ? (
                  <MessageCircle className="w-8 h-8" />
                ) : (
                  <MessageSquare className="w-8 h-8" />
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-lg sm:text-xl font-extrabold">
                  هل أكملت إرسال الطلب عبر {channelLabel}؟
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-300 leading-relaxed">
                  بعد الضغط على زر الإرسال داخل تطبيق {channelLabel} إلى{" "}
                  <strong>{tenantName}</strong>، اضغط الزر أدناه لإتمام العملية.
                </p>
              </div>

              {isWhatsApp &&
                session.hasAttachedProof &&
                !session.proofSharedNatively &&
                session.proofObjectUrl && (
                  <div className="rounded-2xl p-3.5 text-right bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 space-y-2">
                    <p className="text-xs font-bold leading-relaxed">
                      لتزويد المطعم بصورة إشعار التحويل في محادثة واتساب، يمكنك
                      حفظ الصورة وإرفاقها مع الرسالة:
                    </p>
                    <a
                      href={session.proofObjectUrl}
                      download={session.proofFileName || "payment-proof.jpg"}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-extrabold hover:opacity-95"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تنزيل صورة الإشعار للإرفاق</span>
                    </a>
                  </div>
                )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={onConfirmShareCompleted}
                  className="w-full py-3.5 px-5 rounded-2xl font-extrabold text-sm sm:text-base shadow-lg flex items-center justify-center gap-2 transition hover:opacity-95 active:scale-[0.99]"
                  style={{
                    backgroundColor: accentColor,
                    color: buttonTextColor,
                  }}
                >
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>نعم، أتممت إرسال الطلب</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleReopenChannel}
                    className="py-2.5 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-white/15 hover:border-brand-orange/60 flex items-center justify-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-brand-orange shrink-0" />
                    <span>إعادة فتح {isWhatsApp ? "واتساب" : "SMS"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyInvoice}
                    className="py-2.5 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-white/15 hover:border-brand-orange/60 flex items-center justify-center gap-1.5 transition"
                  >
                    {copiedInvoice ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="text-emerald-500">تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-brand-orange shrink-0" />
                        <span>نسخ نص الفاتورة</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onCancelBeforeSend}
                  className="w-full py-2 text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                >
                  لم أرسل بعد — العودة لتعديل السلة
                </button>
              </div>
            </div>
          ) : (
            /* ==================== STAGE 2: THANK YOU + EXPERIENCE RATING ==================== */
            <div className="pt-5 space-y-5">
              {/* Warm Minimal Thank-You Hero */}
              <div className="text-center space-y-2.5">
                <motion.div
                  initial={{ scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 280, damping: 18 }}
                  className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500"
                >
                  <Sparkles className="w-8 h-8" />
                </motion.div>

                <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  شكراً لك.. وعليك بالعافية!
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-300 leading-relaxed max-w-sm mx-auto">
                  شكرًا لاختيارك <strong>{tenantName}</strong>، نتمنى لك وجبة
                  شهية وتجربة ممتعة، ونأمل أن نكون دائمًا عند حسن ظنك.
                </p>
              </div>

              {/* Optional MENUZ Platform Experience Rating */}
              <div className="rounded-2xl p-4 sm:p-5 bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 space-y-4">
                {feedbackResult !== "idle" ? (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-center py-3 space-y-2"
                  >
                    <div className="w-11 h-11 mx-auto rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                      {feedbackResult === "sent"
                        ? "شكرًا جزيلاً لمشاركتنا رأيك!"
                        : "تم حفظ تقييمك وسيُرسل تلقائيًا فور توفر الاتصال"}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      ملاحظاتك تساعد فريق مينوز على تطوير تجربة أفضل دائماً.
                    </p>
                  </motion.div>
                ) : (
                  <>
                    <div className="text-center space-y-1">
                      <p className="text-sm font-extrabold">
                        كيف كانت تجربتك مع منصة منيوز | MENUZ..؟
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        يهمنا رأيك لتحسين خدمتنا وتجربتك، ونسعى دائمًا لرضاك
                        وتقديم أفضل تجربة.
                      </p>
                    </div>

                    {/* Dynamic Face & Rating Badge */}
                    <div className="flex flex-col items-center gap-2 py-1">
                      <motion.div
                        key={rating}
                        initial={{ scale: 0.82, opacity: 0.6 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.18 }}
                        className="inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl border transition-colors"
                        style={{
                          backgroundColor: currentRatingMeta.bgSoft,
                          borderColor: `${currentRatingMeta.color}45`,
                        }}
                      >
                        <span className="text-2xl leading-none select-none">
                          {currentRatingMeta.emoji}
                        </span>
                        <span
                          className="text-sm font-extrabold"
                          style={{ color: currentRatingMeta.color }}
                        >
                          {rating} / 5 — {currentRatingMeta.label}
                        </span>
                      </motion.div>
                    </div>

                    {/* Tappable 1..5 Stops + Smooth Range Slider */}
                    <div className="space-y-2.5 px-1">
                      <div
                        className="grid grid-cols-5 gap-1.5"
                        dir="ltr"
                        aria-label="مستوى التقييم من 1 إلى 5"
                      >
                        {[1, 2, 3, 4, 5].map((val) => {
                          const meta = RATING_LEVELS[val];
                          const selected = rating === val;
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() => {
                                setRating(val);
                                setRatingTouched(true);
                              }}
                              className="py-2 rounded-xl border text-center transition-all flex flex-col items-center gap-0.5"
                              style={{
                                backgroundColor: selected
                                  ? meta.bgSoft
                                  : "transparent",
                                borderColor: selected
                                  ? meta.color
                                  : "rgba(148,163,184,0.25)",
                                transform: selected ? "scale(1.04)" : "scale(1)",
                              }}
                            >
                              <span className="text-lg leading-none">
                                {meta.emoji}
                              </span>
                              <span
                                className="text-[10px] font-extrabold"
                                style={{
                                  color: selected ? meta.color : undefined,
                                }}
                              >
                                {val}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div dir="ltr" className="px-1">
                        <input
                          type="range"
                          min={1}
                          max={5}
                          step={1}
                          value={rating}
                          onChange={(e) => {
                            setRating(Number(e.target.value));
                            setRatingTouched(true);
                          }}
                          aria-label="شريط تقييم التجربة"
                          className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-slate-200 dark:bg-white/15 accent-brand-orange"
                          style={{ accentColor: currentRatingMeta.color }}
                        />
                      </div>
                    </div>

                    {/* Optional Comment Box */}
                    <div>
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="أضف تعليقك أو اقتراحك (اختياري)..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-navy-900/80 border border-slate-200 dark:border-white/10 text-xs sm:text-sm focus:outline-none focus:border-brand-orange resize-none"
                      />
                    </div>

                    {feedbackError && (
                      <p className="text-xs font-bold text-rose-500 text-center">
                        {feedbackError}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleSubmitRating}
                        className="flex-1 py-3 rounded-xl font-extrabold text-xs sm:text-sm text-white flex items-center justify-center gap-1.5 shadow-md transition hover:opacity-95 disabled:opacity-60"
                        style={{
                          backgroundColor: ratingTouched
                            ? currentRatingMeta.color
                            : accentColor,
                        }}
                      >
                        <Send className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {submitting ? "جارٍ الإرسال..." : "إرسال التقييم"}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={onCloseAfterThankYou}
                        className="px-4 py-3 rounded-xl font-bold text-xs sm:text-sm border border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition"
                      >
                        تخطي
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Subtle Footer Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCopyInvoice}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-brand-orange transition"
                  >
                    {copiedInvoice ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="text-emerald-500">تم نسخ الفاتورة</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ الفاتورة احتياطياً</span>
                      </>
                    )}
                  </button>

                  {onRestoreOrder && (
                    <button
                      type="button"
                      onClick={() => {
                        onCloseAfterThankYou();
                        onRestoreOrder();
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-brand-orange transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>استعادة السلة</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onCloseAfterThankYou}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold border border-slate-200 dark:border-white/15 hover:border-brand-orange/60 transition"
                >
                  <Utensils className="w-3.5 h-3.5 text-brand-orange" />
                  <span>العودة إلى المنيو</span>
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );

  return createPortal(content, document.body);
}
