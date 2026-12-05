import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { ClientDashboardClient } from "@/components/dashboard/client-dashboard-client";
import type {
  Category,
  MenuItem,
  Offer,
  Profile,
  Tenant,
  TenantAnalyticsSummary,
  TenantNotification,
  Wallet,
} from "@/types/database";

export const dynamic = "force-dynamic";

function makeFallbackTenantSummary(
  tenantId = "",
  timezone = "Asia/Aden"
): TenantAnalyticsSummary {
  return {
    tenant_id: tenantId,
    timezone,
    period: "7d",
    kpis: {
      scans_24h: 0,
      scans_7d: 0,
      scans_30d: 0,
      scans_total: 0,
      item_views_24h: 0,
      item_views_7d: 0,
      item_views_30d: 0,
      item_views_total: 0,
      orders_24h: 0,
      orders_7d: 0,
      orders_30d: 0,
      orders_total: 0,
      orders_whatsapp_total: 0,
      orders_sms_total: 0,
      pwa_installs_24h: 0,
      pwa_installs_7d: 0,
      pwa_installs_30d: 0,
      pwa_installs_total: 0,
      pwa_confirmed_total: 0,
      pwa_standalone_total: 0,
    },
    hourly_scans: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
    hourly_orders: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
  };
}

export default async function DashboardPage() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profileData } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (!profileData) redirect("/login");
  const profile = profileData as Profile;

  if (profile.role === "super_admin" && !profile.tenant_id) {
    redirect("/admin");
  }

  let tenant: Tenant | null = null;
  let categories: Category[] = [];
  let items: MenuItem[] = [];
  let offers: Offer[] = [];
  let wallets: Wallet[] = [];
  let notifications: TenantNotification[] = [];
  let analyticsSummary: TenantAnalyticsSummary = makeFallbackTenantSummary();

  if (profile.tenant_id) {
    const [tRes, cRes, iRes, oRes, wRes, nRes, sRes] = await Promise.all([
      supabase
        .from("tenants")
        .select("*")
        .eq("id", profile.tenant_id)
        .maybeSingle(),
      supabase
        .from("categories")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(300),
      supabase
        .from("menu_items")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(1000),
      supabase
        .from("offers")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("wallets")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .order("sort_order", { ascending: true })
        .limit(50),
      supabase
        .from("notifications")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase.rpc("get_tenant_analytics_summary", {
        p_tenant_id: profile.tenant_id,
        p_period: "7d",
      }),
    ]);

    tenant = (tRes.data as Tenant) ?? null;
    categories = (cRes.data as Category[]) ?? [];
    items = (iRes.data as MenuItem[]) ?? [];
    offers = (oRes.data as Offer[]) ?? [];
    wallets = (wRes.data as Wallet[]) ?? [];
    notifications = (nRes.data as TenantNotification[]) ?? [];
    analyticsSummary =
      (sRes.data as TenantAnalyticsSummary | null) ??
      makeFallbackTenantSummary(
        profile.tenant_id,
        tenant?.timezone || "Asia/Aden"
      );
  }

  return (
    <ClientDashboardClient
      profile={profile}
      tenant={tenant}
      categories={categories}
      items={items}
      offers={offers}
      wallets={wallets}
      notifications={notifications}
      analyticsSummary={analyticsSummary}
    />
  );
}
