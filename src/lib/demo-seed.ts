import type { SupabaseClient } from "@supabase/supabase-js";

export type DemoSeedStatus = "seeded" | "skipped_existing" | "failed";

export interface DemoSeedResult {
  ok: boolean;
  status: DemoSeedStatus;
  seeded: boolean;
  skippedExisting: boolean;
  failedStep?:
    | "precheck"
    | "rpc_unavailable"
    | "categories"
    | "menu_items"
    | "offers"
    | "wallets"
    | "notifications"
    | "rpc";
  error?: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Cross-instance atomic showcase menu seeder backed exclusively by the
 * PostgreSQL RPC `public.seed_rich_showcase_menu_if_empty`.
 *
 * SAFETY & ATOMICITY GUARANTEES:
 * 1. Acquires a PostgreSQL transaction-level advisory lock (`pg_advisory_xact_lock`)
 *    derived deterministically from `tenantId` inside a single DB transaction,
 *    serializing concurrent requests across all Vercel serverless instances.
 * 2. Checks all 5 content tables (`categories`, `menu_items`, `offers`, `wallets`,
 *    `notifications`) after lock acquisition; pre-existing full or partial data is
 *    never overwritten, modified, or deleted (`status: "skipped_existing"`).
 * 3. Inserts categories, items, offers, wallets, and welcome notification inside
 *    one atomic transaction; any error rolls back the entire transaction cleanly
 *    (`status: "failed"`).
 * 4. Never relies on `created_at` timestamps, local process memory, or timing heuristics.
 */
export async function seedRichShowcaseMenuIfEmpty(
  supabase: Pick<SupabaseClient, "rpc">,
  tenantId: string,
  options?: { isPlatformDemo?: boolean }
): Promise<DemoSeedResult> {
  const cleanId = typeof tenantId === "string" ? tenantId.trim() : "";
  if (!UUID_RE.test(cleanId)) {
    return {
      ok: false,
      status: "failed",
      seeded: false,
      skippedExisting: false,
      failedStep: "precheck",
      error: "معرف الجهة غير صالح لعملية التهيئة",
    };
  }

  if (!supabase || typeof supabase.rpc !== "function") {
    return {
      ok: false,
      status: "failed",
      seeded: false,
      skippedExisting: false,
      failedStep: "rpc_unavailable",
      error: "واجهة قاعدة البيانات الذرية غير متاحة لعملية التهيئة",
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      "seed_rich_showcase_menu_if_empty",
      {
        p_tenant_id: cleanId,
        p_is_platform_demo: Boolean(options?.isPlatformDemo),
      }
    );

    if (error) {
      const code = error.code || "";
      const isMissingRpc = code === "PGRST202" || code === "42883";
      const errMsg = error.message || "تعذر تنفيذ التهيئة الذرية للقائمة";
      console.error(
        `[demo-seed] Atomic RPC error (tenant=${cleanId}, code=${code}):`,
        errMsg
      );
      return {
        ok: false,
        status: "failed",
        seeded: false,
        skippedExisting: false,
        failedStep: isMissingRpc ? "rpc_unavailable" : "rpc",
        error: errMsg,
      };
    }

    if (!data || typeof data !== "object") {
      console.error(
        `[demo-seed] Invalid RPC payload (tenant=${cleanId}):`,
        data
      );
      return {
        ok: false,
        status: "failed",
        seeded: false,
        skippedExisting: false,
        failedStep: "rpc",
        error: "استجابة غير صالحة من دالة التهيئة الذرية",
      };
    }

    const payload = data as Record<string, unknown>;
    if (payload.ok === true && payload.seeded === true) {
      return {
        ok: true,
        status: "seeded",
        seeded: true,
        skippedExisting: false,
      };
    }

    if (payload.ok === true && payload.skippedExisting === true) {
      return {
        ok: true,
        status: "skipped_existing",
        seeded: false,
        skippedExisting: true,
      };
    }

    const failedStep =
      typeof payload.failedStep === "string"
        ? (payload.failedStep as DemoSeedResult["failedStep"])
        : "rpc";
    const errMsg =
      typeof payload.error === "string" && payload.error.trim().length > 0
        ? payload.error
        : "فشلت تهيئة القائمة التجريبية وتم التراجع عن المعاملة";

    console.error(
      `[demo-seed] Atomic seed rolled back (step=${failedStep}, tenant=${cleanId}):`,
      errMsg
    );

    return {
      ok: false,
      status: "failed",
      seeded: false,
      skippedExisting: false,
      failedStep,
      error: errMsg,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : "خطأ غير متوقع أثناء تهيئة القائمة";
    console.error(`[demo-seed] Unexpected RPC exception (tenant=${cleanId}):`, err);
    return {
      ok: false,
      status: "failed",
      seeded: false,
      skippedExisting: false,
      failedStep: "rpc",
      error: errMsg,
    };
  }
}
