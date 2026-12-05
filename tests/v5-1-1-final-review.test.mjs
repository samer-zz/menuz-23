import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function loadTsModule(relPath, mocks = {}, cache = new Map()) {
  const fullPath = path.join(ROOT, relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;

  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  cache.set(fullPath, mod);

  const customRequire = (specifier) => {
    if (specifier in mocks) return mocks[specifier];
    if (specifier.startsWith("@/")) {
      const targetRel = path.join("src", specifier.slice(2) + ".ts");
      if (fs.existsSync(path.join(ROOT, targetRel))) {
        return loadTsModule(targetRel, mocks, cache);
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

/**
 * Boots a fresh embedded PostgreSQL 16 instance (PGlite) with Supabase auth/storage
 * compatibility and executes all repository SQL migrations 001..009 in order.
 */
async function createMigratedTestDatabase() {
  const db = new PGlite({ extensions: { pgcrypto } });

  await db.exec(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN BYPASSRLS;
      END IF;
    END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

    CREATE TABLE IF NOT EXISTS auth.users (
      id uuid PRIMARY KEY,
      email text UNIQUE
    );

    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.role', true), '');
    $$;

    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;

    CREATE SCHEMA IF NOT EXISTS storage;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;

    CREATE TABLE IF NOT EXISTS storage.buckets (
      id text PRIMARY KEY,
      name text NOT NULL,
      public boolean DEFAULT false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );

    CREATE TABLE IF NOT EXISTS storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text REFERENCES storage.buckets(id),
      name text NOT NULL
    );

    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;

    CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
      SELECT string_to_array(ltrim(name, '/'), '/');
    $$;
    GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
  `);

  const migrationFiles = fs
    .readdirSync(path.join(ROOT, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(
      path.join(ROOT, "supabase/migrations", file),
      "utf8"
    );
    await db.exec(sql);
  }

  // Grant public schema usage & service_role table privileges as in Supabase
  await db.exec(`
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
  `);

  return { db, migrationFiles };
}

/**
 * Executes a parameterized query inside a transaction under a specific Supabase role + JWT sub.
 */
async function runAsRole(db, { role, uid = null }, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('request.jwt.claim.role', $1, true)", [
      role ?? "",
    ]);
    await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [
      uid ?? "",
    ]);
    if (role === "anon" || role === "authenticated" || role === "service_role") {
      await tx.exec(`SET LOCAL ROLE ${role}`);
    }
    return tx.query(sql, params);
  });
}

// ============================================================================
// 1. REAL POSTGRESQL MIGRATION 009 AUDIT, PERMISSIONS, RLS & REORDER ISOLATION
// ============================================================================
test("Migration 009 Test-DB Audit: clean execution of 001..009, idempotency, signature replacement, RLS & RPC role isolation", async () => {
  const { db, migrationFiles } = await createMigratedTestDatabase();

  try {
    assert.equal(
      migrationFiles.includes("009_menuz_v5_1_1_fixes.sql"),
      true,
      "009_menuz_v5_1_1_fixes.sql must be executed"
    );

    // 1. Verify idempotent re-execution of Migration 009 without errors
    const sql009 = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/009_menuz_v5_1_1_fixes.sql"),
      "utf8"
    );
    await db.exec(sql009);

    // 2. Verify pg_proc signatures: old 6-arg submit_menu_feedback & 3-arg reorder_tenant_entities are gone
    const procRes = await db.query(`
      SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN ('submit_menu_feedback', 'reorder_tenant_entities', 'get_menu_feedback_stats', 'get_platform_analytics_summary')
      ORDER BY p.proname
    `);
    const sigMap = new Map(procRes.rows.map((r) => [r.proname, r.args]));
    assert.equal(procRes.rows.length, 4, "No duplicate ambiguous overloads may remain");
    assert.match(sigMap.get("submit_menu_feedback"), /p_share_channel text/);
    assert.match(sigMap.get("reorder_tenant_entities"), /p_category_id uuid/);

    // 3. Seed Super Admin, Tenant A Admin, Tenant B Admin, and categories/items
    const SUPER_UID = "00000000-0000-4000-8000-000000000001";
    const ADMIN_A_UID = "00000000-0000-4000-8000-000000000002";
    const ADMIN_B_UID = "00000000-0000-4000-8000-000000000003";

    const tARes = await db.query(
      `INSERT INTO public.tenants (slug, name_ar, is_active) VALUES ('tenant-a-test', 'مطعم أ', true) RETURNING id`
    );
    const tBRes = await db.query(
      `INSERT INTO public.tenants (slug, name_ar, is_active) VALUES ('tenant-b-test', 'مطعم ب', true) RETURNING id`
    );
    const TENANT_A = tARes.rows[0].id;
    const TENANT_B = tBRes.rows[0].id;

    await db.query(
      `INSERT INTO auth.users (id, email) VALUES ($1, 'super@test.local'), ($2, 'a@test.local'), ($3, 'b@test.local')`,
      [SUPER_UID, ADMIN_A_UID, ADMIN_B_UID]
    );
    await db.query(
      `INSERT INTO public.profiles (id, email, role, tenant_id, must_change_password)
       VALUES
         ($1, 'super@test.local', 'super_admin', NULL, false),
         ($2, 'a@test.local', 'client_admin', $4, false),
         ($3, 'b@test.local', 'client_admin', $5, false)`,
      [SUPER_UID, ADMIN_A_UID, ADMIN_B_UID, TENANT_A, TENANT_B]
    );

    // 4. Verify submit_menu_feedback permissions: ONLY service_role can insert
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "anon" },
          `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 5, 'test', null, null, 'whatsapp')`,
          [TENANT_A, crypto.randomUUID()]
        ),
      /permission denied|Forbidden/i
    );
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 5, 'test', null, null, 'whatsapp')`,
          [TENANT_A, crypto.randomUUID()]
        ),
      /permission denied|Forbidden/i
    );
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: SUPER_UID },
          `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 5, 'test', null, null, 'whatsapp')`,
          [TENANT_A, crypto.randomUUID()]
        ),
      /permission denied|Forbidden/i
    );

    // service_role succeeds for both 6-arg (legacy) and 7-arg (v5.1.1) invocations + deduplicates
    const subId1 = crypto.randomUUID();
    const ins7 = await runAsRole(
      db,
      { role: "service_role" },
      `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 5, 'ممتاز جداً', '776951100', now(), 'whatsapp') AS res`,
      [TENANT_A, subId1]
    );
    assert.equal(ins7.rows[0].res.inserted, true);

    const dup7 = await runAsRole(
      db,
      { role: "service_role" },
      `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 5, 'ممتاز جداً', '776951100', now(), 'whatsapp') AS res`,
      [TENANT_A, subId1]
    );
    assert.equal(dup7.rows[0].res.inserted, false);
    assert.equal(dup7.rows[0].res.deduplicated, true);

    const subId6 = crypto.randomUUID();
    const ins6 = await runAsRole(
      db,
      { role: "service_role" },
      `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 2, 'يحتاج تحسين', null, now()) AS res`,
      [TENANT_A, subId6]
    );
    assert.equal(ins6.rows[0].res.inserted, true);

    // 5. Verify Tenant Admin CANNOT read or delete menu_feedback or call get_menu_feedback_stats / get_platform_analytics_summary
    const tenantAdminSelect = await runAsRole(
      db,
      { role: "authenticated", uid: ADMIN_A_UID },
      `SELECT * FROM public.menu_feedback WHERE tenant_id = $1`,
      [TENANT_A]
    );
    assert.equal(tenantAdminSelect.rows.length, 0, "RLS must hide all menu_feedback from Tenant Admin");

    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.get_menu_feedback_stats($1::uuid, null, 'all', null, null)`,
          [TENANT_A]
        ),
      /Forbidden/i
    );

    // Even when request.jwt.claim.role is empty/NULL, coalesce(auth.role(), '') blocks non-super-admin!
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "", uid: ADMIN_A_UID },
          `SELECT public.get_menu_feedback_stats($1::uuid, null, 'all', null, null)`,
          [TENANT_A]
        ),
      /Forbidden/i
    );

    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.get_platform_analytics_summary('7d')`
        ),
      /Forbidden/i
    );

    // Super Admin CAN call both RPCs and gets exact stats
    const superStats = await runAsRole(
      db,
      { role: "authenticated", uid: SUPER_UID },
      `SELECT public.get_menu_feedback_stats($1::uuid, null, 'all', null, null) AS stats`,
      [TENANT_A]
    );
    assert.equal(superStats.rows[0].stats.total_count, 2);
    assert.equal(superStats.rows[0].stats.avg_rating, 3.5);
    assert.equal(superStats.rows[0].stats.positive_pct, 50);
    assert.equal(superStats.rows[0].stats.whatsapp_count, 1);

    // 6. Verify reorder_tenant_entities strict cross-tenant & cross-category isolation
    const catA1 = (
      await db.query(
        `INSERT INTO public.categories (tenant_id, name, sort_order) VALUES ($1, 'قسم 1', 1) RETURNING id`,
        [TENANT_A]
      )
    ).rows[0].id;
    const catA2 = (
      await db.query(
        `INSERT INTO public.categories (tenant_id, name, sort_order) VALUES ($1, 'قسم 2', 2) RETURNING id`,
        [TENANT_A]
      )
    ).rows[0].id;
    const catB1 = (
      await db.query(
        `INSERT INTO public.categories (tenant_id, name, sort_order) VALUES ($1, 'قسم ب', 1) RETURNING id`,
        [TENANT_B]
      )
    ).rows[0].id;

    const itemA1_1 = (
      await db.query(
        `INSERT INTO public.menu_items (tenant_id, category_id, name, price, is_featured, sort_order)
         VALUES ($1, $2, 'صنف 1', 1000, true, 1) RETURNING id`,
        [TENANT_A, catA1]
      )
    ).rows[0].id;
    const itemA1_2 = (
      await db.query(
        `INSERT INTO public.menu_items (tenant_id, category_id, name, price, is_featured, sort_order)
         VALUES ($1, $2, 'صنف 2', 1200, false, 2) RETURNING id`,
        [TENANT_A, catA1]
      )
    ).rows[0].id;
    const itemA2_1 = (
      await db.query(
        `INSERT INTO public.menu_items (tenant_id, category_id, name, price, is_featured, sort_order)
         VALUES ($1, $2, 'صنف قسم ثاني', 900, true, 1) RETURNING id`,
        [TENANT_A, catA2]
      )
    ).rows[0].id;

    // Cross-tenant attempt by Admin B on Tenant A -> Forbidden
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_B_UID },
          `SELECT public.reorder_tenant_entities($1::uuid, 'categories', ARRAY[$2::uuid, $3::uuid], NULL)`,
          [TENANT_A, catA2, catA1]
        ),
      /Forbidden/i
    );

    // Admin A attempting to include Tenant B category -> Cross-tenant error
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.reorder_tenant_entities($1::uuid, 'categories', ARRAY[$2::uuid, $3::uuid], NULL)`,
          [TENANT_A, catA1, catB1]
        ),
      /Cross-tenant/i
    );

    // Cross-category item reorder with explicit p_category_id -> rejected!
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.reorder_tenant_entities($1::uuid, 'category_items', ARRAY[$2::uuid, $3::uuid], $4::uuid)`,
          [TENANT_A, itemA1_1, itemA2_1, catA1]
        ),
      /belong to target category/i
    );

    // Cross-category item reorder even with NULL p_category_id (3-arg legacy style) -> rejected!
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.reorder_tenant_entities($1::uuid, 'category_items', ARRAY[$2::uuid, $3::uuid])`,
          [TENANT_A, itemA1_1, itemA2_1]
        ),
      /multiple categories/i
    );

    // Non-featured item in featured_items reorder -> rejected!
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.reorder_tenant_entities($1::uuid, 'featured_items', ARRAY[$2::uuid, $3::uuid], NULL)`,
          [TENANT_A, itemA1_1, itemA1_2]
        ),
      /non-featured/i
    );

    // Valid single-category reorder updates sort_order atomically
    const validReorder = await runAsRole(
      db,
      { role: "authenticated", uid: ADMIN_A_UID },
      `SELECT public.reorder_tenant_entities($1::uuid, 'category_items', ARRAY[$2::uuid, $3::uuid], $4::uuid) AS res`,
      [TENANT_A, itemA1_2, itemA1_1, catA1]
    );
    assert.equal(validReorder.rows[0].res.updated, 2);

    const checkOrder = await db.query(
      `SELECT id, sort_order FROM public.menu_items WHERE category_id = $1 ORDER BY sort_order ASC`,
      [catA1]
    );
    assert.deepEqual(
      checkOrder.rows.map((r) => r.id),
      [itemA1_2, itemA1_1]
    );

    // 7. Confirm v5.0 zero-order-persistence triggers remain intact after Migration 009
    await assert.rejects(
      () =>
        db.query(
          `INSERT INTO public.audit_logs (action, target_type) VALUES ('test', 'tenant')`
        ),
      /disabled in MENUZ v5\.0/i
    );
  } finally {
    await db.close();
  }
});

