-- ============================================================
-- MENUZ v5.1 — Platform Upgrade Migration (Idempotent & Safe)
-- 1. Tenant IANA timezone + anon safe read privileges (timezone, updated_at)
-- 2. Menu item variants, modifier_groups, and independent featured_sort_order
-- 3. Analytics event deduplication (client_event_id), pwa_install & privacy-strict order_submit
-- 4. Timezone-accurate PostgreSQL analytics & peak-hours aggregation RPCs
-- 5. Atomic tenant-isolated entity reordering RPC
-- 6. Standalone Super-Admin-only menu_feedback table, RLS, privileges & submit RPC
-- Preserves all v5.0 zero-order-persistence & zero-audit-log protections.
-- ============================================================

-- 1. Safe IANA Timezone Helper & Tenant Timezone Column
create or replace function public.safe_iana_timezone(p_tz text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $$
declare
  v_clean text := nullif(btrim(coalesce(p_tz, '')), '');
begin
  if v_clean is null then
    return 'Asia/Aden';
  end if;
  if exists (select 1 from pg_catalog.pg_timezone_names where name = v_clean) then
    return v_clean;
  end if;
  return 'Asia/Aden';
end;
$$;

grant execute on function public.safe_iana_timezone(text) to anon, authenticated, service_role;

alter table public.tenants
  add column if not exists timezone text not null default 'Asia/Aden';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_tenants_timezone_len'
      and conrelid = 'public.tenants'::regclass
  ) then
    alter table public.tenants
      add constraint chk_tenants_timezone_len
      check (char_length(timezone) between 2 and 80);
  end if;
end $$;

grant select (timezone, updated_at) on public.tenants to anon;
grant select, insert, update (timezone) on public.tenants to authenticated;

-- 2. Menu Items: Variants, Modifier Groups & Independent Featured Sort Order
alter table public.menu_items
  add column if not exists featured_sort_order integer not null default 0,
  add column if not exists variants jsonb not null default '[]'::jsonb,
  add column if not exists modifier_groups jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_menu_items_variants_array'
      and conrelid = 'public.menu_items'::regclass
  ) then
    alter table public.menu_items
      add constraint chk_menu_items_variants_array
      check (jsonb_typeof(variants) = 'array');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_menu_items_modifier_groups_array'
      and conrelid = 'public.menu_items'::regclass
  ) then
    alter table public.menu_items
      add constraint chk_menu_items_modifier_groups_array
      check (jsonb_typeof(modifier_groups) = 'array');
  end if;
end $$;

-- Seed featured_sort_order from sort_order for existing featured items that still have 0
update public.menu_items
set featured_sort_order = greatest(1, sort_order)
where is_featured = true
  and featured_sort_order = 0;

create index if not exists idx_menu_items_tenant_featured_sort
  on public.menu_items (tenant_id, featured_sort_order asc, sort_order asc)
  where is_featured = true;

grant select (featured_sort_order, variants, modifier_groups) on public.menu_items to anon;
grant select, insert, update, references (featured_sort_order, variants, modifier_groups) on public.menu_items to authenticated;

-- 3. Analytics Events: pwa_install, client_event_id Deduplication & Privacy-Locked RPC
alter table public.analytics_events
  add column if not exists client_event_id uuid;

alter table public.analytics_events
  drop constraint if exists analytics_events_event_type_check;

alter table public.analytics_events
  add constraint analytics_events_event_type_check
  check (event_type in ('menu_scan', 'item_view', 'order_submit', 'pwa_install'));

create unique index if not exists uq_analytics_events_tenant_client_event
  on public.analytics_events (tenant_id, client_event_id)
  where client_event_id is not null;

create index if not exists idx_analytics_tenant_type_created
  on public.analytics_events (tenant_id, event_type, created_at desc);

drop function if exists public.record_menu_event(uuid, text, uuid, jsonb);

