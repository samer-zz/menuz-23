-- ============================================================
-- MENUZ v5.1.1 — Controlled Technical Fixes Migration (Additive & Idempotent)
-- 1. Add share_channel ('whatsapp' | 'sms' | 'general') to public.menu_feedback
--    and update submit_menu_feedback with backward-compatible default parameter.
-- 2. Add get_menu_feedback_stats RPC for exact full-table / filtered aggregation
--    (never truncated by UI row pagination) and enrich get_platform_analytics_summary.
-- 3. Strengthen reorder_tenant_entities with explicit category_id scope verification
--    for category_items and featured_items validation.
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

-- Update submit_menu_feedback with optional 7th parameter p_share_channel (default null)
-- Drops 6-arg signature cleanly ONLY inside transaction before creating 7-arg with default null
-- so both 6-arg and 7-arg PostgREST/SQL callers resolve unambiguously.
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

-- 2. Exact Full-Table / Filtered Menu Feedback Aggregation RPC (Super Admin Exclusive)
create or replace function public.get_menu_feedback_stats(
  p_tenant_id uuid default null,
  p_rating integer default null,
  p_period text default 'all',
  p_search text default null,
  p_share_channel text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz := null;
  v_clean_search text := nullif(regexp_replace(btrim(coalesce(p_search, '')), '[%_]', '', 'g'), '');
  v_clean_channel text := lower(nullif(btrim(coalesce(p_share_channel, '')), ''));
  v_result jsonb;
begin
  if auth.role() <> 'service_role' then
    if auth.uid() is null or not public.is_super_admin() then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  if p_period = '24h' then
    v_since := now() - interval '24 hours';
  elsif p_period = '7d' then
    v_since := now() - interval '7 days';
  elsif p_period = '30d' then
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
    and (v_clean_search is null or f.comment ilike ('%' || left(v_clean_search, 80) || '%'));

  return v_result;
end;
$$;

revoke all on function public.get_menu_feedback_stats(uuid, integer, text, text, text) from public, anon;
grant execute on function public.get_menu_feedback_stats(uuid, integer, text, text, text) to authenticated, service_role;

-- Update get_platform_analytics_summary so feedback_summary includes exact channel & notes breakdown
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
  if auth.role() <> 'service_role' then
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

-- 3. Strengthen reorder_tenant_entities with category_id scope enforcement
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
  v_distinct_cats integer := 0;
  v_updated integer := 0;
begin
  if auth.role() <> 'service_role' then
    if auth.uid() is null then
      raise exception 'Unauthorized' using errcode = '42501';
    end if;
    if not (public.is_super_admin() or public.my_tenant_id() = p_tenant_id) then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  if p_entity_type not in ('categories', 'category_items', 'featured_items') then
    raise exception 'Invalid entity_type';
  end if;

  if v_len < 1 or v_len > 500 then
    raise exception 'Invalid ordered_ids length';
  end if;

  select count(distinct x) into v_distinct_len
  from unnest(p_ordered_ids) as x
  where x is not null;

  if v_distinct_len <> v_len then
    raise exception 'Duplicate or null IDs are not allowed';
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
    if p_category_id is not null then
      if not exists (
        select 1 from public.categories
        where id = p_category_id and tenant_id = p_tenant_id
      ) then
        raise exception 'Invalid category_id for tenant' using errcode = '42501';
      end if;

      select count(*) into v_owned_count
      from public.menu_items
      where tenant_id = p_tenant_id
        and category_id = p_category_id
        and id = any(p_ordered_ids);

      if v_owned_count <> v_len then
        raise exception 'Item does not belong to target category or tenant' using errcode = '22023';
      end if;
    else
      select count(*), count(distinct category_id)
      into v_owned_count, v_distinct_cats
      from public.menu_items
      where tenant_id = p_tenant_id
        and id = any(p_ordered_ids);

      if v_owned_count <> v_len then
        raise exception 'Cross-tenant or missing item ID' using errcode = '42501';
      end if;

      if v_distinct_cats > 1 then
        raise exception 'Cannot reorder items across multiple categories simultaneously' using errcode = '22023';
      end if;
    end if;

    update public.menu_items m
    set sort_order = ord.pos::int,
        updated_at = now()
    from unnest(p_ordered_ids) with ordinality as ord(id, pos)
    where m.id = ord.id
      and m.tenant_id = p_tenant_id
      and (p_category_id is null or m.category_id = p_category_id);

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
