import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { verifySameOrigin } from "@/lib/security";

export const runtime = "nodejs";

const schema = z.object({
  tenantId: z.string().uuid(),
  timezone: z.string().trim().min(2).max(64),
});

function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function PATCH(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: "طلب غير مصرح (Origin)" },
      { status: 403 }
    );
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success || !isValidIanaTimezone(parsed.data.timezone)) {
    return NextResponse.json(
      { error: "المنطقة الزمنية غير صالحة" },
      { status: 400 }
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, tenant_id")
    .eq("id", user.id)
    .maybeSingle();

  const allowed =
    profile?.role === "super_admin" ||
    (profile?.role === "client_admin" &&
      profile.tenant_id === parsed.data.tenantId);

  if (!allowed) {
    return NextResponse.json(
      { error: "لا تملك صلاحية تعديل هذه الجهة" },
      { status: 403 }
    );
  }

  const admin = createAdminSupabase();
  const { data, error } = await admin
    .from("tenants")
    .update({ timezone: parsed.data.timezone })
    .eq("id", parsed.data.tenantId)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "تعذر تحديث المنطقة الزمنية" },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, tenant: data });
}
