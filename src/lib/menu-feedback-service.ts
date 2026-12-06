import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  FeedbackCursor,
  FeedbackPaginationMeta,
  FeedbackSummaryStats,
  MenuFeedbackRow,
} from "@/types/database";

export const DEFAULT_FEEDBACK_PAGE_SIZE = 25;
export const MAX_FEEDBACK_PAGE_SIZE = 100;

const ISO_TIMESTAMPTZ_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;

export function sanitizeFeedbackSearchQuery(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[%_\\]/g, "").trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Computes the period start timestamp ONCE so both the row query and
 * `get_menu_feedback_stats` evaluate the exact same instant without drift.
 */
export function resolveFeedbackPeriodCutoff(
  period: "all" | "24h" | "7d" | "30d",
  referenceNowMs: number = Date.now()
): string | null {
  if (period === "all") return null;
  const durationMs =
    period === "24h"
      ? 24 * 3600_000
      : period === "7d"
        ? 7 * 24 * 3600_000
        : 30 * 24 * 3600_000;
  return new Date(referenceNowMs - durationMs).toISOString();
}

export interface NormalizedFeedbackFilters {
  tenantId: string | null;
  rating: number | null;
  channel: "whatsapp" | "sms" | "general" | null;
  period: "all" | "24h" | "7d" | "30d";
  search: string | null;
  page: number;
  pageSize: number;
  cursor: FeedbackCursor | null;
  cutoffIso: string | null;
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

  const rawCursorCreatedAt = sp.get("cursorCreatedAt")?.trim() || "";
  const rawCursorId = sp.get("cursorId")?.trim() || "";
  let cursor: FeedbackCursor | null = null;
  if (rawCursorCreatedAt || rawCursorId) {
    if (
      !rawCursorCreatedAt ||
      !rawCursorId ||
      !ISO_TIMESTAMPTZ_RE.test(rawCursorCreatedAt) ||
      Number.isNaN(Date.parse(rawCursorCreatedAt)) ||
      !z.string().uuid().safeParse(rawCursorId).success
    ) {
      return { ok: false, error: "مؤشر التصفح غير صالح" };
    }
    cursor = {
      createdAt: rawCursorCreatedAt,
      id: rawCursorId,
    };
  }

