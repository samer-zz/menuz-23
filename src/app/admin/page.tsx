import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { SuperAdminClient } from "@/components/admin/super-admin-client";
import type {
  ContactMessage,
  MenuFeedback,
  MenuItem,
  PlatformAnalyticsSummary,
  Profile,
  Tenant,
} from "@/types/database";

export const dynamic = "force-dynamic";

function makeFallbackPlatformSummary(): PlatformAnalyticsSummary {
  return {
    timezone: "Asia/Aden",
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
    tenants_breakdown: [],
    feedback_summary: {
      total_count: 0,
      avg_rating: 0,
      stars_1: 0,
      stars_2: 0,
      stars_3: 0,
      stars_4: 0,
      stars_5: 0,
    },
  };
}

export default async function AdminPage() {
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

  if (!profileData || profileData.role !== "super_admin") {
    redirect("/dashboard");
  }

  const [
    tenantsRes,
    profilesRes,
    summaryRes,
    topItemsRes,
    messagesRes,
    feedbackRes,
  ] = await Promise.all([
    supabase
      .from("tenants")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase.rpc("get_platform_analytics_summary", { p_period: "7d" }),
    supabase
      .from("menu_items")
      .select("*")
      .order("views_count", { ascending: false })
      .limit(20),
    supabase
      .from("contact_messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(150),
    supabase
      .from("menu_feedback")
      .select("*, tenants(name_ar, slug)")
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const platformSummary =
    (summaryRes.data as PlatformAnalyticsSummary | null) ??
    makeFallbackPlatformSummary();

  return (
    <SuperAdminClient
      profile={profileData as Profile}
      tenants={(tenantsRes.data as Tenant[]) ?? []}
      profiles={(profilesRes.data as Profile[]) ?? []}
      items={(topItemsRes.data as MenuItem[]) ?? []}
      platformSummary={platformSummary}
      messages={(messagesRes.data as ContactMessage[]) ?? []}
      feedback={(feedbackRes.data as MenuFeedback[]) ?? []}
    />
  );
}
