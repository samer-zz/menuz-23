import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier.startsWith("@/")) {
      const targetRel = path.join("src", specifier.slice(2) + ".ts");
      if (fs.existsSync(path.join(ROOT, targetRel))) {
        return loadTsModule(targetRel, mocks);
      }
    }
    return require(specifier);
  };

  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    outputText
  );
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

test("v5.1.1 Utils: null-safe phone helpers & walletAccount in clean invoice", () => {
  const utils = loadTsModule("src/lib/utils.ts");

  // Null/undefined safety
  assert.equal(utils.normalizePhoneForWhatsApp(null), "");
  assert.equal(utils.normalizePhoneForWhatsApp(undefined), "");
  assert.equal(utils.normalizePhoneForSms(null), "");
  assert.equal(utils.normalizePhoneForSms(undefined), "");
  assert.match(utils.buildWhatsAppUrl(null, "مرحبا"), /^https:\/\/wa\.me\/\?text=/);
  assert.match(utils.buildSmsUrl(undefined, "مرحبا", true), /^sms:&body=/);

  // Wallet account included when paymentMethod === 'wallet', while technical ref & connection status stay omitted
  const walletMsg = utils.formatInvoiceMessage({
    tenantName: "مطعم سامرز",
    currency: "ر.ي",
    invoiceRef: "MZ-9999-HIDE",
    isOffline: true,
    items: [{ name: "برجر دبل", quantity: 1, price: 1800 }],
    total: 1800,
    orderType: "delivery",
    deliveryAddress: "حدة - جولة المصباحي",
    paymentMethod: "wallet",
    walletName: "محفظة جيب",
    walletAccount: "776951100",
    transactionRef: "TX-5501",
    channel: "whatsapp",
  });

  assert.match(walletMsg, /محفظة جيب/);
  assert.match(walletMsg, /حساب التحويل:\* 776951100/);
  assert.match(walletMsg, /TX-5501/);
  assert.doesNotMatch(walletMsg, /MZ-9999-HIDE/);
  assert.doesNotMatch(walletMsg, /حالة الاتصال/);
});

test("v5.1.1 Menu Feedback API: shareChannel validation, 6-arg PGRST202 fallback, and full-table GET summary", async () => {
  const { NextRequest, NextResponse } = require("next/server");
  const TENANT_ID = "11111111-1111-4111-8111-111111111111";
  const SUB_ID = "22222222-2222-4222-8222-222222222222";

  const rpcCalls = [];
  let simulatePreMigration009 = false;

  const realSecurity = loadTsModule("src/lib/security.ts", {
    "@/lib/supabase/admin": {
      createAdminSupabase: () => ({
        rpc: async () => ({ data: true, error: null }),
      }),
    },
  });

  const feedbackRoute = loadTsModule("src/app/api/menu-feedback/route.ts", {
    "next/server": { NextRequest, NextResponse },
    "@/lib/security": {
      ...realSecurity,
      verifySameOrigin: () => true,
      enforceRateLimit: async () => ({ status: "allowed", allowed: true }),
    },
    "@/lib/supabase/admin": {
      createAdminSupabase: () => ({
        rpc: async (name, args) => {
          rpcCalls.push({ name, args });
          if (simulatePreMigration009 && "p_share_channel" in args) {
            return {
              data: null,
              error: { code: "PGRST202", message: "function signature not found" },
            };
          }
          return { data: "fb-saved-id", error: null };
        },
      }),
    },
    "@/lib/supabase/server": {
      createServerSupabase: async () => ({
        auth: {
          getUser: async () => ({ data: { user: { id: "super-1" } } }),
        },
        from: (table) => {
          if (table === "profiles") {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({ data: { role: "super_admin" } }),
                }),
              }),
            };
          }
          const chain = {
            select: () => chain,
            order: () => chain,
            range: () => chain,
            limit: () => chain,
            eq: () => chain,
            gte: () => chain,
            ilike: () => chain,
            then: (resolve) =>
              resolve({
                data: [
                  {
                    id: "fb-1",
                    tenant_id: TENANT_ID,
                    rating: 5,
                    comment: "رائع",
                    share_channel: "sms",
                  },
                ],
                count: 540,
                error: null,
              }),
          };
          return chain;
        },
        rpc: async (name, args) => {
          if (name === "get_menu_feedback_stats") {
            return {
              data: {
                total_count: 540,
                avg_rating: 4.82,
                positive_count: 510,
                positive_pct: 94,
                with_notes_count: 215,
                whatsapp_count: 420,
                sms_count: 120,
              },
              error: null,
            };
          }
          return { data: null, error: null, args };
        },
      }),
    },
  });

  // 1. Valid shareChannel ('sms') is forwarded to submit_menu_feedback
  const okRes = await feedbackRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        clientSubmissionId: SUB_ID,
        rating: 5,
        comment: "سريع وممتاز",
        shareChannel: "sms",
      }),
    })
  );
  assert.equal(okRes.status, 200);
  assert.equal(rpcCalls.at(-1).args.p_share_channel, "sms");

  // 2. Invalid shareChannel ('telegram') -> 400
  const badChannelRes = await feedbackRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        clientSubmissionId: SUB_ID,
        rating: 5,
        shareChannel: "telegram",
      }),
    })
  );
  assert.equal(badChannelRes.status, 400);

  // 3. Pre-009 DB fallback on PGRST202 succeeds seamlessly
  simulatePreMigration009 = true;
  const fallbackRes = await feedbackRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        clientSubmissionId: SUB_ID,
        rating: 4,
        shareChannel: "whatsapp",
      }),
    })
  );
  assert.equal(fallbackRes.status, 200);
  assert.equal("p_share_channel" in rpcCalls.at(-1).args, false);

  // 4. Super Admin GET returns full-dataset summary (540 > 200/250 row limit)
  const getRes = await feedbackRoute.GET(
    new NextRequest(
      `https://menuz-23.vercel.app/api/menu-feedback?tenantId=${TENANT_ID}&channel=sms`
    )
  );
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.summary.total_count, 540);
  assert.equal(getJson.summary.with_notes_count, 215);
  assert.equal(getJson.summary.sms_count, 120);
});

