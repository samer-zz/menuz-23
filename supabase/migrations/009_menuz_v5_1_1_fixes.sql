-- ============================================================
-- MENUZ v5.1.1 — Controlled Technical Fixes Migration (Additive & Idempotent)
--
-- PRE-APPROVAL SIGNATURE & DEPENDENCY AUDIT:
-- 1. Replaced Function Signature #1:
--      OLD (008_menuz_v5_1_features.sql):
--        public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz)
--      NEW (009_menuz_v5_1_1_fixes.sql):
--        public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz, text default null)
--      Rationale:
--        Adds optional `p_share_channel` ('whatsapp' | 'sms' | 'general') with DEFAULT NULL
--        so both 6-arg legacy callers and 7-arg v5.1.1 callers resolve unambiguously.
--        Dropping the 6-arg overload first (after verifying zero `pg_depend` dependents)
--        prevents PostgreSQL SQLSTATE 42725 ("function is not unique") overload ambiguity.
--
-- 2. Replaced Function Signature #2:
--      OLD (008_menuz_v5_1_features.sql):
--        public.reorder_tenant_entities(uuid, text, uuid[])
--      NEW (009_menuz_v5_1_1_fixes.sql):
--        public.reorder_tenant_entities(uuid, text, uuid[], uuid default null)
--      Rationale:
--        Adds `p_category_id` scope enforcement for `category_items` and strict
--        `is_featured = true` enforcement for `featured_items`, closing any direct
--        RPC cross-category or cross-tenant bypass while preventing SQLSTATE 42725
--        overload ambiguity for 3-arg callers.
--
-- 3. In-Place Replaced Signature (Unchanged Arity):
--      public.get_platform_analytics_summary(text)
--      Rationale:
--        Enriches `feedback_summary` with `positive_count`, `positive_pct`,
--        `with_notes_count`, `whatsapp_count`, and `sms_count` + NULL-safe role guard.
--
-- 4. New Function Signature #1:
--      public.get_menu_feedback_stats(uuid, integer, text, text, text, timestamptz default null)
--      Rationale:
--        Computes exact full-dataset KPI aggregations across all active server filters
--        (tenant, rating, period, search, share_channel) using an explicit unified
--        `p_since` cutoff timestamp so row queries and KPI stats share the exact same
--        time boundary exclusively for Super Admin / service_role.
--
-- 5. New Function Signature #2:
--      public.seed_rich_showcase_menu_if_empty(uuid, boolean default false)
--      Rationale:
--        Executes cross-instance atomic demo/template seeding inside a single PostgreSQL
--        transaction protected by `pg_advisory_xact_lock` scoped to `p_tenant_id`,
--        verifying all 5 content tables are empty before inserting and rolling back
--        100% of changes on any failure without relying on `created_at` or local mutexes.
--
-- Strictly zero destructive DDL (no DROP TABLE, no DROP COLUMN, no data deletion).
-- ============================================================

-- 1. Add share_channel column & constraint on public.menu_feedback
alter table public.menu_feedback
  add column if not exists share_channel text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_menu_feedback_share_channel'
      and conrelid = 'public.menu_feedback'::regclass
  ) then
    alter table public.menu_feedback
      add constraint chk_menu_feedback_share_channel
      check (share_channel is null or share_channel in ('whatsapp', 'sms', 'general'));
  end if;
end $$;

create index if not exists idx_menu_feedback_channel_created_desc
  on public.menu_feedback (share_channel, created_at desc)
  where share_channel is not null;

-- Composite index supporting deterministic keyset cursor pagination (created_at DESC, id DESC)
create index if not exists idx_menu_feedback_created_id_desc
  on public.menu_feedback (created_at desc, id desc);

-- Pre-flight dependency check before dropping 6-arg submit_menu_feedback overload
do $$
declare
  v_old_oid oid;
  v_dep_list text;
begin
  v_old_oid := to_regprocedure('public.submit_menu_feedback(uuid,uuid,integer,text,text,timestamp with time zone)');
  if v_old_oid is not null then
    select string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), ', ')
    into v_dep_list
    from pg_depend d
    where d.refclassid = 'pg_proc'::regclass
      and d.refobjid = v_old_oid
      and d.deptype not in ('i', 'p', 'e');

    if v_dep_list is not null then
      raise exception 'Cannot drop legacy submit_menu_feedback(6-arg): dependent objects exist: %', v_dep_list;
    end if;
  end if;
