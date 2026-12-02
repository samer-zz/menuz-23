"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, Home, UtensilsCrossed } from "lucide-react";
import { MenuzLogo } from "@/components/ui/brand-logo";
import { listCachedTenantMenus } from "@/lib/offline-store";
import { formatArabicDate } from "@/lib/utils";

export default function OfflinePage() {
  const [cachedMenus, setCachedMenus] = useState<
    Array<{
      tenantId: string;
      slug: string;
      nameAr: string;
      updatedAt: number;
      itemsCount: number;
    }>
  >([]);

  useEffect(() => {
    listCachedTenantMenus()
      .then((list) => setCachedMenus(list))
      .catch(() => {});
  }, []);

  return (
    <main className="min-h-[100dvh] flex items-center justify-center p-4 sm:p-6 menuz-grid-bg">
      <div className="max-w-md w-full rounded-3xl p-6 sm:p-8 text-center space-y-6 glass-panel">
        <div className="flex justify-center">
          <MenuzLogo height={48} />
        </div>
        <div className="w-16 h-16 mx-auto rounded-2xl bg-brand-orange/15 border border-brand-orange/30 flex items-center justify-center">
          <WifiOff className="w-8 h-8 text-brand-orange" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold">أنت غير متصل بالإنترنت</h1>
          <p className="text-sm text-slate-500 dark:text-slate-300 leading-relaxed">
            تعذر الاتصال بالشبكة حالياً. إذا زرت أي منيو سابقاً ستجده محفوظاً
            أدناه للتصفح دون اتصال، أو يمكنك إعادة المحاولة فور عودة الشبكة.
          </p>
        </div>

        {cachedMenus.length > 0 ? (
          <div className="text-right space-y-2">
            <p className="text-xs font-extrabold text-brand-orange">
              القوائم المحفوظة على جهازك:
            </p>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {cachedMenus.map((m) => (
                <Link
                  key={m.tenantId}
                  href={`/m/${m.slug}`}
                  className="flex items-center justify-between gap-3 rounded-2xl p-3 border border-navy-700/15 dark:border-white/10 bg-white/60 dark:bg-white/5 hover:border-brand-orange/60 transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UtensilsCrossed className="w-4 h-4 text-brand-orange shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">{m.nameAr}</p>
                      <p className="text-[11px] text-slate-400">
                        آخر مزامنة: {formatArabicDate(m.updatedAt)}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-brand-orange shrink-0">
                    فتح ({m.itemsCount})
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl p-3.5 text-xs bg-slate-100 dark:bg-white/5 border border-navy-700/10 dark:border-white/10 text-slate-500 dark:text-slate-300">
            لا توجد نسخة منيو محفوظة محلياً لهذا الجهاز بعد. تصفح أي منيو مرة
            واحدة أثناء الاتصال ليُحفظ تلقائياً.
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold bg-orange-gradient text-white shadow-orange-glow"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة المحاولة</span>
          </button>
          <Link
            href="/"
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold border border-navy-700/20 dark:border-white/15"
          >
            <Home className="w-4 h-4 text-brand-orange" />
            <span>الرئيسية</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
