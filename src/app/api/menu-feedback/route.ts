import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  buildRateLimitKey,
  enforceRateLimit,
  getRateLimitIdentifier,
  verifySameOrigin,
} from "@/lib/security";
import {
  countFilteredFeedbackRows,
  fetchFullDatasetFeedbackStats,
  parseFeedbackQueryParams,
  probeHasMoreFeedbackAfterCursor,
  queryPaginatedFeedbackAndStats,
  resolveFeedbackPeriodCutoff,
} from "@/lib/menu-feedback-service";

function sanitizePlainText(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const feedbackSubmitSchema = z
  .object({
    tenantId: z.string().uuid(),
    clientSubmissionId: z.string().uuid(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().max(600).optional().nullable(),
    customerPhone: z.string().max(30).optional().nullable(),
    shareChannel: z
      .enum(["whatsapp", "sms", "general"])
      .optional()
      .nullable(),
    occurredAt: z.string().datetime({ offset: true }).optional().nullable(),
  })
  .strict();

function isPermanentDbValidationError(code?: string | null): boolean {
  return (
    code === "P0001" ||
    code === "22P02" ||
    code === "22023" ||
    code === "23514" ||
    code === "23503"
  );
}

async function requireSuperAdminSession() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: 401 as const, ctx: null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "super_admin") {
    return { status: 403 as const, ctx: null };
  }

  return { status: 200 as const, ctx: { user, supabase } };
}

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, permanent: false, error: "طلب غير مصرح به" },
      { status: 403 }
    );
  }

  const clientId = getRateLimitIdentifier(request);
  const ipRl = await enforceRateLimit(
    buildRateLimitKey("menu-feedback-ip", clientId),
    10,
    900
  );
  if (ipRl.status === "rate_limited") {
    return NextResponse.json(
      {
        ok: false,
        permanent: false,
        error: "تم إرسال عدة تقييمات مؤخراً، شكراً لمشاركتك",
      },
      { status: 429 }
    );
  }
  if (ipRl.status === "unavailable") {
    return NextResponse.json(
      {
        ok: false,
        permanent: false,
        error: "الخدمة غير متاحة مؤقتاً، سيتم المحاولة لاحقاً",
      },
      { status: 503 }
    );
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, permanent: false, error: "تعذر قراءة الطلب" },
      { status: 503 }
    );
  }

  if (rawText.length > 4096) {
    return NextResponse.json(
      {
        ok: false,
        permanent: true,
        code: "PAYLOAD_TOO_LARGE",
        error: "حجم البيانات يتجاوز الحد المسموح",
      },
      { status: 413 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        permanent: true,
        code: "INVALID_JSON",
        error: "بيانات غير صالحة",
      },
      { status: 400 }
    );
  }

  const parsed = feedbackSubmitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        permanent: true,
        code: "VALIDATION_ERROR",
        error: "يرجى اختيار تقييم صحيح بين 1 و 5",
      },
      { status: 400 }
    );
  }

  const tenantIpRl = await enforceRateLimit(
    buildRateLimitKey(
      "menu-feedback-tenant",
      `${parsed.data.tenantId}:${clientId}`
    ),
    4,
    900
  );
  if (tenantIpRl.status === "rate_limited") {
    return NextResponse.json(
      {
        ok: false,
        permanent: false,
        error: "تم استلام تقييمك بالفعل، شكراً لك",
      },
      { status: 429 }
    );
  }
  if (tenantIpRl.status === "unavailable") {
    return NextResponse.json(
      { ok: false, permanent: false, error: "الخدمة غير متاحة مؤقتاً" },
      { status: 503 }
    );
  }

  const cleanComment = parsed.data.comment
    ? sanitizePlainText(parsed.data.comment).slice(0, 500)
    : null;

  const cleanPhone = parsed.data.customerPhone
    ? parsed.data.customerPhone.replace(/[^\d+\s-]/g, "").trim().slice(0, 25)
    : null;

  const cleanChannel = parsed.data.shareChannel ?? null;

  try {
    const admin = createAdminSupabase();
    let { data, error } = await admin.rpc("submit_menu_feedback", {
      p_tenant_id: parsed.data.tenantId,
      p_client_submission_id: parsed.data.clientSubmissionId,
      p_rating: parsed.data.rating,
      p_comment: cleanComment || null,
      p_customer_phone: cleanPhone || null,
      p_occurred_at: parsed.data.occurredAt ?? null,
      p_share_channel: cleanChannel,
    });

    // Backward-compatible fallback if migration 009 is not yet applied on DB
    if (error?.code === "PGRST202") {
      const fallbackRes = await admin.rpc("submit_menu_feedback", {
        p_tenant_id: parsed.data.tenantId,
        p_client_submission_id: parsed.data.clientSubmissionId,
        p_rating: parsed.data.rating,
        p_comment: cleanComment || null,
        p_customer_phone: cleanPhone || null,
        p_occurred_at: parsed.data.occurredAt ?? null,
      });
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) {
      if (isPermanentDbValidationError(error.code)) {
        return NextResponse.json(
          {
            ok: false,
            permanent: true,
            code: "VALIDATION_ERROR",
            error: "تعذر حفظ التقييم: بيانات غير صالحة",
          },
          { status: 400 }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          permanent: false,
          code: "UPSTREAM_UNAVAILABLE",
          error: "تعذر حفظ التقييم مؤقتاً، ستتم إعادة المحاولة",
        },
        { status: 503 }
      );
    }

    return NextResponse.json({ ok: true, result: data });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        permanent: false,
        code: "UPSTREAM_UNAVAILABLE",
        error: "تعذر الاتصال بقاعدة البيانات مؤقتاً",
      },
      { status: 503 }
    );
  }
}