end $$;

drop function if exists public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz);

create or replace function public.submit_menu_feedback(
  p_tenant_id uuid,
  p_client_submission_id uuid,
  p_rating integer,
  p_comment text default null,
  p_customer_phone text default null,
  p_occurred_at timestamptz default null,
  p_share_channel text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_phone text := nullif(btrim(coalesce(p_customer_phone, '')), '');
  v_channel text := lower(nullif(btrim(coalesce(p_share_channel, '')), ''));
  v_ts timestamptz := now();
  v_id uuid;
begin
  -- Defense-in-depth: strictly restrict feedback insertion to service_role
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Forbidden: submit_menu_feedback requires service_role' using errcode = '42501';
  end if;

  if p_tenant_id is null or p_client_submission_id is null then
    raise exception 'Missing required identifiers';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5';
  end if;

  if v_channel is not null and v_channel not in ('whatsapp', 'sms', 'general') then
    v_channel := null;
  end if;

  if not exists (select 1 from public.tenants where id = p_tenant_id and is_active = true) then
    raise exception 'Tenant unavailable';
  end if;

  if v_comment is not null and char_length(v_comment) > 500 then
    v_comment := left(v_comment, 500);
  end if;

  if v_phone is not null and char_length(v_phone) > 30 then
    v_phone := left(v_phone, 30);
  end if;

  if p_occurred_at is not null
     and p_occurred_at >= (now() - interval '30 days')
     and p_occurred_at <= (now() + interval '5 minutes') then
    v_ts := least(p_occurred_at, now());
  end if;

  insert into public.menu_feedback (
    tenant_id,
    client_submission_id,
    rating,
    comment,
    customer_phone,
    share_channel,
    created_at
  )
  values (
    p_tenant_id,
    p_client_submission_id,
    p_rating::smallint,
    v_comment,
    v_phone,
    v_channel,
    v_ts
  )
  on conflict (tenant_id, client_submission_id) do nothing
  returning id into v_id;

  return jsonb_build_object(
    'inserted', v_id is not null,
    'deduplicated', v_id is null
  );
end;
$$;

revoke all on function public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz, text) to service_role;

-- 2. Exact Full-Table / Filtered Menu Feedback Aggregation RPC (Super Admin / service_role Exclusive)
--    Accepts unified `p_since` cutoff timestamp so row queries and KPIs share the exact same boundary.
do $$
declare
  v_old_stats_oid oid;
  v_dep_list text;
begin
  v_old_stats_oid := to_regprocedure('public.get_menu_feedback_stats(uuid,integer,text,text,text)');
  if v_old_stats_oid is not null then
    select string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), ', ')
    into v_dep_list
    from pg_depend d
    where d.refclassid = 'pg_proc'::regclass
      and d.refobjid = v_old_stats_oid
      and d.deptype not in ('i', 'p', 'e');

    if v_dep_list is not null then
      raise exception 'Cannot drop 5-arg get_menu_feedback_stats: dependent objects exist: %', v_dep_list;
    end if;
  end if;
end $$;

drop function if exists public.get_menu_feedback_stats(uuid, integer, text, text, text);

