-- ============================================================================
-- 011_demo_menu_expansion.sql — MENUZ v6.1: demo menu coverage expansion
-- ============================================================================
-- What it does:
--   Adds 4 new items to the PLATFORM DEMO tenant ONLY
--   (tenants.slug = 'demo' AND tenants.is_demo = true) to cover the
--   remaining requested sub-categories: soft drinks, energy drinks,
--   eastern sweets and cake. Existing 38 items / 10 categories from
--   migration 010 are preserved untouched.
--
-- Safety rules (enforced below):
--   * Aborts with an exception if the demo tenant cannot be identified.
--   * Every DELETE/INSERT is scoped to that tenant id — other tenants
--     (indomito, alwaleed, frieszone, doner, ...) are never touched.
--   * Additive-only: deletes ONLY the 4 fixed UUIDs inserted by this
--     migration (idempotent re-runs), never the whole demo menu.
--   * No DDL, no DROP, no constraint changes.
--
-- Image handling (deliberate):
--   image_url is left NULL for these 4 rows on purpose. The public demo menu
--   resolves their photos from the code-side map src/lib/demo-menu-images.ts
--   (keyed by item id), which ships with this branch together with the new
--   WebP files in public/demo-menu/.
--   Why: the Vercel preview and production share ONE Supabase database.
--   This migration is applied before the branch is merged so the preview can
--   be verified with real data; the production build that is live at that
--   moment does not contain the new static files yet, so a stored path would
--   render 4 broken <img> tags on the public demo menu. With NULL, production
--   renders the neutral "no image" placeholder until the merge, and the real
--   photos appear as soon as the new code is deployed.
--   Optional consistency step AFTER merge + production deploy (not required
--   for the UI, which already resolves the photos through the map):
--     update public.menu_items set image_url = '/demo-menu/soft-drink-cola.webp'
--       where id = '1e000000-0000-4000-8000-000000000039';
--     update public.menu_items set image_url = '/demo-menu/energy-drink.webp'
--       where id = '1e000000-0000-4000-8000-000000000040';
--     update public.menu_items set image_url = '/demo-menu/kunafa.webp'
--       where id = '1e000000-0000-4000-8000-000000000041';
--     update public.menu_items set image_url = '/demo-menu/chocolate-cake.webp'
--       where id = '1e000000-0000-4000-8000-000000000042';
--
-- Rollback:
--   * Data rollback: delete the 4 rows inserted by this migration:
--       delete from public.menu_items
--       where tenant_id = (select id from public.tenants
--                          where slug = 'demo' and is_demo = true)
--         and id in ('1e000000-0000-4000-8000-000000000039',
--                    '1e000000-0000-4000-8000-000000000040',
--                    '1e000000-0000-4000-8000-000000000041',
--                    '1e000000-0000-4000-8000-000000000042');
--   * Code/UI rollback: redeploy the previous production deployment.
-- ============================================================================

do $$
declare
  v_tenant uuid;
  v_cat_juices uuid;
  v_cat_desserts uuid;
begin
  select id into v_tenant
  from public.tenants
  where slug = 'demo' and is_demo = true;

  if v_tenant is null then
    raise exception '011_demo_menu_expansion: platform demo tenant (slug=demo, is_demo=true) not found — aborting without changes';
  end if;

  -- Resolve the existing categories created by migration 010 (tenant-scoped).
  select id into v_cat_juices
  from public.categories
  where tenant_id = v_tenant and name = 'العصائر والمشروبات';

  select id into v_cat_desserts
  from public.categories
  where tenant_id = v_tenant and name = 'الحلويات';

  if v_cat_juices is null or v_cat_desserts is null then
    raise exception '011_demo_menu_expansion: demo categories (العصائر والمشروبات / الحلويات) not found — run migration 010 first';
  end if;

  -- ---------------------------------------------------------------------
  -- Idempotency: remove ONLY this migration's 4 fixed UUIDs first.
  -- ---------------------------------------------------------------------
  delete from public.menu_items
  where tenant_id = v_tenant
    and id in (
      '1e000000-0000-4000-8000-000000000039',
      '1e000000-0000-4000-8000-000000000040',
      '1e000000-0000-4000-8000-000000000041',
      '1e000000-0000-4000-8000-000000000042'
    );

  -- ---------------------------------------------------------------------
  -- New items: soft drinks + energy drinks (juices category)
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000039', v_tenant, v_cat_juices,
     'كولا مثلجة',
     'مشروب غازي بارد مع مكعبات الثلج يقدم في كأس طويل',
     'كولا، ثلج',
     300, null, null, -- photo resolved from src/lib/demo-menu-images.ts
     true, false, 0, array[]::text[], 6,
     '[]'::jsonb,
     '[]'::jsonb),
    ('1e000000-0000-4000-8000-000000000040', v_tenant, v_cat_juices,
     'مشروب طاقة',
     'مشروب طاقة بارد يعيد النشاط والتركيز',
     'مشروب طاقة، ثلج',
     600, null, null, -- photo resolved from src/lib/demo-menu-images.ts
     true, false, 0, array['new']::text[], 7,
     '[]'::jsonb,
     '[]'::jsonb);

  -- ---------------------------------------------------------------------
  -- New items: eastern sweets + cake (desserts category)
  -- ---------------------------------------------------------------------
  insert into public.menu_items
    (id, tenant_id, category_id, name, description, ingredients, price, original_price,
     image_url, is_available, is_featured, featured_sort_order, badges, sort_order,
     variants, modifier_groups)
  values
    ('1e000000-0000-4000-8000-000000000041', v_tenant, v_cat_desserts,
     'كنافة نابلسية',
     'كنافة ذهبية مقرمشة بجبن ذائب وفستق حلبي وقطر',
     'كنافة، جبن، فستق حلبي، قطر',
     1600, null, null, -- photo resolved from src/lib/demo-menu-images.ts
     true, false, 0, array['best_seller']::text[], 4,
     '[]'::jsonb,
     '[]'::jsonb),
    ('1e000000-0000-4000-8000-000000000042', v_tenant, v_cat_desserts,
     'كيكة الشوكولاتة',
     'طبقات كيك شوكولاتة غنية بغاناش لامع ورقائق الشوكولاتة',
     'شوكولاتة داكنة، دقيق، بيض، زبدة، كريمة',
     1300, null, null, -- photo resolved from src/lib/demo-menu-images.ts
     true, false, 0, array[]::text[], 5,
     '[]'::jsonb,
     '[]'::jsonb);
end $$;
