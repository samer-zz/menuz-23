import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import {
  buildRateLimitKey,
  enforceRateLimit,
  getRateLimitIdentifier,
  verifySameOrigin,
} from "@/lib/security";
import { seedRichShowcaseMenuIfEmpty } from "@/lib/demo-seed";

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const ident = getRateLimitIdentifier(request);
  const rl = await enforceRateLimit(buildRateLimitKey("demo", ident), 20, 60);
  if (rl.status === "rate_limited") {
    return NextResponse.json(
      { error: "يرجى الانتظار قليلاً قبل إعادة المحاولة" },
      { status: 429 }
    );
  }
  if (rl.status === "unavailable") {
    return NextResponse.json(
      { error: "خدمة التحقق الأمني غير متاحة مؤقتاً، يمكنك فتح المنيو التجريبي مباشرة" },
      { status: 503 }
    );
  }

  try {
    const supabase = await createServerSupabase();

    // 1. Check via anon/session RLS first (only active demo tenant is visible publicly)
    const { data: activeDemo } = await supabase
      .from("tenants")
      .select("id, slug, is_active, is_demo")
      .eq("slug", "demo")
      .eq("is_active", true)
      .maybeSingle();

    if (activeDemo) {
      return NextResponse.json({ ok: true, slug: "demo", url: "/m/demo" });
    }

    // 2. If demo is missing or suspended, ONLY an authenticated super_admin may provision/reactivate it
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "المنيو التجريبي غير متاح حالياً" },
        { status: 403 }
      );
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role !== "super_admin") {
      return NextResponse.json(
        { error: "المنيو التجريبي متوقف حالياً من الإدارة" },
        { status: 403 }
      );
    }

    const admin = createAdminSupabase();
    const { data: existing } = await admin
      .from("tenants")
      .select("id, slug, is_active")
      .eq("slug", "demo")
      .maybeSingle();

    if (existing) {
      const { error: updateErr } = await admin
        .from("tenants")
        .update({ is_active: true, is_demo: true })
        .eq("id", existing.id);

      if (updateErr) {
        return NextResponse.json(
          { error: "تعذر تفعيل المنيو التجريبي" },
          { status: 500 }
        );
      }

      // Non-destructive: only seeds if the demo tenant is completely empty; rolls back partial creations on error
      const seedRes = await seedRichShowcaseMenuIfEmpty(admin, existing.id, {
        isPlatformDemo: true,
      });

      if (!seedRes.ok) {
        return NextResponse.json(
          {
            ok: false,
            seedStatus: seedRes.status,
            error: seedRes.error || "تعذر تهيئة بيانات المنيو التجريبي",
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        ok: true,
        slug: "demo",
        url: "/m/demo",
        seedStatus: seedRes.status,
        seeded: seedRes.seeded,
        skippedExisting: seedRes.skippedExisting,
      });
    }

    const { data: created, error: createErr } = await admin
      .from("tenants")
      .insert({
        slug: "demo",
        name_ar: "مطعم مينوز التجريبي",
        name_en: "MENUZ DEMO",
        story:
          "منيو تجريبي تفاعلي يستعرض إمكانات منصة مينوز v5.1 من شركة سامرز للحلول الذكية.",
        description:
          "نموذج حي لمنيو رقمي متكامل: أحجام ونكهات وإضافات، ومشاركة الفاتورة عبر WhatsApp أو SMS.",
        address: "صنعاء - شارع القيادة - نموذج عرض تفاعلي",
        phone: "776951100",
        whatsapp: "967776951100",
        instagram: "menuz.app",
        has_delivery: true,
        delivery_note: "توصيل تجريبي سريع خلال 30 دقيقة",
        logo_url: "/branding/menuz_mark_white.png",
        cover_url:
          "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1600&q=80",
        primary_color: "#0B2D5B",
        accent_color: "#FF7A00",
        currency: "ر.ي",
        is_active: true,
        is_demo: true,
      })
      .select("id")
      .single();

    if (createErr || !created) {
      return NextResponse.json(
        { error: "تعذر إنشاء المنيو التجريبي" },
        { status: 500 }
      );
    }

    const seedRes = await seedRichShowcaseMenuIfEmpty(admin, created.id, {
      isPlatformDemo: true,
    });

    if (!seedRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          seedStatus: seedRes.status,
          error: seedRes.error || "تعذر تهيئة أصناف المنيو التجريبي",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      slug: "demo",
      url: "/m/demo",
      seedStatus: seedRes.status,
      seeded: seedRes.seeded,
      skippedExisting: seedRes.skippedExisting,
    });
  } catch {
    return NextResponse.json(
      { error: "تعذر الوصول إلى المنيو التجريبي" },
      { status: 500 }
    );
  }
}
