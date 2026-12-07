-- ============================================================================
-- 010_demo_menu_refresh.sql — MENUZ v6: rebuild of the PLATFORM DEMO menu
-- ============================================================================
-- What it does:
--   Replaces the categories + menu items of the platform demo tenant ONLY
--   (tenants.slug = 'demo' AND tenants.is_demo = true) with a richer,
--   fully illustrated showcase menu (10 categories / 38 items, local
--   /demo-menu/*.webp photography, sizes, modifiers, badges, offers state).
--
-- Safety rules (enforced below):
--   * Aborts with an exception if the demo tenant cannot be identified.
--   * Every DELETE/INSERT is scoped to that tenant id — other tenants
--     (indomito, alwaleed, frieszone, doner, ...) are never touched.
--   * Offers, wallets, notifications and the tenant profile are preserved
--     (only one demo offer description is refreshed to match the new menu).
--   * Re-runnable: fixed UUIDs + delete-then-insert => no duplicates on
--     repeated execution.
--   * Additive-only schema: no DDL, no DROP, no constraint changes.
--
-- Rollback:
--   * Code/UI rollback: git tag `rollback/pre-v6-ui-refresh` (cb2b015).
--   * Demo data rollback: delete the demo menu rows and call
--     public.seed_rich_showcase_menu_if_empty(p_demo_tenant_id, true)
--     (migration 009) to restore the previous 3-category/6-item template,
--     or restore via Supabase PITR. Never restore production tenant data
--     as a way to roll back this file.
-- ============================================================================

do $$
declare
  v_tenant uuid;
  v_cat_burger uuid;
  v_cat_shawarma uuid;
  v_cat_broast uuid;
  v_cat_pizza uuid;
  v_cat_mains uuid;
  v_cat_noodles uuid;
  v_cat_coffee uuid;
  v_cat_juices uuid;
  v_cat_icecream uuid;
  v_cat_desserts uuid;
begin
  select id into v_tenant
  from public.tenants
  where slug = 'demo' and is_demo = true;

  if v_tenant is null then
    raise exception '010_demo_menu_refresh: platform demo tenant (slug=demo, is_demo=true) not found — aborting without changes';
  end if;

  -- ---------------------------------------------------------------------
  -- Clear ONLY the demo menu (menu_items cascade via category delete is
  -- not relied upon; items are deleted explicitly first for clarity).
  -- ---------------------------------------------------------------------
  delete from public.menu_items where tenant_id = v_tenant;
  delete from public.categories where tenant_id = v_tenant;

  -- ---------------------------------------------------------------------
  -- Categories
  -- ---------------------------------------------------------------------
  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000001', v_tenant, 'البرجر والوجبات السريعة', 'برجر طازج ووجبات مقرمشة تُحضّر عند الطلب', 1, true)
  returning id into v_cat_burger;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000002', v_tenant, 'الشاورما والساندويتشات', 'شاورما على السيخ وساندويتشات مشكّلة', 2, true)
  returning id into v_cat_shawarma;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000003', v_tenant, 'البروست والمقليات', 'دجاج مقرمش وبطاطس ومقليات ذهبية', 3, true)
  returning id into v_cat_broast;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000004', v_tenant, 'البيتزا', 'بيتزا بعجينة رقيقة تُخبز عند الطلب', 4, true)
  returning id into v_cat_pizza;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000005', v_tenant, 'الأطباق الرئيسية', 'أطباق شبيهة بالبيتزا والمكرونة والأرز', 5, true)
  returning id into v_cat_mains;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000006', v_tenant, 'النودلز والندومي', 'نودلز بأساليب متنوعة ساخنة وسريعة التحضير', 6, true)
  returning id into v_cat_noodles;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000007', v_tenant, 'القهوة والكافيه', 'قهوة ساخنة وباردة تُحضّر بحبوب مختارة', 7, true)
  returning id into v_cat_coffee;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000008', v_tenant, 'العصائر والمشروبات', 'عصائر طبيعية ومشروبات منعشة', 8, true)
  returning id into v_cat_juices;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000009', v_tenant, 'الآيس كريم والميلك شيك', 'حلويات باردة لكل الأعمار', 9, true)
  returning id into v_cat_icecream;

  insert into public.categories (id, tenant_id, name, description, sort_order, is_active)
  values ('0e000000-0000-4000-8000-000000000010', v_tenant, 'الحلويات', 'قطع حلوى تكمل وجبتك', 10, true)
  returning id into v_cat_desserts;

  -- ---------------------------------------------------------------------
  -- 1) البرجر والوجبات السريعة
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000001', v_tenant, v_cat_burger,
     'برجر كلاسيك',
     'قرص لحم مشوي مع الخس والطماطم والجبن في خبز محمص',
     'لحم بقري، خس، طماطم، جبن شيدر، خبز بريوش، صوص المطعم',
     1500, null, '/demo-menu/burger-classic.webp',
     true, true, 2, array['best_seller']::text[], 1,
     '[]'::jsonb,
     '[{"id":"grp-c1i1-extras","name":"إضافات اختيارية","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":3,"sort_order":1,"options":[
        {"id":"opt-c1i1-cheddar","name":"جبن شيدر إضافي","price_delta":150,"is_available":true,"sort_order":1},
        {"id":"opt-c1i1-garlic","name":"صوص الثوم","price_delta":100,"is_available":true,"sort_order":2},
        {"id":"opt-c1i1-bacon","name":"شرائح دجاج مقدد","price_delta":250,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000002', v_tenant, v_cat_burger,
     'برجر سماش دبل',
     'قرصا لحم سماش مع الجبن الشيدر الذائب والصوص الخاص',
     'قرصا لحم بقري، جبن شيدر، مخلل، بصل، صوص سماش، خبز بريوش',
     2200, null, '/demo-menu/burger-cheese.webp',
     true, true, 1, array['best_seller']::text[], 2,
     '[]'::jsonb,
     '[{"id":"grp-c1i2-extras","name":"إضافات اختيارية","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":3,"sort_order":1,"options":[
        {"id":"opt-c1i2-extra-patty","name":"قرص لحم إضافي","price_delta":600,"is_available":true,"sort_order":1},
        {"id":"opt-c1i2-cheese","name":"جبن شيدر إضافي","price_delta":150,"is_available":true,"sort_order":2},
        {"id":"opt-c1i2-jalapeno","name":"شرائح هالبينو","price_delta":100,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000003', v_tenant, v_cat_burger,
     'برجر دجاج كريسبي',
     'صدر دجاج مقرمش مع الخس وصوص الثوم في خبز السمسم',
     'صدر دجاج، خس، خيار، صوص ثوم، خبز سمسم',
     1800, null, '/demo-menu/burger-crispy-chicken.webp',
     true, false, 0, array['new']::text[], 3,
     '[]'::jsonb,
     '[{"id":"grp-c1i3-sauce","name":"اختر الصلصة","group_kind":"flavor","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c1i3-garlic","name":"صوص ثوم","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c1i3-spicy","name":"صوص حار","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c1i3-bbq","name":"صوص باربيكيو","price_delta":50,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000004', v_tenant, v_cat_burger,
     'وجبة دجاج كريسبي مع البطاطس',
     'أصابع دجاج مقرمشة مع بطاطس مقلية ومشروب اختياري',
     'أصابع دجاج، بطاطس، مشروب',
     2400, null, '/demo-menu/crispy-chicken-fries.webp',
     true, true, 3, array[]::text[], 4,
     '[]'::jsonb,
     '[{"id":"grp-c1i4-drink","name":"اختر المشروب","group_kind":"custom","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c1i4-cola","name":"مشروب غازي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c1i4-water","name":"ماء معدني","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c1i4-juice","name":"عصير طبيعي","price_delta":150,"is_available":true,"sort_order":3}]}]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 2) الشاورما والساندويتشات
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000005', v_tenant, v_cat_shawarma,
     'شاورما دجاج',
     'شاورما دجاج على الساخن مع الثوم والمخلل والبطاطس داخل الصاج',
     'دجاج متبّل، خبز صاج، ثوم، مخلل، بطاطس، صوص',
     1200, null, '/demo-menu/shawarma-wrap.webp',
     true, true, 4, array['best_seller']::text[], 1,
     '[]'::jsonb,
     '[{"id":"grp-c2i1-heat","name":"درجة الحرارة","group_kind":"flavor","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c2i1-mild","name":"عادي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c2i1-hot","name":"حار","price_delta":0,"is_available":true,"sort_order":2}]},
      {"id":"grp-c2i1-extras","name":"إضافات اختيارية","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":2,"sort_order":2,"options":[
        {"id":"opt-c2i1-cheese","name":"جبن","price_delta":100,"is_available":true,"sort_order":1},
        {"id":"opt-c2i1-fries","name":"بطاطس داخلية","price_delta":100,"is_available":true,"sort_order":2}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000006', v_tenant, v_cat_shawarma,
     'شاورما لحم',
     'شاورما لحم بقري مع الطحينة والخضار الطازجة',
     'لحم بقري متبّل، خبز صاج، طحينة، طماطم، بقدونس، بصل',
     1400, null, '/demo-menu/shawarma-beef.webp',
     true, false, 0, array[]::text[], 2,
     '[]'::jsonb,
     '[{"id":"grp-c2i2-heat","name":"درجة الحرارة","group_kind":"flavor","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c2i2-mild","name":"عادي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c2i2-hot","name":"حار","price_delta":0,"is_available":true,"sort_order":2}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000007', v_tenant, v_cat_shawarma,
     'ساندويتش كباب مشكل',
     'كباب مشكل مشوي على الفحم مع الخضار والصوص داخل الخبز',
     'كباب لحم، خبز، طماطم، بصل، فلفل، صوص',
     1300, null, '/demo-menu/grilled-kebab.webp',
     true, false, 0, array[]::text[], 3,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000008', v_tenant, v_cat_shawarma,
     'راب دجاج كريسبي',
     'لفّة دجاج مقرمش مع الخس والصوص الحار في خبز مسطح',
     'دجاج مقرمش، خس، خيار، صوص حار، خبز مسطح',
     1100, null, '/demo-menu/crispy-chicken-wrap.webp',
     true, false, 0, array['new']::text[], 4,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 3) البروست والمقليات
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000009', v_tenant, v_cat_broast,
     'بروست دجاج حار (حجم عائلي)',
     'قطع دجاج مقرمشة حارة مع بطاطس مقلية — تكفي 3 أشخاص',
     'دجاج، توابل البيتزا الحارة، بطاطس',
     3500, null, '/demo-menu/broast-bucket.webp',
     true, true, 5, array[]::text[], 1,
     '[]'::jsonb,
     '[{"id":"grp-c3i1-heat","name":"درجة الحرارة","group_kind":"flavor","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c3i1-mild","name":"عادي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c3i1-hot","name":"حار","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c3i1-extra-hot","name":"حار جداً","price_delta":0,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000010', v_tenant, v_cat_broast,
     'أصابع دجاج (6 قطع)',
     'أصابع دجاج ذهبية مقرمشة مع صوص اختياري',
     'دجاج، خبز مفتّت، توابل',
     1450, null, '/demo-menu/chicken-strips.webp',
     true, false, 0, array[]::text[], 2,
     '[]'::jsonb,
     '[{"id":"grp-c3i2-sauces","name":"اختر الصوصات","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":2,"sort_order":1,"options":[
        {"id":"opt-c3i2-garlic","name":"صوص ثوم","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c3i2-spicy","name":"صوص حار","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c3i2-cheese","name":"صوص جبن","price_delta":100,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000011', v_tenant, v_cat_broast,
     'بطاطس مقلية',
     'بطاطس مقلية ذهبية مقرمشة',
     'بطاطس، ملح، زيت نباتي',
     400, null, '/demo-menu/french-fries.webp',
     true, false, 0, array[]::text[], 3,
     '[{"id":"var-c3i3-sm","name":"صغير","price":400,"is_available":true,"sort_order":1},
       {"id":"var-c3i3-md","name":"وسط","price":550,"is_available":true,"sort_order":2},
       {"id":"var-c3i3-lg","name":"كبير","price":750,"is_available":true,"sort_order":3}]'::jsonb,
     '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000012', v_tenant, v_cat_broast,
     'بطاطس بالجبن والحار',
     'بطاطس مغطاة بصوص الجبن مع شرائح الهالبينو',
     'بطاطس، صوص جبن، هالبينو، بقدونس',
     700, null, '/demo-menu/jalapeno-cheese-fries.webp',
     true, false, 0, array['best_seller']::text[], 4,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000013', v_tenant, v_cat_broast,
     'ناغتس دجاج (9 قطع)',
     'مكعبات دجاج مقرمشة صغيرة مع صوص غامرجي',
     'دجاج، خبز مفتّت، توابل',
     900, null, '/demo-menu/chicken-nuggets.webp',
     true, false, 0, array[]::text[], 5,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 4) البيتزا
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000014', v_tenant, v_cat_pizza,
     'بيتزا بابا روني',
     'بيتزا بالجبن وشرائح البيبروني الحار',
     'عجينة، جبن موزاريلا، بيبروني، صوص طماطم، أوريغانو',
     2600, null, '/demo-menu/pizza-pepperoni.webp',
     true, true, 6, array[]::text[], 1,
     '[]'::jsonb,
     '[{"id":"grp-c4i1-extras","name":"إضافات البيتزا","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":3,"sort_order":1,"options":[
        {"id":"opt-c4i1-cheese","name":"جبن إضافي","price_delta":200,"is_available":true,"sort_order":1},
        {"id":"opt-c4i1-mushroom","name":"فطر","price_delta":150,"is_available":true,"sort_order":2},
        {"id":"opt-c4i1-jalapeno","name":"هالبينو","price_delta":100,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000015', v_tenant, v_cat_pizza,
     'بيتزا خضار مشكلة',
     'بيتزا بالخضار الطازجة المشوية على العجينة الرقيقة',
     'عجينة، جبن موزاريلا، فلفل، زيتون، فطر، جرجير، صوص طماطم',
     2400, null, '/demo-menu/pizza-arugula.webp',
     true, false, 0, array['new']::text[], 2,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000016', v_tenant, v_cat_pizza,
     'بيتزا مارغريتا',
     'البيتزا الكلاسيكية بالموزاريلا الطازجة والريحان',
     'عجينة، جبن موزاريلا، طماطم، ريحان، زيت زيتون',
     2200, null, '/demo-menu/pizza-margherita.webp',
     true, false, 0, array[]::text[], 3,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 5) الأطباق الرئيسية
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000017', v_tenant, v_cat_mains,
     'صحن دجاج مع الأرز',
     'قطع دجاج مشوية فوق أرز بالبهارات مع السلطة الجانبية',
     'دجاج، أرز، بصل، بهارات، سلطة',
     2500, null, '/demo-menu/chicken-rice.webp',
     true, false, 0, array[]::text[], 1,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000018', v_tenant, v_cat_mains,
     'مكرونة بالدجاج والكريمة',
     'مكرونة بيني بصلص الكريمة وقطع الدجاج',
     'مكرونة بيني، دجاج، كريمة، جبن بارميزان، فلفل أسود',
     2000, null, '/demo-menu/pasta-penne.webp',
     true, false, 0, array[]::text[], 2,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000019', v_tenant, v_cat_mains,
     'معكرونة بالخضار المشوية',
     'مكرونة حلزونية مع خضار مشوية وصوص خفيف',
     'مكرونة فوشي، بروكلي، فلفل، ذرة، زيت زيتون',
     1800, null, '/demo-menu/pasta-fusilli.webp',
     true, false, 0, array['new']::text[], 3,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 6) النودلز والندومي
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000020', v_tenant, v_cat_noodles,
     'نودلز إندومي بالدجاج',
     'نودلز إندومي مقلية مع قطع الدجاج والخضار والبيض',
     'نودلز إندومي، دجاج، بيض، جزر، بروكلي، بصل أخضر',
     800, null, '/demo-menu/indomie-chicken.webp',
     true, false, 0, array['best_seller']::text[], 1,
     '[]'::jsonb,
     '[{"id":"grp-c6i1-extras","name":"إضافات النودلز","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":3,"sort_order":1,"options":[
        {"id":"opt-c6i1-egg","name":"بيض إضافي","price_delta":100,"is_available":true,"sort_order":1},
        {"id":"opt-c6i1-chicken","name":"دجاج إضافي","price_delta":300,"is_available":true,"sort_order":2},
        {"id":"opt-c6i1-cheese","name":"جبن","price_delta":100,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000021', v_tenant, v_cat_noodles,
     'نودلز حار بالخضار',
     'نودلز مقلية بصلصة حارة مع خضار مقرمشة',
     'نودلز، فلفل، جزر، بروكلي، صوص صويا حار',
     900, null, '/demo-menu/ramen-noodles.webp',
     true, false, 0, array['new']::text[], 2,
     '[]'::jsonb,
     '[{"id":"grp-c6i2-heat","name":"درجة الحرارة","group_kind":"flavor","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c6i2-mild","name":"عادي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c6i2-hot","name":"حار","price_delta":0,"is_available":true,"sort_order":2}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000022', v_tenant, v_cat_noodles,
     'نودلز مقلية بالدجاج',
     'نودلز مقلية بصلصة الصويا مع دجاج وخضار',
     'نودلز بيضية، دجاج، كمبي، جزر، بصل أخضر، صوص صويا',
     1100, null, '/demo-menu/noodles-fried.webp',
     true, false, 0, array[]::text[], 3,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 7) القهوة والكافيه
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000023', v_tenant, v_cat_coffee,
     'لاتيه ساخن',
     'إسبريسو مع حليب مبخّر وطبقة رغوة ناعمة',
     'إسبريسو، حليب، رغوة',
     500, null, '/demo-menu/hot-latte.webp',
     true, false, 0, array['best_seller']::text[], 1,
     '[{"id":"var-c7i1-sm","name":"صغير (8 أونصة)","price":500,"is_available":true,"sort_order":1},
       {"id":"var-c7i1-md","name":"وسط (12 أونصة)","price":650,"is_available":true,"sort_order":2},
       {"id":"var-c7i1-lg","name":"كبير (16 أونصة)","price":800,"is_available":true,"sort_order":3}]'::jsonb,
     '[{"id":"grp-c7i1-milk","name":"نوع الحليب","group_kind":"flavor","required":true,"selection_type":"single","min_selection":1,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c7i1-full","name":"حليب كامل الدسم","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c7i1-low","name":"حليب قليل الدسم","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c7i1-oat","name":"حليب شوفان","price_delta":200,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000024', v_tenant, v_cat_coffee,
     'كابتشينو',
     'إسبريسو مع حليب مبخّر ورذاذ كاكاو خفيف',
     'إسبريسو، حليب، كاكاو',
     550, null, '/demo-menu/cappuccino.webp',
     true, false, 0, array[]::text[], 2,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000025', v_tenant, v_cat_coffee,
     'أمريكانو',
     'إسبريسو مخفّف بالماء الساخن بنكهة نظيفة',
     'إسبريسو، ماء',
     450, null, '/demo-menu/americano-coffee.webp',
     true, false, 0, array[]::text[], 3,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000026', v_tenant, v_cat_coffee,
     'آيس كوفي',
     'قهوة باردة على الثلج مع حليب بارد',
     'إسبريسو، ثلج، حليب',
     550, null, '/demo-menu/iced-coffee.webp',
     true, false, 0, array['new']::text[], 4,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000027', v_tenant, v_cat_coffee,
     'آيس ماتشا لاتيه',
     'ماتشا يابانية مخفوقة مع حليب بارد وثلج',
     'شاي ماتشا، حليب، ثلج',
     700, null, '/demo-menu/iced-matcha.webp',
     true, false, 0, array['new']::text[], 5,
     '[]'::jsonb,
     '[{"id":"grp-c7i5-sweet","name":"التحلية","group_kind":"custom","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c7i5-normal","name":"عادي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c7i5-light","name":"خفيف","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c7i5-none","name":"بدون سكر","price_delta":0,"is_available":true,"sort_order":3}]}]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 8) العصائر والمشروبات
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000028', v_tenant, v_cat_juices,
     'عصير مانجو طبيعي',
     'مانجو طازجة مخفوقة بدون سكر مضاف',
     'مانجو، ثلج (اختياري)',
     400, null, '/demo-menu/mango-juice.webp',
     true, false, 0, array['best_seller']::text[], 1,
     '[{"id":"var-c8i1-sm","name":"صغير","price":400,"is_available":true,"sort_order":1},
       {"id":"var-c8i1-md","name":"وسط","price":550,"is_available":true,"sort_order":2},
       {"id":"var-c8i1-lg","name":"كبير","price":750,"is_available":true,"sort_order":3}]'::jsonb,
     '[{"id":"grp-c8i1-extras","name":"إضافات العصير","group_kind":"extra","required":false,"selection_type":"multiple","min_selection":0,"max_selection":2,"sort_order":1,"options":[
        {"id":"opt-c8i1-chunks","name":"قطع مانجو طازجة","price_delta":150,"is_available":true,"sort_order":1},
        {"id":"opt-c8i1-honey","name":"عسل","price_delta":100,"is_available":true,"sort_order":2}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000029', v_tenant, v_cat_juices,
     'ليمون بالنعناع',
     'ليمون طازج مخفوق بالنعناع والثلج',
     'ليمون، نعناع، سكر، ثلج',
     450, null, '/demo-menu/lemon-mint.webp',
     true, false, 0, array[]::text[], 2,
     '[{"id":"var-c8i2-sm","name":"صغير","price":450,"is_available":true,"sort_order":1},
       {"id":"var-c8i2-lg","name":"كبير","price":650,"is_available":true,"sort_order":2}]'::jsonb,
     '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000030', v_tenant, v_cat_juices,
     'كركديه بارد',
     'شراب الكركديه المثلج بطعم منعش',
     'كركديه، سكر، ثلج',
     400, null, '/demo-menu/hibiscus-tea.webp',
     true, false, 0, array[]::text[], 3,
     '[]'::jsonb,
     '[{"id":"grp-c8i3-sugar","name":"السكر","group_kind":"custom","required":false,"selection_type":"single","min_selection":0,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c8i3-normal","name":"عادي","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c8i3-light","name":"خفيف","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c8i3-none","name":"بدون سكر","price_delta":0,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000031', v_tenant, v_cat_juices,
     'موهيتو بالنعناع',
     'موهيتو غازي بالنعناع الطازجة وشريائح الليمون',
     'صودا، ليمون، نعناع، سكر، ثلج',
     600, null, '/demo-menu/mojito.webp',
     true, false, 0, array['new']::text[], 4,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000032', v_tenant, v_cat_juices,
     'سموذي مانجو',
     'سموذي كثيف من المانجو والزبادي',
     'مانجو، زبادي، حليب، ثلج',
     750, null, '/demo-menu/mango-smoothie.webp',
     true, false, 0, array[]::text[], 5,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 9) الآيس كريم والميلك شيك
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000033', v_tenant, v_cat_icecream,
     'صحن آيس كريم مشكل',
     'كعكتان من الآيس كريم مع صوص الشوكولاتة والكريمة المخفوقة',
     'آيس كريم، صوص شوكولاتة، كريمة، وافل',
     900, null, '/demo-menu/ice-cream-sundae.webp',
     true, false, 0, array[]::text[], 1,
     '[]'::jsonb,
     '[{"id":"grp-c9i1-flavor","name":"اختر النكهة","group_kind":"flavor","required":true,"selection_type":"single","min_selection":1,"max_selection":1,"sort_order":1,"options":[
        {"id":"opt-c9i1-vanilla","name":"فانيلا","price_delta":0,"is_available":true,"sort_order":1},
        {"id":"opt-c9i1-choco","name":"شوكولاتة","price_delta":0,"is_available":true,"sort_order":2},
        {"id":"opt-c9i1-berry","name":"فراولة","price_delta":0,"is_available":true,"sort_order":3}]}]'::jsonb),

    ('1e000000-0000-4000-8000-000000000034', v_tenant, v_cat_icecream,
     'ميلك شيك شوكولاتة',
     'ميلك شيك كثيف بالشوكولاتة مع الكريمة المخفوقة',
     'حليب، صوص شوكولاتة، آيس كريم، كريمة',
     850, null, '/demo-menu/chocolate-milkshake.webp',
     true, false, 0, array[]::text[], 2,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000035', v_tenant, v_cat_icecream,
     'ميلك شيك فراولة',
     'ميلك شيك فراولة طازجة مع قطع الفراولة',
     'حليب، فراولة، آيس كريم، كريمة',
     850, null, '/demo-menu/strawberry-milkshake.webp',
     true, false, 0, array['new']::text[], 3,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- 10) الحلويات
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000036', v_tenant, v_cat_desserts,
     'تشيز كيك التوت',
     'تشيز كيك كريمية مع صوص التوت الطازج',
     'جبن كريمي، بسكويت، توت، كريمة',
     1400, null, '/demo-menu/cheesecake-berries.webp',
     true, false, 0, array['best_seller']::text[], 1,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000037', v_tenant, v_cat_desserts,
     'براوني بالشوكولاتة',
     'قطعة براوني داكنة غنية مع قطع الشوكولاتة',
     'شوكولاتة داكنة، زبدة، سكر، بيض، دقيق',
     1200, null, '/demo-menu/brownie.webp',
     true, false, 0, array['new']::text[], 2,
     '[]'::jsonb, '[]'::jsonb),

    ('1e000000-0000-4000-8000-000000000038', v_tenant, v_cat_desserts,
     'تيراميسو إيطالي',
     'طبقات مسكاربونه وقهوة مخفوقة بالكاكاو — نفدت الكمية اليوم',
     'ماسكاربونه، كاكاو، قهوة، بسكويت ليدن',
     1500, null, '/demo-menu/tiramisu.webp',
     false, false, 0, array['unavailable']::text[], 3,
     '[]'::jsonb, '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- Keep the existing demo offer copy aligned with the refreshed menu and
  -- strip stale/fake promo claims (demo tenant only; other tenants untouched).
  -- ---------------------------------------------------------------------
  update public.offers
  set description = 'برجر سماش دبل + بطاطس مقلية + موهيتو بسعر موحد',
      discount_text = 'سعر موحد'
  where tenant_id = v_tenant
    and title = 'كومبو الغداء الذكي';

  update public.offers
  set description = 'جرّب منصة مينوز لمنشأتك مجاناً لمدة 30 يوماً'
  where tenant_id = v_tenant
    and title = 'أول منيو مجاناً لمدة شهر';

end $$;
