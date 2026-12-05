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
  .strict()
  .superRefine((val, ctx) => {
    if (val.entityType === "category_items" && !val.categoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categoryId"],
        message: "معرف القسم مطلوب عند إعادة ترتيب أصناف القسم",
      });
    }
  });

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
      {
        error:
          parsed.error.issues[0]?.message || "بيانات الترتيب غير صالحة",
      },
      { status: 400 }
    );
  }

  if (
    profile.role !== "super_admin" &&
    profile.tenant_id !== parsed.data.tenantId
  ) {
    return NextResponse.json({ error: "غير مصرح لهذه الجهة" }, { status: 403 });
  }

  // Strict category & tenant item ownership validation for category_items
  if (parsed.data.entityType === "category_items" && parsed.data.categoryId) {
    const { data: catRow } = await supabase
      .from("categories")
      .select("id")
      .eq("id", parsed.data.categoryId)
      .eq("tenant_id", parsed.data.tenantId)
      .maybeSingle();

    if (!catRow) {
      return NextResponse.json(
        { error: "القسم المحدد لا يتبع هذه الجهة" },
        { status: 400 }
      );
    }

    const { data: matchingItems, error: itemsCheckErr } = await supabase
      .from("menu_items")
      .select("id")
      .eq("tenant_id", parsed.data.tenantId)
      .eq("category_id", parsed.data.categoryId)
      .in("id", parsed.data.orderedIds);

    if (
      itemsCheckErr ||
      !matchingItems ||
      matchingItems.length !== parsed.data.orderedIds.length
    ) {
      return NextResponse.json(
        { error: "جميع الأصناف المرتبة يجب أن تتبع نفس القسم والجهة" },
        { status: 400 }
      );
    }
  }

  // Strict featured status & tenant ownership validation for featured_items
  if (parsed.data.entityType === "featured_items") {
    const { data: featuredRows, error: featCheckErr } = await supabase
      .from("menu_items")
      .select("id")
      .eq("tenant_id", parsed.data.tenantId)
      .eq("is_featured", true)
      .in("id", parsed.data.orderedIds);

    if (
      featCheckErr ||
      !featuredRows ||
      featuredRows.length !== parsed.data.orderedIds.length
    ) {
      return NextResponse.json(
        { error: "جميع الأصناف في ترتيب المميزة يجب أن تكون مميزة وتتبع نفس الجهة" },
        { status: 400 }
      );
    }
  }

  let { data, error } = await supabase.rpc("reorder_tenant_entities", {
    p_tenant_id: parsed.data.tenantId,
    p_entity_type: parsed.data.entityType,
    p_ordered_ids: parsed.data.orderedIds,
    p_category_id: parsed.data.categoryId ?? null,
  });

  // Backward-compatible fallback if migration 009 (4-arg RPC) is not yet applied
  if (error?.code === "PGRST202") {
    const fallbackRes = await supabase.rpc("reorder_tenant_entities", {
      p_tenant_id: parsed.data.tenantId,
      p_entity_type: parsed.data.entityType,
      p_ordered_ids: parsed.data.orderedIds,
    });
    data = fallbackRes.data;
    error = fallbackRes.error;
  }

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    return NextResponse.json(
      { error: "تعذر حفظ الترتيب الجديد" },
      { status }
    );
  }

  return NextResponse.json({ ok: true, result: data });
}
