"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  QrCode,
  Sparkles,
  Wallet,
  Bell,
  BellRing,
  BarChart3,
  Palette,
  ArrowLeft,
  CheckCircle2,
  Smartphone,
  ShieldCheck,
  Zap,
  Gift,
  Eye,
  MessageSquare,
  SlidersHorizontal,
  LayoutDashboard,
  LayoutGrid,
  List,
  Plus,
  Loader2,
  Phone,
} from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { PwaInstallButton } from "@/components/pwa/install-button";
import {
  MenuzLogo,
  MenuzMonogram,
  SamerzLogo,
  MenuzGeometricAccent,
} from "@/components/ui/brand-logo";
import { useApp } from "@/components/providers/theme-provider";
import { arDictionary } from "@/lib/i18n/ar";
import { cn } from "@/lib/utils";

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, delay: i * 0.07, ease: "easeOut" as const },
  }),
};

interface InteractivePreviewItem {
  id: string;
  name: string;
  cat: string;
  subtitle: string;
  price: number;
  originalPrice?: number;
  startingFrom?: boolean;
  badge: string;
  optionTag?: string;
  imageUrl: string;
}

const interactivePreviewItems: InteractivePreviewItem[] = [
  {
    id: "smash-burger",
    name: "برجر سماش كلاسيك دبل",
    cat: "وجبات سريعة",
    subtitle: "إضافات اختيارية: جبن شيدر • صوص ترافل",
    price: 1800,
    badge: "🔥 الأكثر طلباً",
    imageUrl: "/demo-menu/burger-classic.webp",
  },
  {
    id: "mango-juice",
    name: "عصير مانجو طبيعي",
    cat: "مشروبات",
    subtitle: "الأحجام: صغير • وسط • كبير",
    price: 500,
    startingFrom: true,
    badge: "⭐ متعدد الأحجام",
    optionTag: "اختر الحجم",
    imageUrl: "/demo-menu/mango-juice.webp",
  },
  {
    id: "hibiscus-flavors",
    name: "كركديه مثلج بالنكهات",
    cat: "مشروبات",
    subtitle: "النكهات: خوخ • توت • كرز • أناناس",
    price: 600,
    badge: "🆕 متعدد النكهات",
    optionTag: "اختر النكهة",
    imageUrl: "/demo-menu/hibiscus-tea.webp",
  },
  {
    id: "berry-cheesecake",
    name: "تشيز كيك توت بري",
    cat: "حلويات",
    subtitle: "طبقة جبن كريمية غنية مع صوص التوت",
    price: 1400,
    badge: "✨ مميز",
    imageUrl: "/demo-menu/cheesecake-berries.webp",
  },
];

