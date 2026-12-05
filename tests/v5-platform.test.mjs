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
      const target = `src/${specifier.slice(2)}.ts`;
      if (fs.existsSync(path.join(ROOT, target))) {
        return loadTsModule(target, mocks);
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

test("v5.1 Clean Customer Invoice Formatter: omits technical disclaimers, formats variants/modifiers, and adds warm closing", () => {
  const utils = loadTsModule("src/lib/utils.ts");

  const ref = utils.generateLocalInvoiceRef();
  assert.ok(ref.startsWith("MZ-"));

  const text = utils.formatInvoiceMessage({
    tenantName: "مطعم إندوميتو",
    currency: "ر.ي",
    invoiceRef: ref,
    createdAt: 1795000000000,
    items: [
      {
        name: "عصير مانجو طازج",
        quantity: 2,
        price: 700,
        variantName: "وسط",
        modifiersSummary: ["إضافات: قطع فواكه (+200 ر.ي)"],
      },
      { name: "مشروب كركديه", quantity: 1, price: 500 },
    ],
    total: 1900,
    orderType: "pickup",
    paymentMethod: "wallet",
    walletName: "جيب",
    walletAccount: "776951100",
    hasAttachedProof: true,
    isOffline: true,
  });

  assert.ok(text.includes("مطعم إندوميتو"));
  assert.ok(text.includes("عصير مانجو طازج × 2"));
  assert.ok(text.includes("الحجم: وسط"));
  assert.ok(text.includes("إضافات: قطع فواكه"));
  assert.ok(text.includes("1,900 ر.ي"));
  assert.ok(text.includes("مرفق صورة الإشعار"));
  assert.ok(
    text.includes(
      "عليك بالعافية، ونأمل أن نكون دائمًا عند حسن ظنك، ونسعد بخدمتك مجددًا."
    )
  );
  // Technical v5.0 disclaimers must NOT appear in v5.1 customer invoices
  assert.equal(text.includes(ref), false);
  assert.equal(text.includes("رقم مرجعي محلي"), false);
  assert.equal(text.includes("غير مؤكدة من المطعم"), false);
  assert.equal(text.includes("أُنشئت أثناء عدم الاتصال"), false);
  // Optional fields omitted cleanly when not supplied
  assert.equal(text.includes("👤 *العميل:*"), false);
  assert.equal(text.includes("📱 *الجوال:*"), false);
  assert.equal(text.includes("🔢 *رقم العملية:*"), false);

  const waUrl = utils.buildWhatsAppUrl("776951100", text);
  assert.ok(waUrl.startsWith("https://wa.me/967776951100?text="));

  const smsUrl = utils.buildSmsUrl("776951100", text);
  assert.ok(smsUrl.startsWith("sms:776951100?body="));

  const iosSmsUrl = utils.buildSmsUrl("776951100", text, true);
  assert.ok(iosSmsUrl.startsWith("sms:776951100&body="));
});

test("v5.0 Multi-Tenant PWA Manifest: immutable tenant.id & tenant-scoped scope/start_url", async () => {
  const { NextResponse } = require("next/server");
  const TENANT_A = {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "demo",
    name_ar: "مطعم التجربة",
    name_en: "Demo Bistro",
    description: "تجربة",
    primary_color: "#0B2D5B",
    background_color: "#040E21",
    logo_url: "/branding/menuz_mark_white.png",
    is_active: true,
  };
  const TENANT_B = {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "indomito",
    name_ar: "اندوميتو",
    name_en: "INDOMITO",
    description: "نودلز",
    primary_color: "#1B4332",
    background_color: "#081C15",
    logo_url: "/branding/indomito_logo.png",
    is_active: true,
  };

  const manifestRoute = loadTsModule("src/app/api/manifest/[slug]/route.ts", {
    "next/server": { NextResponse },
    "@/lib/supabase/server": {
      createServerSupabase: async () => ({
        from: () => ({
          select: () => ({
            eq: (_col, val) => ({
              maybeSingle: async () => ({
                data:
                  val === "demo" ? TENANT_A : val === "indomito" ? TENANT_B : null,
              }),
            }),
          }),
        }),
      }),
    },
  });

  const resA = await manifestRoute.GET(new Request("https://menuz-23.vercel.app"), {
    params: Promise.resolve({ slug: "demo" }),
  });
  const manA = await resA.json();

  const resB = await manifestRoute.GET(new Request("https://menuz-23.vercel.app"), {
    params: Promise.resolve({ slug: "indomito" }),
  });
  const manB = await resB.json();

  assert.equal(manA.id, `/pwa/${TENANT_A.id}`);
  assert.equal(manB.id, `/pwa/${TENANT_B.id}`);
  assert.notEqual(manA.id, manB.id);
  assert.equal(manA.scope, "/m/demo");
  assert.equal(manB.scope, "/m/indomito");
  assert.ok(manA.start_url.startsWith("/m/demo"));
  assert.ok(manB.start_url.startsWith("/m/indomito"));
  assert.equal(manA.theme_color, "#0B2D5B");
  assert.equal(manB.theme_color, "#1B4332");
  assert.ok(manA.icons.some((i) => i.sizes === "192x192"));
  assert.ok(manA.icons.some((i) => i.sizes === "512x512"));
});

test("v5.0 Multi-Tenant Push Isolation: shared browser endpoint binds per tenant_id & unsubscribing one preserves others", async () => {
  const { NextResponse } = require("next/server");
  const realPushSec = loadTsModule("src/lib/push-security.ts");
  const realSecurity = loadTsModule("src/lib/security.ts", {
    "@/lib/supabase/admin": { createAdminSupabase: () => ({}) },
  });

  const TENANT_A = "11111111-1111-4111-8111-111111111111";
  const TENANT_B = "22222222-2222-4222-8222-222222222222";
  const SHARED_ENDPOINT = "https://fcm.googleapis.com/fcm/send/shared-browser-device";

  const rows = [];

  const subRoute = loadTsModule("src/app/api/push/subscribe/route.ts", {
    "next/server": { NextResponse },
    "@/lib/push-security": {
      ...realPushSec,
      resolveAndVerifyPublicPushEndpoint: async () => true,
    },
    "@/lib/security": {
      ...realSecurity,
      verifySameOrigin: () => true,
      enforceRateLimit: async () => ({ status: "allowed", allowed: true }),
    },
    "@/lib/supabase/admin": {
      createAdminSupabase: () => ({
        from: (table) => {
          if (table === "tenants") {
            return {
              select: () => ({
                eq: (_col, id) => ({
                  maybeSingle: async () => ({
                    data: { id, is_active: true },
                  }),
                }),
              }),
            };
          }
          if (table === "push_subscriptions") {
            return {
              select: (_cols, opts) => {
                const filters = {};
                const chain = {
                  eq: (col, val) => {
                    filters[col] = val;
                    return chain;
                  },
                  maybeSingle: async () => {
                    const found = rows.find(
                      (r) =>
                        r.tenant_id === filters.tenant_id &&
                        r.endpoint === filters.endpoint &&
                        r.is_active === true
                    );
                    return { data: found ?? null, error: null };
                  },
                  then: (resolve) => {
                    if (opts?.head) {
                      const cnt = rows.filter(
                        (r) =>
                          r.endpoint === filters.endpoint &&
                          r.is_active === true
                      ).length;
                      return Promise.resolve({ count: cnt, error: null }).then(
                        resolve
                      );
                    }
                    return Promise.resolve({ data: [], error: null }).then(resolve);
                  },
                };
                return chain;
              },
              upsert: async (row) => {
                const idx = rows.findIndex(
                  (r) =>
                    r.tenant_id === row.tenant_id && r.endpoint === row.endpoint
                );
                if (idx >= 0) rows[idx] = { id: rows[idx].id, ...row };
                else rows.push({ id: `sub-${rows.length + 1}`, ...row });
                return { error: null };
              },
              delete: () => {
                const filters = {};
                const chain = {
                  eq: (col, val) => {
                    filters[col] = val;
                    return chain;
                  },
                  then: (resolve) => {
                    for (let i = rows.length - 1; i >= 0; i--) {
                      if (
                        rows[i].tenant_id === filters.tenant_id &&
                        rows[i].endpoint === filters.endpoint
                      ) {
                        rows.splice(i, 1);
                      }
                    }
                    return Promise.resolve({ error: null }).then(resolve);
                  },
                };
                return chain;
              },
            };
          }
          return {};
        },
      }),
    },
  });

  const makePost = (tenantId) =>
    new Request("https://menuz-23.vercel.app/api/push/subscribe", {
      method: "POST",
      headers: {
        host: "menuz-23.vercel.app",
        origin: "https://menuz-23.vercel.app",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        tenantId,
        subscription: {
          endpoint: SHARED_ENDPOINT,
          keys: {
            p256dh: "BOr7testP256dhKeyValue1234567890",
            auth: "authSecretValue12345",
          },
        },
      }),
    });

  // 1. Subscribe same endpoint to Tenant A
  assert.equal((await subRoute.POST(makePost(TENANT_A))).status, 200);
  assert.equal(rows.length, 1);

  // 2. Check status on Tenant B -> MUST be false!
  const checkB = await subRoute.GET({
    nextUrl: new URL(
      `https://menuz-23.vercel.app/api/push/subscribe?tenantId=${TENANT_B}&endpoint=${encodeURIComponent(
        SHARED_ENDPOINT
      )}`
    ),
    headers: new Headers(),
  });
  assert.equal((await checkB.json()).subscribed, false);

  // 3. Subscribe same endpoint to Tenant B -> both exist independently
  assert.equal((await subRoute.POST(makePost(TENANT_B))).status, 200);
  assert.equal(rows.length, 2);

  // 4. Unsubscribe Tenant A -> remainingTenantsCount MUST be 1 (Tenant B untouched!)
  const delA = await subRoute.DELETE(
    new Request("https://menuz-23.vercel.app/api/push/subscribe", {
      method: "DELETE",
      headers: {
        host: "menuz-23.vercel.app",
        origin: "https://menuz-23.vercel.app",
        "content-type": "application/json",
      },
      body: JSON.stringify({ tenantId: TENANT_A, endpoint: SHARED_ENDPOINT }),
    })
  );
  const delAJson = await delA.json();
  assert.equal(delA.status, 200);
  assert.equal(delAJson.remainingTenantsCount, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tenant_id, TENANT_B);
});

