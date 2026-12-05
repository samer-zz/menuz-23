"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  QrCode,
  Sparkles,
  Wallet,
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
} from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import {
  MenuzLogo,
  SamerzLogo,
  MenuzGeometricAccent,
} from "@/components/ui/brand-logo";
import { arDictionary } from "@/lib/i18n/ar";

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (i = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, delay: i * 0.07, ease: "easeOut" as const },
  }),
};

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
    desc: "دعم الدفع عند الاستلام أو التحويل عبر المحافظ المحلية مع نسخ رقم الحساب بضغطة واحدة بدون أي عمولة.",
  },
  {
    icon: BellRing,
    title: "عروض مجدولة وإشعارات Web Push",
    desc: "أرسل تنبيهات العروض والأصناف الجديدة لعملائك المشتركين مع تحكم كامل بجدولة الإطلاق وتاريخ الانتهاء.",
  },
  {
    icon: BarChart3,
    title: "إحصائيات دقيقة وأوقات الذروة",
    desc: "تابع مسحات المنيو، الطلبات المرسلة، مرات تثبيت التطبيق، وأوقات الذروة حسب المنطقة الزمنية لنشاطك.",
  },
];

const steps = [
  {
    num: "01",
    title: "نجهّز هويتك وقائمتك",
    desc: "نضبط شعارك الكامل، ألوان علامتك، الأقسام، الأحجام والنكهات، وأرقام الاستقبال عبر WhatsApp وSMS.",
  },
  {
    num: "02",
    title: "يمسح العميل الكود ويختار",
    desc: "يتصفح عملاؤك الأصناف والعروض بسلاسة فائقة، ويخصصون الأحجام والإضافات حتى مع ضعف الاتصال.",
  },
  {
    num: "03",
    title: "تصلك الفاتورة عبر WhatsApp أو SMS",
    desc: "يرسل العميل فاتورته المنسقة مباشرة إلى واتساب المطعم أو كرسالة نصية SMS شاملة الأصناف وطريقة الدفع.",
  },
];

