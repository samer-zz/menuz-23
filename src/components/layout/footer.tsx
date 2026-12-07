"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpLeft,
  Check,
  Copy,
  Gift,
  Instagram,
  MapPin,
  MessageCircle,
  Phone,
} from "lucide-react";
import { MenuzLogo, SamerzLogo } from "@/components/ui/brand-logo";
import { PwaInstallButton } from "@/components/pwa/install-button";
import { useApp } from "@/components/providers/theme-provider";
import { copyTextToClipboard } from "@/lib/clipboard";
import { arDictionary } from "@/lib/i18n/ar";

export function Footer() {
  const { toast } = useApp();
  const [copiedField, setCopiedField] = useState<"phone" | "location" | null>(
    null
  );

  async function copyValue(value: string, field: "phone" | "location") {
    const copied = await copyTextToClipboard(value);
    if (!copied) {
      toast("تعذر النسخ في هذا المتصفح، يمكنك تحديد النص ونسخه يدوياً", "error");
      return;
    }
    setCopiedField(field);
    window.setTimeout(() => setCopiedField(null), 1800);
    toast(field === "phone" ? "تم نسخ رقم التواصل" : "تم نسخ العنوان", "success");
  }

  const instagram = arDictionary.brand.instagram;
  const instagramUrl = instagram.startsWith("http")
    ? instagram
    : `https://instagram.com/${instagram.replace(/^@/, "")}`;
  const whatsappUrl = `https://wa.me/${arDictionary.brand.supportWhatsapp}`;

  return (
    <footer className="relative overflow-hidden border-t border-navy-700/10 bg-slate-100/70 dark:border-white/10 dark:bg-[#030B1A]">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-orange/50 to-transparent" />
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="grid grid-cols-1 gap-9 sm:grid-cols-2 lg:grid-cols-12 lg:gap-10">
          {/* MENUZ / SAMERZ identity */}
          <div className="space-y-5 sm:col-span-2 lg:col-span-5">
            <MenuzLogo height={46} />
            <p className="max-w-md text-sm leading-relaxed text-navy-600 dark:text-slate-300">
              منصة <strong className="text-brand-orange">مينوز | MENUZ</strong>{" "}
              للمنيوهات الرقمية التفاعلية عبر رمز QR، من تطوير شركة سامرز
              للحلول الذكية للمطاعم والكافيهات في اليمن.
            </p>
            <div className="inline-flex max-w-full items-center gap-3 rounded-2xl px-4 py-3 glass-card">
              <SamerzLogo size={38} />
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  فكرة وتصميم وبرمجة
                </p>
                <p className="text-sm font-bold text-navy-700 dark:text-white">
                  شركة سامرز للحلول الذكية
                </p>
                <p className="text-[10px] font-semibold tracking-wide text-brand-orange">
                  SAMERZ SMART SOLUTIONS
                </p>
              </div>
            </div>
          </div>

          {/* Safe, current application routes */}
          <div className="space-y-4 lg:col-span-3">
            <h2 className="text-sm font-bold text-navy-700 dark:text-white">
              روابط المنصة
            </h2>
            <ul className="grid grid-cols-1 gap-y-2.5 text-sm text-navy-600 dark:text-slate-300">
              {[
                { href: "/", label: "الرئيسية" },
                { href: "/m/demo", label: "تجربة المنيو التجريبي" },
                { href: "/about", label: "من نحن" },
                { href: "/services", label: "الخدمات والمميزات" },
                { href: "/faq", label: "الأسئلة الشائعة" },
                { href: "/contact", label: "اتصل بنا واطلب الخدمة" },
                // Keep the application's existing authenticated login route; no admin bypass.
                { href: "/login", label: "دخول الإدارة" },
              ].map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-8 items-center gap-1.5 transition hover:text-brand-orange"
                  >
                    <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-brand-orange/70" />
                    <span>{link.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Real support details, copy actions and stored social handles */}
          <div className="space-y-4 lg:col-span-4">
            <h2 className="text-sm font-bold text-navy-700 dark:text-white">
              معلومات وتواصل
            </h2>
            <div className="space-y-2.5 text-sm text-navy-600 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-orange" />
                <span className="min-w-0 flex-1 leading-relaxed">
                  {arDictionary.brand.location}
                </span>
                <button
                  type="button"
                  onClick={() => void copyValue(arDictionary.brand.location, "location")}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-brand-orange transition hover:bg-brand-orange/10"
                  aria-label="نسخ عنوان شركة سامرز"
                  title="نسخ العنوان"
                >
                  {copiedField === "location" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>نسخ</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-brand-orange" />
                <a
                  href={`tel:${arDictionary.brand.supportPhone}`}
                  dir="ltr"
                  className="min-h-8 flex-1 font-mono font-bold hover:text-brand-orange"
                >
                  {arDictionary.brand.supportPhone}
                </a>
                <button
                  type="button"
                  onClick={() => void copyValue(arDictionary.brand.supportPhone, "phone")}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-brand-orange transition hover:bg-brand-orange/10"
                  aria-label="نسخ رقم التواصل"
                  title="نسخ الرقم"
                >
                  {copiedField === "phone" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>نسخ</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-600/20 bg-emerald-600/10 px-3 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-600/15 dark:text-emerald-300"
                aria-label="التواصل مع MENUZ عبر واتساب"
              >
                <MessageCircle className="h-4 w-4" />
                <span>واتساب الدعم</span>
              </a>
              {instagram && (
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-pink-500/20 bg-pink-500/10 px-3 py-2 text-xs font-bold text-pink-700 transition hover:bg-pink-500/15 dark:text-pink-300"
                  aria-label="حساب MENUZ على إنستغرام"
                >
                  <Instagram className="h-4 w-4" />
                  <span>Instagram · {instagram.replace(/^@/, "")}</span>
                </a>
              )}
            </div>

            <PwaInstallButton
              tenantName={arDictionary.brand.nameEn}
              label="تثبيت تطبيق MENUZ"
              variant="outline"
              className="w-full justify-center sm:w-auto"
            />

            <div className="inline-flex items-center gap-2 rounded-xl border border-brand-orange/30 bg-brand-orange/10 px-3.5 py-2 text-xs font-bold text-brand-orange">
              <Gift className="h-4 w-4 shrink-0" />
              <span>أول منيو مجاناً لمدة شهر</span>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-navy-700/10 pt-5 text-center text-xs text-slate-500 dark:border-white/10 dark:text-slate-400 sm:mt-12 sm:flex-row sm:text-right">
          <p>
            شركة سامرز للحلول الذكية — جميع الحقوق محفوظة © {new Date().getFullYear()}
          </p>
          <p className="font-semibold text-brand-orange">
            امسح.. اطلب.. واستمتع • القائمة الرقمية الذكية لتجربة فريدة
          </p>
        </div>
      </div>
    </footer>
  );
}
