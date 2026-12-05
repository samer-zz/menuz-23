"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  Smartphone,
  Share,
  PlusSquare,
  CheckCircle2,
  X,
  ExternalLink,
} from "lucide-react";
import { sendOrQueueAnalyticsEvent } from "@/lib/offline-store";
import { generateClientUuid } from "@/lib/utils";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __menuzDeferredPrompt?: BeforeInstallPromptEvent | null;
    __menuzDeferredPromptPath?: string | null;
  }
}

function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectEnvironment() {
  if (typeof window === "undefined") {
    return {
      isIos: false,
      isAndroid: false,
      isInAppBrowser: false,
      isChromiumLike: false,
    };
  }
  const ua = window.navigator.userAgent || "";
  const isIos =
    /iphone|ipad|ipod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  const isInAppBrowser =
    /FBAN|FBAV|Instagram|Line\/|Twitter|TikTok|Snapchat|WhatsApp|WV\)/i.test(
      ua
    );
  const isChromiumLike =
    /Chrome|CriOS|Edg|SamsungBrowser|OPR/i.test(ua) && !isIos;
  return { isIos, isAndroid, isInAppBrowser, isChromiumLike };
}

function recordTenantPwaInstallOnce(
  tenantId: string | undefined,
  source: "appinstalled" | "standalone_launch"
) {
  if (typeof window === "undefined" || !tenantId) return;
  const storageKey = `menuz_pwa_installed_v51_${tenantId}`;
  try {
    const existingEventId = localStorage.getItem(storageKey);
    if (existingEventId) return;
    const eventId = generateClientUuid();
    localStorage.setItem(storageKey, eventId);
    void sendOrQueueAnalyticsEvent({
      eventId,
      tenantId,
      eventType: "pwa_install",
      metadata: { install_source: source },
    });
  } catch {
    // Ignore private-mode storage errors
  }
}