create or replace function public.record_menu_event(
  p_tenant_id uuid,
  p_event_type text,
  p_item_id uuid default null,
  p_metadata jsonb default '{}'::jsonb,
  p_client_event_id uuid default null,
  p_occurred_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_raw_meta jsonb := coalesce(p_metadata, '{}'::jsonb);
  v_safe_meta jsonb := '{}'::jsonb;
  v_channel text;
  v_install_src text;
  v_ts timestamptz := now();
  v_inserted_id uuid;
begin
  if p_event_type not in ('menu_scan', 'item_view', 'order_submit', 'pwa_install') then
    raise exception 'Invalid event_type';
  end if;

  if not exists (select 1 from public.tenants where id = p_tenant_id and is_active = true) then
    return false;
  end if;

  if jsonb_typeof(v_raw_meta) <> 'object' or pg_column_size(v_raw_meta) > 512 then
    raise exception 'Invalid or oversized metadata';
  end if;

  if p_event_type = 'item_view' then
    if p_item_id is null or not exists (
      select 1 from public.menu_items where id = p_item_id and tenant_id = p_tenant_id
    ) then
      raise exception 'Invalid item_id for tenant';
    end if;
    v_safe_meta := '{}'::jsonb;
  elsif p_event_type = 'order_submit' then
    if p_client_event_id is null then
      raise exception 'client_event_id is required for order_submit';
    end if;
    v_channel := lower(coalesce(v_raw_meta->>'channel', ''));
    if v_channel not in ('whatsapp', 'sms') then
      raise exception 'Invalid channel for order_submit';
    end if;
    -- Strictly store ONLY channel — zero invoice/customer/payment fields ever persisted
    v_safe_meta := jsonb_build_object('channel', v_channel);
    p_item_id := null;
  elsif p_event_type = 'pwa_install' then
    if p_client_event_id is null then
      raise exception 'client_event_id is required for pwa_install';
    end if;
    v_install_src := lower(coalesce(v_raw_meta->>'install_source', 'appinstalled'));
    if v_install_src not in ('appinstalled', 'standalone_launch') then
      raise exception 'Invalid install_source for pwa_install';
    end if;
    v_safe_meta := jsonb_build_object('install_source', v_install_src);
    p_item_id := null;
  else
    -- menu_scan: allow only safe non-identifying source tag if present
    if v_raw_meta ? 'source' and char_length(coalesce(v_raw_meta->>'source', '')) <= 32 then
      v_safe_meta := jsonb_build_object('source', v_raw_meta->>'source');
    else
      v_safe_meta := '{}'::jsonb;
    end if;
    p_item_id := null;
  end if;

  if p_occurred_at is not null
     and p_occurred_at >= (now() - interval '30 days')
     and p_occurred_at <= (now() + interval '5 minutes') then
    v_ts := least(p_occurred_at, now());
  end if;

  insert into public.analytics_events (
    tenant_id,
    event_type,
    item_id,
    metadata,
    client_event_id,
    created_at
  )
  values (
    p_tenant_id,
    p_event_type,
    p_item_id,
    v_safe_meta,
    p_client_event_id,
    v_ts
  )
  on conflict (tenant_id, client_event_id) where client_event_id is not null
  do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null and p_event_type = 'item_view' and p_item_id is not null then
    update public.menu_items
    set views_count = views_count + 1
    where id = p_item_id and tenant_id = p_tenant_id;
  end if;

  return v_inserted_id is not null;
end;
$$;

revoke all on function public.record_menu_event(uuid, text, uuid, jsonb, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.record_menu_event(uuid, text, uuid, jsonb, uuid, timestamptz) to service_role;

-- 4. Standalone Super-Admin-Only Menu Feedback Table & Submit RPC
create table if not exists public.menu_feedback (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  client_submission_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 500),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 30),
  created_at timestamptz not null default now(),
  constraint uq_menu_feedback_tenant_submission unique (tenant_id, client_submission_id)
);

create index if not exists idx_menu_feedback_created_desc
  on public.menu_feedback (created_at desc);

create index if not exists idx_menu_feedback_tenant_created_desc
  on public.menu_feedback (tenant_id, created_at desc);

create index if not exists idx_menu_feedback_rating_created_desc
  on public.menu_feedback (rating, created_at desc);

alter table public.menu_feedback enable row level security;

revoke all on table public.menu_feedback from public, anon, authenticated;
grant select, delete on table public.menu_feedback to authenticated;

drop policy if exists "menu_feedback_super_admin_select" on public.menu_feedback;
create policy "menu_feedback_super_admin_select"
  on public.menu_feedback
  for select
  to authenticated
  using (public.is_super_admin());

drop policy if exists "menu_feedback_super_admin_delete" on public.menu_feedback;
create policy "menu_feedback_super_admin_delete"
  on public.menu_feedback
  for delete
  to authenticated
  using (public.is_super_admin());

