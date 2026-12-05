import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";

const periodSchema = z.enum(["24h", "7d", "30d"]).default("7d");

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, tenant_id")
    .eq("id", user.id)
    .single();

  if (!profile) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  }

  const rawPeriod = request.nextUrl.searchParams.get("period") ?? "7d";
  const parsedPeriod = periodSchema.safeParse(rawPeriod);
  const period = parsedPeriod.success ? parsedPeriod.data : "7d";

  const scope = request.nextUrl.searchParams.get("scope") ?? "tenant";

  if (scope === "platform") {
    if (profile.role !== "super_admin") {
      return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
    }
    const { data, error } = await supabase.rpc(
      "get_platform_analytics_summary",
      { p_period: period }
    );
    if (error) {
      return NextResponse.json(
        { error: "تعذر تحميل إحصائيات المنصة" },
        { status: 500 }
      );
    }
    return NextResponse.json({ ok: true, summary: data });
  }

  const rawTenantId =
    request.nextUrl.searchParams.get("tenantId") ?? profile.tenant_id;
  const parsedTenantId = z.string().uuid().safeParse(rawTenantId);
  if (!parsedTenantId.success) {
    return NextResponse.json({ error: "معرف الجهة غير صالح" }, { status: 400 });
  }

  const tenantId = parsedTenantId.data;
  if (profile.role !== "super_admin" && profile.tenant_id !== tenantId) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  }

  const { data, error } = await supabase.rpc("get_tenant_analytics_summary", {
    p_tenant_id: tenantId,
    p_period: period,
  });

  if (error) {
    return NextResponse.json(
      { error: "تعذر تحميل إحصائيات المنيو" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, summary: data });
}
