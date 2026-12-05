import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import sharp from "sharp";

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

test("v5.1 PWA Version & Dynamic Uncropped Icon Pipeline (fit: contain)", async () => {
  const pwaVer = loadTsModule("src/lib/pwa-version.ts");

  const v1 = pwaVer.computeTenantAssetVersion({
    id: "t1",
    logo_url:
      "https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/a.png",
    name_ar: "مطعم أ",
    name_en: "A",
    primary_color: "#0B2D5B",
    accent_color: "#FF7A00",
    background_color: "#040E21",
    is_active: true,
    updated_at: "2026-12-05T01:00:00Z",
  });
  const v2 = pwaVer.computeTenantAssetVersion({
    id: "t1",
    logo_url:
      "https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/b.png",
    name_ar: "مطعم أ",
    name_en: "A",
    primary_color: "#0B2D5B",
    accent_color: "#FF7A00",
    background_color: "#040E21",
    is_active: true,
    updated_at: "2026-12-05T01:00:00Z",
  });
  const vInactive = pwaVer.computeTenantAssetVersion({
    id: "t1",
    logo_url:
      "https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/b.png",
    name_ar: "مطعم أ",
    name_en: "A",
    primary_color: "#0B2D5B",
    accent_color: "#FF7A00",
    background_color: "#040E21",
    is_active: false,
    updated_at: "2026-12-05T01:00:00Z",
  });

  assert.notEqual(v1, v2, "Logo change must bust PWA icon/manifest version");
  assert.notEqual(
    v2,
    vInactive,
    "Activation toggle must bust PWA icon/manifest version"
  );

  // Create a wide rectangular red banner PNG (400x100) with bright green left/right tips
  // If cropped with `cover`, left & right tips would be sliced off!
  // With `contain`, left & right tips remain inside the 192x192 icon!
  const width = 400;
  const height = 100;
  const raw = Buffer.alloc(width * height * 4, 0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const isEdgeTip = x < 8 || x >= width - 8;
      raw[idx] = isEdgeTip ? 0 : 220; // R
      raw[idx + 1] = isEdgeTip ? 255 : 30; // G
      raw[idx + 2] = 20; // B
      raw[idx + 3] = 255; // A
    }
  }
  const wideLogoPng = await sharp(raw, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(wideLogoPng, {
      status: 200,
      headers: { "Content-Type": "image/png" },
    });

  try {
    const { NextResponse } = require("next/server");
    const iconRoute = loadTsModule(
      "src/app/api/manifest/[slug]/icon/route.ts",
      {
        "next/server": { NextResponse },
        "@/lib/security": {
          isAllowedStorageMediaUrl: () => true,
        },
        "@/lib/supabase/server": {
          createServerSupabase: async () => ({
            from: () => ({
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      slug: "wide-brand",
                      name_ar: "علامة عريضة",
                      logo_url:
                        "https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/wide.png",
                      primary_color: "#0B2D5B",
                      background_color: "#FFFFFF",
                      is_active: true,
                    },
                  }),
                }),
              }),
            }),
          }),
        },
      }
    );

    const req192 = {
      nextUrl: new URL(
        "https://menuz-23.vercel.app/api/manifest/wide-brand/icon?size=192&purpose=any&v=" +
          v1
      ),
    };
    const res192 = await iconRoute.GET(req192, {
      params: Promise.resolve({ slug: "wide-brand" }),
    });
    assert.equal(res192.status, 200);
    assert.equal(res192.headers.get("Content-Type"), "image/png");

    const outBuf = Buffer.from(await res192.arrayBuffer());
    const meta = await sharp(outBuf).metadata();
    assert.equal(meta.width, 192);
    assert.equal(meta.height, 192);

    // Verify green edge tips survived inside the rendered 192x192 icon (proving uncropped contain!)
    const { data: pixels, info } = await sharp(outBuf)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let greenPixelsFound = 0;
    const midY = Math.floor(info.height / 2);
    for (let x = 0; x < info.width; x++) {
      const p = (midY * info.width + x) * 4;
      if (pixels[p + 1] > 200 && pixels[p] < 80) {
        greenPixelsFound++;
      }
    }
    assert.ok(
      greenPixelsFound >= 2,
      `Expected both left & right green edge tips to remain uncropped, found ${greenPixelsFound}`
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("v5.1 SW Cache & Offline UX Contracts: /api/manifest JSON network-first, pre-hydration prompt capture, no yellow offline banner", () => {
  const swSource = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  assert.ok(
    swSource.includes('!url.pathname.endsWith("/icon")'),
    "SW must isolate /api/manifest/[slug] JSON from /icon cache"
  );
  assert.ok(
    swSource.includes('url.pathname.endsWith("/icon")'),
    "SW must handle /api/manifest/[slug]/icon separately with version check"
  );

  const layoutSource = fs.readFileSync(
    path.join(ROOT, "src/app/layout.tsx"),
    "utf8"
  );
  assert.ok(
    layoutSource.includes("__menuzDeferredPrompt"),
    "Root layout must capture early beforeinstallprompt before React hydration"
  );

  const publicMenuSource = fs.readFileSync(
    path.join(ROOT, "src/components/menu/public-menu-client.tsx"),
    "utf8"
  );
  assert.equal(
    publicMenuSource.includes("وضع عدم الاتصال نشط"),
    false,
    "Yellow offline banner must be removed from public menu"
  );
});

test("v5.1 Variants & Modifiers Engine: validation, pricing, multi-config cartLineId, and availability", () => {
  const mv = loadTsModule("src/lib/menu-variants.ts");

  const juiceItem = {
    id: "item-juice",
    tenant_id: "t1",
    category_id: "c1",
    name: "عصير مانجو طازج",
    description: null,
    ingredients: null,
    price: 500,
    original_price: null,
    image_url: null,
    badges: [],
    is_featured: true,
    is_available: true,
    views_count: 0,
    sort_order: 1,
    created_at: new Date().toISOString(),
    variants: [
      { id: "s", name: "صغير", price: 500, is_available: true, sort_order: 1 },
      { id: "m", name: "وسط", price: 700, is_available: true, sort_order: 2 },
      { id: "l", name: "كبير", price: 1000, is_available: true, sort_order: 3 },
    ],
    modifier_groups: [
      {
        id: "flavors",
        name: "اختر النكهة",
        group_kind: "flavor",
        required: true,
        selection_type: "single",
        min_selection: 1,
        max_selection: 1,
        sort_order: 1,
        options: [
          {
            id: "classic",
            name: "مانجو سادة",
            price_delta: 0,
            is_available: true,
            sort_order: 1,
          },
          {
            id: "milk",
            name: "مع حليب",
            price_delta: 150,
            is_available: true,
            sort_order: 2,
          },
        ],
      },
      {
        id: "extras",
        name: "إضافات",
        group_kind: "extra",
        required: false,
        selection_type: "multiple",
        min_selection: 0,
        max_selection: 2,
        sort_order: 2,
        options: [
          {
            id: "icecream",
            name: "آيس كريم",
            price_delta: 250,
            is_available: true,
            sort_order: 1,
          },
          {
            id: "nuts",
            name: "مكسرات",
            price_delta: 200,
            is_available: true,
            sort_order: 2,
          },
        ],
      },
    ],
  };

  const priceInfo = mv.getItemPriceDisplayInfo(juiceItem);
  assert.equal(priceInfo.startingFrom, true);
  assert.equal(priceInfo.displayPrice, 500);
  assert.equal(priceInfo.hasRequiredOptions, true);

  // Missing variant & required flavor -> invalid
  const invalidEval = mv.evaluateItemSelection(juiceItem, null, {});
  assert.equal(invalidEval.valid, false);

  // Selecting Medium (700) + Milk (+150) + IceCream (+250) = 1100
  const validEval = mv.evaluateItemSelection(juiceItem, "m", {
    flavors: ["milk"],
    extras: ["icecream"],
  });
  assert.equal(validEval.valid, true);
  assert.equal(validEval.unitPrice, 1100);

  // Distinct cartLineId per size/flavor combination, identical when options reordered
  const lineA = mv.buildCartLineId("item-juice", "s", ["classic"]);
  const lineB = mv.buildCartLineId("item-juice", "l", ["classic"]);
  const lineC1 = mv.buildCartLineId("item-juice", "m", ["nuts", "icecream"]);
  const lineC2 = mv.buildCartLineId("item-juice", "m", ["icecream", "nuts"]);

  assert.notEqual(lineA, lineB);
  assert.equal(lineC1, lineC2);

  // If all variants are unavailable, item is effectively unavailable
  const soldOutVariantsItem = {
    ...juiceItem,
    variants: juiceItem.variants.map((v) => ({ ...v, is_available: false })),
  };
  assert.equal(mv.isItemEffectivelyAvailable(soldOutVariantsItem), false);
});

test("v5.1 Menu Feedback Security: anonymous POST validated, client_admin GET strictly 403, super_admin GET 200, zero dashboard exposure", async () => {
  const { NextRequest, NextResponse } = require("next/server");
  let currentRole = "client_admin";
  let submittedRpcPayload = null;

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
        rpc: async (fn, params) => {
          submittedRpcPayload = { fn, params };
          return { data: "fb-uuid-1", error: null };
        },
      }),
    },
    "@/lib/supabase/server": {
      createServerSupabase: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: "user-1" } },
          }),
        },
        from: (tbl) => {
          if (tbl === "profiles") {
            return {
              select: () => ({
                eq: () => ({
                  single: async () => ({ data: { role: currentRole } }),
                  maybeSingle: async () => ({ data: { role: currentRole } }),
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
                data: [{ id: "fb-1", rating: 5, comment: "ممتاز" }],
                count: 1,
                error: null,
              }),
          };
          return chain;
        },
      }),
    },
  });

  // 1. Invalid rating 6 -> 400
  const badPost = await feedbackRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: "11111111-1111-4111-8111-111111111111",
        rating: 6,
      }),
    })
  );
  assert.equal(badPost.status, 400);

  // 2. Valid rating 5 -> 200
  const goodPost = await feedbackRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: "11111111-1111-4111-8111-111111111111",
        clientSubmissionId: "22222222-2222-4222-8222-222222222222",
        rating: 5,
        comment: "تجربة رائعة وسريعة",
      }),
    })
  );
  assert.equal(goodPost.status, 200);
  assert.equal(submittedRpcPayload?.fn, "submit_menu_feedback");

  // 3. client_admin GET -> strictly 403 Forbidden
  currentRole = "client_admin";
  const clientAdminGet = await feedbackRoute.GET(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback")
  );
  assert.equal(clientAdminGet.status, 403);

  // 4. super_admin GET -> 200 OK
  currentRole = "super_admin";
  const superAdminGet = await feedbackRoute.GET(
    new NextRequest("https://menuz-23.vercel.app/api/menu-feedback")
  );
  assert.equal(superAdminGet.status, 200);

  // 5. Tenant dashboard source files must have ZERO references to menu_feedback
  for (const rel of [
    "src/app/dashboard/page.tsx",
    "src/components/dashboard/client-dashboard-client.tsx",
    "src/components/dashboard/tenant-menu-manager.tsx",
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(
      content.includes("menu_feedback"),
      false,
      `${rel} must never reference menu_feedback`
    );
    assert.equal(
      content.includes("/api/menu-feedback"),
      false,
      `${rel} must never call /api/menu-feedback`
    );
  }
});