create or replace function public.get_menu_feedback_stats(
  p_tenant_id uuid default null,
  p_rating integer default null,
  p_period text default 'all',
  p_search text default null,
  p_share_channel text default null,
  p_since timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_period text := coalesce(nullif(btrim(p_period), ''), 'all');
  v_since timestamptz := null;
  v_clean_search text := nullif(left(btrim(regexp_replace(coalesce(p_search, ''), '[%_\\]', '', 'g')), 80), '');
  v_clean_channel text := lower(nullif(btrim(coalesce(p_share_channel, '')), ''));
  v_result jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if auth.uid() is null or not public.is_super_admin() then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  if p_rating is not null and (p_rating < 1 or p_rating > 5) then
    raise exception 'Invalid rating filter' using errcode = '22023';
  end if;

  if v_period not in ('all', '24h', '7d', '30d') then
    raise exception 'Invalid period filter' using errcode = '22023';
  end if;

  if v_clean_channel is not null and v_clean_channel not in ('whatsapp', 'sms', 'general') then
    raise exception 'Invalid share_channel filter' using errcode = '22023';
  end if;

  if v_period = 'all' then
    v_since := null;
  elsif p_since is not null then
    v_since := p_since;
  elsif v_period = '24h' then
    v_since := now() - interval '24 hours';
  elsif v_period = '7d' then
    v_since := now() - interval '7 days';
  elsif v_period = '30d' then
    v_since := now() - interval '30 days';
  end if;

  select jsonb_build_object(
    'total_count', count(*)::int,
    'avg_rating', coalesce(round(avg(f.rating)::numeric, 2), 0),
    'positive_count', count(*) filter (where f.rating >= 4)::int,
    'positive_pct', case when count(*) > 0 then round((count(*) filter (where f.rating >= 4)::numeric * 100.0) / count(*))::int else 0 end,
    'with_notes_count', count(*) filter (where f.comment is not null and btrim(f.comment) <> '')::int,
    'whatsapp_count', count(*) filter (where f.share_channel = 'whatsapp')::int,
    'sms_count', count(*) filter (where f.share_channel = 'sms')::int,
    'stars_1', count(*) filter (where f.rating = 1)::int,
    'stars_2', count(*) filter (where f.rating = 2)::int,
    'stars_3', count(*) filter (where f.rating = 3)::int,
    'stars_4', count(*) filter (where f.rating = 4)::int,
    'stars_5', count(*) filter (where f.rating = 5)::int
  )
  into v_result
  from public.menu_feedback f
  where (p_tenant_id is null or f.tenant_id = p_tenant_id)
    and (p_rating is null or f.rating = p_rating)
    and (v_since is null or f.created_at >= v_since)
    and (v_clean_channel is null or f.share_channel = v_clean_channel)
    and (v_clean_search is null or f.comment ilike ('%' || v_clean_search || '%'));

  return v_result;
end;
$$;

revoke all on function public.get_menu_feedback_stats(uuid, integer, text, text, text, timestamptz) from public, anon;
grant execute on function public.get_menu_feedback_stats(uuid, integer, text, text, text, timestamptz) to authenticated, service_role;

-- Update get_platform_analytics_summary so feedback_summary includes exact channel & notes breakdown
-- and uses NULL-safe coalesce(auth.role(), '') Super Admin / service_role authorization check
create or replace function public.get_platform_analytics_summary(
  p_period text default '7d'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_period text := case when p_period in ('24h', '7d', '30d') then p_period else '7d' end;
  v_since timestamptz;
  v_kpis jsonb;
  v_hourly_scans jsonb;
  v_hourly_orders jsonb;
  v_tenants_breakdown jsonb;
  v_feedback_summary jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if auth.uid() is null or not public.is_super_admin() then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  v_since := case v_period
    when '24h' then now() - interval '24 hours'
    when '30d' then now() - interval '30 days'
    else now() - interval '7 days'
  end;

  select jsonb_build_object(
    'scans_24h', count(*) filter (where event_type = 'menu_scan' and created_at >= now() - interval '24 hours'),
    'scans_7d', count(*) filter (where event_type = 'menu_scan' and created_at >= now() - interval '7 days'),
    'scans_30d', count(*) filter (where event_type = 'menu_scan' and created_at >= now() - interval '30 days'),
    'scans_total', count(*) filter (where event_type = 'menu_scan'),
    'item_views_24h', count(*) filter (where event_type = 'item_view' and created_at >= now() - interval '24 hours'),
    'item_views_7d', count(*) filter (where event_type = 'item_view' and created_at >= now() - interval '7 days'),
    'item_views_30d', count(*) filter (where event_type = 'item_view' and created_at >= now() - interval '30 days'),
    'item_views_total', count(*) filter (where event_type = 'item_view'),
    'orders_24h', count(*) filter (where event_type = 'order_submit' and created_at >= now() - interval '24 hours'),
    'orders_7d', count(*) filter (where event_type = 'order_submit' and created_at >= now() - interval '7 days'),
    'orders_30d', count(*) filter (where event_type = 'order_submit' and created_at >= now() - interval '30 days'),
    'orders_total', count(*) filter (where event_type = 'order_submit'),
    'orders_whatsapp_total', count(*) filter (where event_type = 'order_submit' and coalesce(metadata->>'channel', 'whatsapp') = 'whatsapp'),
    'orders_sms_total', count(*) filter (where event_type = 'order_submit' and metadata->>'channel' = 'sms'),
    'pwa_installs_24h', count(*) filter (where event_type = 'pwa_install' and created_at >= now() - interval '24 hours'),
    'pwa_installs_7d', count(*) filter (where event_type = 'pwa_install' and created_at >= now() - interval '7 days'),
    'pwa_installs_30d', count(*) filter (where event_type = 'pwa_install' and created_at >= now() - interval '30 days'),
    'pwa_installs_total', count(*) filter (where event_type = 'pwa_install'),
    'pwa_confirmed_total', count(*) filter (where event_type = 'pwa_install' and coalesce(metadata->>'install_source', 'appinstalled') = 'appinstalled'),
    'pwa_standalone_total', count(*) filter (where event_type = 'pwa_install' and metadata->>'install_source' = 'standalone_launch')
  )
  into v_kpis
  from public.analytics_events;

  select jsonb_agg(
    jsonb_build_object('hour', h.hr, 'count', coalesce(agg.cnt, 0))
    order by h.hr asc
  )
  into v_hourly_scans
  from generate_series(0, 23) as h(hr)
  left join (
    select extract(hour from (e.created_at at time zone public.safe_iana_timezone(t.timezone)))::int as hr,
           count(*)::int as cnt
    from public.analytics_events e
    join public.tenants t on t.id = e.tenant_id
    where e.event_type = 'menu_scan'
      and e.created_at >= v_since
    group by 1
  ) agg on agg.hr = h.hr;

  select jsonb_agg(
    jsonb_build_object('hour', h.hr, 'count', coalesce(agg.cnt, 0))
    order by h.hr asc
  )
  into v_hourly_orders
  from generate_series(0, 23) as h(hr)
  left join (
    select extract(hour from (e.created_at at time zone public.safe_iana_timezone(t.timezone)))::int as hr,
           count(*)::int as cnt
    from public.analytics_events e
    join public.tenants t on t.id = e.tenant_id
    where e.event_type = 'order_submit'
      and e.created_at >= v_since
    group by 1
  ) agg on agg.hr = h.hr;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'tenant_id', t.id,
        'slug', t.slug,
        'name_ar', t.name_ar,
        'scans_period', coalesce(ev.scans_period, 0),
        'scans_total', coalesce(ev.scans_total, 0),
        'item_views_period', coalesce(ev.item_views_period, 0),
        'orders_period', coalesce(ev.orders_period, 0),
        'orders_total', coalesce(ev.orders_total, 0),
        'pwa_installs_total', coalesce(ev.pwa_installs_total, 0)
      )
      order by coalesce(ev.scans_period, 0) desc, t.created_at desc
    ),
    '[]'::jsonb
  )
  into v_tenants_breakdown
  from public.tenants t
  left join (
    select tenant_id,
           count(*) filter (where event_type = 'menu_scan' and created_at >= v_since)::int as scans_period,
           count(*) filter (where event_type = 'menu_scan')::int as scans_total,
           count(*) filter (where event_type = 'item_view' and created_at >= v_since)::int as item_views_period,
           count(*) filter (where event_type = 'order_submit' and created_at >= v_since)::int as orders_period,
           count(*) filter (where event_type = 'order_submit')::int as orders_total,
           count(*) filter (where event_type = 'pwa_install')::int as pwa_installs_total
    from public.analytics_events
    group by tenant_id
  ) ev on ev.tenant_id = t.id;

  select jsonb_build_object(
    'total_count', count(*)::int,
    'avg_rating', coalesce(round(avg(rating)::numeric, 2), 0),
    'positive_count', count(*) filter (where rating >= 4)::int,
    'positive_pct', case when count(*) > 0 then round((count(*) filter (where rating >= 4)::numeric * 100.0) / count(*))::int else 0 end,
    'with_notes_count', count(*) filter (where comment is not null and btrim(comment) <> '')::int,
    'whatsapp_count', count(*) filter (where share_channel = 'whatsapp')::int,
    'sms_count', count(*) filter (where share_channel = 'sms')::int,
    'stars_1', count(*) filter (where rating = 1)::int,
    'stars_2', count(*) filter (where rating = 2)::int,
    'stars_3', count(*) filter (where rating = 3)::int,
    'stars_4', count(*) filter (where rating = 4)::int,
    'stars_5', count(*) filter (where rating = 5)::int
  )
  into v_feedback_summary
  from public.menu_feedback;

  return jsonb_build_object(
    'period', v_period,
    'timezone', 'Asia/Aden',
    'kpis', v_kpis,
    'hourly_scans', coalesce(v_hourly_scans, '[]'::jsonb),
    'hourly_orders', coalesce(v_hourly_orders, '[]'::jsonb),
    'tenants_breakdown', v_tenants_breakdown,
    'feedback_summary', v_feedback_summary
  );