// ============================================================================
// 2. SERVER-SIDE FEEDBACK PAGINATION (>250, >500, >1000 ROWS), MULTI-FILTERS,
//    UNAVAILABLE-STATS FALLBACK & POST-DELETE STATS REFRESH (PGlite-Backed)
// ============================================================================
test("Feedback Pagination & Full-Dataset Aggregation: >250, >500, and >1,000 rows, multi-filters, RPC failure state, and delete stats refresh", async () => {
  const { NextRequest, NextResponse } = require("next/server");
  const { db } = await createMigratedTestDatabase();

  try {
    const SUPER_UID = "00000000-0000-4000-8000-000000000010";
    const CLIENT_UID = "00000000-0000-4000-8000-000000000011";

    const t1 = (
      await db.query(
        `INSERT INTO public.tenants (slug, name_ar, is_active) VALUES ('alpha-cafe', 'مقهى ألفا', true) RETURNING id`
      )
    ).rows[0].id;
    const t2 = (
      await db.query(
        `INSERT INTO public.tenants (slug, name_ar, is_active) VALUES ('beta-grill', 'مشويات بيتا', true) RETURNING id`
      )
    ).rows[0].id;

    await db.query(
      `INSERT INTO auth.users (id, email) VALUES ($1, 'sa@menuz.local'), ($2, 'ca@menuz.local')`,
      [SUPER_UID, CLIENT_UID]
    );
    await db.query(
      `INSERT INTO public.profiles (id, email, role, tenant_id, must_change_password)
       VALUES ($1, 'sa@menuz.local', 'super_admin', NULL, false),
              ($2, 'ca@menuz.local', 'client_admin', $3, false)`,
      [SUPER_UID, CLIENT_UID, t1]
    );

    // Seed 1,260 feedback rows directly into real PostgreSQL using generate_series
    // Deterministic distribution across tenants, ratings (1..5), channels, timestamps, and comments
    await db.exec(`DELETE FROM public.menu_feedback;`);
    await db.query(
      `
      INSERT INTO public.menu_feedback (
        tenant_id,
        client_submission_id,
        rating,
        comment,
        share_channel,
        created_at
      )
      SELECT
        CASE WHEN gs % 3 = 0 THEN $2::uuid ELSE $1::uuid END,
        gen_random_uuid(),
        ((gs - 1) % 5) + 1,
        CASE
          WHEN gs % 4 = 0 THEN 'خدمة سريعة ومذاق رائع #' || gs
          WHEN gs % 4 = 1 THEN 'مقترح تطوير التغليف #' || gs
          ELSE NULL
        END,
        CASE
          WHEN gs % 3 = 0 THEN 'sms'
          WHEN gs % 3 = 1 THEN 'whatsapp'
          ELSE 'general'
        END,
        CASE
          WHEN gs <= 320 THEN now() - interval '2 hours' - (gs || ' seconds')::interval
          WHEN gs <= 640 THEN now() - interval '3 days' - (gs || ' seconds')::interval
          WHEN gs <= 960 THEN now() - interval '15 days' - (gs || ' seconds')::interval
          ELSE now() - interval '45 days' - (gs || ' seconds')::interval
        END
      FROM generate_series(1, 1260) AS gs
      `,
      [t1, t2]
    );

    // Build a real SQL-backed Supabase client adapter wired to PGlite
    let activeUserRole = "super_admin";
    let simulateStatsRpcFailure = false;

    const pgliteSupabaseAdapter = {
      auth: {
        getUser: async () => ({
          data: {
            user:
              activeUserRole === "none"
                ? null
                : {
                    id:
                      activeUserRole === "super_admin" ? SUPER_UID : CLIENT_UID,
                  },
          },
        }),
      },
      from: (table) => {
        if (table === "profiles") {
          return {
            select: () => ({
              eq: (_col, id) => ({
                single: async () => {
                  const res = await db.query(
                    `SELECT role FROM public.profiles WHERE id = $1`,
                    [id]
                  );
                  return { data: res.rows[0] ?? null, error: null };
                },
              }),
            }),
          };
        }

        if (table === "menu_feedback") {
          const state = {
            mode: "select",
            eqs: [],
            gteCreated: null,
            ilikeComment: null,
            rangeFrom: 0,
            rangeTo: 24,
            deleteId: null,
          };

          const builder = {
            select: () => builder,
            delete: () => {
              state.mode = "delete";
              return builder;
            },
            order: () => builder,
            eq: (col, val) => {
              if (state.mode === "delete" && col === "id") {
                state.deleteId = val;
              } else {
                state.eqs.push([col, val]);
              }
              return builder;
            },
            gte: (_col, iso) => {
              state.gteCreated = iso;
              return builder;
            },
            ilike: (_col, pattern) => {
              state.ilikeComment = pattern;
              return builder;
            },
            range: (from, to) => {
              state.rangeFrom = from;
              state.rangeTo = to;
              return builder;
            },
            then: async (resolve, reject) => {
              try {
                const uid =
                  activeUserRole === "super_admin" ? SUPER_UID : CLIENT_UID;

                if (state.mode === "delete") {
                  await runAsRole(
                    db,
                    { role: "authenticated", uid },
                    `DELETE FROM public.menu_feedback WHERE id = $1::uuid`,
                    [state.deleteId]
                  );
                  return resolve({ data: null, error: null });
                }

                const clauses = [];
                const params = [];
                for (const [col, val] of state.eqs) {
                  params.push(val);
                  clauses.push(`f.${col} = $${params.length}`);
                }
                if (state.gteCreated) {
                  params.push(state.gteCreated);
                  clauses.push(`f.created_at >= $${params.length}::timestamptz`);
                }
                if (state.ilikeComment) {
                  params.push(state.ilikeComment);
                  clauses.push(`f.comment ILIKE $${params.length}`);
                }

                const whereSql =
                  clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
                const limit = state.rangeTo - state.rangeFrom + 1;
                const offset = state.rangeFrom;

                const countRes = await runAsRole(
                  db,
                  { role: "authenticated", uid },
                  `SELECT count(*)::int AS cnt FROM public.menu_feedback f ${whereSql}`,
                  params
                );
                const rowsRes = await runAsRole(
                  db,
                  { role: "authenticated", uid },
                  `SELECT f.*, jsonb_build_object('name_ar', t.name_ar, 'slug', t.slug) AS tenants
                   FROM public.menu_feedback f
                   JOIN public.tenants t ON t.id = f.tenant_id
                   ${whereSql}
                   ORDER BY f.created_at DESC, f.id DESC
                   LIMIT ${limit} OFFSET ${offset}`,
                  params
                );

                return resolve({
                  data: rowsRes.rows,
                  count: countRes.rows[0].cnt,
                  error: null,
                });
              } catch (err) {
                return reject ? reject(err) : resolve({ data: null, error: err });
              }
            },
          };
          return builder;
        }
        throw new Error(`Unexpected table ${table}`);
      },
      rpc: async (fnName, args) => {
        if (fnName === "get_menu_feedback_stats") {
          if (simulateStatsRpcFailure) {
            return {
              data: null,
              error: {
                code: "PGRST202",
                message: "Could not find function public.get_menu_feedback_stats",
              },
            };
          }
          const uid = activeUserRole === "super_admin" ? SUPER_UID : CLIENT_UID;
          const res = await runAsRole(
            db,
            { role: "authenticated", uid },
            `SELECT public.get_menu_feedback_stats($1::uuid, $2::int, $3::text, $4::text, $5::text) AS stats`,
            [
              args.p_tenant_id,
              args.p_rating,
              args.p_period,
              args.p_search,
              args.p_share_channel,
            ]
          );
          return { data: res.rows[0].stats, error: null };
        }
        throw new Error(`Unexpected RPC ${fnName}`);
      },
    };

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
        createAdminSupabase: () => ({ rpc: async () => ({ data: {}, error: null }) }),
      },
      "@/lib/supabase/server": {
        createServerSupabase: async () => pgliteSupabaseAdapter,
      },
    });

    // A. Tenant Admin access is strictly denied (403)
    activeUserRole = "client_admin";
    const deniedRes = await feedbackRoute.GET(
      new NextRequest("https://menuz-23.vercel.app/api/menu-feedback?page=1&pageSize=50")
    );
    assert.equal(deniedRes.status, 403);

    const deniedDel = await feedbackRoute.DELETE(
      new NextRequest(
        `https://menuz-23.vercel.app/api/menu-feedback?id=${crypto.randomUUID()}`,
        { method: "DELETE" }
      )
    );
    assert.equal(deniedDel.status, 403);

    // B. Super Admin paginates across >250 (period=24h -> 320 rows), >500 (period=7d -> 640 rows), and >1000 (all -> 1,260 rows)
    activeUserRole = "super_admin";

    // >250 dataset (period=24h -> 320 rows)
    const p24hRes = await feedbackRoute.GET(
      new NextRequest(
        "https://menuz-23.vercel.app/api/menu-feedback?period=24h&page=1&pageSize=25"
      )
    );
    const p24hJson = await p24hRes.json();
    assert.equal(p24hRes.status, 200);
    assert.equal(p24hJson.statsAvailable, true);
    assert.equal(p24hJson.summary.total_count, 320);
    assert.equal(p24hJson.pagination.totalCount, 320);
    assert.equal(p24hJson.pagination.hasMore, true);
    assert.equal(p24hJson.feedback.length, 25);

    // >500 dataset (period=7d -> 640 rows)
    const p7dRes = await feedbackRoute.GET(
      new NextRequest(
        "https://menuz-23.vercel.app/api/menu-feedback?period=7d&page=6&pageSize=100"
      )
    );
    const p7dJson = await p7dRes.json();
    assert.equal(p7dJson.summary.total_count, 640);
    assert.equal(p7dJson.pagination.totalCount, 640);
    assert.equal(p7dJson.pagination.page, 6);
    assert.equal(p7dJson.pagination.hasMore, true);
    assert.equal(p7dJson.feedback.length, 100);

    // >1,000 dataset (all -> 1,260 rows): walk ALL 13 pages incrementally and verify zero duplicates/omissions
    const collectedIds = new Set();
    let page = 1;
    let hasMore = true;
    while (hasMore) {
      const pageRes = await feedbackRoute.GET(
        new NextRequest(
          `https://menuz-23.vercel.app/api/menu-feedback?page=${page}&pageSize=100`
        )
      );
      const pageJson = await pageRes.json();
      assert.equal(pageJson.summary.total_count, 1260);
      for (const row of pageJson.feedback) {
        assert.equal(
          collectedIds.has(row.id),
          false,
          `Duplicate feedback ID ${row.id} on page ${page}`
        );
        collectedIds.add(row.id);
      }
      hasMore = pageJson.pagination.hasMore;
      page++;
    }
    assert.equal(collectedIds.size, 1260, "Incremental pagination must traverse all 1,260 rows without cap");

    // C. Combined multi-filters (tenantId + rating + channel + period + search) match row count & stats 100%
    const multiRes = await feedbackRoute.GET(
      new NextRequest(
        `https://menuz-23.vercel.app/api/menu-feedback?tenantId=${t1}&rating=4&channel=whatsapp&period=30d&q=${encodeURIComponent("رائع")}&page=1&pageSize=25`
      )
    );
    const multiJson = await multiRes.json();
    assert.equal(multiRes.status, 200);
    assert.equal(multiJson.statsAvailable, true);
    assert.equal(multiJson.summary.total_count > 0, true);
    assert.equal(
      multiJson.pagination.totalCount,
      multiJson.summary.total_count,
      "Filtered row count and get_menu_feedback_stats total_count must match identically"
    );
    assert.equal(multiJson.summary.avg_rating, 4);
    assert.equal(multiJson.summary.positive_pct, 100);
    assert.equal(
      multiJson.summary.with_notes_count,
      multiJson.summary.total_count
    );

    // D. RPC Failure / Migration 009 Missing: NEVER returns partial first-page/250-row numbers as full stats!
    simulateStatsRpcFailure = true;
    const degradedRes = await feedbackRoute.GET(
      new NextRequest(
        "https://menuz-23.vercel.app/api/menu-feedback?page=1&pageSize=25"
      )
    );
    const degradedJson = await degradedRes.json();
    assert.equal(degradedRes.status, 200);
    assert.equal(degradedJson.statsAvailable, false);
    assert.equal(degradedJson.summary, null, "Must never fabricate summary from partial rows when RPC fails");
    assert.equal(degradedJson.statsUnavailableReason, "migration_009_required");
    assert.equal(degradedJson.feedback.length, 25);
    assert.equal(degradedJson.pagination.totalCount, 1260);
    simulateStatsRpcFailure = false;

    // E. Post-Delete Server Stats Refresh: deleting an item immediately recalculates exact server KPIs
    const targetToDelete = multiJson.feedback[0].id;
    const prevMultiCount = multiJson.summary.total_count;

    const delRes = await feedbackRoute.DELETE(
      new NextRequest(
        `https://menuz-23.vercel.app/api/menu-feedback?id=${targetToDelete}&tenantId=${t1}&rating=4&channel=whatsapp&period=30d&q=${encodeURIComponent("رائع")}`,
        { method: "DELETE" }
      )
    );
    const delJson = await delRes.json();
    assert.equal(delRes.status, 200);
    assert.equal(delJson.statsAvailable, true);
    assert.equal(delJson.summary.total_count, prevMultiCount - 1);

    const verifyAfterDel = await feedbackRoute.GET(
      new NextRequest(
        `https://menuz-23.vercel.app/api/menu-feedback?tenantId=${t1}&rating=4&channel=whatsapp&period=30d&q=${encodeURIComponent("رائع")}&page=1&pageSize=25`
      )
    );
    const verifyAfterDelJson = await verifyAfterDel.json();
    assert.equal(verifyAfterDelJson.summary.total_count, prevMultiCount - 1);
  } finally {
    await db.close();
  }
});

