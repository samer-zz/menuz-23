"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  QrCode,
  Eye,
  Clock,
  TrendingUp,
  Send,
  Smartphone,
  RefreshCw,
  ExternalLink,
  Store,
} from "lucide-react";
import type {
  HourlyBucket,
  MenuItem,
  PlatformAnalyticsSummary,
  TenantAnalyticsSummary,
} from "@/types/database";
import { formatPrice } from "@/lib/utils";

type PeriodKey = "24h" | "7d" | "30d";
type HourlyMetricKey = "scans" | "orders";

const PERIOD_LABELS: Record<PeriodKey, string> = {
  "24h": "آخر 24 ساعة",
  "7d": "آخر 7 أيام",
  "30d": "آخر 30 يوماً",
};

function formatHourSlot(hour: number): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  return `${String(h).padStart(2, "0")}:00`;
}

function normalizeHourlyBuckets(raw?: HourlyBucket[]): HourlyBucket[] {
  const map = new Map<number, number>();
  for (const b of raw ?? []) {
    if (typeof b?.hour === "number") {
      map.set(b.hour, Math.max(0, Number(b.count) || 0));
    }
  }
  return Array.from({ length: 24 }, (_, hr) => ({
    hour: hr,
    count: map.get(hr) ?? 0,
  }));
}

