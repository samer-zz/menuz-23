import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  buildRateLimitKey,
  enforceRateLimit,
  verifySameOrigin,
} from "@/lib/security";

const reorderSchema = z
  .object({
    tenantId: z.string().uuid(),
    entityType: z.enum(["categories", "category_items", "featured_items"]),
    categoryId: z.string().uuid().nullable().optional(),
    orderedIds: z
      .array(z.string().uuid())
      .min(1)
      .max(500)
      .refine(
        (arr) => new Set(arr).size === arr.length,
        "معرفات مكررة في قائمة الترتيب"
      ),
  })
  .strict();

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  const rl = await enforceRateLimit(
    buildRateLimitKey("menu-reorder", user.id),
    60,
    300
  );
  if (rl.status !== "allowed") {
    return NextResponse.json(
      { error: "يرجى الانتظار قليلاً قبل إعادة الترتيب مجدداً" },
      { status: rl.status === "rate_limited" ? 429 : 503 }
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, tenant_id")
    .eq("id", user.id)
    .single();

  if (!profile) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = reorderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "بيانات الترتيب غير صالحة" },
      { status: 400 }
    );
  }

  if (
    profile.role !== "super_admin" &&
    profile.tenant_id !== parsed.data.tenantId
  ) {
    return NextResponse.json({ error: "غير مصرح لهذه الجهة" }, { status: 403 });
  }

  const { data, error } = await supabase.rpc("reorder_tenant_entities", {
    p_tenant_id: parsed.data.tenantId,
    p_entity_type: parsed.data.entityType,
    p_ordered_ids: parsed.data.orderedIds,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    return NextResponse.json(
      { error: "تعذر حفظ الترتيب الجديد" },
      { status }
    );
  }

  return NextResponse.json({ ok: true, result: data });
}
