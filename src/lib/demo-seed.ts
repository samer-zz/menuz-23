import type { SupabaseClient } from "@supabase/supabase-js";

export interface DemoSeedResult {
  ok: boolean;
  seeded: boolean;
  skippedExisting: boolean;
  failedStep?:
    | "precheck"
    | "categories"
    | "race_check"
    | "menu_items"
    | "offers"
    | "wallets"
    | "notifications";
  error?: string;
  rollbackCompleted?: boolean;
}

interface CreatedSeedArtifacts {
  categories: string[];
  menu_items: string[];
  offers: string[];
  wallets: string[];
  notifications: string[];
}

// Per-tenant in-process async mutex preventing duplicate concurrent seeding on the same runtime
const tenantSeedLocks = new Map<string, Promise<void>>();

async function withTenantSeedMutex<T>(
  tenantId: string,
  bypassLocalLock: boolean,
  task: () => Promise<T>
): Promise<T> {
  if (bypassLocalLock) {
    return task();
  }
  const previous = tenantSeedLocks.get(tenantId) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentGate = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.then(() => currentGate);
  tenantSeedLocks.set(tenantId, chained);

  await previous;
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (tenantSeedLocks.get(tenantId) === chained) {
      tenantSeedLocks.delete(tenantId);
    }
  }
}

/**
 * Safely rolls back ONLY the exact row IDs created during the current failed seed attempt.
 * Never executes an unscoped tenant delete and never touches pre-existing rows.
 */
async function rollbackCreatedArtifacts(
  supabase: SupabaseClient,
  tenantId: string,
  created: CreatedSeedArtifacts
): Promise<boolean> {
  let clean = true;

  const deleteByIds = async (
    table:
      | "notifications"
      | "wallets"
      | "offers"
      | "menu_items"
      | "categories",
    ids: string[]
  ) => {
    if (ids.length === 0) return;
    try {
      const { error } = await supabase
        .from(table)
        .delete()
        .eq("tenant_id", tenantId)
        .in("id", ids);
      if (error) {
        clean = false;
        console.error(
          `[demo-seed] Rollback failed for ${table} (tenant=${tenantId}):`,
          error.message
        );
      }
    } catch (err) {
      clean = false;
      console.error(
        `[demo-seed] Rollback exception for ${table} (tenant=${tenantId}):`,
        err
      );
    }
  };

  await deleteByIds("notifications", created.notifications);
  await deleteByIds("wallets", created.wallets);
  await deleteByIds("offers", created.offers);
  await deleteByIds("menu_items", created.menu_items);

  // Also ensure any orphan items attached strictly to newly created categories are removed before deleting categories
  if (created.categories.length > 0 && created.menu_items.length === 0) {
    try {
      const { error } = await supabase
        .from("menu_items")
        .delete()
        .eq("tenant_id", tenantId)
        .in("category_id", created.categories);
      if (error) {
        clean = false;
      }
    } catch {
      clean = false;
    }
  }

  await deleteByIds("categories", created.categories);
  return clean;
}

function buildShowcaseMenuItems(
  tenantId: string,
  catMainId: string,
  catDrinksId: string,
  catDessertsId: string
) {
  return [
    {
      tenant_id: tenantId,
      category_id: catMainId,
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
      category_id: catMainId,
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
      category_id: catDrinksId,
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
      category_id: catDrinksId,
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
      category_id: catDrinksId,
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
      category_id: catDessertsId,
      name: "تشيز كيك التوت البري",
      ingredients:
        "طبقة جبن كريمية غنية فوق بسكويت الزبدة مع صوص التوت الطبيعي",
      price: 1400,
      image_url:
        "https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=80",
      is_available: true,
      is_featured: true,
      featured_sort_order: 4,
      badges: ["best_seller"],
      sort_order: 1,
    },
  ];
}

/**
 * Non-destructive, rollback-safe, concurrency-guarded showcase menu seeder for
 * newly provisioned `/m/demo` or `seedDemoTemplate` tenants.
 *
 * SAFETY GUARANTEES:
 * 1. Pre-existing data (even partial data in categories, items, offers, wallets,
 *    or notifications) is NEVER treated as empty and NEVER deleted or modified.
 * 2. Every Supabase query result and error is explicitly verified.
 * 3. Any mid-seed failure cleanly rolls back ONLY the exact IDs created during
 *    this attempt, logs the failure, and returns `seeded: false, ok: false`.
 * 4. Concurrent calls (same process or distributed instances) never duplicate
 *    categories/items or corrupt `sort_order`.
 */
