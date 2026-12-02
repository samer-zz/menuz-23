import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();
const tenantA = "11111111-1111-4111-8111-111111111111";
const recordedEvents = [];

globalThis.__menuzOrdersMockAdmin = () => ({
  rpc: async (fnName, params) => {
    if (fnName === "check_api_rate_limit") {
      return { data: true, error: null };
    }
    if (fnName === "record_menu_event") {
      recordedEvents.push({ fnName, params });
      return { data: null, error: null };
    }
    return { data: null, error: null };
  },
  from: () => ({
    insert: async () => {
      throw new Error("v5.0 must not insert orders or feedback");
    },
  }),
});

const loaderCode = `
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = ${JSON.stringify(rootDir)};
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/supabase/admin") {
    return { shortCircuit: true, url: "data:text/javascript,export function createAdminSupabase() { return globalThis.__menuzOrdersMockAdmin(); }" };
  }
  if (specifier.startsWith("@/")) {
    const rel = specifier.slice(2);
    const candidates = [
      path.join(root, "src", rel + ".ts"),
      path.join(root, "src", rel + ".tsx"),
      path.join(root, "src", rel, "index.ts"),
    ];
    const fs = await import("node:fs");
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        return nextResolve(pathToFileURL(c).href, context);
      }
    }
  }
  if (specifier === "next/server") {
    return nextResolve(pathToFileURL(path.join(root, "node_modules/next/server.js")).href, context);
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderCode)}`, import.meta.url);

async function makeJsonReq(url, body) {
  const { NextRequest } = await import("next/server");
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "https://menuz-23.vercel.app",
      host: "menuz-23.vercel.app",
      "x-forwarded-for": "203.0.113.25",
    },
    body: JSON.stringify(body),
  });
}

test("v5.0 Analytics: allows menu_scan & blocks forged order_submit events", async () => {
  const { POST } = await import(
    pathToFileURL(path.join(rootDir, "src/app/api/analytics/event/route.ts"))
      .href
  );

  const forgedRes = await POST(
    await makeJsonReq("https://menuz-23.vercel.app/api/analytics/event", {
      tenantId: tenantA,
      eventType: "order_submit",
      metadata: { total: 999999 },
    })
  );
  assert.equal(forgedRes.status, 400);

  const scanRes = await POST(
    await makeJsonReq("https://menuz-23.vercel.app/api/analytics/event", {
      tenantId: tenantA,
      eventType: "menu_scan",
    })
  );
  assert.equal(scanRes.status, 200);
  assert.equal(recordedEvents.length, 1);
});

test("v5.0 Zero Order Persistence: /api/orders and /api/feedback return 410 Gone and never store DB rows", async () => {
  const ordersMod = await import(
    pathToFileURL(path.join(rootDir, "src/app/api/orders/route.ts")).href
  );
  const feedbackMod = await import(
    pathToFileURL(path.join(rootDir, "src/app/api/feedback/route.ts")).href
  );

  const rOrderPost = await ordersMod.POST();
  assert.equal(rOrderPost.status, 410);
  const jOrder = await rOrderPost.json();
  assert.equal(jOrder.ok, false);
  assert.equal(jOrder.disabled, true);

  const rOrderGet = await ordersMod.GET();
  assert.equal(rOrderGet.status, 410);

  const rFbPost = await feedbackMod.POST();
  assert.equal(rFbPost.status, 410);
  const jFb = await rFbPost.json();
  assert.equal(jFb.ok, false);
  assert.equal(jFb.disabled, true);
});

test("v5.0 UI & Data Isolation: /admin and /dashboard never query or render orders, order_feedback, or audit_logs", () => {
  const files = [
    "src/app/dashboard/page.tsx",
    "src/components/dashboard/client-dashboard-client.tsx",
    "src/app/admin/page.tsx",
    "src/components/admin/super-admin-client.tsx",
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.equal(
      content.includes("order_feedback"),
      false,
      `${rel} must not reference order_feedback`
    );
    assert.equal(
      content.includes("audit_logs"),
      false,
      `${rel} must not reference audit_logs`
    );
    assert.equal(
      content.includes("update_tenant_order_status"),
      false,
      `${rel} must not reference update_tenant_order_status`
    );
    assert.equal(
      content.includes('.from("orders")'),
      false,
      `${rel} must not query orders table`
    );
  }
});