test("v5.1.1 Menu Reorder API: enforces single-category & featured integrity", async () => {
  const { NextRequest, NextResponse } = require("next/server");
  const TENANT_ID = "11111111-1111-4111-8111-111111111111";
  const CAT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const ITEM_1 = "10000000-0000-4000-8000-000000000001";
  const ITEM_2 = "10000000-0000-4000-8000-000000000002";
  const ITEM_OTHER_CAT = "10000000-0000-4000-8000-000000000099";

  let lastReorderArgs = null;

  const realSecurity = loadTsModule("src/lib/security.ts", {
    "@/lib/supabase/admin": {
      createAdminSupabase: () => ({
        rpc: async () => ({ data: true, error: null }),
      }),
    },
  });

  const reorderRoute = loadTsModule("src/app/api/menu/reorder/route.ts", {
    "next/server": { NextRequest, NextResponse },
    "@/lib/security": {
      ...realSecurity,
      verifySameOrigin: () => true,
      enforceRateLimit: async () => ({ status: "allowed", allowed: true }),
    },
    "@/lib/supabase/server": {
      createServerSupabase: async () => ({
        auth: {
          getUser: async () => ({ data: { user: { id: "u-owner" } } }),
        },
        from: (table) => {
          if (table === "profiles") {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({
                    data: { role: "client_admin", tenant_id: TENANT_ID },
                  }),
                }),
              }),
            };
          }
          if (table === "categories") {
            return {
              select: () => ({
                eq: (_col1, val1) => ({
                  eq: (_col2, val2) => ({
                    maybeSingle: async () => ({
                      data:
                        val1 === CAT_A && val2 === TENANT_ID
                          ? { id: CAT_A }
                          : null,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "menu_items") {
            const filters = {};
            const chain = {
              select: () => chain,
              eq: (col, val) => {
                filters[col] = val;
                return chain;
              },
              in: async (_col, ids) => {
                if (filters.category_id === CAT_A) {
                  const valid = ids.filter((id) =>
                    [ITEM_1, ITEM_2].includes(id)
                  );
                  return { data: valid.map((id) => ({ id })), error: null };
                }
                if (filters.is_featured === true) {
                  const valid = ids.filter((id) => id === ITEM_1);
                  return { data: valid.map((id) => ({ id })), error: null };
                }
                return { data: [], error: null };
              },
            };
            return chain;
          }
          return {};
        },
        rpc: async (name, args) => {
          lastReorderArgs = { name, args };
          return { data: { ok: true, updated: 2 }, error: null };
        },
      }),
    },
  });

  // 1. category_items without categoryId -> 400
  const missingCatRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        entityType: "category_items",
        orderedIds: [ITEM_1, ITEM_2],
      }),
    })
  );
  assert.equal(missingCatRes.status, 400);

  // 2. category_items mixing item from another category -> 400
  const mixedCatRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        entityType: "category_items",
        categoryId: CAT_A,
        orderedIds: [ITEM_1, ITEM_OTHER_CAT],
      }),
    })
  );
  assert.equal(mixedCatRes.status, 400);

  // 3. featured_items containing non-featured item -> 400
  const nonFeatRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        entityType: "featured_items",
        orderedIds: [ITEM_1, ITEM_2],
      }),
    })
  );
  assert.equal(nonFeatRes.status, 400);

  // 4. Valid single-category reorder -> 200 & passes p_category_id
  const validCatRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_ID,
        entityType: "category_items",
        categoryId: CAT_A,
        orderedIds: [ITEM_2, ITEM_1],
      }),
    })
  );
  assert.equal(validCatRes.status, 200);
  assert.equal(lastReorderArgs.args.p_category_id, CAT_A);
});

