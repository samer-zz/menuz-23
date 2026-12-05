import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Non-destructive, idempotent showcase seed helper for newly provisioned
 * `/m/demo` or `seedDemoTemplate` tenants.
 *
 * SAFETY GUARANTEE:
 * If the target tenant ALREADY has any categories or menu items (e.g. live
 * admin-edited `/m/demo`), this function exits immediately without modifying
 * or overwriting any existing tenant data.
 */
export async function seedRichShowcaseMenuIfEmpty(
  supabase: SupabaseClient,
  tenantId: string,
  options?: { isPlatformDemo?: boolean }
): Promise<{ seeded: boolean; skippedExisting: boolean }> {
  const [{ count: existingCats }, { count: existingItems }] = await Promise.all(
    [
      supabase
        .from("categories")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId),
      supabase
        .from("menu_items")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId),
    ]
  );

  if ((existingCats ?? 0) > 0 || (existingItems ?? 0) > 0) {
    return { seeded: false, skippedExisting: true };
  }

  const [{ data: catMain }, { data: catDrinks }, { data: catDesserts }] =
    await Promise.all([
      supabase
        .from("categories")
        .insert({
          tenant_id: tenantId,
          name: "وجبات رئيسية وبرجر",
          description: "برجر سماش طازج، ساندويتشات، ومقرمشات ساخنة",
          sort_order: 1,
          is_active: true,
        })
        .select("id")
        .single(),
      supabase
        .from("categories")
        .insert({
          tenant_id: tenantId,
          name: "مشروبات وعصائر مختصة",
          description: "عصائر طبيعية متعددة الأحجام ومشروبات مثلجة بالنكهات",
          sort_order: 2,
          is_active: true,
        })
        .select("id")
        .single(),
      supabase
        .from("categories")
        .insert({
          tenant_id: tenantId,
          name: "حلويات ومخبوزات",
          description: "تحلية يومية طازجة تكمل وجبتك",
          sort_order: 3,
          is_active: true,
        })
        .select("id")
        .single(),
    ]);

  if (catMain && catDrinks && catDesserts) {
    await supabase.from("menu_items").insert([
      {
        tenant_id: tenantId,
        category_id: catMain.id,
        name: "برجر سماش كلاسيك دبل",
        ingredients:
          "شريحتان لحم بقري طازج، جبن شيدر ذائب، مخلل وصوص خاص في خبز بريوش محمص",
        price: 1800,
        original_price: 2200,
        image_url:
          "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80",
        is_available: true,
        is_featured: true,
        featured_sort_order: 1,
        badges: ["best_seller", "limited_offer"],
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
              {
                id: "opt-truffle",
                name: "صوص ترافل مدخن",
                price_delta: 250,
                is_available: true,
                sort_order: 3,
              },
            ],
          },
        ],
      },
      {
        tenant_id: tenantId,
        category_id: catMain.id,
        name: "بطاطس كرسبي مقرمشة",
        ingredients: "بطاطس طازجة مقرمشة بلمسة بهارات الكاجون الخاصة",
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
        tenant_id: tenantId,
        category_id: catDrinks.id,
        name: "عصير مانجو طبيعي",
        ingredients: "مانجو تهامي طبيعي طازج 100% يُحضّر عند الطلب",
        price: 500,
        image_url:
          "https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=900&q=80",
        is_available: true,
        is_featured: true,
        featured_sort_order: 2,
        badges: ["best_seller"],
        sort_order: 1,
        variants: [
          {
            id: "var-sm",
            name: "صغير",
            price: 500,
            is_available: true,
            sort_order: 1,
          },
          {
            id: "var-md",
            name: "وسط",
            price: 700,
            is_available: true,
            sort_order: 2,
          },
          {
            id: "var-lg",
            name: "كبير",
            price: 1000,
            is_available: true,
            sort_order: 3,
          },
        ],
      },
      {
        tenant_id: tenantId,
        category_id: catDrinks.id,
        name: "كركديه مثلج بالنكهات",
        ingredients: "مشروب كركديه بارد ومنعش بنكهات الفواكه الطبيعية",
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
              {
                id: "opt-peach",
                name: "خوخ",
                price_delta: 0,
                is_available: true,
                sort_order: 1,
              },
              {
                id: "opt-berry",
                name: "توت",
                price_delta: 0,
                is_available: true,
                sort_order: 2,
              },
              {
                id: "opt-cherry",
                name: "كرز",
                price_delta: 0,
                is_available: true,
                sort_order: 3,
              },
              {
                id: "opt-pineapple",
                name: "أناناس",
                price_delta: 0,
                is_available: true,
                sort_order: 4,
              },
            ],
          },
        ],
      },
      {
        tenant_id: tenantId,
        category_id: catDrinks.id,
        name: "سبانش لاتيه مثلج",
        ingredients: "إسبريسو مختص مع حليب مكثف محلى ومكعبات الثلج",
        price: 900,
        image_url:
          "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=900&q=80",
        is_available: true,
        is_featured: false,
        featured_sort_order: 0,
        badges: ["new"],
        sort_order: 3,
        variants: [
          {
            id: "var-latte-reg",
            name: "وسط",
            price: 900,
            is_available: true,
            sort_order: 1,
          },
          {
            id: "var-latte-lg",
            name: "كبير",
            price: 1200,
            is_available: true,
            sort_order: 2,
          },
        ],
      },
      {
        tenant_id: tenantId,
        category_id: catDesserts.id,
        name: "تشيز كيك التوت البري",
        ingredients: "طبقة جبن كريمية غنية فوق بسكويت الزبدة مع صوص التوت الطبيعي",
        price: 1400,
        image_url:
          "https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=80",
        is_available: true,
        is_featured: true,
        featured_sort_order: 4,
        badges: ["best_seller"],
        sort_order: 1,
      },
    ]);
  }

  if (options?.isPlatformDemo) {
    const [{ count: existingOffers }, { count: existingWallets }] =
      await Promise.all([
        supabase
          .from("offers")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId),
        supabase
          .from("wallets")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId),
      ]);

    if ((existingOffers ?? 0) === 0) {
      await supabase.from("offers").insert([
        {
          tenant_id: tenantId,
          title: "خصم 20% على وجبات البرجر المزدوج",
          description: "استمتع بخصم فوري لفترة محدودة عند الطلب عبر المنيو الرقمي",
          discount_percentage: 20,
          badge_text: "عرض اليوم",
          is_active: true,
        },
        {
          tenant_id: tenantId,
          title: "قهوة + تشيز كيك بسعر خاص",
          description: "اطلب سبانش لاتيه مع تشيز كيك التوت واستفد من العرض المسائي",
          badge_text: "باقة التوفير",
          is_active: true,
        },
      ]);
    }

    if ((existingWallets ?? 0) === 0) {
      await supabase.from("wallets").insert([
        {
          tenant_id: tenantId,
          name: "محفظة جيب (نموذج تجريبي)",
          account_number: "776951100",
          account_name: "مطعم مينوز التجريبي",
          is_active: true,
          sort_order: 1,
        },
        {
          tenant_id: tenantId,
          name: "كريمي ام فلوس (نموذج تجريبي)",
          account_number: "300455890",
          account_name: "مطعم مينوز التجريبي",
          is_active: true,
          sort_order: 2,
        },
      ]);
    }

    const { count: existingNotifs } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId);

    if ((existingNotifs ?? 0) === 0) {
      const expires = new Date(Date.now() + 30 * 24 * 3600_000).toISOString();
      await supabase.from("notifications").insert({
        tenant_id: tenantId,
        title: "أهلاً بكم في المنيو التفاعلي لمنصة مينوز!",
        body: "جرّب تبديل أنماط العرض (بطاقات / قائمة / كلاسيكي)، تخصيص الأحجام والنكهات، وإرسال الفاتورة عبر WhatsApp أو SMS.",
        expires_at: expires,
      });
    }
  }

  return { seeded: true, skippedExisting: false };
}