const whyFeatures = [
  {
    icon: QrCode,
    title: "منيو QR فوري وتطبيق PWA مستقل",
    desc: "يفتح المنيو فور مسح الكود، مع إمكانية تثبيته كتطبيق مستقل باسم وشعار مطعمك الكامل على شاشة هاتف العميل.",
  },
  {
    icon: SlidersHorizontal,
    title: "أحجام ونكهات وإضافات احترافية",
    desc: "دعم مرن للأصناف ذات السعر الثابت أو متعددة الأحجام والنكهات والإضافات الاختيارية مع حساب فوري للسعر.",
  },
  {
    icon: MessageSquare,
    title: "إرسال الطلب عبر WhatsApp أو SMS",
    desc: "تُجهّز الفاتورة التفصيلية تلقائياً ويرسلها العميل مباشرة إلى مطعمك عبر واتساب أو الرسائل النصية القصيرة (SMS).",
  },
  {
    icon: Wallet,
    title: "نقداً أو عبر المحافظ الإلكترونية",
    desc: "دعم الدفع عند الاستلام أو التحويل عبر المحافظ المحلية مع نسخ رقم الحساب وإرفاق صورة التحويل عبر واتساب بدون عمولة.",
  },
  {
    icon: LayoutDashboard,
    title: "لوحة تحكم سحابية مستقرة وسهلة",
    desc: "إدارة الأقسام وترتيبها والأصناف والأسعار والعروض المجدولة والإشعارات الفورية من أي جوال أو حاسوب بواجهة عربية احترافية.",
  },
  {
    icon: BellRing,
    title: "عروض مجدولة وإشعارات لحظية وWeb Push",
    desc: "أرسل تنبيهات العروض والأصناف الجديدة لعملائك المشتركين داخل المنيو أو عبر المتصفح مع تحكم كامل بجدولة الإطلاق والانتهاء.",
  },
  {
    icon: BarChart3,
    title: "إحصائيات دقيقة وأوقات الذروة",
    desc: "تابع مسحات المنيو، الطلبات المرسلة، مرات تثبيت التطبيق، وأوقات الذروة حسب المنطقة الزمنية لنشاطك.",
  },
  {
    icon: ShieldCheck,
    title: "عزل أمني صارم وتصفح دون اتصال",
    desc: "بنية متعددة الجهات بعزل تام لبيانات كل مطعم، ضغط ذكي للصور، وتصفح سلس للمنيو والسلة حتى عند انقطاع الإنترنت.",
  },
];

const steps = [
  {
    num: "01",
    title: "نجهّز هويتك وقائمتك",
    desc: "نضبط شعارك الكامل، ألوان علامتك، الأقسام، الأحجام والنكهات، المحافظ الإلكترونية، وأرقام الاستقبال عبر WhatsApp وSMS.",
  },
  {
    num: "02",
    title: "يمسح العميل الكود ويتصفح براحته",
    desc: "يستعرض عملاؤك الأصناف بالعرض المفضل لديهم (بطاقات، قائمة، أو كلاسيكي) ويخصصون الأحجام والإضافات حتى مع ضعف الاتصال.",
  },
  {
    num: "03",
    title: "تصلك الفاتورة عبر WhatsApp أو SMS",
    desc: "يرسل العميل فاتورته المنسقة مباشرة إلى واتساب المطعم أو كرسالة نصية SMS شاملة الأصناف وطريقة الدفع والعنوان.",
  },
];