create or replace function public.submit_menu_feedback(
  p_tenant_id uuid,
  p_client_submission_id uuid,
  p_rating integer,
  p_comment text default null,
  p_customer_phone text default null,
  p_occurred_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_phone text := nullif(btrim(coalesce(p_customer_phone, '')), '');
  v_ts timestamptz := now();
  v_id uuid;
begin
  if p_tenant_id is null or p_client_submission_id is null then
    raise exception 'Missing required identifiers';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5';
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
    created_at
  )
  values (
    p_tenant_id,
    p_client_submission_id,
    p_rating::smallint,
    v_comment,
    v_phone,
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

revoke all on function public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.submit_menu_feedback(uuid, uuid, integer, text, text, timestamptz) to service_role;

-- 5. Tenant-Isolated Analytics & Peak-Hours Aggregation RPCs
create or replace function public.get_tenant_analytics_summary(
  p_tenant_id uuid,
  p_period text default '7d'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text := 'Asia/Aden';
  v_period text := case when p_period in ('24h', '7d', '30d') then p_period else '7d' end;
  v_since timestamptz;
  v_kpis jsonb;
  v_hourly_scans jsonb;
  v_hourly_orders jsonb;
begin
  if auth.role() <> 'service_role' then
    if auth.uid() is null then
      raise exception 'Unauthorized' using errcode = '42501';
    end if;
    if not (public.is_super_admin() or public.my_tenant_id() = p_tenant_id) then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  select public.safe_iana_timezone(t.timezone)
  into v_tz
  from public.tenants t
  where t.id = p_tenant_id;

  if v_tz is null then
    v_tz := 'Asia/Aden';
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
    'orders_whatsapp_period', count(*) filter (where event_type = 'order_submit' and created_at >= v_since and coalesce(metadata->>'channel', 'whatsapp') = 'whatsapp'),
    'orders_sms_period', count(*) filter (where event_type = 'order_submit' and created_at >= v_since and metadata->>'channel' = 'sms'),
    'pwa_installs_24h', count(*) filter (where event_type = 'pwa_install' and created_at >= now() - interval '24 hours'),
    'pwa_installs_7d', count(*) filter (where event_type = 'pwa_install' and created_at >= now() - interval '7 days'),
    'pwa_installs_30d', count(*) filter (where event_type = 'pwa_install' and created_at >= now() - interval '30 days'),
    'pwa_installs_total', count(*) filter (where event_type = 'pwa_install'),
    'pwa_confirmed_total', count(*) filter (where event_type = 'pwa_install' and coalesce(metadata->>'install_source', 'appinstalled') = 'appinstalled'),
    'pwa_standalone_total', count(*) filter (where event_type = 'pwa_install' and metadata->>'install_source' = 'standalone_launch')
  )
  into v_kpis
  from public.analytics_events
  where tenant_id = p_tenant_id;

  select jsonb_agg(
    jsonb_build_object('hour', h.hr, 'count', coalesce(agg.cnt, 0))
    order by h.hr asc
  )
  into v_hourly_scans
  from generate_series(0, 23) as h(hr)
  left join (
    select extract(hour from (created_at at time zone v_tz))::int as hr,
           count(*)::int as cnt
    from public.analytics_events
    where tenant_id = p_tenant_id
      and event_type = 'menu_scan'
      and created_at >= v_since
    group by 1
  ) agg on agg.hr = h.hr;

  select jsonb_agg(
    jsonb_build_object('hour', h.hr, 'count', coalesce(agg.cnt, 0))
    order by h.hr asc
  )
  into v_hourly_orders
  from generate_series(0, 23) as h(hr)
  left join (
    select extract(hour from (created_at at time zone v_tz))::int as hr,
           count(*)::int as cnt
    from public.analytics_events
    where tenant_id = p_tenant_id
      and event_type = 'order_submit'
      and created_at >= v_since
    group by 1
  ) agg on agg.hr = h.hr;

  return jsonb_build_object(
    'tenant_id', p_tenant_id,
    'timezone', v_tz,
    'period', v_period,
    'kpis', v_kpis,
    'hourly_scans', coalesce(v_hourly_scans, '[]'::jsonb),
    'hourly_orders', coalesce(v_hourly_orders, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_tenant_analytics_summary(uuid, text) from public, anon;
grant execute on function public.get_tenant_analytics_summary(uuid, text) to authenticated, service_role;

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

-- 6. Atomic Tenant-Isolated Entity Reordering RPC
create or replace function public.reorder_tenant_entities(
  p_tenant_id uuid,
  p_entity_type text,
  p_ordered_ids uuid[]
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
    select count(*) into v_owned_count
    from public.menu_items
    where tenant_id = p_tenant_id
      and id = any(p_ordered_ids);

    if v_owned_count <> v_len then
      raise exception 'Cross-tenant or missing item ID' using errcode = '42501';
    end if;

    update public.menu_items m
    set sort_order = ord.pos::int,
        updated_at = now()
    from unnest(p_ordered_ids) with ordinality as ord(id, pos)
    where m.id = ord.id
      and m.tenant_id = p_tenant_id;

    get diagnostics v_updated = row_count;
  else
    select count(*) into v_owned_count
    from public.menu_items
    where tenant_id = p_tenant_id
      and id = any(p_ordered_ids);

    if v_owned_count <> v_len then
      raise exception 'Cross-tenant or missing featured item ID' using errcode = '42501';
    end if;

    update public.menu_items m
    set featured_sort_order = ord.pos::int,
        updated_at = now()
    from unnest(p_ordered_ids) with ordinality as ord(id, pos)
    where m.id = ord.id
      and m.tenant_id = p_tenant_id;

    get diagnostics v_updated = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'entity_type', p_entity_type,
    'updated', v_updated
  );
end;
$$;

revoke all on function public.reorder_tenant_entities(uuid, text, uuid[]) from public, anon;
grant execute on function public.reorder_tenant_entities(uuid, text, uuid[]) to authenticated, service_role;