export function PwaInstallButton({
  tenantName,
  tenantId,
  accentColor,
  compact = false,
}: {
  tenantName?: string;
  tenantId?: string;
  accentColor?: string;
  compact?: boolean;
}) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [envInfo, setEnvInfo] = useState({
    isIos: false,
    isAndroid: false,
    isInAppBrowser: false,
    isChromiumLike: false,
  });
  const tenantIdRef = useRef(tenantId);
  tenantIdRef.current = tenantId;

  useEffect(() => {
    setMounted(true);
    setEnvInfo(detectEnvironment());

    const currentPath = window.location.pathname;
    if (isStandaloneMode()) {
      setIsInstalled(true);
      // Record standalone launch once per tenant if not already recorded via appinstalled
      recordTenantPwaInstallOnce(tenantId, "standalone_launch");
    }

    // Consume pre-hydration captured prompt ONLY if captured on the exact same path
    if (
      window.__menuzDeferredPrompt &&
      window.__menuzDeferredPromptPath === currentPath
    ) {
      setDeferredPrompt(window.__menuzDeferredPrompt);
    } else if (
      window.__menuzDeferredPromptPath &&
      window.__menuzDeferredPromptPath !== currentPath
    ) {
      window.__menuzDeferredPrompt = null;
      window.__menuzDeferredPromptPath = null;
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEv = e as BeforeInstallPromptEvent;
      window.__menuzDeferredPrompt = promptEv;
      window.__menuzDeferredPromptPath = window.location.pathname;
      setDeferredPrompt(promptEv);
    };

    const handleCustomCaptured = () => {
      if (
        window.__menuzDeferredPrompt &&
        window.__menuzDeferredPromptPath === window.location.pathname
      ) {
        setDeferredPrompt(window.__menuzDeferredPrompt);
      }
    };

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      window.__menuzDeferredPrompt = null;
      setModalOpen(false);
      recordTenantPwaInstallOnce(tenantIdRef.current, "appinstalled");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("menuz:installprompt", handleCustomCaptured);
    window.addEventListener("appinstalled", handleInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("menuz:installprompt", handleCustomCaptured);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, [tenantId]);

  const triggerNativeInstall = useCallback(async () => {
    const activePrompt =
      deferredPrompt ||
      (typeof window !== "undefined" &&
      window.__menuzDeferredPromptPath === window.location.pathname
        ? window.__menuzDeferredPrompt
        : null);

    if (!activePrompt) {
      setModalOpen(true);
      return;
    }

    setIsInstalling(true);
    try {
      await activePrompt.prompt();
      const choice = await activePrompt.userChoice;
      window.__menuzDeferredPrompt = null;
      setDeferredPrompt(null);
      if (choice.outcome === "accepted") {
        setModalOpen(false);
      }
    } catch {
      setModalOpen(true);
    } finally {
      setIsInstalling(false);
    }
  }, [deferredPrompt]);

  if (isInstalled) return null;

  const appTitle = tenantName ? `منيو ${tenantName}` : "تطبيق مينوز";

  const modalContent =
    modalOpen && mounted ? (
      <div
        className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        onClick={() => setModalOpen(false)}
      >
        <div
          className="w-full max-w-md rounded-3xl p-6 bg-white dark:bg-navy-900 border border-navy-700/15 dark:border-white/10 shadow-2xl space-y-5 text-slate-900 dark:text-white"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: accentColor || "#FF7A00" }}
              >
                <Smartphone className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-lg">تثبيت {appTitle}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-300">
                  تطبيق مستقل بأيقونة وهوية {tenantName || "المنيو"} وتصفح دون اتصال
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              aria-label="إغلاق"
              className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {deferredPrompt ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                اضغط الزر أدناه لتثبيت <strong>{appTitle}</strong> كتطبيق مستقل
                مباشرة على شاشتك الرئيسية (بدون شريط المتصفح).
              </p>
              <button
                type="button"
                disabled={isInstalling}
                onClick={triggerNativeInstall}
                className="w-full py-3.5 rounded-xl font-bold text-white shadow-lg transition hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
                style={{ backgroundColor: accentColor || "#FF7A00" }}
              >
                <Download className="w-4 h-4" />
                <span>
                  {isInstalling ? "جارٍ فتح نافذة التثبيت..." : "تثبيت التطبيق الآن"}
                </span>
              </button>
            </div>
          ) : envInfo.isInAppBrowser ? (
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs font-bold leading-relaxed">
                أنت تتصفح حالياً من متصفح داخلي (مثل واتساب أو إنستغرام)، وهو لا
                يدعم تثبيت التطبيقات المستقلة مباشرة.
              </div>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-100 dark:bg-white/5">
                <ExternalLink className="w-5 h-5 text-brand-orange shrink-0" />
                <span>
                  اضغط قائمة الخيارات أعلى الشاشة ثم اختر{" "}
                  <strong>«فتح في Chrome»</strong> أو{" "}
                  <strong>«فتح في Safari»</strong> لتثبيت {appTitle} كتطبيق كامل.
                </span>
              </div>
            </div>
          ) : envInfo.isIos ? (
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-800 dark:text-white">
                لتثبيت {appTitle} كتطبيق مستقل على iPhone أو iPad عبر Safari:
              </p>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-100 dark:bg-white/5">
                <Share className="w-5 h-5 text-brand-orange shrink-0" />
                <span>
                  1. اضغط أيقونة <strong>المشاركة (Share)</strong> في شريط
                  المتصفح السفلي.
                </span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-100 dark:bg-white/5">
                <PlusSquare className="w-5 h-5 text-brand-orange shrink-0" />
                <span>
                  2. اختر{" "}
                  <strong>«إضافة إلى الشاشة الرئيسية» (Add to Home Screen)</strong>.
                </span>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-100 dark:bg-white/5">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                <span>
                  3. اضغط <strong>إضافة (Add)</strong> ليظهر التطبيق بشعار{" "}
                  {tenantName || "المطعم"} الكامل.
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-800 dark:text-white">
                لتثبيت {appTitle} كتطبيق مستقل:
              </p>
              <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-white/5 space-y-2 leading-relaxed">
                <p>
                  1. افتح قائمة المتصفح <strong>(⋮)</strong> في أعلى الشاشة
                  باستخدام متصفح <strong>Google Chrome</strong> أو{" "}
                  <strong>Edge</strong>.
                </p>
                <p>
                  2. اختر <strong>«تثبيت التطبيق» (Install app)</strong> ليتم
                  تثبيته كتطبيق مستقل خاص بـ {tenantName || "المنيو"}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-full py-3 rounded-xl font-bold text-white"
                style={{ backgroundColor: accentColor || "#FF7A00" }}
              >
                حسناً
              </button>
            </div>
          )}
        </div>
      </div>
    ) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (deferredPrompt) {
            void triggerNativeInstall();
          } else {
            setModalOpen(true);
          }
        }}
        disabled={isInstalling}
        className={
          compact
            ? "inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold text-white border border-white/20 backdrop-blur-md transition hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60"
            : "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-lg transition hover:opacity-95 active:scale-[0.98] disabled:opacity-60"
        }
        style={{
          backgroundColor: accentColor || "#FF7A00",
        }}
        title={`تثبيت ${appTitle}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? "تثبيت" : "تثبيت التطبيق"}</span>
      </button>

      {mounted && modalContent ? createPortal(modalContent, document.body) : null}
    </>
  );
}

/**
 * First-visit non-intrusive install banner for tenant menus.
 */
export function PwaOnboardingHint({
  tenantSlug,
  tenantName,
  tenantId,
  accentColor,
}: {
  tenantSlug: string;
  tenantName: string;
  tenantId?: string;
  accentColor: string;
}) {
  const [visible, setVisible] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const storageKey = `menuz_pwa_hint_dismissed_${tenantId || tenantSlug}`;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandaloneMode()) return;
    if (localStorage.getItem(storageKey) === "1") return;

    const env = detectEnvironment();
    setIsIos(env.isIos && !env.isInAppBrowser);

    if (
      window.__menuzDeferredPrompt &&
      window.__menuzDeferredPromptPath === window.location.pathname
    ) {
      setDeferredPrompt(window.__menuzDeferredPrompt);
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      const promptEv = e as BeforeInstallPromptEvent;
      window.__menuzDeferredPrompt = promptEv;
      window.__menuzDeferredPromptPath = window.location.pathname;
      setDeferredPrompt(promptEv);
      setVisible(true);
    };

    const onCustomPrompt = () => {
      if (
        window.__menuzDeferredPrompt &&
        window.__menuzDeferredPromptPath === window.location.pathname
      ) {
        setDeferredPrompt(window.__menuzDeferredPrompt);
        setVisible(true);
      }
    };

    const onInstalled = () => {
      setVisible(false);
      setIosGuideOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("menuz:installprompt", onCustomPrompt);
    window.addEventListener("appinstalled", onInstalled);

    const timer = setTimeout(() => {
      if (
        (window.__menuzDeferredPrompt &&
          window.__menuzDeferredPromptPath === window.location.pathname) ||
        (env.isIos && !env.isInAppBrowser)
      ) {
        setVisible(true);
      }
    }, 3200);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("menuz:installprompt", onCustomPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [storageKey]);

  const dismiss = () => {
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // ignore
    }
    setVisible(false);
    setIosGuideOpen(false);
  };

  const installNow = async () => {
    const activePrompt =
      deferredPrompt ||
      (window.__menuzDeferredPromptPath === window.location.pathname
        ? window.__menuzDeferredPrompt
        : null);
    if (activePrompt) {
      try {
        await activePrompt.prompt();
        await activePrompt.userChoice;
      } catch {
        // ignore
      }
      window.__menuzDeferredPrompt = null;
      setDeferredPrompt(null);
      dismiss();
      return;
    }
    if (isIos) {
      setIosGuideOpen(true);
    }
  };

  if (!visible || (!deferredPrompt && !isIos)) return null;

  return (
    <div className="fixed top-3 inset-x-3 sm:inset-x-auto sm:left-5 sm:w-96 z-40 rounded-2xl p-3.5 bg-navy-950/95 text-white border border-white/15 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center gap-3">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ backgroundColor: accentColor }}
        >
          <Smartphone className="w-5 h-5 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-extrabold truncate">
            ثبّت منيو {tenantName} على هاتفك
          </p>
          <p className="text-[11px] text-slate-300 truncate">
            تطبيق مستقل بشعار المطعم ويعمل حتى بدون إنترنت
          </p>
        </div>
        <button
          type="button"
          onClick={installNow}
          className="px-3 py-1.5 rounded-xl text-xs font-extrabold text-white shrink-0"
          style={{ backgroundColor: accentColor }}
        >
          {deferredPrompt ? "تثبيت" : "الطريقة"}
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="إغلاق"
          className="p-1 rounded-lg text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {iosGuideOpen && (
        <div className="mt-3 pt-2.5 border-t border-white/10 text-[11px] text-slate-200 leading-relaxed">
          اضغط زر <strong>المشاركة (Share)</strong> أسفل متصفح Safari ثم اختر{" "}
          <strong>«إضافة إلى الشاشة الرئيسية»</strong> ليُحفظ كتطبيق مستقل.
        </div>
      )}
    </div>
  );
}