// ============================================================================
// 3. RELIABLE, ROLLBACK-SAFE, CONCURRENCY-SAFE DEMO SEEDING
// ============================================================================
function createStatefulSeedSupabaseMock(initialData = {}, faultConfig = {}) {
  const store = {
    categories: (initialData.categories ?? []).map((r) => ({ ...r })),
    menu_items: (initialData.menu_items ?? []).map((r) => ({ ...r })),
    offers: (initialData.offers ?? []).map((r) => ({ ...r })),
    wallets: (initialData.wallets ?? []).map((r) => ({ ...r })),
    notifications: (initialData.notifications ?? []).map((r) => ({ ...r })),
  };
  let catInsertAttempt = 0;
  let clockSeq = 1;

  const client = {
    store,
    from: (table) => {
      if (!(table in store)) throw new Error(`Unknown table ${table}`);

      return {
        select: (_cols, opts) => {
          const filters = {};
          const orders = [];
          const chain = {
            eq: (col, val) => {
              filters[col] = val;
              return chain;
            },
            order: (col, ordOpts) => {
              orders.push({ col, asc: ordOpts?.ascending !== false });
              return chain;
            },
            then: async (resolve) => {
              if (faultConfig.failPrecheckTable === table) {
                return resolve({
                  data: null,
                  count: null,
                  error: { message: `Simulated ${table} count error` },
                });
              }
              if (faultConfig.raceDelayMs && opts?.head) {
                await new Promise((r) => setTimeout(r, faultConfig.raceDelayMs));
              }
              let rows = store[table].filter((row) =>
                Object.entries(filters).every(([k, v]) => row[k] === v)
              );
              for (const ord of orders.slice().reverse()) {
                rows = rows.slice().sort((a, b) => {
                  if (a[ord.col] === b[ord.col]) return 0;
                  return (a[ord.col] < b[ord.col] ? -1 : 1) * (ord.asc ? 1 : -1);
                });
              }
              if (opts?.head) {
                return resolve({ data: null, count: rows.length, error: null });
              }
              return resolve({
                data: rows.map((r) => ({ ...r })),
                count: rows.length,
                error: null,
              });
            },
          };
          return chain;
        },

        insert: (payload) => {
          const rowsToInsert = Array.isArray(payload) ? payload : [payload];
          const executeInsert = async () => {
            if (table === "categories") {
              catInsertAttempt++;
              if (faultConfig.failOnCategoryAttempt === catInsertAttempt) {
                return {
                  data: null,
                  error: { message: "Simulated single-category failure" },
                };
              }
            }
            if (table === "menu_items" && faultConfig.failMenuItems) {
              // Simulate partial insert before failure if configured, or hard failure
              if (faultConfig.partialItemsBeforeError) {
                const partial = {
                  ...rowsToInsert[0],
                  id: crypto.randomUUID(),
                  created_at: new Date(1700000000000 + clockSeq++).toISOString(),
                };
                store.menu_items.push(partial);
                return {
                  data: [{ id: partial.id }],
                  error: { message: "Simulated partial menu_items insert failure" },
                };
              }
              return {
                data: null,
                error: { message: "Simulated menu_items insert failure" },
              };
            }
            if (table === "offers" && faultConfig.failOffers) {
              return {
                data: null,
                error: { message: "Simulated offers insert failure" },
              };
            }
            if (table === "wallets" && faultConfig.failWallets) {
              return {
                data: null,
                error: { message: "Simulated wallets insert failure" },
              };
            }

            const inserted = rowsToInsert.map((item) => {
              const row = {
                ...item,
                id: item.id || crypto.randomUUID(),
                created_at: new Date(1700000000000 + clockSeq++).toISOString(),
              };
              store[table].push(row);
              return row;
            });
            return { data: inserted, error: null };
          };

          return {
            select: () => ({
              single: async () => {
                const res = await executeInsert();
                if (res.error) return res;
                return { data: res.data[0] ?? null, error: null };
              },
              then: async (resolve) => resolve(await executeInsert()),
            }),
          };
        },

        delete: () => {
          const eqFilters = {};
          let inFilter = null;
          const delChain = {
            eq: (col, val) => {
              eqFilters[col] = val;
              return delChain;
            },
            in: (col, vals) => {
              inFilter = { col, vals: new Set(vals) };
              return delChain;
            },
            then: async (resolve) => {
              store[table] = store[table].filter((row) => {
                const matchesEq = Object.entries(eqFilters).every(
                  ([k, v]) => row[k] === v
                );
                const matchesIn = inFilter
                  ? inFilter.vals.has(row[inFilter.col])
                  : true;
                return !(matchesEq && matchesIn);
              });
              return resolve({ data: null, error: null });
            },
          };
          return delChain;
        },
      };
    },
  };

  return client;
}