export function LandingView() {
  const router = useRouter();
  const { toast } = useApp();
  const [demoLoading, setDemoLoading] = useState(false);
  const [previewMode, setPreviewMode] = useState<"cards" | "list">("cards");
  const [previewCartCount, setPreviewCartCount] = useState<number>(1);
  const [previewItemQtys, setPreviewItemQtys] = useState<Record<string, number>>({
    "smash-burger": 1,
  });

  function handlePreviewAdd(item: InteractivePreviewItem) {
    setPreviewCartCount((c) => c + 1);
    setPreviewItemQtys((prev) => ({
      ...prev,
      [item.id]: (prev[item.id] || 0) + 1,
    }));
    toast(`تمت إضافة «${item.name}» لمعاينة السلة`, "success");
  }

  async function handleOpenDemo() {
    setDemoLoading(true);
    try {
      const res = await fetch("/api/demo/ensure", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.url) {
        toast("جارٍ فتح المنيو التجريبي التفاعلي...", "success");
        router.push(data.url);
        return;
      }
      router.push("/m/demo");
    } catch {
      router.push("/m/demo");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col overflow-x-hidden">
      <Navbar />

      {/* ==================== MOBILE-FIRST HERO SECTION ==================== */}
      <section className="relative overflow-hidden pt-5 pb-12 sm:pt-12 sm:pb-20 lg:pt-16 lg:pb-24 menuz-grid-bg">
        <div className="pointer-events-none absolute -top-24 -right-24 w-72 sm:w-96 h-72 sm:h-96 rounded-full bg-brand-orange/15 blur-3xl" />
        <div className="pointer-events-none absolute top-36 -left-24 w-72 sm:w-96 h-72 sm:h-96 rounded-full bg-navy-500/20 blur-3xl" />
        <MenuzGeometricAccent className="hidden sm:block absolute top-10 left-8 w-56 h-56 lg:w-72 lg:h-72" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Hero Copy — Mobile-First Hierarchy */}
            <motion.div
              initial="hidden"
              animate="visible"
              variants={fadeUp}
              className="lg:col-span-7 space-y-5 sm:space-y-6 text-right"
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-brand-orange/30 bg-brand-orange/10 text-brand-orange text-[11px] sm:text-xs font-bold">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>شركة سامرز للحلول الذكية</span>
                  <span className="opacity-50">•</span>
                  <span>{arDictionary.brand.nameEn}</span>
                </div>

                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 text-[11px] sm:text-xs font-extrabold">
                  <Gift className="w-3.5 h-3.5 shrink-0" />
                  <span>أول منيو مجاناً لمدة شهر</span>
                </div>
              </div>

              <h1 className="text-[1.85rem] leading-[1.22] sm:text-5xl lg:text-[3.5rem] font-extrabold tracking-tight">
                <span className="block text-slate-900 dark:text-white">
                  منيو رقمي ذكي وتفاعلي
                </span>
                <span className="menuz-gradient-text block mt-1.5">
                  امسح .. اطلب .. واستمتع
                </span>
              </h1>

              <p className="text-sm sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                منصة <strong>مينوز | MENUZ</strong> تمنح مطعمك أو كافيهك قائمة
                طعام رقمية فاخرة وتطبيقاً مستقلاً قابلاً للتثبيت، مع أنماط عرض
                متعددة، دعم الأحجام والنكهات والإضافات، وإرسال الفاتورة مباشرة
                عبر{" "}
                <strong className="text-slate-900 dark:text-white">
                  WhatsApp أو الرسائل النصية (SMS)
                </strong>{" "}
                دون أي عمولة على مبيعاتك.
              </p>

              {/* Primary Mobile-First CTAs */}
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleOpenDemo}
                  disabled={demoLoading}
                  className="inline-flex items-center justify-center gap-2.5 rounded-2xl px-6 py-3.5 sm:py-4 text-sm sm:text-base font-extrabold bg-orange-gradient text-white shadow-orange-glow hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-70"
                >
                  {demoLoading ? (
                    <Loader2 className="w-5 h-5 shrink-0 animate-spin" />
                  ) : (
                    <Eye className="w-5 h-5 shrink-0" />
                  )}
                  <span>
                    {demoLoading
                      ? "جارٍ فتح المنيو التجريبي..."
                      : "جرّب المنيو التجريبي الآن"}
                  </span>
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                </button>

                <Link
                  href="/contact?trial=1"
                  className="inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3.5 sm:py-4 text-sm sm:text-base font-bold border border-navy-700/20 dark:border-white/15 bg-white/80 dark:bg-white/5 hover:border-brand-orange/60 transition-all"
                >
                  <Gift className="w-4 h-4 text-brand-orange shrink-0" />
                  <span>احصل على شهر مجاني لمطعمك</span>
                </Link>

                <PwaInstallButton
                  tenantName="مينوز | MENUZ"
                  variant="outline"
                  label="ثبّت تطبيق مينوز"
                  className="justify-center px-6 py-3.5 sm:py-4 text-sm sm:text-base font-bold"
                />
              </div>

              {/* Quick Scannable Trust Chips */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-4 pt-1 text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-1.5 rounded-xl px-2.5 py-2 sm:p-0 bg-white/60 dark:bg-white/[0.04] sm:bg-transparent border border-navy-700/10 dark:border-white/10 sm:border-0">
                  <CheckCircle2 className="w-4 h-4 text-brand-orange shrink-0" />
                  <span className="truncate">بدون عمولة على الطلبات</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-xl px-2.5 py-2 sm:p-0 bg-white/60 dark:bg-white/[0.04] sm:bg-transparent border border-navy-700/10 dark:border-white/10 sm:border-0">
                  <CheckCircle2 className="w-4 h-4 text-brand-orange shrink-0" />
                  <span className="truncate">فاتورة WhatsApp أو SMS</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-xl px-2.5 py-2 sm:p-0 bg-white/60 dark:bg-white/[0.04] sm:bg-transparent border border-navy-700/10 dark:border-white/10 sm:border-0">
                  <CheckCircle2 className="w-4 h-4 text-brand-orange shrink-0" />
                  <span className="truncate">تثبيت كتطبيق PWA مستقل</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-xl px-2.5 py-2 sm:p-0 bg-white/60 dark:bg-white/[0.04] sm:bg-transparent border border-navy-700/10 dark:border-white/10 sm:border-0">
                  <Palette className="w-4 h-4 text-brand-orange shrink-0" />
                  <span className="truncate">هوية وألوان مطعمك 100%</span>
                </div>
              </div>
            </motion.div>

            {/* Interactive Live Menu Preview Card (View Mode Toggle + Interactive Cart Counter) */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12 }}
              className="lg:col-span-5 flex justify-center"
            >
              <div className="relative w-full max-w-[390px] sm:max-w-[420px]">
                <div className="absolute -inset-3 rounded-[2.4rem] bg-gradient-to-tr from-brand-orange/30 via-navy-500/20 to-brand-amber/20 blur-2xl" />
                <div className="relative rounded-[2.2rem] p-4 sm:p-5 border border-white/15 bg-gradient-to-b from-[#0B2D5B] to-[#040E21] text-white shadow-2xl space-y-3.5 overflow-hidden">
                  <div className="pointer-events-none absolute -top-10 -left-10 w-36 h-36 rounded-full bg-brand-orange/15 blur-2xl" />

                  {/* Simulated Top Bar */}
                  <div className="flex items-center justify-between pb-3 border-b border-white/10">
                    <MenuzLogo forceTheme="dark" height={28} />
                    <div className="flex items-center gap-1.5">
                      <span
                        className="p-1.5 rounded-lg bg-white/10 relative"
                        title="إشعارات العروض الحية"
                      >
                        <Bell className="w-3.5 h-3.5 text-brand-amber" />
                        <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-brand-orange animate-pulse" />
                      </span>
                      <span className="px-2.5 py-1 rounded-full text-[10px] sm:text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        معاينة تفاعلية
                      </span>
                    </div>
                  </div>

                  {/* Interactive View-Mode Switcher (Cards / List) */}
                  <div className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-white/5 border border-white/10">
                    <span className="text-[11px] font-bold text-slate-300">
                      جرّب تبديل العرض:
                    </span>
                    <div
                      className="flex items-center gap-1"
                      role="group"
                      aria-label="تبديل عرض المعاينة"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewMode("cards")}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition",
                          previewMode === "cards"
                            ? "bg-orange-gradient text-white shadow-sm"
                            : "text-slate-300 hover:bg-white/10"
                        )}
                      >
                        <LayoutGrid className="w-3 h-3" />
                        <span>بطاقات</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode("list")}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition",
                          previewMode === "list"
                            ? "bg-orange-gradient text-white shadow-sm"
                            : "text-slate-300 hover:bg-white/10"
                        )}
                      >
                        <List className="w-3 h-3" />
                        <span>قائمة</span>
                      </button>
                    </div>
                  </div>

                  {/* Interactive Demo Menu Items */}
                  {previewMode === "cards" ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      {interactivePreviewItems.map((item) => {
                        const qty = previewItemQtys[item.id] || 0;
                        return (
                          <div
                            key={item.id}
                            className="rounded-2xl p-2.5 bg-white/[0.07] border border-white/10 hover:border-brand-orange/45 transition flex flex-col justify-between gap-2.5"
                          >
                            <div className="relative h-20 sm:h-24 w-full overflow-hidden rounded-xl bg-white/5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-brand-orange/20 text-brand-amber font-bold truncate">
                                  {item.badge}
                                </span>
                                {qty > 0 && (
                                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-brand-orange text-white text-[10px] font-black flex items-center justify-center shrink-0">
                                    {qty}
                                  </span>
                                )}
                              </div>
                              <p className="font-extrabold text-xs sm:text-[13px] leading-snug line-clamp-1">
                                {item.name}
                              </p>
                              <p className="text-[10px] text-slate-300 line-clamp-2 leading-relaxed">
                                {item.subtitle}
                              </p>
                            </div>

                            <div className="flex items-end justify-between gap-1.5 pt-1 border-t border-white/10">
                              <div className="min-w-0">
                                {item.startingFrom && (
                                  <span className="block text-[9px] text-slate-300 leading-none mb-0.5">
                                    يبدأ من
                                  </span>
                                )}
                                <span className="font-black text-xs text-brand-amber">
                                  {item.price.toLocaleString("en-US")} ر.ي
                                </span>
                                {item.originalPrice && (
                                  <span className="block text-[9px] line-through text-slate-400 leading-none">
                                    {item.originalPrice.toLocaleString("en-US")}{" "}
                                    ر.ي
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => handlePreviewAdd(item)}
                                aria-label={`إضافة ${item.name}`}
                                className="h-7 px-2 rounded-xl bg-orange-gradient text-white text-[10px] font-extrabold flex items-center justify-center gap-0.5 hover:scale-105 active:scale-95 transition shrink-0"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>{item.optionTag ? "خيارات" : "أضف"}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {interactivePreviewItems.map((item) => {
                        const qty = previewItemQtys[item.id] || 0;
                        return (
                          <div
                            key={item.id}
                            className="rounded-2xl px-3 py-2.5 bg-white/[0.06] border border-white/10 hover:border-brand-orange/45 transition flex items-center justify-between gap-2.5"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.imageUrl}
                              alt=""
                              loading="lazy"
                              className="h-12 w-12 shrink-0 rounded-xl object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[9px] px-2 py-0.5 rounded-full bg-brand-orange/20 text-brand-amber font-bold shrink-0">
                                  {item.badge}
                                </span>
                                <span className="text-[10px] text-slate-400 truncate">
                                  {item.cat}
                                </span>
                              </div>
                              <p className="font-extrabold text-xs sm:text-sm mt-0.5 truncate">
                                {item.name}
                              </p>
                              <p className="text-[10px] text-slate-300 truncate">
                                {item.subtitle}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-left">
                                {item.startingFrom && (
                                  <span className="block text-[9px] text-slate-300 leading-none">
                                    يبدأ من
                                  </span>
                                )}
                                <span className="font-black text-xs text-brand-amber">
                                  {item.price.toLocaleString("en-US")} ر.ي
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handlePreviewAdd(item)}
                                aria-label={`إضافة ${item.name}`}
                                className="relative w-7 h-7 rounded-xl bg-orange-gradient text-white flex items-center justify-center hover:scale-105 active:scale-95 transition"
                              >
                                <Plus className="w-4 h-4" />
                                {qty > 0 && (
                                  <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-white text-navy-950 text-[9px] font-black flex items-center justify-center">
                                    {qty}
                                  </span>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Simulated Live Cart Counter + Open Full Demo CTA */}
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={handleOpenDemo}
                      disabled={demoLoading}
                      className="w-full rounded-2xl px-4 py-3 bg-orange-gradient text-white text-xs sm:text-sm font-extrabold flex items-center justify-between shadow-orange-glow hover:brightness-110 transition disabled:opacity-75"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="px-2 py-0.5 rounded-lg bg-white/20 font-black"
                          aria-label="عدد الأصناف في سلة المعاينة"
                        >
                          {previewCartCount}
                        </span>
                        <Smartphone className="w-4 h-4 shrink-0" />
                        <span>افتح المنيو التجريبي الكامل</span>
                      </span>
                      <ArrowLeft className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ==================== FREE MONTH OFFER BANNER ==================== */}
      <section className="py-6 sm:py-10 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="relative overflow-hidden rounded-3xl bg-navy-gradient border border-brand-orange/35 p-5 sm:p-9 lg:p-11 shadow-navy-deep text-white">
            <div className="pointer-events-none absolute -left-16 -bottom-16 w-64 h-64 rounded-full bg-brand-orange/20 blur-3xl" />
            <div className="relative flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5 sm:gap-6">
              <div className="space-y-2.5 max-w-2xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-orange text-white text-xs font-extrabold">
                  <Gift className="w-3.5 h-3.5 shrink-0" />
                  عرض الإطلاق الخاص للمطاعم والكافيهات
                </span>
                <h2 className="text-xl sm:text-3xl font-extrabold leading-snug">
                  احصل على منيو مطعمك مجاناً لمدة شهر كامل!
                </h2>
                <p className="text-slate-200 text-xs sm:text-base leading-relaxed">
                  شامل إعداد الهوية البصرية والشعار، إضافة الأقسام والأحجام
                  والنكهات، تفعيل استقبال الطلبات عبر WhatsApp أو SMS، وتسليم
                  رمز QR جاهز للطباعة مع تدريب كامل بدون أي التزام مالي لأول 30
                  يوماً.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-2.5 w-full lg:w-auto shrink-0">
                <Link
                  href="/contact?trial=1"
                  className="inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-extrabold bg-orange-gradient text-white shadow-orange-glow hover:scale-[1.01] transition"
                >
                  <span>احجز شهرك المجاني الآن</span>
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                </Link>
                <button
                  type="button"
                  onClick={handleOpenDemo}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-bold bg-white/10 hover:bg-white/15 border border-white/20 text-white transition"
                >
                  <Eye className="w-4 h-4 text-brand-amber shrink-0" />
                  <span>شاهد المنيو التجريبي</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== WHY MENUZ ==================== */}
      <section className="py-12 sm:py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-9 sm:mb-14 space-y-2.5">
            <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/25">
              لماذا مينوز | MENUZ؟
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold leading-tight">
              كل ما يحتاجه مطعمك في منصة سحابية واحدة
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-base leading-relaxed">
              صممنا مينوز خصيصاً ليلائم احتياجات المطاعم والكافيهات الحديثة
              بسرعة فائقة على الجوال وتجربة مستخدم عربية أصيلة ترفع مبيعاتك.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {whyFeatures.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <motion.div
                  key={feat.title}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true, amount: 0.15 }}
                  custom={idx}
                  variants={fadeUp}
                  className="group rounded-2xl p-5 sm:p-6 glass-panel menuz-fold-pattern hover:border-brand-orange/50 transition-all duration-300"
                >
                  <div className="flex items-start sm:block gap-3.5">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-brand-orange/12 border border-brand-orange/25 flex items-center justify-center sm:mb-4 shrink-0 group-hover:scale-105 transition-transform">
                      <Icon className="w-5 h-5 sm:w-6 sm:h-6 text-brand-orange" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-base sm:text-lg font-extrabold mb-1.5">
                        {feat.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {feat.desc}
                      </p>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== HOW IT WORKS ==================== */}
      <section className="py-12 sm:py-20 px-4 sm:px-6 lg:px-8 bg-slate-100/70 dark:bg-navy-900/40 border-y border-navy-700/10 dark:border-white/5">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-9 sm:mb-14 space-y-2.5">
            <span className="inline-flex items-center px-4 py-1.5 rounded-full text-xs font-bold bg-brand-orange/15 text-brand-orange border border-brand-orange/25">
              بسيط وسريع
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold">
              كيف يعمل نظام مينوز؟
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-8">
            {steps.map((s) => (
              <div
                key={s.num}
                className="relative rounded-2xl p-5 sm:p-7 glass-panel overflow-hidden"
              >
                <span className="text-4xl sm:text-5xl font-extrabold text-brand-orange/15 absolute top-3 left-5 select-none">
                  {s.num}
                </span>
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-orange-gradient text-white font-extrabold text-sm flex items-center justify-center mb-3.5 shadow-orange-glow">
                  {s.num}
                </div>
                <h3 className="text-base sm:text-xl font-extrabold mb-1.5">
                  {s.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {s.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== SAMERZ DEVELOPER ATTRIBUTION & LAUNCH CARD ==================== */}
      <section className="py-12 sm:py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto rounded-3xl p-6 sm:p-10 glass-panel border border-navy-700/15 dark:border-white/10 relative overflow-hidden">
          <div className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-brand-orange/10 blur-3xl" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative">
            <div className="lg:col-span-8 space-y-4 text-center lg:text-right">
              <div className="inline-flex items-center gap-3 rounded-2xl px-4 py-2.5 bg-navy-950 text-white border border-white/10">
                <SamerzLogo size={42} forceLightOnDark />
                <div className="text-right">
                  <p className="text-[11px] text-brand-amber font-bold flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>الجهة المطورة والمالكة للمنصة</span>
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold">
                    شركة سامرز للحلول الذكية | Samerz Smart Solutions
                  </p>
                </div>
              </div>

              <h3 className="text-xl sm:text-3xl font-extrabold leading-snug">
                نبني أنظمة سحابية ذكية تواكب طموح قطاع الضيافة والمطاعم
              </h3>
              <p className="text-xs sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl mx-auto lg:mx-0">
                تلتزم <strong>شركة سامرز للحلول الذكية</strong> بتقديم حلول
                برمجية وسحابية موثوقة تجمع بين الهندسة الدقيقة، الأمان العالي،
                وجمال التجربة البصرية لتمكين المطاعم والكافيهات في اليمن
                والمنطقة من التحول الرقمي بتكلفة ذكية وجودة عالمية.
              </p>

              <div className="pt-2 flex flex-wrap justify-center lg:justify-start items-center gap-3">
                <Link
                  href="/contact"
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold bg-orange-gradient text-white shadow-orange-glow hover:brightness-110 transition"
                >
                  <span>احجز عرضاً توضيحياً</span>
                  <ArrowLeft className="w-4 h-4" />
                </Link>
                <Link
                  href="/services"
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold border border-navy-700/15 dark:border-white/15 hover:border-brand-orange/60 transition"
                >
                  <Zap className="w-4 h-4 text-brand-orange" />
                  <span>استعرض جميع المزايا</span>
                </Link>
                <Link
                  href="/about"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-brand-orange hover:underline px-2 py-1"
                >
                  <span>اقرأ المزيد عن سامرز</span>
                  <ArrowLeft className="w-4 h-4" />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-4 flex justify-center">
              <div className="w-full max-w-xs p-6 sm:p-7 rounded-3xl bg-brand-gradient border border-white/10 flex flex-col items-center gap-3.5 text-center shadow-2xl text-white">
                <MenuzMonogram forceTheme="dark" size={64} />
                <p className="font-extrabold text-base sm:text-lg">
                  جاهز للانطلاق خلال ساعات
                </p>
                <p className="text-xs text-slate-300 leading-relaxed">
                  نقوم بإعداد هويتك وأقسامك وأصنافك وتسليمك حساب الإدارة ورمز
                  الـ QR جاهزاً للطباعة، مع شهرك الأول مجاناً.
                </p>
                <a
                  href="tel:776951100"
                  dir="ltr"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 border border-white/15 text-brand-amber font-mono font-bold text-sm hover:bg-white/15 transition"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>776951100</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