export function LandingView() {
  const router = useRouter();
  const [demoLoading, setDemoLoading] = useState(false);

  async function handleOpenDemo() {
    setDemoLoading(true);
    try {
      await fetch("/api/demo/ensure", { method: "POST" });
    } catch {
      // Proceed to /m/demo directly
    } finally {
      router.push("/m/demo");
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
              <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-full border border-brand-orange/30 bg-brand-orange/10 text-brand-orange text-[11px] sm:text-xs font-bold">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>القائمة الرقمية الذكية.. لتجربة فريدة</span>
                <span className="opacity-50">•</span>
                <span>{arDictionary.brand.nameEn} v5.1</span>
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
                طعام رقمية فاخرة وتطبيقاً مستقلاً قابلاً للتثبيت، مع دعم الأحجام
                والنكهات والإضافات وإرسال الفاتورة مباشرة عبر{" "}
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
                  <Eye className="w-5 h-5 shrink-0" />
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

            {/* Interactive Live Menu Preview Card (Compact & App-Like on Mobile) */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12 }}
              className="lg:col-span-5 flex justify-center"
            >
              <div className="relative w-full max-w-[360px] sm:max-w-[380px]">
                <div className="absolute -inset-3 rounded-[2.25rem] bg-gradient-to-tr from-brand-orange/25 via-navy-500/20 to-brand-amber/20 blur-2xl" />
                <div className="relative rounded-[2rem] p-3.5 sm:p-5 glass-panel border-2 border-navy-700/20 dark:border-white/15 shadow-navy-deep">
                  {/* Mock phone top bar */}
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-navy-700/10 dark:border-white/10">
                    <MenuzLogo height={28} />
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                      معاينة حية • v5.1
                    </span>
                  </div>

                  {/* Mock restaurant card */}
                  <div className="rounded-2xl p-3.5 bg-navy-gradient text-white mb-3 relative overflow-hidden">
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-[11px] text-brand-amber font-bold">
                          نموذج منيو شريك
                        </p>
                        <h3 className="text-base sm:text-lg font-extrabold mt-0.5 truncate">
                          برجر سماش كلاسيك دبل
                        </h3>
                        <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                          إضافات اختيارية: جبن شيدر • صوص ترافل
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-brand-orange text-white text-[11px] font-extrabold shrink-0">
                        الأكثر مبيعاً
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <div>
                        <span className="text-base sm:text-lg font-extrabold text-brand-amber">
                          1,800 ر.ي
                        </span>
                        <span className="text-[11px] line-through text-slate-400 mr-2">
                          2,200 ر.ي
                        </span>
                      </div>
                      <span className="px-3 py-1 rounded-xl bg-white/15 text-[11px] font-bold">
                        + أضف للسلة
                      </span>
                    </div>
                  </div>

                  {/* Multi-size & multi-flavor preview rows */}
                  <div className="space-y-2 mb-3">
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100/80 dark:bg-navy-900/80 border border-navy-700/10 dark:border-white/5">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate">
                          عصير مانجو طبيعي
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          صغير • وسط • كبير
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-extrabold text-brand-orange">
                          يبدأ من 500 ر.ي
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-brand-orange/15 text-brand-orange text-[10px] font-extrabold">
                          اختر الحجم
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100/80 dark:bg-navy-900/80 border border-navy-700/10 dark:border-white/5">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate">
                          كركديه مثلج بالنكهات
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          خوخ • توت • كرز • أناناس
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-extrabold text-brand-orange">
                          600 ر.ي
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-brand-orange/15 text-brand-orange text-[10px] font-extrabold">
                          اختر النكهة
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom action button */}
                  <button
                    type="button"
                    onClick={handleOpenDemo}
                    className="w-full py-3 rounded-xl bg-orange-gradient text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-orange-glow hover:opacity-95 transition"
                  >
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <span>تصفح المنيو التجريبي التفاعلي</span>
                  </button>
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
                  رمز QR جاهز للطباعة مع تدريب كامل.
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
            <span className="text-xs font-extrabold tracking-wider text-brand-orange uppercase">
              لماذا مينوز | MENUZ؟
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold leading-tight">
              كل ما يحتاجه مطعمك في منصة سحابية واحدة
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-base leading-relaxed">
              صممنا مينوز خصيصاً ليلائم احتياجات المطاعم والكافيهات الحديثة
              بسرعة فائقة على الجوال وتجربة مستخدم عربية أصيلة.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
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
                  className="group rounded-2xl p-5 sm:p-6 glass-panel hover:border-brand-orange/50 transition-all duration-300"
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
            <span className="text-xs font-extrabold text-brand-orange">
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

      {/* ==================== SAMERZ DEVELOPER ATTRIBUTION ==================== */}
      <section className="py-12 sm:py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-5xl mx-auto rounded-3xl p-5 sm:p-10 glass-panel border border-navy-700/15 dark:border-white/10">
          <div className="flex flex-col md:flex-row items-center gap-6 sm:gap-8 text-center md:text-right">
            <div className="p-4 sm:p-5 rounded-2xl bg-navy-950 border border-white/10 shrink-0">
              <SamerzLogo size={68} forceLightOnDark />
            </div>
            <div className="space-y-2.5 flex-1">
              <div className="inline-flex items-center gap-2 text-xs font-bold text-brand-orange">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>الجهة المطورة والمالكة للمنصة</span>
              </div>
              <h3 className="text-xl sm:text-2xl font-extrabold">
                شركة سامرز للحلول الذكية | Samerz Smart Solutions
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                نبتكر حلولاً رقمية وسحابية موثوقة تدعم نمو قطاع الضيافة والمطاعم
                والمقاهي بأعلى معايير الأمان، الأداء، وتجربة المستخدم الحديثة.
              </p>
              <div className="pt-1 flex flex-wrap justify-center md:justify-start gap-2.5">
                <Link
                  href="/about"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-brand-orange hover:underline"
                >
                  <span>تعرف أكثر على مينوز وسامرز</span>
                  <ArrowLeft className="w-4 h-4" />
                </Link>
                <span className="text-slate-400">•</span>
                <Link
                  href="/services"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:text-brand-orange"
                >
                  <Zap className="w-4 h-4 text-brand-orange" />
                  <span>استعرض جميع المزايا</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