test("Demo Seed Atomicity & Safety: full success, single-cat failure, items failure, offers/wallets failure, retry, concurrent calls, and pre-existing data preservation", async () => {
  const { seedRichShowcaseMenuIfEmpty } = loadTsModule("src/lib/demo-seed.ts");
  const TENANT_ID = "b43c90a0-b837-4470-b536-8c8dc57bd428";

  // 1. Single category failure (Category #2 fails after Category #1 succeeded) -> rolls back Category #1 cleanly
  {
    const mock = createStatefulSeedSupabaseMock({}, { failOnCategoryAttempt: 2 });
    const res = await seedRichShowcaseMenuIfEmpty(mock, TENANT_ID, {
      isPlatformDemo: true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.seeded, false);
    assert.equal(res.failedStep, "categories");
    assert.equal(mock.store.categories.length, 0, "Partial category #1 must be rolled back");
    assert.equal(mock.store.menu_items.length, 0);
  }

  // 2. Menu items insert failure (including partial item creation) -> rolls back items AND all 3 categories
  {
    const mock = createStatefulSeedSupabaseMock(
      {},
      { failMenuItems: true, partialItemsBeforeError: true }
    );
    const res = await seedRichShowcaseMenuIfEmpty(mock, TENANT_ID, {
      isPlatformDemo: true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.seeded, false);
    assert.equal(res.failedStep, "menu_items");
    assert.equal(mock.store.menu_items.length, 0, "Partial items must be rolled back");
    assert.equal(mock.store.categories.length, 0, "Newly created categories must be rolled back");
  }

  // 3. Offers failure AND Wallets failure -> rolls back all newly created categories/items/offers, then succeeds cleanly on retry!
  {
    const faults = { failWallets: true };
    const mock = createStatefulSeedSupabaseMock({}, faults);
    const failedWalletRes = await seedRichShowcaseMenuIfEmpty(mock, TENANT_ID, {
      isPlatformDemo: true,
    });
    assert.equal(failedWalletRes.ok, false);
    assert.equal(failedWalletRes.seeded, false);
    assert.equal(failedWalletRes.failedStep, "wallets");
    assert.equal(mock.store.categories.length, 0);
    assert.equal(mock.store.menu_items.length, 0);
    assert.equal(mock.store.offers.length, 0);
    assert.equal(mock.store.wallets.length, 0);

    // Retry after partial failure when fault clears -> full success without duplicates or broken sort_order!
    faults.failWallets = false;
    const retryRes = await seedRichShowcaseMenuIfEmpty(mock, TENANT_ID, {
      isPlatformDemo: true,
    });
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.seeded, true);
    assert.equal(retryRes.skippedExisting, false);
    assert.deepEqual(
      mock.store.categories.map((c) => c.sort_order),
      [1, 2, 3]
    );
    assert.equal(mock.store.menu_items.length, 6);
    assert.equal(mock.store.offers.length, 2);
    assert.equal(mock.store.wallets.length, 2);
    assert.equal(mock.store.notifications.length, 1);
  }

  // 4. Offers failure specifically
  {
    const mock = createStatefulSeedSupabaseMock({}, { failOffers: true });
    const res = await seedRichShowcaseMenuIfEmpty(mock, TENANT_ID, {
      isPlatformDemo: true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.seeded, false);
    assert.equal(res.failedStep, "offers");
    assert.equal(mock.store.categories.length, 0);
    assert.equal(mock.store.menu_items.length, 0);
    assert.equal(mock.store.offers.length, 0);
  }

  // 5. Two concurrent requests (in-process mutex AND cross-instance distributed race) -> never duplicates!
  {
    const sameProcessMock = createStatefulSeedSupabaseMock({}, { raceDelayMs: 15 });
    const [r1, r2] = await Promise.all([
      seedRichShowcaseMenuIfEmpty(sameProcessMock, TENANT_ID, {
        isPlatformDemo: true,
      }),
      seedRichShowcaseMenuIfEmpty(sameProcessMock, TENANT_ID, {
        isPlatformDemo: true,
      }),
    ]);
    assert.equal(
      [r1.seeded, r2.seeded].filter(Boolean).length,
      1,
      "Exactly one concurrent request may seed"
    );
    assert.equal(
      [r1.skippedExisting, r2.skippedExisting].filter(Boolean).length,
      1
    );
    assert.equal(sameProcessMock.store.categories.length, 3);
    assert.equal(sameProcessMock.store.menu_items.length, 6);

    // Cross-instance simulation (bypassLocalLock: true)
    const crossInstanceMock = createStatefulSeedSupabaseMock({}, { raceDelayMs: 10 });
    const [d1, d2] = await Promise.all([
      seedRichShowcaseMenuIfEmpty(crossInstanceMock, TENANT_ID, {
        isPlatformDemo: true,
        bypassLocalLock: true,
      }),
      seedRichShowcaseMenuIfEmpty(crossInstanceMock, TENANT_ID, {
        isPlatformDemo: true,
        bypassLocalLock: true,
      }),
    ]);
    assert.equal([d1.seeded, d2.seeded].filter(Boolean).length, 1);
    assert.equal(crossInstanceMock.store.categories.length, 3);
    assert.equal(crossInstanceMock.store.menu_items.length, 6);
  }

  // 6. Pre-existing partial data (e.g. 1 custom category & 0 items, or 0 categories & 1 wallet) is NEVER treated as empty or touched!
  {
    const existingCategoryOnly = createStatefulSeedSupabaseMock({
      categories: [
        {
          id: "cat-custom-live",
          tenant_id: TENANT_ID,
          name: "قسم خاص معدل من المدير",
          sort_order: 1,
        },
      ],
    });
    const resCat = await seedRichShowcaseMenuIfEmpty(
      existingCategoryOnly,
      TENANT_ID,
      { isPlatformDemo: true }
    );
    assert.equal(resCat.ok, true);
    assert.equal(resCat.seeded, false);
    assert.equal(resCat.skippedExisting, true);
    assert.equal(existingCategoryOnly.store.categories.length, 1);
    assert.equal(
      existingCategoryOnly.store.categories[0].id,
      "cat-custom-live"
    );
    assert.equal(existingCategoryOnly.store.menu_items.length, 0);

    const existingWalletOnly = createStatefulSeedSupabaseMock({
      wallets: [
        {
          id: "wal-live-1",
          tenant_id: TENANT_ID,
          name: "محفظة حقيقية",
          account_number: "777000111",
        },
      ],
    });
    const resWal = await seedRichShowcaseMenuIfEmpty(
      existingWalletOnly,
      TENANT_ID,
      { isPlatformDemo: true }
    );
    assert.equal(resWal.ok, true);
    assert.equal(resWal.seeded, false);
    assert.equal(resWal.skippedExisting, true);
    assert.equal(existingWalletOnly.store.wallets.length, 1);
    assert.equal(existingWalletOnly.store.categories.length, 0);
  }
});

// ============================================================================
// 4 & 5. SERVICE WORKER RUNTIME + OFFLINE STORE:
//        BACKGROUND SYNC RETRY / ERROR CLASSIFICATION & OPAQUE IMAGE CACHING
// ============================================================================
function createInMemoryIndexedDb() {
  const databases = new Map();

  function getOrCreateDb(name, version, triggerUpgrade) {
    let entry = databases.get(name);
    const isNew = !entry;
    const oldVersion = entry ? entry.version : 0;
    if (!entry) {
      entry = {
        name,
        version: version || 1,
        stores: new Map(),
      };
      databases.set(name, entry);
    } else if (version && version > entry.version) {
      entry.version = version;
    }

    const dbHandle = {
      name: entry.name,
      version: entry.version,
      objectStoreNames: {
        contains: (s) => entry.stores.has(s),
      },
      createObjectStore: (storeName, opts = {}) => {
        const storeMeta = {
          keyPath: opts.keyPath || null,
          records: new Map(),
        };
        entry.stores.set(storeName, storeMeta);
        return {
          createIndex: () => ({}),
        };
      },
      transaction: (storeNames, _mode = "readonly") => {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        const tx = {
          oncomplete: null,
          onerror: null,
          error: null,
          _pendingOps: 0,
          _doneScheduled: false,
          _finishIfIdle() {
            if (tx._pendingOps === 0 && !tx._doneScheduled) {
              tx._doneScheduled = true;
              queueMicrotask(() => {
                if (typeof tx.oncomplete === "function") tx.oncomplete();
              });
            }
          },
          objectStore: (sName) => {
            if (!names.includes(sName) || !entry.stores.has(sName)) {
              throw new Error(`Store ${sName} not in transaction`);
            }
            const storeMeta = entry.stores.get(sName);
            const runOp = (fn) => {
              tx._pendingOps++;
              const req = { onsuccess: null, onerror: null, result: undefined, error: null };
              queueMicrotask(() => {
                try {
                  req.result = fn();
                  if (typeof req.onsuccess === "function") req.onsuccess();
                } catch (err) {
                  req.error = err;
                  tx.error = err;
                  if (typeof req.onerror === "function") req.onerror();
                  if (typeof tx.onerror === "function") tx.onerror();
                } finally {
                  tx._pendingOps--;
                  tx._finishIfIdle();
                }
              });
              return req;
            };

            return {
              put: (val) =>
                runOp(() => {
                  const key = val[storeMeta.keyPath];
                  storeMeta.records.set(key, structuredClone(val));
                  return key;
                }),
              get: (key) =>
                runOp(() => {
                  const v = storeMeta.records.get(key);
                  return v !== undefined ? structuredClone(v) : undefined;
                }),
              getAll: () =>
                runOp(() =>
                  Array.from(storeMeta.records.values()).map((v) =>
                    structuredClone(v)
                  )
                ),
              count: () => runOp(() => storeMeta.records.size),
              delete: (key) =>
                runOp(() => {
                  storeMeta.records.delete(key);
                  return undefined;
                }),
            };
          },
        };
        queueMicrotask(() => tx._finishIfIdle());
        return tx;
      },
      close: () => {},
    };

    if (isNew || (version && version > oldVersion)) {
      triggerUpgrade(dbHandle);
    }
    return dbHandle;
  }

  return {
    databases,
    indexedDB: {
      open: (name, version) => {
        const req = {
          result: null,
          error: null,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
        };
        queueMicrotask(() => {
          try {
            req.result = getOrCreateDb(name, version, (dbHandle) => {
              req.result = dbHandle;
              if (typeof req.onupgradeneeded === "function") {
                req.onupgradeneeded();
              }
            });
            if (typeof req.onsuccess === "function") req.onsuccess();
          } catch (err) {
            req.error = err;
            if (typeof req.onerror === "function") req.onerror();
          }
        });
        return req;
      },
    },
  };
}

function createInMemoryCacheStorage() {
  const buckets = new Map();

  function keyOf(reqOrUrl) {
    return typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
  }

  function openBucket(name) {
    if (!buckets.has(name)) {
      buckets.set(name, new Map());
    }
    const map = buckets.get(name);
    return {
      async match(reqOrUrl) {
        const res = map.get(keyOf(reqOrUrl));
        return res ? res.clone() : undefined;
      },
      async put(reqOrUrl, response) {
        if (!response || response.type === "error") {
          throw new TypeError("Cannot cache error response");
        }
        map.set(keyOf(reqOrUrl), response.clone());
      },
      async delete(reqOrUrl) {
        return map.delete(keyOf(reqOrUrl));
      },
      async keys() {
        return Array.from(map.keys()).map((u) => ({ url: u }));
      },
      async addAll(urls) {
        for (const u of urls) {
          map.set(
            new URL(u, "https://menuz-23.vercel.app").href,
            createMockResponse({ status: 200, type: "basic", body: "shell" })
          );
        }
      },
    };
  }

  return {
    buckets,
    caches: {
      async open(name) {
        return openBucket(name);
      },
      async keys() {
        return Array.from(buckets.keys());
      },
      async delete(name) {
        return buckets.delete(name);
      },
      async match(reqOrUrl) {
        for (const name of buckets.keys()) {
          const hit = await openBucket(name).match(reqOrUrl);
          if (hit) return hit;
        }
        return undefined;
      },
    },
  };
}

function createMockResponse({
  status = 200,
  type = "basic",
  headers = {},
  body = "",
}) {
  const normalizedHeaders = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  const ok = type === "opaque" ? false : status >= 200 && status < 300;
  const effectiveStatus = type === "opaque" ? 0 : status;

  const make = () => ({
    status: effectiveStatus,
    ok,
    type,
    body,
    headers: {
      get: (k) => normalizedHeaders.get(String(k).toLowerCase()) ?? null,
    },
    async json() {
      return typeof body === "string" ? JSON.parse(body) : body;
    },
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    },
    clone() {
      return make();
    },
  });
  return make();
}

function createServiceWorkerHarness({ indexedDB, caches, fetchImpl }) {
  const listeners = new Map();
  const registeredSyncTags = [];
  const postedMessages = [];

  const selfObj = {
    __MENUZ_SW_SYNC_TIMEOUT_MS: 60,
    location: new URL("https://menuz-23.vercel.app/sw.js"),
    caches,
    indexedDB,
    AbortController,
    URL,
    Request: class MockRequest {
      constructor(input, init = {}) {
        this.url = typeof input === "string" ? input : input.url;
        this.method = init.method || (typeof input === "object" && input.method) || "GET";
        this.mode = init.mode || (typeof input === "object" && input.mode) || "cors";
        this.destination =
          init.destination || (typeof input === "object" && input.destination) || "";
        const hdrs = new Map(
          Object.entries(init.headers || {}).map(([k, v]) => [
            k.toLowerCase(),
            v,
          ])
        );
        this.headers = {
          get: (k) => hdrs.get(String(k).toLowerCase()) ?? null,
        };
      }
    },
    Response: {
      error: () => createMockResponse({ status: 0, type: "error" }),
    },
    fetch: (...args) => fetchImpl(...args),
    skipWaiting: () => {},
    clients: {
      claim: () => {},
      matchAll: async () => [
        {
          url: "https://menuz-23.vercel.app/m/demo",
          postMessage: (msg) => postedMessages.push(msg),
        },
      ],
    },
    registration: {
      sync: {
        register: async (tag) => {
          registeredSyncTags.push(tag);
        },
      },
      showNotification: async () => {},
    },
    addEventListener: (type, handler) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
  };

  const context = vm.createContext({
    self: selfObj,
    caches,
    indexedDB,
    URL,
    Request: selfObj.Request,
    Response: class MockResponseCtor {
      constructor(body, init = {}) {
        return createMockResponse({
          status: init.status || 200,
          type: "basic",
          headers: init.headers || {},
          body,
        });
      }
      static error() {
        return createMockResponse({ status: 0, type: "error" });
      }
    },
    AbortController,
    setTimeout,
    clearTimeout,
    Promise,
    JSON,
    Math,
    Number,
    Array,
    Set,
    Map,
    Error,
    fetch: (...args) => fetchImpl(...args),
  });

  const swCode = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  vm.runInContext(swCode, context, { filename: "public/sw.js" });

  return {
    selfObj,
    registeredSyncTags,
    postedMessages,
    async dispatchSync(tag = "menuz-flush-queues", { lastChance = false } = {}) {
      const waitPromises = [];
      const event = {
        tag,
        lastChance,
        waitUntil: (p) => waitPromises.push(p),
      };
      for (const fn of listeners.get("sync") || []) {
        fn(event);
      }
      await Promise.all(waitPromises);
    },
    async dispatchFetch(requestInit) {
      const req = new selfObj.Request(requestInit.url, requestInit);
      let respondedPromise = null;
      const waitPromises = [];
      const event = {
        request: req,
        respondWith: (p) => {
          respondedPromise = Promise.resolve(p);
        },
        waitUntil: (p) => {
          waitPromises.push(Promise.resolve(p));
        },
      };
      for (const fn of listeners.get("fetch") || []) {
        fn(event);
      }
      const response = respondedPromise ? await respondedPromise : null;
      await Promise.all(waitPromises);
      return response;
    },
  };
}

test("Background Sync & Offline Queue Reliability: rejects waitUntil on network failure, timeout, 429, 500, 503; preserves transient items; drops permanent invalid payloads; flushes cleanly on reconnect", async () => {
  const { indexedDB } = createInMemoryIndexedDb();
  const { caches } = createInMemoryCacheStorage();

  // Set up browser globals so `src/lib/offline-store.ts` shares the exact same IndexedDB as `public/sw.js`!
  const lsMap = new Map();
  const prevWindow = globalThis.window;
  const prevNavigator = globalThis.navigator;
  const prevIdb = globalThis.indexedDB;
  const prevFetch = globalThis.fetch;

  let currentFetchMode = "network_error";
  const confirmedSubmissions = [];

  const dynamicFetch = async (url, init = {}) => {
    if (currentFetchMode === "network_error") {
      throw new TypeError("Failed to fetch");
    }
    if (currentFetchMode === "timeout") {
      return new Promise((_resolve, reject) => {
        if (init.signal) {
          init.signal.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }
      });
    }
    if (currentFetchMode === "429") {
      return createMockResponse({
        status: 429,
        headers: { "Content-Type": "application/json" },
        body: { ok: false, permanent: false, error: "rate limited" },
      });
    }
    if (currentFetchMode === "500") {
      return createMockResponse({
        status: 500,
        headers: { "Content-Type": "application/json" },
        body: { ok: false, error: "server error" },
      });
    }
    if (currentFetchMode === "503") {
      return createMockResponse({
        status: 503,
        headers: { "Content-Type": "application/json" },
        body: { ok: false, permanent: false, error: "unavailable" },
      });
    }

    const parsedBody = JSON.parse(init.body || "{}");
    if (parsedBody.rating === 99) {
      return createMockResponse({
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: { ok: false, permanent: true, error: "invalid rating" },
      });
    }

    confirmedSubmissions.push({ url, body: parsedBody });
    return createMockResponse({
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: { ok: true },
    });
  };

  Object.defineProperty(globalThis, "indexedDB", {
    value: indexedDB,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "fetch", {
    value: dynamicFetch,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: {
      onLine: true,
      serviceWorker: {
        ready: Promise.resolve({
          sync: { register: async () => {} },
        }),
      },
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "window", {
    value: {
      location: { origin: "https://menuz-23.vercel.app" },
      caches,
      localStorage: {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k),
      },
    },
    configurable: true,
    writable: true,
  });

  try {
    const offlineStore = loadTsModule("src/lib/offline-store.ts");
    const sw = createServiceWorkerHarness({
      indexedDB,
      caches,
      fetchImpl: dynamicFetch,
    });

    const TENANT_ID = "11111111-1111-4111-8111-111111111111";

    // Enqueue 1 analytics event + 1 valid feedback while experiencing network failure
    currentFetchMode = "network_error";
    const evSent = await offlineStore.sendOrQueueAnalyticsEvent(
      {
        eventId: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
        tenantId: TENANT_ID,
        eventType: "order_submit",
        metadata: { channel: "whatsapp" },
      },
      { timeoutMs: 50 }
    );
    assert.equal(evSent, false);

    const fbQueued = await offlineStore.submitOrQueueMenuFeedback(
      {
        clientSubmissionId: "bbbbbbbb-bbbb-4bbb-8bbb-000000000001",
        tenantId: TENANT_ID,
        rating: 5,
        comment: "رائع رغم انقطاع الشبكة",
        shareChannel: "whatsapp",
      },
      { timeoutMs: 50 }
    );
    assert.equal(fbQueued.status, "queued");

    // Verify every transient failure mode causes SW Background Sync waitUntil() to REJECT and retains queued items!
    for (const transientMode of ["network_error", "timeout", "429", "500", "503"]) {
      currentFetchMode = transientMode;
      await assert.rejects(
        () =>
          sw.dispatchSync("menuz-flush-queues", {
            lastChance: transientMode === "503",
          }),
        /OFFLINE_SYNC_PENDING_RETRY/,
        `SW Background Sync must reject waitUntil when ${transientMode} leaves pending items`
      );
      assert.equal(
        confirmedSubmissions.length,
        0,
        `No submission may be lost or falsely confirmed during ${transientMode}`
      );
    }

    // Verify lastChance === true triggered sync re-registration!
    assert.equal(
      sw.registeredSyncTags.includes("menuz-flush-queues"),
      true,
      "SW must re-register menuz-flush-queues when lastChance fails transiently"
    );

    // Also enqueue a permanently malformed item (rating: 99 -> 400 permanent: true) alongside valid items
    await offlineStore.enqueuePendingMenuFeedback({
      clientSubmissionId: "bbbbbbbb-bbbb-4bbb-8bbb-000000000099",
      tenantId: TENANT_ID,
      rating: 99,
      comment: "corrupted payload",
      customerPhone: null,
      shareChannel: "sms",
      occurredAt: new Date().toISOString(),
      createdAt: Date.now() + 10,
    });

    // Now restore connectivity ("ok"): SW sync resolves cleanly, drops malformed 400 payload, delivers valid items!
    currentFetchMode = "ok";
    await sw.dispatchSync("menuz-flush-queues");

    assert.equal(confirmedSubmissions.length, 2);
    assert.equal(
      sw.postedMessages.some((m) => m.type === "MENUZ_SW_QUEUE_FLUSHED"),
      true
    );

    // Reconcile window LocalStorage mirror after SW flush -> zero leftover pending items in LS or IDB!
    await offlineStore.reconcileOfflineMirrorsAfterSwSync();
    assert.equal(lsMap.has("menuz_pending_events_ls"), false);
    assert.equal(lsMap.has("menuz_pending_feedback_ls"), false);

    // Also verify window online/visibility fallback flush handles transient 503 -> reconnect cleanly
    currentFetchMode = "503";
    const fbQueuedOn503 = await offlineStore.submitOrQueueMenuFeedback({
      clientSubmissionId: "bbbbbbbb-bbbb-4bbb-8bbb-000000000002",
      tenantId: TENANT_ID,
      rating: 4,
      comment: "اختبار استعادة الاتصال من المتصفح",
      shareChannel: "sms",
    });
    assert.equal(fbQueuedOn503.status, "queued");
    assert.equal(await offlineStore.flushPendingMenuFeedback(), 0);
    assert.equal(lsMap.has("menuz_pending_feedback_ls"), true);

    currentFetchMode = "ok";
    assert.equal(await offlineStore.flushPendingMenuFeedback(), 1);
    assert.equal(lsMap.has("menuz_pending_feedback_ls"), false);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevNavigator === undefined) delete globalThis.navigator;
    else globalThis.navigator = prevNavigator;
    if (prevIdb === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = prevIdb;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});

test("Service Worker Image Cache: caches local, Supabase public, and external HTTPS opaque images offline while blocking invalid/private URLs & enforcing max cap", async () => {
  const { indexedDB } = createInMemoryIndexedDb();
  const { buckets, caches } = createInMemoryCacheStorage();

  let isOffline = false;
  const TENANT_UUID = "b43c90a0-b837-4470-b536-8c8dc57bd428";

  const sw = createServiceWorkerHarness({
    indexedDB,
    caches,
    fetchImpl: async (req) => {
      if (isOffline) {
        throw new TypeError("Network offline");
      }
      const url = typeof req === "string" ? req : req.url;

      if (url.includes("/broken-html-image.png")) {
        return createMockResponse({
          status: 200,
          type: "basic",
          headers: { "Content-Type": "text/html" },
          body: "<html>Not Found</html>",
        });
      }
      if (url.includes("/failed-500.png")) {
        return createMockResponse({
          status: 500,
          type: "basic",
          headers: { "Content-Type": "image/png" },
          body: "",
        });
      }
      if (url.includes("/private-header.png")) {
        return createMockResponse({
          status: 200,
          type: "cors",
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, max-age=60",
          },
          body: "SECRET_IMG",
        });
      }
      if (url.startsWith("https://images.unsplash.com/")) {
        // Cross-origin <img> without CORS returns opaque response (status: 0, ok: false)
        return createMockResponse({
          status: 0,
          type: "opaque",
          body: `OPAQUE_BYTES:${url}`,
        });
      }
      if (url.includes(".supabase.co/storage/v1/object/public/menus-media/")) {
        return createMockResponse({
          status: 0,
          type: "opaque",
          body: `SUPABASE_PUBLIC_OPAQUE:${url}`,
        });
      }
      return createMockResponse({
        status: 200,
        type: "basic",
        headers: { "Content-Type": "image/png" },
        body: `LOCAL_IMG:${url}`,
      });
    },
  });

  const localUrl = "https://menuz-23.vercel.app/branding/menuz1_logo.png";
  const supabasePublicUrl = `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/smash-burger.webp`;
  const externalOpaqueUrl =
    "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80";

  // 1. Online first visit: fetch local, Supabase public opaque, and external Unsplash opaque images
  const rLocalOnline = await sw.dispatchFetch({
    url: localUrl,
    destination: "image",
  });
  assert.equal(rLocalOnline.status, 200);

  const rSupaOnline = await sw.dispatchFetch({
    url: supabasePublicUrl,
    mode: "no-cors",
    destination: "image",
  });
  assert.equal(rSupaOnline.type, "opaque");

  const rExtOnline = await sw.dispatchFetch({
    url: externalOpaqueUrl,
    mode: "no-cors",
    destination: "image",
  });
  assert.equal(rExtOnline.type, "opaque");
  assert.equal(rExtOnline.ok, false);

  // 2. Verify invalid / failed / private / signed URLs are NEVER cached
  await sw.dispatchFetch({
    url: "https://menuz-23.vercel.app/branding/broken-html-image.png",
    destination: "image",
  });
  await sw.dispatchFetch({
    url: "https://menuz-23.vercel.app/branding/failed-500.png",
    destination: "image",
  });
  await sw.dispatchFetch({
    url: "https://cdn.example.com/private-header.png",
    destination: "image",
  });
  const signedRes = await sw.dispatchFetch({
    url: `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/sign/menus-media/${TENANT_UUID}/secret.webp?token=eyJhbGci`,
    destination: "image",
  });
  assert.equal(
    signedRes,
    null,
    "Signed private Supabase storage URLs must never be intercepted or cached"
  );
  const adminApiRes = await sw.dispatchFetch({
    url: "https://menuz-23.vercel.app/api/admin/tenants",
    destination: "",
  });
  assert.equal(adminApiRes, null, "Private /api/ routes must never be cached");

  // 3. Switch offline -> verify local, Supabase, and external opaque images ALL continue rendering from cache!
  isOffline = true;

  const rLocalOffline = await sw.dispatchFetch({
    url: localUrl,
    destination: "image",
  });
  assert.equal(await rLocalOffline.text(), `LOCAL_IMG:${localUrl}`);

  const rSupaOffline = await sw.dispatchFetch({
    url: supabasePublicUrl,
    mode: "no-cors",
    destination: "image",
  });
  assert.equal(rSupaOffline.type, "opaque");
  assert.equal(
    await rSupaOffline.text(),
    `SUPABASE_PUBLIC_OPAQUE:${supabasePublicUrl}`
  );
  assert.equal(
    buckets.has(`menuz-tenant-media-${TENANT_UUID}`),
    true,
    "Supabase media must remain isolated in tenant-scoped cache bucket"
  );

  const rExtOffline = await sw.dispatchFetch({
    url: externalOpaqueUrl,
    mode: "no-cors",
    destination: "image",
  });
  assert.equal(rExtOffline.type, "opaque");
  assert.equal(await rExtOffline.text(), `OPAQUE_BYTES:${externalOpaqueUrl}`);

  // Broken/failed/private images were NOT cached, so offline returns error response
  const rFailedOffline = await sw.dispatchFetch({
    url: "https://menuz-23.vercel.app/branding/failed-500.png",
    destination: "image",
  });
  assert.equal(rFailedOffline.type, "error");

  // 4. Go back online & fetch 90 distinct external opaque images -> verify MAX_SHARED_IMAGE_ENTRIES (80) cap!
  isOffline = false;
  for (let i = 1; i <= 90; i++) {
    await sw.dispatchFetch({
      url: `https://images.unsplash.com/photo-cap-test-${i}?w=400`,
      mode: "no-cors",
      destination: "image",
    });
  }
  const sharedBucket = buckets.get("menuz-v5.1.1-shared-images");
  assert.equal(
    sharedBucket.size <= 80,
    true,
    `Shared image cache size (${sharedBucket.size}) must never exceed MAX_SHARED_IMAGE_ENTRIES (80)`
  );
});