export async function seedRichShowcaseMenuIfEmpty(
  supabase: SupabaseClient,
  tenantId: string,
  options?: { isPlatformDemo?: boolean; bypassLocalLock?: boolean }
): Promise<DemoSeedResult> {
  if (!tenantId || typeof tenantId !== "string") {
    return {
      ok: false,
      seeded: false,
      skippedExisting: false,
      failedStep: "precheck",
      error: "معرف الجهة غير صالح لعملية التهيئة",
    };
  }

  return withTenantSeedMutex(
    tenantId,
    Boolean(options?.bypassLocalLock),
    async () => {
      // 1. Strict pre-check across all tenant content tables:
      //    Never treat failed count queries or partial pre-existing rows as empty!
      const [catsCheck, itemsCheck, offersCheck, walletsCheck, notifsCheck] =
        await Promise.all([
          supabase
            .from("categories")
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", tenantId),
          supabase
            .from("menu_items")
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", tenantId),
          supabase
            .from("offers")
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", tenantId),
          supabase
            .from("wallets")
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", tenantId),
          supabase
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", tenantId),
        ]);

      const precheckFailure = [
        catsCheck,
        itemsCheck,
        offersCheck,
        walletsCheck,
        notifsCheck,
      ].find((r) => r.error || typeof r.count !== "number");

      if (precheckFailure) {
        const msg =
          precheckFailure.error?.message ||
          "تعذر التحقق من حالة بيانات الجهة قبل التهيئة";
        console.error(`[demo-seed] Precheck failed for tenant=${tenantId}:`, msg);
        return {
          ok: false,
          seeded: false,
          skippedExisting: false,
          failedStep: "precheck",
          error: msg,
        };
      }

      if (
        (catsCheck.count ?? 0) > 0 ||
        (itemsCheck.count ?? 0) > 0 ||
        (offersCheck.count ?? 0) > 0 ||
        (walletsCheck.count ?? 0) > 0 ||
        (notifsCheck.count ?? 0) > 0
      ) {
        return { ok: true, seeded: false, skippedExisting: true };
      }

      const created: CreatedSeedArtifacts = {
        categories: [],
        menu_items: [],
        offers: [],
        wallets: [],
        notifications: [],
      };

      const categoryDefinitions = [
        {
          tenant_id: tenantId,
          name: "وجبات رئيسية وبرجر",
          description: "برجر سماش طازج، ساندويتشات، ومقرمشات ساخنة",
          sort_order: 1,
          is_active: true,
        },
        {
          tenant_id: tenantId,
          name: "مشروبات وعصائر مختصة",
          description: "عصائر طبيعية متعددة الأحجام ومشروبات مثلجة بالنكهات",
          sort_order: 2,
          is_active: true,
        },
        {
          tenant_id: tenantId,
          name: "حلويات ومخبوزات",
          description: "تحلية يومية طازجة تكمل وجبتك",
          sort_order: 3,
          is_active: true,
        },
      ];

      // 2. Insert categories sequentially in deterministic order, tracking every created ID
      const insertedCatIdsByOrder: string[] = [];
      for (const catPayload of categoryDefinitions) {
        const catRes = await supabase
          .from("categories")
          .insert(catPayload)
          .select("id")
          .single();

        if (catRes.error || !catRes.data?.id) {
          const errMsg =
            catRes.error?.message || "تعذر إنشاء أقسام القائمة التجريبية";
          console.error(
            `[demo-seed] Category insert failed (sort_order=${catPayload.sort_order}, tenant=${tenantId}):`,
            errMsg
          );
          const rollbackCompleted = await rollbackCreatedArtifacts(
            supabase,
            tenantId,
            created
          );
          return {
            ok: false,
            seeded: false,
            skippedExisting: false,
            failedStep: "categories",
            error: errMsg,
            rollbackCompleted,
          };
        }

        created.categories.push(catRes.data.id);
        insertedCatIdsByOrder.push(catRes.data.id);
      }

      // 3. Cross-instance optimistic concurrency verification:
      //    If another serverless worker raced concurrently, deterministically elect a single winner
      const verifyCatsRes = await supabase
        .from("categories")
        .select("id, created_at")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });

      if (verifyCatsRes.error || !Array.isArray(verifyCatsRes.data)) {
        const errMsg =
          verifyCatsRes.error?.message || "تعذر تأكيد تناسق الأقسام المضافة";
        console.error(
          `[demo-seed] Post-category verification failed (tenant=${tenantId}):`,
          errMsg
        );
        const rollbackCompleted = await rollbackCreatedArtifacts(
          supabase,
          tenantId,
          created
        );
        return {
          ok: false,
          seeded: false,
          skippedExisting: false,
          failedStep: "race_check",
          error: errMsg,
          rollbackCompleted,
        };
      }

      if (verifyCatsRes.data.length > created.categories.length) {
        const leaderId = verifyCatsRes.data[0]?.id;
        if (!leaderId || !created.categories.includes(leaderId)) {
          await rollbackCreatedArtifacts(supabase, tenantId, created);
          return { ok: true, seeded: false, skippedExisting: true };
        }
      }

      // 4. Insert all 6 showcase menu items and verify full count
      const [catMainId, catDrinksId, catDessertsId] = insertedCatIdsByOrder;
      const expectedItems = buildShowcaseMenuItems(
        tenantId,
        catMainId,
        catDrinksId,
        catDessertsId
      );

      const itemsRes = await supabase
        .from("menu_items")
        .insert(expectedItems)
        .select("id");

      if (Array.isArray(itemsRes.data)) {
        for (const row of itemsRes.data) {
          if (row?.id) created.menu_items.push(row.id);
        }
      }

      if (
        itemsRes.error ||
        !Array.isArray(itemsRes.data) ||
        itemsRes.data.length !== expectedItems.length
      ) {
        const errMsg =
          itemsRes.error?.message ||
          "تعذر إدراج أصناف القائمة التجريبية بالكامل";
        console.error(
          `[demo-seed] Menu items insert failed (tenant=${tenantId}):`,
          errMsg
        );
        const rollbackCompleted = await rollbackCreatedArtifacts(
          supabase,
          tenantId,
          created
        );
        return {
          ok: false,
          seeded: false,
          skippedExisting: false,
          failedStep: "menu_items",
          error: errMsg,
          rollbackCompleted,
        };
      }

      // 5. Platform Demo extras (offers, wallets, welcome notification) — all-or-nothing with full rollback
      if (options?.isPlatformDemo) {
        const expectedOffers = [
          {
            tenant_id: tenantId,
            title: "خصم 20% على وجبات البرجر المزدوج",
            description:
              "استمتع بخصم فوري لفترة محدودة عند الطلب عبر المنيو الرقمي",
            discount_percentage: 20,
            badge_text: "عرض اليوم",
            is_active: true,
          },
          {
            tenant_id: tenantId,
            title: "قهوة + تشيز كيك بسعر خاص",
            description:
              "اطلب سبانش لاتيه مع تشيز كيك التوت واستفد من العرض المسائي",
            badge_text: "باقة التوفير",
            is_active: true,
          },
        ];

        const offersRes = await supabase
          .from("offers")
          .insert(expectedOffers)
          .select("id");

        if (Array.isArray(offersRes.data)) {
          for (const row of offersRes.data) {
            if (row?.id) created.offers.push(row.id);
          }
        }

        if (
          offersRes.error ||
          !Array.isArray(offersRes.data) ||
          offersRes.data.length !== expectedOffers.length
        ) {
          const errMsg =
            offersRes.error?.message || "تعذر إدراج عروض المنيو التجريبي";
          console.error(
            `[demo-seed] Offers insert failed (tenant=${tenantId}):`,
            errMsg
          );
          const rollbackCompleted = await rollbackCreatedArtifacts(
            supabase,
            tenantId,
            created
          );
          return {
            ok: false,
            seeded: false,
            skippedExisting: false,
            failedStep: "offers",
            error: errMsg,
            rollbackCompleted,
          };
        }

        const expectedWallets = [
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
        ];

        const walletsRes = await supabase
          .from("wallets")
          .insert(expectedWallets)
          .select("id");

        if (Array.isArray(walletsRes.data)) {
          for (const row of walletsRes.data) {
            if (row?.id) created.wallets.push(row.id);
          }
        }

        if (
          walletsRes.error ||
          !Array.isArray(walletsRes.data) ||
          walletsRes.data.length !== expectedWallets.length
        ) {
          const errMsg =
            walletsRes.error?.message || "تعذر إدراج محافظ المنيو التجريبي";
          console.error(
            `[demo-seed] Wallets insert failed (tenant=${tenantId}):`,
            errMsg
          );
          const rollbackCompleted = await rollbackCreatedArtifacts(
            supabase,
            tenantId,
            created
          );
          return {
            ok: false,
            seeded: false,
            skippedExisting: false,
            failedStep: "wallets",
            error: errMsg,
            rollbackCompleted,
          };
        }

        const expires = new Date(Date.now() + 30 * 24 * 3600_000).toISOString();
        const notifsRes = await supabase
          .from("notifications")
          .insert({
            tenant_id: tenantId,
            title: "أهلاً بكم في المنيو التفاعلي لمنصة مينوز!",
            body: "جرّب تبديل أنماط العرض (بطاقات / قائمة / كلاسيكي)، تخصيص الأحجام والنكهات، وإرسال الفاتورة عبر WhatsApp أو SMS.",
            expires_at: expires,
          })
          .select("id");

        if (Array.isArray(notifsRes.data)) {
          for (const row of notifsRes.data) {
            if (row?.id) created.notifications.push(row.id);
          }
        }

        if (
          notifsRes.error ||
          !Array.isArray(notifsRes.data) ||
          notifsRes.data.length !== 1
        ) {
          const errMsg =
            notifsRes.error?.message || "تعذر إدراج إشعار المنيو التجريبي";
          console.error(
            `[demo-seed] Notifications insert failed (tenant=${tenantId}):`,
            errMsg
          );
          const rollbackCompleted = await rollbackCreatedArtifacts(
            supabase,
            tenantId,
            created
          );
          return {
            ok: false,
            seeded: false,
            skippedExisting: false,
            failedStep: "notifications",
            error: errMsg,
            rollbackCompleted,
          };
        }
      }

      return { ok: true, seeded: true, skippedExisting: false };
    }
  );
}
