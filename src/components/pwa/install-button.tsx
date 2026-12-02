"use client";

import React, { useEffect, useState } from "react";
import {
  Download,
  Smartphone,
  X,
  Share,
  CheckCircle2,
  Sparkles,
  Info,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useApp } from "@/components/providers/theme-provider";
import { MenuzLogo } from "@/components/ui/brand-logo";
import { cn } from "@/lib/utils";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isRunningStandaloneForTenant(tenantSlug?: string): {
  isStandalone: boolean;
  matchesCurrentTenant: boolean;
} {
  if (typeof window === "undefined") {
    return { isStandalone: false, matchesCurrentTenant: false };
  }
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    // @ts-expect-error Safari standalone flag
    window.navigator.standalone === true;

  if (!isStandalone) {
    return { isStandalone: false, matchesCurrentTenant: false };
  }

  if (!tenantSlug) {
    return { isStandalone: true, matchesCurrentTenant: window.location.pathname === "/" };
  }

  const normalized = `/m/${tenantSlug.toLowerCase()}`;
  const currentPath = window.location.pathname.toLowerCase();
  return {
    isStandalone: true,
    matchesCurrentTenant:
      currentPath === normalized || currentPath.startsWith(`${normalized}/`),
  };
}

export function PwaInstallButton({
  className,
  variant = "outline",
  appTitle,
  tenantId,
  tenantSlug,
  label = "تثبيت التطبيق",
}: {
  className?: string;
  variant?: "outline" | "solid" | "subtle";
  appTitle?: string;
  tenantId?: string;
  tenantSlug?: string;
  label?: string;
}) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isCurrentTenantStandalone, setIsCurrentTenantStandalone] =
    useState(false);
  const [isOtherStandalone, setIsOtherStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const { toast } = useApp();

  const installFlagKey = tenantId
    ? `menuz-pwa-installed-${tenantId}`
    : "menuz-pwa-installed-root";

  useEffect(() => {
    if (typeof window === "undefined") return;

    const { isStandalone, matchesCurrentTenant } =
      isRunningStandaloneForTenant(tenantSlug);
    setIsCurrentTenantStandalone(isStandalone && matchesCurrentTenant);
    setIsOtherStandalone(isStandalone && !matchesCurrentTenant);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      try {
        localStorage.setItem(installFlagKey, "1");
      } catch {
        // ignore
      }
      setDeferredPrompt(null);
      setModalOpen(false);
    };

    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [tenantSlug, installFlagKey]);

  // Only hide when opened inside THIS tenant's standalone installed PWA
  if (isCurrentTenantStandalone) return null;

  const triggerNativeInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        try {
          localStorage.setItem(installFlagKey, "1");
        } catch {
          // ignore
        }
        toast(
          appTitle
            ? `تم تثبيت منيو «${appTitle}» كتطبيق مستقل بنجاح!`
            : "تم تثبيت التطبيق بنجاح على جهازك!",
          "success"
        );
        setModalOpen(false);
      }
      setDeferredPrompt(null);
      return;
    }
    setModalOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        className={cn(
          "inline-flex items-center gap-1.5 sm:gap-2 rounded-xl px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer min-h-[40px]",
          variant === "solid" &&
            "bg-orange-gradient text-white shadow-orange-glow hover:brightness-110",
          variant === "outline" &&
            "border border-navy-700/20 dark:border-white/15 bg-white/70 dark:bg-white/5 hover:border-brand-orange/60 text-navy-700 dark:text-white",
          variant === "subtle" &&
            "text-navy-600 dark:text-slate-300 hover:text-brand-orange dark:hover:text-brand-orange bg-transparent",
          className
        )}
      >
        {isIos ? (
          <Smartphone className="w-4 h-4 text-brand-orange shrink-0" />
        ) : (
          <Download className="w-4 h-4 text-brand-orange shrink-0" />
        )}
        <span>{label}</span>
      </button>

      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setModalOpen(false)}
            className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ y: 40, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 40, opacity: 0, scale: 0.97 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] glass-panel bg-white dark:bg-[#071A38] text-navy-700 dark:text-white space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <MenuzLogo height={34} />
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-orange/15 text-brand-orange text-xs font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تطبيق ويب مستقل (PWA)</span>
                </div>
                <h3 className="font-display text-xl font-black">
                  {appTitle
                    ? `ثبّت منيو «${appTitle}» على شاشتك`
                    : "ثبّت تطبيق مينوز على جهازك"}
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-300 leading-relaxed">
                  يُثبّت هذا المنيو بمعرّف ونطاق مستقلين خاصّين به، ليُفتح مباشرة
                  على منيو هذه الجهة بملء الشاشة ويعمل للتصفح دون اتصال.
                </p>
              </div>

              {isOtherStandalone && (
                <div className="rounded-2xl p-3 bg-amber-500/15 border border-amber-500/35 text-xs text-amber-300 flex items-start gap-2">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    أنت تتصفح حالياً من داخل تطبيق آخر مثبت. لتثبيت منيو «
                    {appTitle || "هذه الجهة"}» كتطبيق منفصل، افتح رابطه في
                    المتصفح الرئيسي ثم اختر التثبيت.
                  </span>
                </div>
              )}

              <div className="rounded-2xl p-4 bg-slate-100/90 dark:bg-navy-900/75 border border-navy-700/10 dark:border-white/10 space-y-2.5 text-xs">
                {deferredPrompt ? (
                  <div className="flex items-center gap-2 text-emerald-500 font-bold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>جهازك جاهز للتثبيت المباشر بنقرة واحدة!</span>
                  </div>
                ) : isIos ? (
                  <>
                    <p className="font-bold text-brand-orange flex items-center gap-1.5">
                      <Share className="w-4 h-4" />
                      <span>خطوات التثبيت على iPhone / Safari:</span>
                    </p>
                    <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300">
                      <li>اضغط على أيقونة المشاركة (Share) أسفل المتصفح.</li>
                      <li>مرّر واختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
                      <li>اضغط «إضافة» وسيُنشأ اختصار مستقل لهذا المنيو.</li>
                    </ol>
                  </>
                ) : (
                  <>
                    <p className="font-bold text-brand-orange">
                      خطوات التثبيت على المتصفح:
                    </p>
                    <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300">
                      <li>افتح قائمة المتصفح (⋮) في الزاوية العلوية.</li>
                      <li>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
                      <li>سيحفظ النظام أيقونة واسم هذه الجهة بشكل مستقل.</li>
                    </ol>
                  </>
                )}
              </div>

              <div className="flex gap-2.5">
                {deferredPrompt ? (
                  <button
                    type="button"
                    onClick={triggerNativeInstall}
                    className="flex-1 rounded-xl py-3 text-sm font-extrabold bg-orange-gradient text-white shadow-orange-glow hover:brightness-110 transition"
                  >
                    تثبيت الآن
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="flex-1 rounded-xl py-3 text-sm font-extrabold bg-orange-gradient text-white shadow-orange-glow"
                  >
                    فهمت، شكراً
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export function PwaOnboardingHint({
  tenantId,
  slug,
  appTitle,
  accentColor,
  buttonTextColor,
}: {
  tenantId: string;
  slug: string;
  appTitle: string;
  accentColor: string;
  buttonTextColor: string;
}) {
  const [visible, setVisible] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const { toast } = useApp();

  const storageKey = `menuz-pwa-hint-dismissed-${tenantId || slug}`;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const { isStandalone } = isRunningStandaloneForTenant(slug);
    if (isStandalone) return;

    try {
      if (localStorage.getItem(storageKey)) return;
    } catch {
      return;
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua);
    setIsIos(iosDevice);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    const timer = iosDevice ? setTimeout(() => setVisible(true), 2800) : null;

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      if (timer) clearTimeout(timer);
    };
  }, [slug, storageKey]);

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // ignore
    }
  };

  const handleInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        toast(`تم تثبيت منيو «${appTitle}» كتطبيق مستقل!`, "success");
      }
      dismiss();
      return;
    }
    if (isIos) {
      setShowIosGuide((v) => !v);
    }
  };

  if (!visible || (!deferredPrompt && !isIos)) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 18 }}
        className="max-w-5xl mx-auto px-3 sm:px-6 pt-4"
      >
        <div className="rounded-2xl p-3.5 sm:p-4 glass-panel flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: accentColor, color: buttonTextColor }}
            >
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-extrabold">
                ثبّت منيو «{appTitle}» على شاشتك الرئيسية
              </p>
              <p className="text-slate-500 dark:text-slate-300">
                تطبيق مستقل بملء الشاشة يعمل لتصفح المنيو دون اتصال.
              </p>
              {showIosGuide && (
                <p className="pt-1 font-semibold" style={{ color: accentColor }}>
                  في سفاري: اضغط أيقونة المشاركة (Share) ثم «إضافة إلى الشاشة الرئيسية».
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={handleInstall}
              className="px-3.5 py-2 rounded-xl text-xs font-extrabold transition hover:brightness-110"
              style={{ backgroundColor: accentColor, color: buttonTextColor }}
            >
              {isIos ? "طريقة التثبيت" : "تثبيت الآن"}
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="p-2 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 transition"
              aria-label="إغلاق التلميح"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