  const rawCutoff = sp.get("cutoffIso")?.trim() || "";
  let cutoffIso: string | null = null;
  if (rawCutoff) {
    if (
      !ISO_TIMESTAMPTZ_RE.test(rawCutoff) ||
      Number.isNaN(Date.parse(rawCutoff))
    ) {
      return { ok: false, error: "توقيت بداية الفترة غير صالح" };
    }
    cutoffIso = rawPeriod === "all" ? null : rawCutoff;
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
      cursor,
      cutoffIso,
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
  >,
  sinceIso?: string | null
): Promise<{
  summary: FeedbackSummaryStats | null;
  statsAvailable: boolean;
  statsUnavailableReason: string | null;
  usedLegacyFallback?: boolean;
}> {
  if (typeof supabase.rpc !== "function") {
    return {
      summary: null,
      statsAvailable: false,
      statsUnavailableReason: "stats_rpc_unavailable",
      usedLegacyFallback: false,
    };
  }

  const effectiveSince =
    sinceIso !== undefined
      ? sinceIso
      : resolveFeedbackPeriodCutoff(filters.period);

  try {
    let usedLegacyFallback = false;
    let rpcRes = await supabase.rpc("get_menu_feedback_stats", {
      p_tenant_id: filters.tenantId,
      p_rating: filters.rating,
      p_period: filters.period,
      p_search: filters.search,
      p_share_channel: filters.channel,
      p_since: effectiveSince,
    });

    // Backward compatibility if a 5-arg signature without p_since is encountered
    if (rpcRes.error?.code === "PGRST202") {
      usedLegacyFallback = true;
      rpcRes = await supabase.rpc("get_menu_feedback_stats", {
        p_tenant_id: filters.tenantId,
        p_rating: filters.rating,
        p_period: filters.period,
        p_search: filters.search,
        p_share_channel: filters.channel,
      });
    }

    if (rpcRes.error || !rpcRes.data) {
      const code = rpcRes.error?.code || "";
      return {
        summary: null,
        statsAvailable: false,
        statsUnavailableReason:
          code === "PGRST202" || code === "42883"
            ? "migration_009_required"
            : "stats_rpc_failed",
        usedLegacyFallback,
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
        usedLegacyFallback,
      };
    }

    return {
      summary: normalized,
      statsAvailable: true,
      statsUnavailableReason: null,
      usedLegacyFallback,
    };
  } catch {
    return {
      summary: null,
      statsAvailable: false,
      statsUnavailableReason: "stats_rpc_failed",
      usedLegacyFallback: false,
    };
  }
}

export async function countFilteredFeedbackRows(
  supabase: SupabaseClient,
  filters: Pick<
    NormalizedFeedbackFilters,
    "tenantId" | "rating" | "channel" | "search"
  >,
  sinceIso: string | null
): Promise<number | null> {
  let query = supabase
    .from("menu_feedback")
    .select("id", { count: "exact", head: true });

  if (filters.tenantId) {
    query = query.eq("tenant_id", filters.tenantId);
  }
  if (filters.rating !== null) {
    query = query.eq("rating", filters.rating);
  }
  if (filters.channel !== null) {
    query = query.eq("share_channel", filters.channel);
  }
  if (sinceIso) {
    query = query.gte("created_at", sinceIso);
  }
  if (filters.search) {
    query = query.ilike("comment", `%${filters.search}%`);
  }

  const res = await query;
  return typeof res.count === "number" ? res.count : null;
}

export async function probeHasMoreFeedbackAfterCursor(
  supabase: SupabaseClient,
  filters: Pick<
    NormalizedFeedbackFilters,
    "tenantId" | "rating" | "channel" | "search"
  >,
  sinceIso: string | null,
  cursor: FeedbackCursor
): Promise<boolean | null> {
  let query = supabase
    .from("menu_feedback")
    .select("id")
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
  if (sinceIso) {
    query = query.gte("created_at", sinceIso);
  }
  if (filters.search) {
    query = query.ilike("comment", `%${filters.search}%`);
  }

  if (typeof query.or !== "function") {
    return null;
  }

  const probeRes = await query
    .or(
      `created_at.lt."${cursor.createdAt}",and(created_at.eq."${cursor.createdAt}",id.lt.${cursor.id})`
    )
    .range(0, 0);

  if (probeRes.error || !Array.isArray(probeRes.data)) {
    return null;
  }
  return probeRes.data.length > 0;
}

export function buildFilteredFeedbackQuery(
  supabase: SupabaseClient,
  selectClause: string,
  filters: NormalizedFeedbackFilters,
  sinceIso: string | null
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
  if (sinceIso) {
    query = query.gte("created_at", sinceIso);
  }
  if (filters.search) {
    query = query.ilike("comment", `%${filters.search}%`);
  }

  if (filters.cursor && typeof query.or === "function") {
    const { createdAt, id } = filters.cursor;
    query = query.or(
      `created_at.lt."${createdAt}",and(created_at.eq."${createdAt}",id.lt.${id})`
    );
    // Fetch pageSize + 1 rows to determine `hasMore` accurately under keyset cursor pagination
    return query.range(0, filters.pageSize);
  }

  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;
  return query.range(from, to);
}

export async function queryPaginatedFeedbackAndStats(
  supabase: SupabaseClient,
  filters: NormalizedFeedbackFilters,
  options?: { nowMs?: number }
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
  // Compute the cutoff timestamp ONCE so rows and `get_menu_feedback_stats` share the exact same boundary.
  const unifiedCutoffIso =
    filters.period === "all"
      ? null
      : filters.cutoffIso ??
        resolveFeedbackPeriodCutoff(filters.period, options?.nowMs);

  let rowsRes = await buildFilteredFeedbackQuery(
    supabase,
    "*, tenants(name_ar, slug)",
    filters,
    unifiedCutoffIso
  );

  if (
    rowsRes.error &&
    /tenants|relationship|schema cache/i.test(rowsRes.error.message || "")
  ) {
    rowsRes = await buildFilteredFeedbackQuery(
      supabase,
      "*",
      filters,
      unifiedCutoffIso
    );
  }

  if (rowsRes.error) {
    return { ok: false, error: "تعذر جلب التقييمات" };
  }

  const rawRows = ((rowsRes.data ?? []) as unknown) as MenuFeedbackRow[];
  const statsOutcome = await fetchFullDatasetFeedbackStats(
    supabase,
    filters,
    unifiedCutoffIso
  );

  let rows: MenuFeedbackRow[];
  let exactCount: number | null;
  let hasMore: boolean;

  if (filters.cursor) {
    hasMore = rawRows.length > filters.pageSize;
    rows = hasMore ? rawRows.slice(0, filters.pageSize) : rawRows;

    if (statsOutcome.summary && !statsOutcome.usedLegacyFallback) {
      exactCount = statsOutcome.summary.total_count;
    } else {
      exactCount = await countFilteredFeedbackRows(
        supabase,
        filters,
        unifiedCutoffIso
      );
      if (exactCount === null && statsOutcome.summary) {
        exactCount = statsOutcome.summary.total_count;
      }
    }
  } else {
    rows = rawRows;
    exactCount =
      typeof rowsRes.count === "number"
        ? rowsRes.count
        : statsOutcome.summary
          ? statsOutcome.summary.total_count
          : null;
    const from = (filters.page - 1) * filters.pageSize;
    hasMore =
      typeof exactCount === "number"
        ? from + rows.length < exactCount
        : rows.length === filters.pageSize;
  }

  let resolvedSummary = statsOutcome.summary;
  let resolvedStatsAvailable = statsOutcome.statsAvailable;
  let resolvedReason = statsOutcome.statsUnavailableReason;

  // Never expose misleading or mismatched KPI totals if a legacy 5-arg RPC
  // drifted across a time-cutoff boundary relative to the unified `cutoffIso`.
  if (
    resolvedSummary &&
    typeof exactCount === "number" &&
    resolvedSummary.total_count !== exactCount
  ) {
    resolvedSummary = null;
    resolvedStatsAvailable = false;
    resolvedReason = "stats_cutoff_mismatch";
  }

  const totalPages =
    typeof exactCount === "number"
      ? Math.max(1, Math.ceil(exactCount / filters.pageSize))
      : null;

  const tailRow = rows.length > 0 ? rows[rows.length - 1] : null;
  const nextCursor: FeedbackCursor | null =
    hasMore && tailRow
      ? { createdAt: tailRow.created_at, id: tailRow.id }
      : null;

  return {
    ok: true,
    feedback: rows,
    summary: resolvedSummary,
    statsAvailable: resolvedStatsAvailable,
    statsUnavailableReason: resolvedReason,
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      totalCount: exactCount,
      totalPages,
      hasMore,
      nextCursor,
      cutoffIso: unifiedCutoffIso,
    },
  };
}
