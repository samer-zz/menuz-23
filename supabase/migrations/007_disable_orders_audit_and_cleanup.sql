-- ============================================================================
-- MENUZ v5.0: Disable Order/Invoice & Audit Log Persistence + Clean Legacy Rows
-- ============================================================================
-- Preserves all tenants, profiles, categories, menu_items, offers, wallets,
-- notifications, push_subscriptions, notification_push_deliveries, and analytics.

-- 1. Clean legacy order/invoice, feedback, and audit log rows safely
delete from public.order_feedback;
delete from public.orders;
delete from public.audit_logs;

-- 2. Lock down privileges on orders, order_feedback, and audit_logs
revoke all on public.orders from public, anon, authenticated;
revoke all on public.order_feedback from public, anon, authenticated;
revoke all on public.audit_logs from public, anon, authenticated;

revoke all on function public.create_order_atomic(
  uuid, text, text, text, text, text, text, text, text, text, text, text, text, text, jsonb, numeric, text, text, integer
) from public, anon, authenticated, service_role;

revoke all on function public.update_tenant_order_status(uuid, text)
  from public, anon, authenticated, service_role;

-- 3. Enforce database-level guard preventing any future accidental inserts
create or replace function public.menuz_reject_disabled_persistence()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'Persistence on table % is disabled in MENUZ v5.0', tg_table_name
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_orders_disable_insert on public.orders;
create trigger trg_orders_disable_insert
  before insert on public.orders
  for each row execute function public.menuz_reject_disabled_persistence();

drop trigger if exists trg_order_feedback_disable_insert on public.order_feedback;
create trigger trg_order_feedback_disable_insert
  before insert on public.order_feedback
  for each row execute function public.menuz_reject_disabled_persistence();

drop trigger if exists trg_audit_logs_disable_insert on public.audit_logs;
create trigger trg_audit_logs_disable_insert
  before insert on public.audit_logs
  for each row execute function public.menuz_reject_disabled_persistence();
