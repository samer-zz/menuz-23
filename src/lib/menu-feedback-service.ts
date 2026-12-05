import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  FeedbackPaginationMeta,
  FeedbackSummaryStats,
  MenuFeedbackRow,
} from "@/types/database";

export const DEFAULT_FEEDBACK_PAGE_SIZE = 25;
export const MAX_FEEDBACK_PAGE_SIZE = 100;

export function sanitizeFeedbackSearchQuery(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[%_\\]/g, "").trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : null;
}

export interface NormalizedFeedbackFilters {
  tenantId: string | null;
  rating: number | null;
  channel: "whatsapp" | "sms" | "general" | null;
  period: "all" | "24h" | "7d" | "30d";
  search: string | null;
  page: number;
  pageSize: number;
}

export function parseFeedbackQueryParams(
  sp: URLSearchParams
):
  | { ok: true; value: NormalizedFeedbackFilters }
  | { ok: false; error: string } {
  const rawTenant = sp.get("tenantId")?.trim();
  let tenantId: string | null = null;
  if (rawTenant && rawTenant !== "all") {
    if (!z.string().uuid().safeParse(rawTenant).success) {
      return { ok: false, error: "معرف الجهة غير صالح" };
    }
    tenantId = rawTenant;
  }

  const rawRating = sp.get("rating")?.trim();
  let rating: number | null = null;
  if (rawRating && rawRating !== "all") {
    if (!/^[1-5]$/.test(rawRating)) {
      return { ok: false, error: "قيمة فلتر التقييم غير صالحة" };
    }
    rating = Number(rawRating);
  }

  const rawChannel = sp.get("channel")?.trim();
  let channel: "whatsapp" | "sms" | "general" | null = null;
  if (rawChannel && rawChannel !== "all") {
    if (
      rawChannel !== "whatsapp" &&
      rawChannel !== "sms" &&
      rawChannel !== "general"
    ) {
      return { ok: false, error: "قيمة فلتر القناة غير صالحة" };
    }
    channel = rawChannel;
  }

  const rawPeriod = sp.get("period")?.trim() || "all";
  if (
    rawPeriod !== "all" &&
    rawPeriod !== "24h" &&
    rawPeriod !== "7d" &&
    rawPeriod !== "30d"
  ) {
    return { ok: false, error: "قيمة فلتر الفترة غير صالحة" };
  }

  const rawPage = sp.get("page")?.trim();
  let page = 1;
  if (rawPage) {
    if (!/^\d+$/.test(rawPage) || Number(rawPage) < 1) {
      return { ok: false, error: "رقم الصفحة غير صالح" };
    }
    page = Number(rawPage);
  }

  const rawPageSize = sp.get("pageSize")?.trim();
  let pageSize = DEFAULT_FEEDBACK_PAGE_SIZE;
  if (rawPageSize) {
    if (!/^\d+$/.test(rawPageSize) || Number(rawPageSize) < 1) {
      return { ok: false, error: "حجم الصفحة غير صالح" };
    }
    pageSize = Math.min(MAX_FEEDBACK_PAGE_SIZE, Number(rawPageSize));
  }

  const search = sanitizeFeedbackSearchQuery(sp.get("q"));

  return {
    ok: true,
    value: {
      tenantId,
      rating,
      channel,
      period: rawPeriod,
      search,
      page,
      pageSize,
    },
  };
}

export function normalizeRpcFeedbackStats(
  raw: Record<string, unknown> | null | undefined
): FeedbackSummaryStats | null {
  if (!raw || typeof raw !== "object") return null;
  const totalCount = Number(raw.total_count ?? 0);
  if (!Number.isFinite(totalCount) || totalCount < 0) return null;

  const stars1 = Number(raw.stars_1 ?? 0);
  const stars2 = Number(raw.stars_2 ?? 0);
  const stars3 = Number(raw.stars_3 ?? 0);
  const stars4 = Number(raw.stars_4 ?? 0);
  const stars5 = Number(raw.stars_5 ?? 0);
  const positiveCount =
    typeof raw.positive_count === "number"
      ? raw.positive_count
      : stars4 + stars5;
  const positivePct =
    typeof raw.positive_pct === "number"
      ? raw.positive_pct
      : totalCount > 0
        ? Math.round((positiveCount / totalCount) * 100)
        : 0;
  const withNotesCount =
    typeof raw.with_notes_count === "number" ? raw.with_notes_count : 0;

  return {
    total_count: totalCount,
    avg_rating: Number(raw.avg_rating ?? 0),
    positive_count: positiveCount,
    positive_pct: positivePct,
    with_notes_count: withNotesCount,
    whatsapp_count: Number(raw.whatsapp_count ?? 0),
    sms_count: Number(raw.sms_count ?? 0),
    stars_1: stars1,
    stars_2: stars2,
    stars_3: stars3,
    stars_4: stars4,
    stars_5: stars5,
  };
}

