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
import type { FeedbackSummaryStats, MenuFeedbackRow } from "@/types/database";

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

function computeSummaryFromRows(rows: MenuFeedbackRow[]): FeedbackSummaryStats {
  const totalCount = rows.length;
  if (totalCount === 0) {
    return {
      total_count: 0,
      avg_rating: 0,
      positive_count: 0,
      positive_pct: 0,
      with_notes_count: 0,
      whatsapp_count: 0,
      sms_count: 0,
      stars_1: 0,
      stars_2: 0,
      stars_3: 0,
      stars_4: 0,
      stars_5: 0,
    };
  }
  const sum = rows.reduce((acc, r) => acc + Number(r.rating || 0), 0);
  const positiveCount = rows.filter((r) => Number(r.rating) >= 4).length;
  const withNotesCount = rows.filter(
    (r) => Boolean(r.comment && r.comment.trim().length > 0)
  ).length;
  const whatsappCount = rows.filter(
    (r) => r.share_channel === "whatsapp"
  ).length;
  const smsCount = rows.filter((r) => r.share_channel === "sms").length;

  return {
    total_count: totalCount,
    avg_rating: Number((sum / totalCount).toFixed(2)),
    positive_count: positiveCount,
    positive_pct: Math.round((positiveCount / totalCount) * 100),
    with_notes_count: withNotesCount,
    whatsapp_count: whatsappCount,
    sms_count: smsCount,
    stars_1: rows.filter((r) => Number(r.rating) === 1).length,
    stars_2: rows.filter((r) => Number(r.rating) === 2).length,
    stars_3: rows.filter((r) => Number(r.rating) === 3).length,
    stars_4: rows.filter((r) => Number(r.rating) === 4).length,
    stars_5: rows.filter((r) => Number(r.rating) === 5).length,
  };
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
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const clientId = getRateLimitIdentifier(request);
  const ipRl = await enforceRateLimit(
    buildRateLimitKey("menu-feedback-ip", clientId),
    10,
    900
  );
  if (ipRl.status === "rate_limited") {
    return NextResponse.json(
      { error: "تم إرسال عدة تقييمات مؤخراً، شكراً لمشاركتك" },
      { status: 429 }
    );
  }
  if (ipRl.status === "unavailable") {
    return NextResponse.json(
      { error: "الخدمة غير متاحة مؤقتاً، سيتم المحاولة لاحقاً" },
      { status: 503 }
    );
  }

  try {
    const rawText = await request.text();
    if (rawText.length > 4096) {
      return NextResponse.json(
        { error: "حجم البيانات يتجاوز الحد المسموح" },
        { status: 413 }
      );
    }

    const body = JSON.parse(rawText);
    const parsed = feedbackSubmitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "يرجى اختيار تقييم صحيح بين 1 و 5" },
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
        { error: "تم استلام تقييمك بالفعل، شكراً لك" },
        { status: 429 }
      );
    }
    if (tenantIpRl.status === "unavailable") {
      return NextResponse.json(
        { error: "الخدمة غير متاحة مؤقتاً" },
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
      return NextResponse.json(
        { error: "تعذر حفظ التقييم حالياً" },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, result: data });
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  }
}

/**
 * Strictly Super Admin ONLY. Tenant Admins receive 403 Forbidden.
 * Returns recent paginated rows plus full-dataset `summary` (never capped at 200 rows).
 */
export async function GET(request: NextRequest) {
  const auth = await requireSuperAdminSession();
  if (!auth.ctx) {
    return NextResponse.json({ error: "غير مصرح" }, { status: auth.status });
  }

  const sp = request.nextUrl.searchParams;
  const tenantId = sp.get("tenantId");
  const validTenantId =
    tenantId && z.string().uuid().safeParse(tenantId).success ? tenantId : null;
  const ratingParam = sp.get("rating");
  const channelParam = sp.get("channel");
  const period = sp.get("period") ?? "all";
  const search = sp.get("q")?.trim() ?? "";

  let query = auth.ctx.supabase
    .from("menu_feedback")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(250);

  if (validTenantId) {
    query = query.eq("tenant_id", validTenantId);
  }

  if (ratingParam && /^[1-5]$/.test(ratingParam)) {
    query = query.eq("rating", Number(ratingParam));
  }

  if (
    channelParam === "whatsapp" ||
    channelParam === "sms" ||
    channelParam === "general"
  ) {
    query = query.eq("share_channel", channelParam);
  }

  if (period === "24h" || period === "7d" || period === "30d") {
    const ms =
      period === "24h"
        ? 24 * 3600_000
        : period === "7d"
          ? 7 * 24 * 3600_000
          : 30 * 24 * 3600_000;
    query = query.gte("created_at", new Date(Date.now() - ms).toISOString());
  }

  if (search) {
    const safeLike = search.replace(/[%_]/g, "").slice(0, 80);
    if (safeLike) {
      query = query.ilike("comment", `%${safeLike}%`);
    }
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: "تعذر جلب التقييمات" },
      { status: 500 }
    );
  }

  const rows = (data ?? []) as MenuFeedbackRow[];

  // Compute full-table summary via RPC (never capped at 200/250 rows) when available
  let summary: FeedbackSummaryStats | null = null;
  if (typeof auth.ctx.supabase.rpc === "function") {
    try {
      const rpcRes = await auth.ctx.supabase.rpc("get_menu_feedback_stats", {
        p_tenant_id: validTenantId,
        p_rating:
          ratingParam && /^[1-5]$/.test(ratingParam)
            ? Number(ratingParam)
            : null,
        p_period: period,
        p_search: search || null,
        p_share_channel:
          channelParam === "whatsapp" ||
          channelParam === "sms" ||
          channelParam === "general"
            ? channelParam
            : null,
      });
      if (!rpcRes.error && rpcRes.data) {
        summary = rpcRes.data as FeedbackSummaryStats;
      }
    } catch {
      summary = null;
    }
  }

  if (!summary) {
    summary = computeSummaryFromRows(rows);
  }

  return NextResponse.json({
    ok: true,
    feedback: rows,
    summary,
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

  const rawId = request.nextUrl.searchParams.get("id");
  const parsedId = z.string().uuid().safeParse(rawId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "معرف التقييم غير صالح" }, { status: 400 });
  }

  const { error } = await auth.ctx.supabase
    .from("menu_feedback")
    .delete()
    .eq("id", parsedId.data);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