test("v5.0 Security & UX Contracts: writeAuditLog is no-op, demo promo banner removed, pre-paint splash gate & local proof rules", () => {
  let insertedToAudit = false;
  const security = loadTsModule("src/lib/security.ts", {
    "@/lib/supabase/admin": {
      createAdminSupabase: () => ({
        from: () => ({
          insert: async () => {
            insertedToAudit = true;
            return { error: null };
          },
        }),
      }),
    },
  });

  // writeAuditLog must never insert rows in v5.0
  security.writeAuditLog({
    actorId: "u1",
    actorEmail: "a@b.c",
    action: "test",
    targetType: "tenant",
  });
  assert.equal(insertedToAudit, false);

  const menuClient = fs.readFileSync(
    path.join(ROOT, "src/components/menu/public-menu-client.tsx"),
    "utf8"
  );
  assert.equal(menuClient.includes("منيو تجريبي تفاعلي"), false);
  assert.equal(
    menuClient.includes("احصل على منيو مطعمك مجاناً لمدة شهر"),
    false
  );
  assert.equal(menuClient.includes("/api/orders"), false);
  assert.equal(menuClient.includes("/api/feedback"), false);
  assert.equal(menuClient.includes("menuz-splash-gate"), true);
  assert.equal(menuClient.includes("data-menuz-splash-skip") || menuClient.includes("menuzSplashSkip"), true);
});