export async function fetchFullDatasetFeedbackStats(
  supabase: Pick<SupabaseClient, "rpc">,
  filters: Pick<
    NormalizedFeedbackFilters,
    "tenantId" | "rating" | "period" | "search" | "channel"
  >
): Promise<{
  summary: FeedbackSummaryStats | null;
  statsAvailable: boolean;
  statsUnavailableReason: string | null;
}> {
  if (typeof supabase.rpc !== "function") {
    return {
      summary: null,
      statsAvailable: false,
      statsUnavailableReason: "stats_rpc_unavailable",
    };
  }

  try {
    const rpcRes = await supabase.rpc("get_menu_feedback_stats", {
      p_tenant_id: filters.tenantId,
      p_rating: filters.rating,
      p_period: filters.period,
      p_search: filters.search,
      p_share_channel: filters.channel,
    });

    if (rpcRes.error || !rpcRes.data) {
      const code = rpcRes.error?.code || "";
      return {
        summary: null,
        statsAvailable: false,
        statsUnavailableReason:
          code === "PGRST202" || code === "42883"
            ? "migration_009_required"
            : "stats_rpc_failed",
      };
    }

    const normalized = normalizeRpcFeedbackStats(
      rpcRes.data as Record<string, unknown>
    );
    if (!normalized) {
      return {
        summary: null,
        statsAvailable: false,
        statsUnavailableReason: "stats_rpc_invalid_payload",
      };
    }

    return {
      summary: normalized,
      statsAvailable: true,
      statsUnavailableReason: null,
    };
  } catch {
    return {
      summary: null,
      statsAvailable: false,
      statsUnavailableReason: "stats_rpc_failed",
    };
  }
}

export function buildFilteredFeedbackQuery(
  supabase: SupabaseClient,
  selectClause: string,
  filters: NormalizedFeedbackFilters
) {
  let query = supabase
    .from("menu_feedback")
    .select(selectClause, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (filters.tenantId) {
    query = query.eq("tenant_id", filters.tenantId);
  }

  if (filters.rating !== null) {
    query = query.eq("rating", filters.rating);
  }

  if (filters.channel !== null) {
    query = query.eq("share_channel", filters.channel);
  }

  if (
    filters.period === "24h" ||
    filters.period === "7d" ||
    filters.period === "30d"
  ) {
    const ms =
      filters.period === "24h"
        ? 24 * 3600_000
        : filters.period === "7d"
          ? 7 * 24 * 3600_000
          : 30 * 24 * 3600_000;
    query = query.gte("created_at", new Date(Date.now() - ms).toISOString());
  }

  if (filters.search) {
    query = query.ilike("comment", `%${filters.search}%`);
  }

  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;
  return query.range(from, to);
}

export async function queryPaginatedFeedbackAndStats(
  supabase: SupabaseClient,
  filters: NormalizedFeedbackFilters
): Promise<
  | {
      ok: true;
      feedback: MenuFeedbackRow[];
      summary: FeedbackSummaryStats | null;
      statsAvailable: boolean;
      statsUnavailableReason: string | null;
      pagination: FeedbackPaginationMeta;
    }
  | {
      ok: false;
      error: string;
    }
> {
  let rowsRes = await buildFilteredFeedbackQuery(
    supabase,
    "*, tenants(name_ar, slug)",
    filters
  );

  if (
    rowsRes.error &&
    /tenants|relationship|schema cache/i.test(rowsRes.error.message || "")
  ) {
    rowsRes = await buildFilteredFeedbackQuery(supabase, "*", filters);
  }

  if (rowsRes.error) {
    return { ok: false, error: "تعذر جلب التقييمات" };
  }

  const rows = ((rowsRes.data ?? []) as unknown) as MenuFeedbackRow[];
  const statsOutcome = await fetchFullDatasetFeedbackStats(supabase, filters);

  const exactCount =
    typeof rowsRes.count === "number"
      ? rowsRes.count
      : statsOutcome.summary
        ? statsOutcome.summary.total_count
        : null;

  const from = (filters.page - 1) * filters.pageSize;
  const totalPages =
    typeof exactCount === "number"
      ? Math.max(1, Math.ceil(exactCount / filters.pageSize))
      : null;
  const hasMore =
    typeof exactCount === "number"
      ? from + rows.length < exactCount
      : rows.length === filters.pageSize;

  return {
    ok: true,
    feedback: rows,
    summary: statsOutcome.summary,
    statsAvailable: statsOutcome.statsAvailable,
    statsUnavailableReason: statsOutcome.statsUnavailableReason,
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalCount: exactCount,
      totalPages,
      hasMore,
    },
  };
}