/**
 * Strictly Super Admin ONLY. Tenant Admins receive 403 Forbidden.
 * Supports true server-side pagination (`page`, `pageSize`) across arbitrary dataset sizes
 * (>250, >500, >1000 rows) + exact server-filtered aggregation via `get_menu_feedback_stats`.
 * Never substitutes partial first-page / 250-row numbers when the stats RPC is unavailable.
 */
export async function GET(request: NextRequest) {
  const auth = await requireSuperAdminSession();
  if (!auth.ctx) {
    return NextResponse.json({ error: "غير مصرح" }, { status: auth.status });
  }

  const parsedFilters = parseFeedbackQueryParams(request.nextUrl.searchParams);
  if (!parsedFilters.ok) {
    return NextResponse.json({ error: parsedFilters.error }, { status: 400 });
  }

  const result = await queryPaginatedFeedbackAndStats(
    auth.ctx.supabase,
    parsedFilters.value
  );

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    feedback: result.feedback,
    summary: result.summary,
    statsAvailable: result.statsAvailable,
    statsUnavailableReason: result.statsUnavailableReason,
    pagination: result.pagination,
  });
}

export async function DELETE(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const auth = await requireSuperAdminSession();
  if (!auth.ctx) {
    return NextResponse.json({ error: "غير مصرح" }, { status: auth.status });
  }

  const rl = await enforceRateLimit(
    buildRateLimitKey("admin-feedback-del", auth.ctx.user.id),
    40,
    600
  );
  if (rl.status !== "allowed") {
    return NextResponse.json(
      { error: "يرجى المحاولة بعد قليل" },
      { status: rl.status === "rate_limited" ? 429 : 503 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const rawId = sp.get("id");
  const parsedId = z.string().uuid().safeParse(rawId);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "معرف التقييم غير صالح" },
      { status: 400 }
    );
  }

  const { error } = await auth.ctx.supabase
    .from("menu_feedback")
    .delete()
    .eq("id", parsedId.data);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const parsedFilters = parseFeedbackQueryParams(sp);
  const activeFilters = parsedFilters.ok
    ? parsedFilters.value
    : {
        tenantId: null,
        rating: null,
        channel: null,
        period: "all" as const,
        search: null,
        page: 1,
        pageSize: 25,
        cursor: null,
        cutoffIso: null,
      };

  const unifiedCutoffIso =
    activeFilters.period === "all"
      ? null
      : activeFilters.cutoffIso ??
        resolveFeedbackPeriodCutoff(activeFilters.period);

  const statsOutcome = await fetchFullDatasetFeedbackStats(
    auth.ctx.supabase,
    activeFilters,
    unifiedCutoffIso
  );

  let resolvedSummary = statsOutcome.summary;
  let resolvedStatsAvailable = statsOutcome.statsAvailable;
  let resolvedReason = statsOutcome.statsUnavailableReason;

  let totalCount: number | null =
    resolvedSummary && !statsOutcome.usedLegacyFallback
      ? resolvedSummary.total_count
      : null;

  if (totalCount === null) {
    totalCount = await countFilteredFeedbackRows(
      auth.ctx.supabase,
      activeFilters,
      unifiedCutoffIso
    );
    if (totalCount === null && resolvedSummary) {
      totalCount = resolvedSummary.total_count;
    }
  }

  if (
    resolvedSummary &&
    typeof totalCount === "number" &&
    resolvedSummary.total_count !== totalCount
  ) {
    resolvedSummary = null;
    resolvedStatsAvailable = false;
    resolvedReason = "stats_cutoff_mismatch";
  }

  const hasMoreAfterTail = activeFilters.cursor
    ? await probeHasMoreFeedbackAfterCursor(
        auth.ctx.supabase,
        activeFilters,
        unifiedCutoffIso,
        activeFilters.cursor
      )
    : null;

  return NextResponse.json({
    ok: true,
    summary: resolvedSummary,
    statsAvailable: resolvedStatsAvailable,
    statsUnavailableReason: resolvedReason,
    totalCount,
    hasMore: hasMoreAfterTail,
    cutoffIso: unifiedCutoffIso,
  });
}
