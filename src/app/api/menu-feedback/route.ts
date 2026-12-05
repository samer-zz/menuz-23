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
    occurredAt: z.string().datetime({ offset: true }).optional().nullable(),
  })
  .strict();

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

    const admin = createAdminSupabase();
    const { data, error } = await admin.rpc("submit_menu_feedback", {
      p_tenant_id: parsed.data.tenantId,
      p_client_submission_id: parsed.data.clientSubmissionId,
      p_rating: parsed.data.rating,
      p_comment: cleanComment || null,
      p_customer_phone: cleanPhone || null,
      p_occurred_at: parsed.data.occurredAt ?? null,
    });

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
 */
export async function GET(request: NextRequest) {
  const auth = await requireSuperAdminSession();
  if (!auth.ctx) {
    return NextResponse.json({ error: "غير مصرح" }, { status: auth.status });
  }

  const sp = request.nextUrl.searchParams;
  const tenantId = sp.get("tenantId");
  const ratingParam = sp.get("rating");
  const period = sp.get("period") ?? "all";
  const search = sp.get("q")?.trim() ?? "";

  let query = auth.ctx.supabase
    .from("menu_feedback")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(250);

  if (tenantId && z.string().uuid().safeParse(tenantId).success) {
    query = query.eq("tenant_id", tenantId);
  }

  if (ratingParam && /^[1-5]$/.test(ratingParam)) {
    query = query.eq("rating", Number(ratingParam));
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

  return NextResponse.json({ ok: true, feedback: data ?? [] });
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
