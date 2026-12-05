import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import {
  buildRateLimitKey,
  enforceRateLimit,
  getRateLimitIdentifier,
  verifySameOrigin,
} from "@/lib/security";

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
      await admin
        .from("tenants")
        .update({ is_active: true, is_demo: true })
        .eq("id", existing.id);

      return NextResponse.json({ ok: true, slug: "demo", url: "/m/demo" });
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

    const { data: catFast } = await admin
      .from("categories")
      .insert({
        tenant_id: created.id,
        name: "وجبات سريعة",
        description: "برجر، بيتزا، ومقرمشات طازجة",
        sort_order: 1,
        is_active: true,
      })
      .select("id")
      .single();

    const { data: catDrinks } = await admin
      .from("categories")
      .insert({
        tenant_id: created.id,
        name: "مشروبات",
        description: "قهوة مختصة وعصائر باردة",
        sort_order: 2,
        is_active: true,
      })
      .select("id")
      .single();

    if (catFast && catDrinks) {
      await admin.from("menu_items").insert([
        {
          tenant_id: created.id,
          category_id: catFast.id,
          name: "برجر سماش كلاسيك دبل",
          ingredients: "لحم طازج، جبن شيدر، خبز بريوش",
          price: 1800,
          image_url:
            "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80",
          is_available: true,
          is_featured: true,
          featured_sort_order: 1,
          badges: ["best_seller"],
          sort_order: 1,
          modifier_groups: [
            {
              id: "grp-burger-extras",
              name: "إضافات اختيارية",
              group_kind: "extra",
              required: false,
              selection_type: "multiple",
              min_selection: 0,
              max_selection: 3,
              sort_order: 1,
              options: [
                {
                  id: "opt-cheddar",
                  name: "إضافة جبن شيدر",
                  price_delta: 200,
                  is_available: true,
                  sort_order: 1,
                },
                {
                  id: "opt-jalapeno",
                  name: "شرائح هالبينو",
                  price_delta: 100,
                  is_available: true,
                  sort_order: 2,
                },
              ],
            },
          ],
        },
        {
          tenant_id: created.id,
          category_id: catFast.id,
          name: "بطاطس كرسبي مقرمشة",
          ingredients: "بطاطس طازجة مقرمشة بلمسة بهارات",
          price: 500,
          image_url:
            "https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?auto=format&fit=crop&w=900&q=80",
          is_available: true,
          is_featured: false,
          featured_sort_order: 0,
          badges: ["best_seller"],
          sort_order: 2,
        },
        {
          tenant_id: created.id,
          category_id: catDrinks.id,
          name: "عصير مانجو طبيعي",
          ingredients: "مانجو طازج 100%",
          price: 500,
          image_url:
            "https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=900&q=80",
          is_available: true,
          is_featured: true,
          featured_sort_order: 2,
          badges: ["best_seller"],
          sort_order: 1,
          variants: [
            { id: "var-sm", name: "صغير", price: 500, is_available: true, sort_order: 1 },
            { id: "var-md", name: "وسط", price: 700, is_available: true, sort_order: 2 },
            { id: "var-lg", name: "كبير", price: 1000, is_available: true, sort_order: 3 },
          ],
        },
        {
          tenant_id: created.id,
          category_id: catDrinks.id,
          name: "كركديه مثلج بالنكهات",
          ingredients: "كركديه بارد بنكهات فواكه طبيعية",
          price: 600,
          image_url:
            "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=900&q=80",
          is_available: true,
          is_featured: true,
          featured_sort_order: 3,
          badges: ["new"],
          sort_order: 2,
          modifier_groups: [
            {
              id: "grp-flavor",
              name: "اختر النكهة",
              group_kind: "flavor",
              required: true,
              selection_type: "single",
              min_selection: 1,
              max_selection: 1,
              sort_order: 1,
              options: [
                { id: "opt-peach", name: "خوخ", price_delta: 0, is_available: true, sort_order: 1 },
                { id: "opt-berry", name: "توت", price_delta: 0, is_available: true, sort_order: 2 },
                { id: "opt-cherry", name: "كرز", price_delta: 0, is_available: true, sort_order: 3 },
                { id: "opt-pineapple", name: "أناناس", price_delta: 0, is_available: true, sort_order: 4 },
              ],
            },
          ],
        },
      ]);
    }

    await admin.from("wallets").insert({
      tenant_id: created.id,
      name: "جيب (نموذج تجريبي)",
      account_number: "776951100",
      account_name: "حساب مينوز التجريبي",
      is_active: true,
      sort_order: 1,
    });

    return NextResponse.json({ ok: true, slug: "demo", url: "/m/demo" });
  } catch {
    return NextResponse.json(
      { error: "تعذر الوصول إلى المنيو التجريبي" },
      { status: 500 }
    );
  }
}