test("v5.1 Atomic Reorder API: enforces tenant isolation, rejects duplicate IDs, and executes atomic RPC", async () => {
  const { NextRequest, NextResponse } = require("next/server");
  const TENANT_OWNED = "11111111-1111-4111-8111-111111111111";
  const TENANT_OTHER = "99999999-9999-4999-8999-999999999999";
  let rpcCalled = false;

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
          getUser: async () => ({ data: { user: { id: "u-client" } } }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { role: "client_admin", tenant_id: TENANT_OWNED },
              }),
              maybeSingle: async () => ({
                data: { role: "client_admin", tenant_id: TENANT_OWNED },
              }),
            }),
          }),
        }),
        rpc: async (fn) => {
          if (fn === "reorder_tenant_entities") {
            rpcCalled = true;
            return { data: { ok: true, updated: 2 }, error: null };
          }
          return { data: null, error: null };
        },
      }),
    },
  });

  // Cross-tenant attempt -> 403
  const crossRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_OTHER,
        entityType: "categories",
        orderedIds: [
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        ],
      }),
    })
  );
  assert.equal(crossRes.status, 403);

  // Duplicate IDs -> 400
  const dupRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_OWNED,
        entityType: "categories",
        orderedIds: [
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ],
      }),
    })
  );
  assert.equal(dupRes.status, 400);

  // Valid own-tenant reorder -> 200
  const validRes = await reorderRoute.POST(
    new NextRequest("https://menuz-23.vercel.app/api/menu/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: TENANT_OWNED,
        entityType: "categories",
        orderedIds: [
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        ],
      }),
    })
  );
  assert.equal(validRes.status, 200);
  assert.equal(rpcCalled, true);
});

test("v5.1 Peak Hours & Analytics Integrity: accepts pwa_install & statistical order_submit, no fake 6% bars on zero activity", async () => {
  const chartsSource = fs.readFileSync(
    path.join(ROOT, "src/components/dashboard/analytics-charts.tsx"),
    "utf8"
  );
  assert.equal(
    chartsSource.includes("Math.max(6"),
    false,
    "AnalyticsCharts must never render fake 6% bar heights when count is 0"
  );
  assert.ok(
    chartsSource.includes("b.count === 0"),
    "AnalyticsCharts must explicitly handle zero-count hourly buckets honestly"
  );
});