export function AnalyticsCharts({
  initialSummary,
  scope = "tenant",
  tenantId,
  items,
  currency = "ر.ي",
}: {
  initialSummary: TenantAnalyticsSummary | PlatformAnalyticsSummary;
  scope?: "tenant" | "platform";
  tenantId?: string;
  items: MenuItem[];
  currency?: string;
}) {
  const [summary, setSummary] = useState<
    TenantAnalyticsSummary | PlatformAnalyticsSummary
  >(initialSummary);
  const [period, setPeriod] = useState<PeriodKey>(
    initialSummary.period || "7d"
  );
  const [hourlyMetric, setHourlyMetric] = useState<HourlyMetricKey>("scans");
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [activeTooltipHour, setActiveTooltipHour] = useState<number | null>(
    null
  );

  async function handlePeriodChange(nextPeriod: PeriodKey) {
    if (nextPeriod === period && !loadingPeriod) return;
    setPeriod(nextPeriod);
    setLoadingPeriod(true);
    try {
      const qs = new URLSearchParams({
        scope,
        period: nextPeriod,
      });
      if (scope === "tenant" && tenantId) {
        qs.set("tenantId", tenantId);
      }
      const res = await fetch(`/api/analytics/summary?${qs.toString()}`);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.summary) {
        setSummary(json.summary);
      }
    } catch {
      // Keep current summary if offline
    } finally {
      setLoadingPeriod(false);
    }
  }

  const kpis = summary.kpis;

  const periodMetricValues = useMemo(() => {
    const scans =
      period === "24h"
        ? kpis.scans_24h
        : period === "7d"
        ? kpis.scans_7d
        : kpis.scans_30d;
    const views =
      period === "24h"
        ? kpis.item_views_24h
        : period === "7d"
        ? kpis.item_views_7d
        : kpis.item_views_30d;
    const orders =
      period === "24h"
        ? kpis.orders_24h
        : period === "7d"
        ? kpis.orders_7d
        : kpis.orders_30d;
    const installs =
      period === "24h"
        ? kpis.pwa_installs_24h
        : period === "7d"
        ? kpis.pwa_installs_7d
        : kpis.pwa_installs_30d;
    return { scans, views, orders, installs };
  }, [kpis, period]);

  const hourlyData = useMemo(() => {
    const raw =
      hourlyMetric === "scans" ? summary.hourly_scans : summary.hourly_orders;
    const buckets = normalizeHourlyBuckets(raw);
    const total = buckets.reduce((acc, b) => acc + b.count, 0);
    const maxCount = Math.max(0, ...buckets.map((b) => b.count));

    let peakBucket: HourlyBucket | null = null;
    let lowestBucket: HourlyBucket | null = null;

    if (total > 0) {
      for (const b of buckets) {
        if (!peakBucket || b.count > peakBucket.count) {
          peakBucket = b;
        }
        if (!lowestBucket || b.count < lowestBucket.count) {
          lowestBucket = b;
        }
      }
    }

    const avgPerHour = total > 0 ? Math.round((total / 24) * 10) / 10 : 0;

    return {
      buckets,
      total,
      maxCount,
      peakBucket,
      lowestBucket,
      avgPerHour,
    };
  }, [summary.hourly_scans, summary.hourly_orders, hourlyMetric]);

  const topItems = useMemo(
    () =>
      [...items]
        .sort((a, b) => (b.views_count || 0) - (a.views_count || 0))
        .slice(0, 6),
    [items]
  );

  const kpiCards = [
    {
      label: `مسحات المنيو (${PERIOD_LABELS[period]})`,
      value: periodMetricValues.scans,
      sub: `اليوم: ${kpis.scans_24h} • 7 أيام: ${kpis.scans_7d} • الإجمالي: ${kpis.scans_total}`,
      note: "زيارات فريدة لكل جلسة تصفح (متضمنة التصفح دون اتصال عند عودة الشبكة)",
      icon: QrCode,
      color: "text-brand-orange bg-brand-orange/12 border-brand-orange/25",
    },
    {
      label: `الطلبات المرسلة (${PERIOD_LABELS[period]})`,
      value: periodMetricValues.orders,
      sub: `الإجمالي: ${kpis.orders_total} (واتساب: ${kpis.orders_whatsapp_total} • SMS: ${kpis.orders_sms_total})`,
      note: "تُحتسب عند تأكيد العميل إرسال الفاتورة عبر واتساب أو SMS",
      icon: Send,
      color: "text-emerald-500 bg-emerald-500/12 border-emerald-500/25",
    },
    {
      label: `مشاهدات الأصناف (${PERIOD_LABELS[period]})`,
      value: periodMetricValues.views,
      sub: `اليوم: ${kpis.item_views_24h} • الإجمالي: ${kpis.item_views_total}`,
      note: "إجمالي تفاعلات فتح تفاصيل الأصناف وخيارات الأحجام والنكهات",
      icon: Eye,
      color: "text-sky-500 bg-sky-500/12 border-sky-500/25",
    },
    {
      label: "تثبيت التطبيق المستقل (PWA)",
      value: kpis.pwa_installs_total,
      sub: `${PERIOD_LABELS[period]}: ${periodMetricValues.installs} • مباشر: ${kpis.pwa_confirmed_total} • مستقل: ${kpis.pwa_standalone_total}`,
      note: "يشمل التثبيت المباشر (Chrome/Android) وأول فتح مستقل غير مكرر (iOS/Safari)",
      icon: Smartphone,
      color: "text-amber-500 bg-amber-500/12 border-amber-500/25",
    },
  ];

  const platformBreakdown =
    scope === "platform" && "tenants_breakdown" in summary
      ? summary.tenants_breakdown
      : null;

  return (
    <div className="space-y-6">
      {/* Top Time-Range Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 glass-panel">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold">
          <TrendingUp className="w-4 h-4 text-brand-orange shrink-0" />
          <span>نطاق الإحصائيات الزمني</span>
          {loadingPeriod && (
            <RefreshCw className="w-3.5 h-3.5 text-brand-orange animate-spin" />
          )}
        </div>

        <div className="inline-flex items-center rounded-xl p-1 bg-slate-100 dark:bg-white/5 border border-navy-700/10 dark:border-white/10">
          {(["24h", "7d", "30d"] as PeriodKey[]).map((key) => {
            const active = period === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handlePeriodChange(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                  active
                    ? "bg-orange-gradient text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-brand-orange"
                }`}
              >
                {PERIOD_LABELS[key]}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl p-4 sm:p-5 glass-panel flex items-start justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">
                  {c.label}
                </p>
                <p className="text-2xl sm:text-3xl font-extrabold">
                  {c.value.toLocaleString("en-US")}
                </p>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {c.sub}
                </p>
                {c.note && (
                  <p className="text-[10px] text-slate-400/80 dark:text-slate-500 leading-snug pt-0.5">
                    {c.note}
                  </p>
                )}
              </div>
              <div
                className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${c.color}`}
              >
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Peak Hours + Top Viewed Items */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Peak Hours Chart (7 cols on lg) */}
        <div className="lg:col-span-7 rounded-2xl p-4 sm:p-6 glass-panel space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-brand-orange shrink-0" />
                <h3 className="font-extrabold text-base sm:text-lg">
                  أوقات الذروة (00:00 — 23:00)
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                حسب التوقيت المحلي للنشاط:{" "}
                <span dir="ltr" className="font-bold text-brand-orange">
                  {summary.timezone || "Asia/Aden"}
                </span>{" "}
                • {PERIOD_LABELS[period]}
              </p>
            </div>

            {/* Activity Metric Switch */}
            <div className="inline-flex items-center rounded-xl p-1 bg-slate-100 dark:bg-white/5 border border-navy-700/10 dark:border-white/10">
              <button
                type="button"
                onClick={() => setHourlyMetric("scans")}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  hourlyMetric === "scans"
                    ? "bg-brand-orange text-white"
                    : "text-slate-500 dark:text-slate-300"
                }`}
              >
                زيارات المنيو
              </button>
              <button
                type="button"
                onClick={() => setHourlyMetric("orders")}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  hourlyMetric === "orders"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-500 dark:text-slate-300"
                }`}
              >
                الطلبات المرسلة
              </button>
            </div>
          </div>

          {hourlyData.total === 0 ? (
            /* Honest Empty State — NEVER render fake bars when count is 0 */
            <div className="rounded-2xl py-12 px-4 text-center bg-slate-100/70 dark:bg-white/[0.03] border border-dashed border-slate-300/70 dark:border-white/10 space-y-2">
              <Clock className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
              <p className="text-sm font-extrabold text-slate-600 dark:text-slate-300">
                لا توجد{" "}
                {hourlyMetric === "scans" ? "زيارات مسجلة" : "طلبات مرسلة"} خلال{" "}
                {PERIOD_LABELS[period]}
              </p>
              <p className="text-xs text-slate-400">
                ستظهر أعمدة أوقات الذروة تلقائياً فور تسجيل نشاط فعلي في هذه
                الفترة.
              </p>
            </div>
          ) : (
            <>
              {/* Peak / Lowest / Average Summary Strip */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl p-2.5 bg-brand-orange/10 border border-brand-orange/25">
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-300">
                    ساعة الذروة
                  </p>
                  <p
                    className="text-xs sm:text-sm font-extrabold text-brand-orange mt-0.5"
                    dir="ltr"
                  >
                    {hourlyData.peakBucket
                      ? formatHourSlot(hourlyData.peakBucket.hour)
                      : "--:--"}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {hourlyData.peakBucket?.count ?? 0}{" "}
                    {hourlyMetric === "scans" ? "زيارة" : "طلب"}
                  </p>
                </div>

                <div className="rounded-xl p-2.5 bg-slate-100/80 dark:bg-white/5 border border-navy-700/10 dark:border-white/10">
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-300">
                    أقل ساعة نشاطاً
                  </p>
                  <p
                    className="text-xs sm:text-sm font-extrabold mt-0.5"
                    dir="ltr"
                  >
                    {hourlyData.lowestBucket
                      ? formatHourSlot(hourlyData.lowestBucket.hour)
                      : "--:--"}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {hourlyData.lowestBucket?.count ?? 0}{" "}
                    {hourlyMetric === "scans" ? "زيارة" : "طلب"}
                  </p>
                </div>

                <div className="rounded-xl p-2.5 bg-slate-100/80 dark:bg-white/5 border border-navy-700/10 dark:border-white/10">
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-300">
                    المتوسط / ساعة
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold mt-0.5">
                    {hourlyData.avgPerHour.toLocaleString("en-US")}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    المجموع: {hourlyData.total}
                  </p>
                </div>
              </div>

              {/* 24-Hour Bar Distribution (00:00 -> 23:00) */}
              <div className="overflow-x-auto pb-1">
                <div
                  dir="ltr"
                  className="min-w-[540px] h-48 flex items-end gap-1.5 pt-7 px-1"
                >
                  {hourlyData.buckets.map((b) => {
                    const isPeak =
                      hourlyData.peakBucket?.hour === b.hour && b.count > 0;
                    const heightPct =
                      b.count === 0 || hourlyData.maxCount === 0
                        ? 0
                        : Math.max(
                            10,
                            Math.round((b.count / hourlyData.maxCount) * 100)
                          );
                    const showLabel =
                      b.hour % 3 === 0 || b.hour === 23 || isPeak;

                    return (
                      <div
                        key={b.hour}
                        onMouseEnter={() => setActiveTooltipHour(b.hour)}
                        onMouseLeave={() => setActiveTooltipHour(null)}
                        onClick={() =>
                          setActiveTooltipHour((prev) =>
                            prev === b.hour ? null : b.hour
                          )
                        }
                        className="relative flex-1 flex flex-col items-center gap-1.5 h-full justify-end cursor-pointer group"
                      >
                        {(activeTooltipHour === b.hour || isPeak) &&
                          b.count > 0 && (
                            <span
                              className={`absolute -top-6 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold whitespace-nowrap shadow ${
                                isPeak
                                  ? "bg-brand-orange text-white"
                                  : "bg-navy-900 text-white"
                              }`}
                            >
                              {b.count}
                            </span>
                          )}

                        <div className="w-full flex-1 flex items-end">
                          {b.count > 0 ? (
                            <div
                              className={`w-full rounded-t-md transition-all ${
                                isPeak
                                  ? "bg-orange-gradient shadow-orange-glow"
                                  : hourlyMetric === "orders"
                                  ? "bg-gradient-to-t from-emerald-700 to-emerald-400 group-hover:opacity-90"
                                  : "bg-gradient-to-t from-navy-600 to-brand-orange/85 group-hover:opacity-90"
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          ) : (
                            <div className="w-full h-[2px] rounded-full bg-slate-200 dark:bg-white/10" />
                          )}
                        </div>

                        <span
                          className={`text-[9px] font-bold leading-none ${
                            isPeak
                              ? "text-brand-orange font-extrabold"
                              : "text-slate-400"
                          }`}
                        >
                          {showLabel
                            ? `${String(b.hour).padStart(2, "0")}:00`
                            : "·"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Top Viewed Menu Items (5 cols on lg) */}
        <div className="lg:col-span-5 rounded-2xl p-4 sm:p-6 glass-panel space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-brand-orange" />
              <h3 className="font-extrabold text-base sm:text-lg">
                الأصناف الأكثر مشاهدة
              </h3>
            </div>
            <span className="text-xs text-slate-400">حسب النقرات الفعلية</span>
          </div>

          {topItems.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              لا توجد بيانات أصناف بعد
            </p>
          ) : (
            <div className="space-y-2.5">
              {topItems.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-100/70 dark:bg-white/5 border border-navy-700/10 dark:border-white/5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-brand-orange/15 text-brand-orange font-extrabold text-xs flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {formatPrice(Number(item.price), currency)}
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-sky-500/15 text-sky-500 shrink-0">
                    {(item.views_count || 0).toLocaleString("en-US")} مشاهدة
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Super Admin Only: Per-Tenant Comparison Table */}
      {platformBreakdown && platformBreakdown.length > 0 && (
        <div className="rounded-2xl p-4 sm:p-6 glass-panel space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5 text-brand-orange" />
              <h3 className="font-extrabold text-base sm:text-lg">
                مقارنة أداء الجهات ({PERIOD_LABELS[period]})
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              {platformBreakdown.length} جهة مسجلة
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-navy-700/10 dark:border-white/10 text-slate-400">
                  <th className="py-2.5 px-2 font-bold">الجهة</th>
                  <th className="py-2.5 px-2 font-bold">
                    زيارات ({PERIOD_LABELS[period]})
                  </th>
                  <th className="py-2.5 px-2 font-bold">إجمالي الزيارات</th>
                  <th className="py-2.5 px-2 font-bold">
                    الطلبات ({PERIOD_LABELS[period]})
                  </th>
                  <th className="py-2.5 px-2 font-bold">إجمالي الطلبات</th>
                  <th className="py-2.5 px-2 font-bold">تثبيت PWA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-700/10 dark:divide-white/5">
                {platformBreakdown.map((row) => (
                  <tr
                    key={row.tenant_id}
                    className="hover:bg-slate-100/50 dark:hover:bg-white/[0.03]"
                  >
                    <td className="py-3 px-2 font-extrabold">
                      <Link
                        href={`/m/${row.slug}`}
                        target="_blank"
                        className="inline-flex items-center gap-1.5 hover:text-brand-orange transition"
                      >
                        <span>{row.name_ar}</span>
                        <ExternalLink className="w-3 h-3 opacity-60" />
                      </Link>
                    </td>
                    <td className="py-3 px-2 font-bold text-brand-orange">
                      {row.scans_period.toLocaleString("en-US")}
                    </td>
                    <td className="py-3 px-2 text-slate-500 dark:text-slate-300">
                      {row.scans_total.toLocaleString("en-US")}
                    </td>
                    <td className="py-3 px-2 font-bold text-emerald-500">
                      {row.orders_period.toLocaleString("en-US")}
                    </td>
                    <td className="py-3 px-2 text-slate-500 dark:text-slate-300">
                      {row.orders_total.toLocaleString("en-US")}
                    </td>
                    <td className="py-3 px-2 font-bold text-amber-500">
                      {row.pwa_installs_total.toLocaleString("en-US")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