test("v5.1.1 Demo Seed Helper: strictly non-destructive when tenant already has data", async () => {
  const demoSeed = loadTsModule("src/lib/demo-seed.ts");
  let rpcArgs = null;

  const mockExistingSupabase = {
    rpc: async (fnName, args) => {
      rpcArgs = { fnName, args };
      return {
        data: {
          ok: true,
          status: "skipped_existing",
          seeded: false,
          skippedExisting: true,
        },
        error: null,
      };
    },
  };

  const res = await demoSeed.seedRichShowcaseMenuIfEmpty(
    mockExistingSupabase,
    "b43c90a0-b837-4470-b536-8c8dc57bd428",
    { isPlatformDemo: true }
  );
  assert.equal(rpcArgs?.fnName, "seed_rich_showcase_menu_if_empty");
  assert.equal(res.ok, true);
  assert.equal(res.status, "skipped_existing");
  assert.equal(res.seeded, false);
  assert.equal(res.skippedExisting, true);
});

test("v5.1.1 Preserved v5.0 + v5.1 UI & PWA Contracts", () => {
  const landingSrc = fs.readFileSync(
    path.join(ROOT, "src/components/marketing/landing-view.tsx"),
    "utf8"
  );
  // Restored v5.0 interactive homepage capabilities + preserved v5.1 capabilities
  assert.match(landingSrc, /previewMode/);
  assert.match(landingSrc, /previewCartCount/);
  assert.match(landingSrc, /أول منيو مجاناً لمدة شهر/);
  assert.match(landingSrc, /WhatsApp أو الرسائل النصية \(SMS\)/);
  assert.match(landingSrc, /tel:776951100/);
  assert.match(landingSrc, /MenuzMonogram/);

  const menuSrc = fs.readFileSync(
    path.join(ROOT, "src/components/menu/public-menu-client.tsx"),
    "utf8"
  );
  // Preserved v5.1 cleanups (no yellow offline banner) + restored v5.0 capabilities
  assert.doesNotMatch(menuSrc, /وضع التصفح بدون اتصال/);
  assert.match(menuSrc, /loadTenantViewMode/);
  assert.match(menuSrc, /saveTenantViewMode/);
  assert.match(menuSrc, /badgeFilter/);
  assert.match(menuSrc, /groupedCategoriesForDisplay/);
  assert.match(menuSrc, /saveRestorableOrderSnapshot/);
  assert.match(menuSrc, /إفراغ السلة/);
  assert.match(menuSrc, /المحافظ الإلكترونية المعتمدة/);
  assert.match(menuSrc, /tenantSlug=\{liveTenant\.slug\}/);

  const installSrc = fs.readFileSync(
    path.join(ROOT, "src/components/pwa/install-button.tsx"),
    "utf8"
  );
  assert.match(installSrc, /isRunningStandaloneForTenant/);
  assert.match(installSrc, /isOtherStandalone/);

  const swSrc = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  assert.match(swSrc, /menuz-flush-queues/);
});
