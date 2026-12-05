import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabase } from "@/lib/supabase/admin";
import {
  buildRateLimitKey,
  enforceRateLimit,
  getRateLimitIdentifier,
  verifySameOrigin,
} from "@/lib/security";

/**
 * Strict v5.1 privacy schema:
 * Rejects any invoice content, totals, items, customer names, phones, addresses, or payment refs.
 */
const metadataSchema = z
  .object({
    source: z.string().trim().max(32).optional(),
    channel: z.enum(["whatsapp", "sms"]).optional(),
    install_source: z.enum(["appinstalled", "standalone_launch"]).optional(),
  })
  .strict();

const eventSchema = z
  .object({
    tenantId: z.string().uuid(),
    eventType: z.enum([
      "menu_scan",
      "item_view",
      "order_submit",
      "pwa_install",
    ]),
    itemId: z.string().uuid().optional().nullable(),
    eventId: z.string().uuid().optional().nullable(),
    occurredAt: z.string().datetime({ offset: true }).optional().nullable(),
    metadata: metadataSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.eventType === "item_view" && !val.itemId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "معرف الصنف مطلوب لحدث عرض الصنف",
        path: ["itemId"],
      });
    }
    if (val.eventType === "order_submit") {
      if (!val.eventId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "معرف الحدث الفريد مطلوب لتسجيل إحصائية الطلب",
          path: ["eventId"],
        });
      }
      if (!val.metadata?.channel) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "قناة الإرسال مطلوبة (whatsapp أو sms)",
          path: ["metadata", "channel"],
        });
      }
    }
    if (val.eventType === "pwa_install" && !val.eventId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "معرف الحدث الفريد مطلوب لتسجيل تثبيت التطبيق",
        path: ["eventId"],
      });
    }
  });

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
  }

  const clientId = getRateLimitIdentifier(request);
  const rl = await enforceRateLimit(
    buildRateLimitKey("analytics", clientId),
    90,
    60
  );
  if (rl.status === "rate_limited") {
    return NextResponse.json({ ok: false }, { status: 429 });
  }
  if (rl.status === "unavailable") {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  try {
    const rawText = await request.text();
    if (rawText.length > 2048) {
      return NextResponse.json(
        { error: "حجم البيانات يتجاوز الحد المسموح" },
        { status: 413 }
      );
    }

    const body = JSON.parse(rawText);
    const parsed = eventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }

    const admin = createAdminSupabase();
    const { data, error } = await admin.rpc("record_menu_event", {
      p_tenant_id: parsed.data.tenantId,
      p_event_type: parsed.data.eventType,
      p_item_id: parsed.data.itemId ?? null,
      p_metadata: parsed.data.metadata ?? {},
      p_client_event_id: parsed.data.eventId ?? null,
      p_occurred_at: parsed.data.occurredAt ?? null,
    });

    if (error) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    return NextResponse.json({ ok: true, recorded: data !== false });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