end;
$$;

revoke all on function public.get_platform_analytics_summary(text) from public, anon;
grant execute on function public.get_platform_analytics_summary(text) to authenticated, service_role;

-- 3. Strengthen reorder_tenant_entities with strict tenant & category_id scope enforcement
-- Pre-flight dependency check before dropping 3-arg reorder_tenant_entities overload
do $$
declare
  v_old_oid oid;
  v_dep_list text;
begin
  v_old_oid := to_regprocedure('public.reorder_tenant_entities(uuid,text,uuid[])');
  if v_old_oid is not null then
    select string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), ', ')
    into v_dep_list
    from pg_depend d
    where d.refclassid = 'pg_proc'::regclass
      and d.refobjid = v_old_oid
      and d.deptype not in ('i', 'p', 'e');

    if v_dep_list is not null then
      raise exception 'Cannot drop legacy reorder_tenant_entities(3-arg): dependent objects exist: %', v_dep_list;
    end if;
  end if;
end $$;

drop function if exists public.reorder_tenant_entities(uuid, text, uuid[]);

create or replace function public.reorder_tenant_entities(
  p_tenant_id uuid,
  p_entity_type text,
  p_ordered_ids uuid[],
  p_category_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_len integer := coalesce(array_length(p_ordered_ids, 1), 0);
  v_distinct_len integer := 0;
  v_owned_count integer := 0;
  v_cat_owned_count integer := 0;
  v_distinct_cats integer := 0;
  v_resolved_cat_id uuid := null;
  v_updated integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if auth.uid() is null then
      raise exception 'Unauthorized' using errcode = '42501';
    end if;
    if not (public.is_super_admin() or public.my_tenant_id() = p_tenant_id) then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  if p_tenant_id is null then
    raise exception 'Missing tenant_id' using errcode = '22023';
  end if;

  if p_entity_type not in ('categories', 'category_items', 'featured_items') then
    raise exception 'Invalid entity_type' using errcode = '22023';
  end if;

  if v_len < 1 or v_len > 500 then
    raise exception 'Invalid ordered_ids length' using errcode = '22023';
  end if;

  select count(distinct x) into v_distinct_len
  from unnest(p_ordered_ids) as x
  where x is not null;

  if v_distinct_len <> v_len then
    raise exception 'Duplicate or null IDs are not allowed' using errcode = '22023';
  end if;

  if p_entity_type = 'categories' then
    select count(*) into v_owned_count
    from public.categories
    where tenant_id = p_tenant_id
      and id = any(p_ordered_ids);

    if v_owned_count <> v_len then
      raise exception 'Cross-tenant or missing category ID' using errcode = '42501';
    end if;

    update public.categories c
    set sort_order = ord.pos::int
    from unnest(p_ordered_ids) with ordinality as ord(id, pos)
    where c.id = ord.id
      and c.tenant_id = p_tenant_id;

    get diagnostics v_updated = row_count;
  elsif p_entity_type = 'category_items' then
    -- Step A: verify every item belongs to p_tenant_id (prevents cross-tenant probe/bypass)
    select count(*), count(distinct category_id), min(category_id::text)::uuid
    into v_owned_count, v_distinct_cats, v_resolved_cat_id
    from public.menu_items
    where tenant_id = p_tenant_id
      and id = any(p_ordered_ids);

    if v_owned_count <> v_len then
      raise exception 'Cross-tenant or missing item ID' using errcode = '42501';
    end if;

    -- Step B: enforce strict single-category isolation
    if p_category_id is not null then
      if not exists (
        select 1 from public.categories
        where id = p_category_id and tenant_id = p_tenant_id
      ) then
        raise exception 'Invalid category_id for tenant' using errcode = '42501';
      end if;

      select count(*) into v_cat_owned_count
      from public.menu_items
      where tenant_id = p_tenant_id
        and category_id = p_category_id
        and id = any(p_ordered_ids);

      if v_cat_owned_count <> v_len then
        raise exception 'Item does not belong to target category' using errcode = '22023';
      end if;

      v_resolved_cat_id := p_category_id;
    else
      if v_distinct_cats <> 1 or v_resolved_cat_id is null then
        raise exception 'Cannot reorder items across multiple categories simultaneously' using errcode = '22023';
      end if;
    end if;

    update public.menu_items m
    set sort_order = ord.pos::int,
        updated_at = now()
    from unnest(p_ordered_ids) with ordinality as ord(id, pos)
    where m.id = ord.id
      and m.tenant_id = p_tenant_id
      and m.category_id = v_resolved_cat_id;

    get diagnostics v_updated = row_count;
  else
    select count(*) into v_owned_count
    from public.menu_items
    where tenant_id = p_tenant_id
      and is_featured = true
      and id = any(p_ordered_ids);

    if v_owned_count <> v_len then
      raise exception 'Cross-tenant, missing, or non-featured item ID' using errcode = '42501';
    end if;

    update public.menu_items m
    set featured_sort_order = ord.pos::int,
        updated_at = now()
    from unnest(p_ordered_ids) with ordinality as ord(id, pos)
    where m.id = ord.id
      and m.tenant_id = p_tenant_id
      and m.is_featured = true;

    get diagnostics v_updated = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'entity_type', p_entity_type,
    'updated', v_updated
  );
