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

function isPermanentDbValidationError(code?: string | null): boolean {
  return (
    code === "P0001" ||
    code === "22P02" ||
    code === "22023" ||
    code === "23514" ||
    code === "23503"
  );
}

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { ok: false, permanent: false, error: "طلب غير مصرح به" },
      { status: 403 }
    );
  }

  const clientId = getRateLimitIdentifier(request);
  const rl = await enforceRateLimit(
    buildRateLimitKey("analytics", clientId),
    90,
    60
  );
  if (rl.status === "rate_limited") {
    return NextResponse.json({ ok: false, permanent: false }, { status: 429 });
  }
  if (rl.status === "unavailable") {
    return NextResponse.json({ ok: false, permanent: false }, { status: 503 });
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json({ ok: false, permanent: false }, { status: 503 });
  }

  if (rawText.length > 2048) {
    return NextResponse.json(
      {
        ok: false,
        permanent: true,
        code: "PAYLOAD_TOO_LARGE",
        error: "حجم البيانات يتجاوز الحد المسموح",
      },
      { status: 413 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        permanent: true,
        code: "INVALID_JSON",
        error: "بيانات غير صالحة",
      },
      { status: 400 }
    );
  }

  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        permanent: true,
        code: "VALIDATION_ERROR",
        error: "بيانات غير صالحة",
      },
      { status: 400 }
    );
  }

  try {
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
      if (isPermanentDbValidationError(error.code)) {
        return NextResponse.json(
          { ok: false, permanent: true, code: "VALIDATION_ERROR" },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { ok: false, permanent: false, code: "UPSTREAM_UNAVAILABLE" },
        { status: 503 }
      );
    }

    return NextResponse.json({ ok: true, recorded: data !== false });
  } catch {
    return NextResponse.json(
      { ok: false, permanent: false, code: "UPSTREAM_UNAVAILABLE" },
      { status: 503 }
    );
  }
}
