import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  buildRateLimitKey,
  enforceRateLimit,
  sanitizeSafeUrl,
  verifySameOrigin,
} from "@/lib/security";
import { seedRichShowcaseMenuIfEmpty } from "@/lib/demo-seed";

async function enforceAdminRateLimit(adminId: string, scope: string) {
  const rl = await enforceRateLimit(
    buildRateLimitKey(scope, adminId),
    35,
    600
  );
  if (rl.status === "rate_limited") {
    return NextResponse.json(
      { error: "تم تجاوز الحد المسموح للعمليات الإدارية، يرجى الانتظار قليلاً" },
      { status: 429 }
    );
  }
  if (rl.status === "unavailable") {
    return NextResponse.json(
      { error: "خدمة التحقق الأمني غير متاحة مؤقتاً" },
      { status: 503 }
    );
  }
  return null;
}

async function requireSuperAdmin() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "super_admin") return null;
  return { user, supabase };
}

const safeOptionalUrl = z
  .string()
  .trim()
  .max(500)
  .optional()
  .nullable()
  .refine((val) => !val || sanitizeSafeUrl(val) !== null, {
    message: "الرابط غير صالح أو غير آمن",
  });

const tenantSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "المعرف يجب أن يحتوي على حروف إنجليزية وأرقام وشرطات فقط"),
  name_ar: z.string().trim().min(2, "الاسم بالعربية مطلوب").max(150),
  name_en: z.string().trim().max(150).optional().nullable(),
  story: z.string().max(1500).optional().nullable(),
  description: z.string().max(600).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  whatsapp: z.string().max(30).optional().nullable(),
  instagram: z.string().max(250).optional().nullable(),
  facebook: z.string().max(250).optional().nullable(),
  tiktok: z.string().max(250).optional().nullable(),
  has_delivery: z.boolean().default(true),
  delivery_note: z.string().max(300).optional().nullable(),
  logo_url: safeOptionalUrl,
  cover_url: safeOptionalUrl,
  primary_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "صيغة اللون الأساسي غير صالحة")
    .default("#0B2D5B"),
  accent_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "صيغة اللون الثانوي غير صالحة")
    .default("#FF7A00"),
  background_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .nullable(),
  card_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .nullable(),
  text_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .nullable(),
  button_text_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .nullable(),
  currency: z.string().trim().min(1).max(20).default("ر.ي"),
  timezone: z.string().trim().min(2).max(80).default("Asia/Aden").optional(),
  is_active: z.boolean().default(true),
  is_demo: z.boolean().optional(),
  seedDemoTemplate: z.boolean().optional(),
  suspended_message: z.string().max(500).optional(),
});

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const ctx = await requireSuperAdmin();
  if (!ctx) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  const limited = await enforceAdminRateLimit(ctx.user.id, "admin-tenants-post");
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const parsed = tenantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "بيانات غير صالحة" },
      { status: 400 }
    );
  }

  const { id: _unusedId, seedDemoTemplate, ...payload } = parsed.data;
  void _unusedId;

  let { data, error } = await ctx.supabase
    .from("tenants")
    .insert(payload)
    .select()
    .single();

  if (error && /column .* does not exist/i.test(error.message)) {
    const {
      background_color: _bg,
      text_color: _tc,
      card_color: _cc,
      button_text_color: _btc,
      ...legacyPayload
    } = payload;
    void _bg;
    void _tc;
    void _cc;
    void _btc;
    const retry = await ctx.supabase
      .from("tenants")
      .insert(legacyPayload)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  let seedApplied = false;
  let seedWarning: string | null = null;
  if (seedDemoTemplate && data?.id) {
    const seedRes = await seedRichShowcaseMenuIfEmpty(ctx.supabase, data.id, {
      isPlatformDemo: false,
    });
    seedApplied = seedRes.seeded;
    if (!seedRes.ok) {
      seedWarning =
        "تم إنشاء الجهة بنجاح، لكن تعذرت تهيئة القالب الافتراضي؛ يمكنك المحاولة مجدداً أو إضافة الأقسام يدوياً.";
    }
  }

  return NextResponse.json({
    ok: true,
    tenant: data,
    seedApplied,
    ...(seedWarning ? { seedWarning } : {}),
  });
}

export async function PATCH(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const ctx = await requireSuperAdmin();
  if (!ctx) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  const limited = await enforceAdminRateLimit(ctx.user.id, "admin-tenants-patch");
  if (limited) return limited;

  const body = await request.json().catch(() => null);
  const parsed = tenantSchema.partial().extend({ id: z.string().uuid() }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "بيانات غير صالحة" },
      { status: 400 }
    );
  }

  const { id, ...updates } = parsed.data;
  let { data, error } = await ctx.supabase
    .from("tenants")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error && /column .* does not exist/i.test(error.message)) {
    const {
      background_color: _bg,
      text_color: _tc,
      card_color: _cc,
      button_text_color: _btc,
      ...legacyUpdates
    } = updates;
    void _bg;
    void _tc;
    void _cc;
    void _btc;
    const retry = await ctx.supabase
      .from("tenants")
      .update(legacyUpdates)
      .eq("id", id)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, tenant: data });
}

export async function DELETE(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const ctx = await requireSuperAdmin();
  if (!ctx) return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  const limited = await enforceAdminRateLimit(ctx.user.id, "admin-tenants-del");
  if (limited) return limited;

  const rawId = request.nextUrl.searchParams.get("id");
  const parsedId = z.string().uuid().safeParse(rawId);
  if (!parsedId.success) {
    return NextResponse.json({ error: "معرف الجهة غير صالح" }, { status: 400 });
  }
  const id = parsedId.data;

  const { error } = await ctx.supabase.from("tenants").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