end;
$$;

revoke all on function public.reorder_tenant_entities(uuid, text, uuid[], uuid) from public, anon;
grant execute on function public.reorder_tenant_entities(uuid, text, uuid[], uuid) to authenticated, service_role;

-- 4. Cross-Instance Atomic Demo / Showcase Menu Seeding RPC
--    Protected by a deterministic 64-bit PostgreSQL transaction-level advisory lock
--    (`pg_advisory_xact_lock`) scoped to `p_tenant_id` so concurrent requests across
--    multiple serverless instances serialize cleanly at the database engine level.
create or replace function public.seed_rich_showcase_menu_if_empty(
  p_tenant_id uuid,
  p_is_platform_demo boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_lock_key bigint;
  v_has_existing boolean := false;
  v_step text := 'precheck';
  v_cat_main_id uuid;
  v_cat_drinks_id uuid;
  v_cat_desserts_id uuid;
begin
  -- Strictly restrict seeding to service_role or Super Admin.
  -- Note: never use `current_user` inside SECURITY DEFINER (where current_user = function owner).
  if coalesce(auth.role(), '') <> 'service_role' then
    if auth.uid() is null or not public.is_super_admin() then
      raise exception 'Forbidden: seed_rich_showcase_menu_if_empty requires super_admin or service_role'
        using errcode = '42501';
    end if;
  end if;

  if p_tenant_id is null then
    return jsonb_build_object(
      'ok', false,
      'status', 'failed',
      'seeded', false,
      'skippedExisting', false,
      'failedStep', 'precheck',
      'error', 'معرف الجهة غير صالح لعملية التهيئة'
    );
  end if;

  -- Acquire deterministic 64-bit transaction-level advisory lock for this tenant.
  -- Any concurrent transaction on any Vercel/Supabase backend for the same tenant_id
  -- blocks here until the holder commits or rolls back.
  v_lock_key := ('x' || substr(md5('menuz_demo_seed:' || p_tenant_id::text), 1, 16))::bit(64)::bigint;
  perform pg_advisory_xact_lock(v_lock_key);

  -- Lock the parent tenant row as well to serialize against concurrent tenant deletion
  -- and enforce row-version visibility across stricter transaction isolation levels.
  perform 1 from public.tenants where id = p_tenant_id for update;
  if not found then
    return jsonb_build_object(
      'ok', false,
      'status', 'failed',
      'seeded', false,
      'skippedExisting', false,
      'failedStep', 'precheck',
      'error', 'الجهة المطلوبة غير موجودة'
    );
  end if;

  -- Check all 5 tenant content tables AFTER acquiring the advisory lock (fresh MVCC snapshot).
  -- Never overwrite, modify, or delete pre-existing full or partial tenant data.
  select (
    exists (select 1 from public.categories where tenant_id = p_tenant_id)
    or exists (select 1 from public.menu_items where tenant_id = p_tenant_id)
    or exists (select 1 from public.offers where tenant_id = p_tenant_id)
    or exists (select 1 from public.wallets where tenant_id = p_tenant_id)
    or exists (select 1 from public.notifications where tenant_id = p_tenant_id)
  )
  into v_has_existing;

  if v_has_existing then
    return jsonb_build_object(
      'ok', true,
      'status', 'skipped_existing',
      'seeded', false,
      'skippedExisting', true
    );
  end if;

  -- Atomic subtransaction: if ANY insert fails, PostgreSQL rolls back 100% of persistent
  -- changes inside this BEGIN..EXCEPTION block automatically.
  begin
    v_step := 'categories';

    insert into public.categories (tenant_id, name, description, sort_order, is_active)
    values (
      p_tenant_id,
      'وجبات رئيسية وبرجر',
      'برجر سماش طازج، ساندويتشات، ومقرمشات ساخنة',
      1,
      true
    )
    returning id into v_cat_main_id;

    insert into public.categories (tenant_id, name, description, sort_order, is_active)
    values (
      p_tenant_id,
      'مشروبات وعصائر مختصة',
      'عصائر طبيعية متعددة الأحجام ومشروبات مثلجة بالنكهات',
      2,
      true
    )
    returning id into v_cat_drinks_id;

    insert into public.categories (tenant_id, name, description, sort_order, is_active)
    values (
      p_tenant_id,
      'حلويات ومخبوزات',
      'تحلية يومية طازجة تكمل وجبتك',
      3,
      true
    )
    returning id into v_cat_desserts_id;

    v_step := 'menu_items';

    insert into public.menu_items (
      tenant_id,
      category_id,
      name,
      ingredients,
      price,
      original_price,
      image_url,
      is_available,
      is_featured,
      featured_sort_order,
      badges,
      sort_order,
      variants,
      modifier_groups
    )
    values
      (
        p_tenant_id,
        v_cat_main_id,
        'برجر سماش كلاسيك دبل',
        'شريحتان لحم بقري طازج، جبن شيدر ذائب، مخلل وصوص خاص في خبز بريوش محمص',
        1800,
        2200,
        'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80',
        true,
        true,
        1,
        ARRAY['best_seller', 'limited_offer']::text[],
        1,
        '[]'::jsonb,
        '[
          {
            "id": "grp-burger-extras",
            "name": "إضافات اختيارية",
            "group_kind": "extra",
            "required": false,
            "selection_type": "multiple",
            "min_selection": 0,
            "max_selection": 3,
            "sort_order": 1,
            "options": [
              {"id": "opt-cheddar", "name": "إضافة جبن شيدر", "price_delta": 200, "is_available": true, "sort_order": 1},
              {"id": "opt-jalapeno", "name": "شرائح هالبينو", "price_delta": 100, "is_available": true, "sort_order": 2},
              {"id": "opt-truffle", "name": "صوص ترافل مدخن", "price_delta": 250, "is_available": true, "sort_order": 3}
            ]
          }
        ]'::jsonb
      ),
      (
        p_tenant_id,
        v_cat_main_id,
        'بطاطس كرسبي مقرمشة',
        'بطاطس طازجة مقرمشة بلمسة بهارات الكاجون الخاصة',
        500,
        null,
        'https://images.unsplash.com/photo-1630384060421-cb20d0e0649d?auto=format&fit=crop&w=900&q=80',
        true,
        false,
        0,
        ARRAY['best_seller']::text[],
        2,
        '[]'::jsonb,
        '[]'::jsonb
      ),
      (
        p_tenant_id,
        v_cat_drinks_id,
        'عصير مانجو طبيعي',
        'مانجو تهامي طبيعي طازج 100% يُحضّر عند الطلب',
        500,
        null,
        'https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=900&q=80',
        true,
        true,
        2,
        ARRAY['best_seller']::text[],
        1,
        '[
          {"id": "var-sm", "name": "صغير", "price": 500, "is_available": true, "sort_order": 1},
          {"id": "var-md", "name": "وسط", "price": 700, "is_available": true, "sort_order": 2},
          {"id": "var-lg", "name": "كبير", "price": 1000, "is_available": true, "sort_order": 3}
        ]'::jsonb,
        '[]'::jsonb
      ),
      (
        p_tenant_id,
        v_cat_drinks_id,
        'كركديه مثلج بالنكهات',
        'مشروب كركديه بارد ومنعش بنكهات الفواكه الطبيعية',
        600,
        null,
        'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=900&q=80',
        true,
        true,
        3,
        ARRAY['new']::text[],
        2,
        '[]'::jsonb,
        '[
          {
            "id": "grp-flavor",
            "name": "اختر النكهة",
            "group_kind": "flavor",
            "required": true,
            "selection_type": "single",
            "min_selection": 1,
            "max_selection": 1,
            "sort_order": 1,
            "options": [
              {"id": "opt-peach", "name": "خوخ", "price_delta": 0, "is_available": true, "sort_order": 1},
              {"id": "opt-berry", "name": "توت", "price_delta": 0, "is_available": true, "sort_order": 2},
              {"id": "opt-cherry", "name": "كرز", "price_delta": 0, "is_available": true, "sort_order": 3},
              {"id": "opt-pineapple", "name": "أناناس", "price_delta": 0, "is_available": true, "sort_order": 4}
            ]
          }
        ]'::jsonb
      ),
      (
        p_tenant_id,
        v_cat_drinks_id,
        'سبانش لاتيه مثلج',
        'إسبريسو مختص مع حليب مكثف محلى ومكعبات الثلج',
        900,
        null,
        'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=900&q=80',
        true,
        false,
        0,
        ARRAY['new']::text[],
        3,
        '[
          {"id": "var-latte-reg", "name": "وسط", "price": 900, "is_available": true, "sort_order": 1},
          {"id": "var-latte-lg", "name": "كبير", "price": 1200, "is_available": true, "sort_order": 2}
        ]'::jsonb,
        '[]'::jsonb
      ),
      (
        p_tenant_id,
        v_cat_desserts_id,
        'تشيز كيك التوت البري',
        'طبقة جبن كريمية غنية فوق بسكويت الزبدة مع صوص التوت الطبيعي',
        1400,
        null,
        'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=900&q=80',
        true,
        true,
        4,
        ARRAY['best_seller']::text[],
        1,
        '[]'::jsonb,
        '[]'::jsonb
      );

    if coalesce(p_is_platform_demo, false) then
      v_step := 'offers';

      insert into public.offers (
        tenant_id,
        title,
        description,
        discount_text,
        badge_text,
        is_active
      )
      values
        (
          p_tenant_id,
          'خصم 20% على وجبات البرجر المزدوج',
          'استمتع بخصم فوري لفترة محدودة عند الطلب عبر المنيو الرقمي',
          'خصم 20%',
          'عرض اليوم',
          true
        ),
        (
          p_tenant_id,
          'قهوة + تشيز كيك بسعر خاص',
          'اطلب سبانش لاتيه مع تشيز كيك التوت واستفد من العرض المسائي',
          'عرض خاص',
          'باقة التوفير',
          true
        );

      v_step := 'wallets';

      insert into public.wallets (
        tenant_id,
        name,
        account_number,
        account_name,
        is_active,
        sort_order
      )
      values
        (
          p_tenant_id,
          'محفظة جيب (نموذج تجريبي)',
          '776951100',
          'مطعم مينوز التجريبي',
          true,
          1
        ),
        (
          p_tenant_id,
          'كريمي ام فلوس (نموذج تجريبي)',
          '300455890',
          'مطعم مينوز التجريبي',
          true,
          2
        );

      v_step := 'notifications';

      insert into public.notifications (
        tenant_id,
        title,
        body,
        expires_at
      )
      values (
        p_tenant_id,
        'أهلاً بكم في المنيو التفاعلي لمنصة مينوز!',
        'جرّب تبديل أنماط العرض (بطاقات / قائمة / كلاسيكي)، تخصيص الأحجام والنكهات، وإرسال الفاتورة عبر WhatsApp أو SMS.',
        now() + interval '30 days'
      );
    end if;

    -- Touch parent tenant row inside the same atomic subtransaction so stricter
    -- isolation callers (REPEATABLE READ / SERIALIZABLE) also observe the state transition.
    update public.tenants
    set updated_at = now()
    where id = p_tenant_id;
  exception
    when others then
      -- All persistent changes inside the BEGIN block are automatically rolled back by PostgreSQL.
      return jsonb_build_object(
        'ok', false,
        'status', 'failed',
        'seeded', false,
        'skippedExisting', false,
        'failedStep', v_step,
        'sqlstate', SQLSTATE,
        'error', SQLERRM
      );
  end;

  return jsonb_build_object(
    'ok', true,
    'status', 'seeded',
    'seeded', true,
    'skippedExisting', false
  );
end;
$$;

revoke all on function public.seed_rich_showcase_menu_if_empty(uuid, boolean) from public, anon;
grant execute on function public.seed_rich_showcase_menu_if_empty(uuid, boolean) to authenticated, service_role;
