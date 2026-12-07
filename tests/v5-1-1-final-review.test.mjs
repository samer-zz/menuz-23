import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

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

const SUPABASE_TEST_BOOTSTRAP_SQL = `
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
`;

const SUPABASE_POST_MIGRATION_GRANTS_SQL = `
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
`;

function getSortedMigrationFiles() {
  return fs
    .readdirSync(path.join(ROOT, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

/**
 * Boots an embedded PGlite instance and executes all repository SQL migrations 001..009.
 */
async function createMigratedTestDatabase() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_TEST_BOOTSTRAP_SQL);

  const migrationFiles = getSortedMigrationFiles();
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(
      path.join(ROOT, "supabase/migrations", file),
      "utf8"
    );
    await db.exec(sql);
  }

  await db.exec(SUPABASE_POST_MIGRATION_GRANTS_SQL);
  return { db, migrationFiles };
}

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

async function findFreeTcpPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 55440;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on("error", reject);
  });
}

/**
 * Boots a real multi-process PostgreSQL 17 server over TCP so multiple independent
 * `pg.Client` connections (distinct OS backend PIDs) can execute concurrent transactions
 * and contend on real PostgreSQL advisory locks (`pg_advisory_xact_lock`).
 */
async function startNativeMultiSessionPostgres() {
  const port = await findFreeTcpPort();
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "menuz-native-pg-"));
  const ep = new EmbeddedPostgres({
    databaseDir: dbDir,
    user: "postgres",
    password: "menuz_test_password",
    port,
    persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    onError: () => {},
  });

  await ep.initialise();
  await ep.start();

  const createSession = async () => {
    const client = new pg.Client({
      host: "127.0.0.1",
      port,
      user: "postgres",
      password: "menuz_test_password",
      database: "postgres",
    });
    await client.connect();
    return client;
  };

  const bootstrapClient = await createSession();
  try {
    await bootstrapClient.query(SUPABASE_TEST_BOOTSTRAP_SQL);
    for (const file of getSortedMigrationFiles()) {
      const sql = fs.readFileSync(
        path.join(ROOT, "supabase/migrations", file),
        "utf8"
      );
      await bootstrapClient.query(sql);
    }
    await bootstrapClient.query(SUPABASE_POST_MIGRATION_GRANTS_SQL);
  } finally {
    await bootstrapClient.end();
  }

  return {
    port,
    createSession,
    async shutdown() {
      try {
        await ep.stop();
      } finally {
        fs.rmSync(dbDir, { recursive: true, force: true });
      }
    },
  };
}

/**
 * Parses PostgREST `.or("created_at.lt.\"ISO\",and(created_at.eq.\"ISO\",id.lt.UUID)")`
 * into parameterized SQL for our PGlite PostgREST adapter.
 */
function parseKeysetOrClause(orExpr) {
  if (!orExpr) return null;
  const match = orExpr.match(
    /^created_at\.lt\."([^"]+)",and\(created_at\.eq\."([^"]+)",id\.lt\.([0-9a-f-]+)\)$/i
  );
  if (!match) {
    throw new Error(`Unsupported .or() filter in test adapter: ${orExpr}`);
  }
  return {
    createdAt: match[1],
    id: match[3],
  };
}

function createPgliteFeedbackSupabaseAdapter(db, options) {
  const {
    getActiveRole,
    superUid,
    clientUid,
    getSimulateStatsFailure = () => false,
    getArtificialDelayBeforeStatsMs = () => 0,
    onStatsRpcArgs = null,
  } = options;

  return {
    auth: {
      getUser: async () => ({
        data: {
          user:
            getActiveRole() === "none"
              ? null
              : {
                  id:
                    getActiveRole() === "super_admin" ? superUid : clientUid,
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
          headOnly: false,
          eqs: [],
          gteCreated: null,
          ilikeComment: null,
          keysetCursor: null,
          rangeFrom: 0,
          rangeTo: 24,
          deleteId: null,
        };

        const builder = {
          select: (_cols, opts) => {
            state.headOnly = Boolean(opts?.head);
            return builder;
          },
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
          or: (expr) => {
            state.keysetCursor = parseKeysetOrClause(expr);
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
                getActiveRole() === "super_admin" ? superUid : clientUid;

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
              if (state.keysetCursor) {
                params.push(state.keysetCursor.createdAt);
                const tsIdx = params.length;
                params.push(state.keysetCursor.id);
                const idIdx = params.length;
                clauses.push(
                  `(f.created_at < $${tsIdx}::timestamptz OR (f.created_at = $${tsIdx}::timestamptz AND f.id < $${idIdx}::uuid))`
                );
              }

              const whereSql =
                clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

              const countRes = await runAsRole(
                db,
                { role: "authenticated", uid },
                `SELECT count(*)::int AS cnt FROM public.menu_feedback f ${whereSql}`,
                params
              );

              if (state.headOnly) {
                return resolve({
                  data: null,
                  count: countRes.rows[0].cnt,
                  error: null,
                });
              }

              const limit = state.rangeTo - state.rangeFrom + 1;
              const offset = state.rangeFrom;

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

              const normalizedRows = rowsRes.rows.map((r) => ({
                ...r,
                created_at:
                  r.created_at instanceof Date
                    ? r.created_at.toISOString()
                    : String(r.created_at),
              }));

              return resolve({
                data: normalizedRows,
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
        if (typeof onStatsRpcArgs === "function") {
          onStatsRpcArgs(args);
        }
        const delayMs = getArtificialDelayBeforeStatsMs();
        if (delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
        if (getSimulateStatsFailure()) {
          return {
            data: null,
            error: {
              code: "PGRST202",
              message: "Could not find function public.get_menu_feedback_stats",
            },
          };
        }
        const uid = getActiveRole() === "super_admin" ? superUid : clientUid;
        const res = await runAsRole(
          db,
          { role: "authenticated", uid },
          `SELECT public.get_menu_feedback_stats($1::uuid, $2::int, $3::text, $4::text, $5::text, $6::timestamptz) AS stats`,
          [
            args.p_tenant_id,
            args.p_rating,
            args.p_period,
            args.p_search,
            args.p_share_channel,
            args.p_since ?? null,
          ]
        );
        return { data: res.rows[0].stats, error: null };
      }
      throw new Error(`Unexpected RPC ${fnName}`);
    },
  };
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

    // 2. Verify pg_proc signatures: no duplicate ambiguous overloads remain
    const procRes = await db.query(`
      SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'submit_menu_feedback',
          'reorder_tenant_entities',
          'get_menu_feedback_stats',
          'get_platform_analytics_summary',
          'seed_rich_showcase_menu_if_empty'
        )
      ORDER BY p.proname
    `);
    const sigMap = new Map(procRes.rows.map((r) => [r.proname, r.args]));
    assert.equal(procRes.rows.length, 5, "Exact 5 canonical RPC signatures must exist without overloads");
    assert.match(sigMap.get("submit_menu_feedback"), /p_share_channel text/);
    assert.match(sigMap.get("reorder_tenant_entities"), /p_category_id uuid/);
    assert.match(sigMap.get("get_menu_feedback_stats"), /p_since timestamp with time zone/);
    assert.match(sigMap.get("seed_rich_showcase_menu_if_empty"), /p_tenant_id uuid, p_is_platform_demo boolean/);

    // 3. Seed Super Admin, Tenant A Admin, Tenant B Admin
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
    for (const caller of [
      { role: "anon", uid: null },
      { role: "authenticated", uid: ADMIN_A_UID },
      { role: "authenticated", uid: SUPER_UID },
    ]) {
      await assert.rejects(
        () =>
          runAsRole(
            db,
            caller,
            `SELECT public.submit_menu_feedback($1::uuid, $2::uuid, 5, 'test', null, null, 'whatsapp')`,
            [TENANT_A, crypto.randomUUID()]
          ),
        /permission denied|Forbidden/i
      );
    }

    // Verify seed_rich_showcase_menu_if_empty blocks anon and client_admin
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "anon" },
          `SELECT public.seed_rich_showcase_menu_if_empty($1::uuid, false)`,
          [TENANT_A]
        ),
      /permission denied|Forbidden/i
    );
    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.seed_rich_showcase_menu_if_empty($1::uuid, false)`,
          [TENANT_A]
        ),
      /Forbidden/i
    );

    // service_role succeeds for submit_menu_feedback (7-arg & 6-arg) + deduplicates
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

    // 5. Verify Tenant Admin CANNOT read menu_feedback or call get_menu_feedback_stats / get_platform_analytics_summary
    const tenantAdminSelect = await runAsRole(
      db,
      { role: "authenticated", uid: ADMIN_A_UID },
      `SELECT * FROM public.menu_feedback WHERE tenant_id = $1`,
      [TENANT_A]
    );
    assert.equal(tenantAdminSelect.rows.length, 0);

    await assert.rejects(
      () =>
        runAsRole(
          db,
          { role: "authenticated", uid: ADMIN_A_UID },
          `SELECT public.get_menu_feedback_stats($1::uuid, null, 'all', null, null, null)`,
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

    const superStats = await runAsRole(
      db,
      { role: "authenticated", uid: SUPER_UID },
      `SELECT public.get_menu_feedback_stats($1::uuid, null, 'all', null, null, null) AS stats`,
      [TENANT_A]
    );
    assert.equal(superStats.rows[0].stats.total_count, 2);
    assert.equal(superStats.rows[0].stats.avg_rating, 3.5);
    assert.equal(superStats.rows[0].stats.positive_pct, 50);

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

    const validReorder = await runAsRole(
      db,
      { role: "authenticated", uid: ADMIN_A_UID },
      `SELECT public.reorder_tenant_entities($1::uuid, 'category_items', ARRAY[$2::uuid, $3::uuid], $4::uuid) AS res`,
      [TENANT_A, itemA1_2, itemA1_1, catA1]
    );
    assert.equal(validReorder.rows[0].res.updated, 2);

    // 7. Confirm v5.0 zero-order-persistence triggers remain intact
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
// 2. CROSS-INSTANCE CONCURRENT DEMO SEEDING ON REAL MULTI-SESSION POSTGRESQL 17
// ============================================================================
test("Cross-Instance Atomic Demo Seed (Native Multi-Session PostgreSQL 17): advisory lock serializes two concurrent DB sessions with artificial tx delay, rolls back failures atomically, and preserves existing data", async () => {
  const { seedRichShowcaseMenuIfEmpty } = loadTsModule("src/lib/demo-seed.ts");
  const pgServer = await startNativeMultiSessionPostgres();

  const session1 = await pgServer.createSession();
  const session2 = await pgServer.createSession();
  const observer = await pgServer.createSession();

  try {
    // Prove Session 1 and Session 2 are truly independent PostgreSQL backend processes
    const [pidRes1, pidRes2] = await Promise.all([
      session1.query("SELECT pg_backend_pid() AS pid"),
      session2.query("SELECT pg_backend_pid() AS pid"),
    ]);
    const pid1 = pidRes1.rows[0].pid;
    const pid2 = pidRes2.rows[0].pid;
    assert.notEqual(
      pid1,
      pid2,
      "Concurrency test MUST run on two distinct PostgreSQL backend processes"
    );

    // Create target demo tenant
    const tenantRes = await observer.query(
      `INSERT INTO public.tenants (slug, name_ar, is_active, is_demo)
       VALUES ('demo-cross-instance', 'مطعم تجريبي متزامن', true, true)
       RETURNING id`
    );
    const TENANT_ID = tenantRes.rows[0].id;

    // Build two completely independent Supabase RPC adapters — each bound to its own TCP session!
    // Session 1 intentionally injects a 350ms artificial transaction delay (`pg_sleep(0.35)`)
    // AFTER calling `seed_rich_showcase_menu_if_empty` and BEFORE `COMMIT`, while Session 2
    // concurrently calls `seedRichShowcaseMenuIfEmpty` on its own independent TCP connection.
    let session2StartedAt = 0;
    let session1CommittedAt = 0;
    let session2FinishedAt = 0;
    let lockWaitObservedInPgLocks = false;

    const supabaseInstance1 = {
      rpc: async (fnName, args) => {
        await session1.query("BEGIN");
        try {
          await session1.query(
            "SELECT set_config('request.jwt.claim.role', 'service_role', true)"
          );
          const rpcRes = await session1.query(
            `SELECT public.${fnName}($1::uuid, $2::boolean) AS payload`,
            [args.p_tenant_id, args.p_is_platform_demo]
          );
          // Artificial in-transaction delay while holding `pg_advisory_xact_lock` uncommitted!
          await session1.query("SELECT pg_sleep(0.35)");
          await session1.query("COMMIT");
          session1CommittedAt = Date.now();
          return { data: rpcRes.rows[0].payload, error: null };
        } catch (err) {
          await session1.query("ROLLBACK");
          return { data: null, error: { message: err.message, code: err.code } };
        }
      },
    };

    const supabaseInstance2 = {
      rpc: async (fnName, args) => {
        session2StartedAt = Date.now();
        await session2.query("BEGIN");
        try {
          await session2.query(
            "SELECT set_config('request.jwt.claim.role', 'service_role', true)"
          );
          const rpcRes = await session2.query(
            `SELECT public.${fnName}($1::uuid, $2::boolean) AS payload`,
            [args.p_tenant_id, args.p_is_platform_demo]
          );
          await session2.query("COMMIT");
          session2FinishedAt = Date.now();
          return { data: rpcRes.rows[0].payload, error: null };
        } catch (err) {
          await session2.query("ROLLBACK");
          return { data: null, error: { message: err.message, code: err.code } };
        }
      },
    };

    // Launch Session 1, wait 60ms so Session 1 is inside pg_sleep holding advisory lock,
    // launch Session 2 concurrently, and inspect pg_locks on the 3rd observer connection!
    const p1 = seedRichShowcaseMenuIfEmpty(supabaseInstance1, TENANT_ID, {
      isPlatformDemo: true,
    });

    await new Promise((r) => setTimeout(r, 60));

    const p2 = seedRichShowcaseMenuIfEmpty(supabaseInstance2, TENANT_ID, {
      isPlatformDemo: true,
    });

    await new Promise((r) => setTimeout(r, 80));
    const locksCheck = await observer.query(
      `SELECT pid, granted
       FROM pg_locks
       WHERE locktype = 'advisory'
         AND pid IN ($1, $2)`,
      [pid1, pid2]
    );
    const s1Lock = locksCheck.rows.find((r) => r.pid === pid1);
    const s2Lock = locksCheck.rows.find((r) => r.pid === pid2);
    if (s1Lock?.granted === true && s2Lock?.granted === false) {
      lockWaitObservedInPgLocks = true;
    }

    const [res1, res2] = await Promise.all([p1, p2]);

    assert.equal(
      lockWaitObservedInPgLocks,
      true,
      "Session 2 must genuinely block on PostgreSQL advisory lock (`granted = false` in pg_locks) while Session 1 is open"
    );
    assert.equal(
      session2FinishedAt >= session1CommittedAt,
      true,
      `Session 2 (${session2FinishedAt}) must not finish before Session 1 commits (${session1CommittedAt}); started at ${session2StartedAt}`
    );

    // Exactly ONE session seeded, and the other skipped_existing!
    assert.equal(res1.ok, true);
    assert.equal(res1.status, "seeded");
    assert.equal(res1.seeded, true);
    assert.equal(res1.skippedExisting, false);

    assert.equal(res2.ok, true);
    assert.equal(res2.status, "skipped_existing");
    assert.equal(res2.seeded, false);
    assert.equal(res2.skippedExisting, true);

    // Verify exact committed counts across all 5 tables (zero duplicates!)
    const countsRes = await observer.query(
      `SELECT
         (SELECT count(*)::int FROM public.categories WHERE tenant_id = $1) AS cats,
         (SELECT count(*)::int FROM public.menu_items WHERE tenant_id = $1) AS items,
         (SELECT count(*)::int FROM public.offers WHERE tenant_id = $1) AS offers,
         (SELECT count(*)::int FROM public.wallets WHERE tenant_id = $1) AS wallets,
         (SELECT count(*)::int FROM public.notifications WHERE tenant_id = $1) AS notifs`,
      [TENANT_ID]
    );
    assert.deepEqual(countsRes.rows[0], {
      cats: 3,
      items: 6,
      offers: 2,
      wallets: 2,
      notifs: 1,
    });

    // Scenario B: Full Transaction Rollback on mid-seed step failures (categories #2, menu_items, offers, wallets)
    const rollbackTenant = (
      await observer.query(
        `INSERT INTO public.tenants (slug, name_ar, is_active, is_demo)
         VALUES ('demo-rollback-tx', 'مطعم اختبار التراجع', true, true)
         RETURNING id`
      )
    ).rows[0].id;

    for (const faultTarget of [
      {
        table: "categories",
        whenClause: "NEW.sort_order = 2",
        expectedStep: "categories",
      },
      {
        table: "menu_items",
        whenClause: "NEW.sort_order = 2",
        expectedStep: "menu_items",
      },
      {
        table: "offers",
        whenClause: "true",
        expectedStep: "offers",
      },
      {
        table: "wallets",
        whenClause: "NEW.sort_order = 2",
        expectedStep: "wallets",
      },
      {
        table: "notifications",
        whenClause: "true",
        expectedStep: "notifications",
      },
    ]) {
      await observer.query(`
        CREATE OR REPLACE FUNCTION public.tmp_fault_trigger_fn()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'Simulated atomic failure on %', TG_TABLE_NAME;
        END $$;

        DROP TRIGGER IF EXISTS trg_tmp_seed_fault ON public.${faultTarget.table};
        CREATE TRIGGER trg_tmp_seed_fault
          BEFORE INSERT ON public.${faultTarget.table}
          FOR EACH ROW
          WHEN (${faultTarget.whenClause})
          EXECUTE FUNCTION public.tmp_fault_trigger_fn();
      `);

      const failRes = await seedRichShowcaseMenuIfEmpty(
        supabaseInstance2,
        rollbackTenant,
        { isPlatformDemo: true }
      );
      assert.equal(failRes.ok, false);
      assert.equal(failRes.status, "failed");
      assert.equal(failRes.seeded, false);
      assert.equal(failRes.skippedExisting, false);
      assert.equal(failRes.failedStep, faultTarget.expectedStep);

      // Verify 100% atomic rollback across all 5 tables!
      const afterFailCounts = await observer.query(
        `SELECT
           (SELECT count(*)::int FROM public.categories WHERE tenant_id = $1) AS cats,
           (SELECT count(*)::int FROM public.menu_items WHERE tenant_id = $1) AS items,
           (SELECT count(*)::int FROM public.offers WHERE tenant_id = $1) AS offers,
           (SELECT count(*)::int FROM public.wallets WHERE tenant_id = $1) AS wallets,
           (SELECT count(*)::int FROM public.notifications WHERE tenant_id = $1) AS notifs`,
        [rollbackTenant]
      );
      assert.deepEqual(afterFailCounts.rows[0], {
        cats: 0,
        items: 0,
        offers: 0,
        wallets: 0,
        notifs: 0,
      });

      await observer.query(
        `DROP TRIGGER IF EXISTS trg_tmp_seed_fault ON public.${faultTarget.table};
         DROP FUNCTION IF EXISTS public.tmp_fault_trigger_fn();`
      );
    }

    // Retry after all partial failures succeeds cleanly with intact sort_order [1, 2, 3]!
    const retryOk = await seedRichShowcaseMenuIfEmpty(
      supabaseInstance2,
      rollbackTenant,
      { isPlatformDemo: true }
    );
    assert.equal(retryOk.ok, true);
    assert.equal(retryOk.status, "seeded");
    assert.equal(retryOk.seeded, true);

    const catSortRes = await observer.query(
      `SELECT sort_order FROM public.categories WHERE tenant_id = $1 ORDER BY sort_order ASC`,
      [rollbackTenant]
    );
    assert.deepEqual(
      catSortRes.rows.map((r) => r.sort_order),
      [1, 2, 3]
    );

    // Scenario C: Pre-existing partial data (e.g., 1 wallet and 0 categories) is strictly untouched!
    const partialTenant = (
      await observer.query(
        `INSERT INTO public.tenants (slug, name_ar, is_active)
         VALUES ('existing-partial-tenant', 'مطعم ببيانات جزئية', true)
         RETURNING id`
      )
    ).rows[0].id;
    await observer.query(
      `INSERT INTO public.wallets (tenant_id, name, account_number, is_active)
       VALUES ($1, 'محفظة العميل الحالية', '777123456', true)`,
      [partialTenant]
    );

    const skipPartial = await seedRichShowcaseMenuIfEmpty(
      supabaseInstance2,
      partialTenant,
      { isPlatformDemo: true }
    );
    assert.equal(skipPartial.ok, true);
    assert.equal(skipPartial.status, "skipped_existing");
    assert.equal(skipPartial.seeded, false);
    assert.equal(skipPartial.skippedExisting, true);

    const partialCheck = await observer.query(
      `SELECT
         (SELECT count(*)::int FROM public.categories WHERE tenant_id = $1) AS cats,
         (SELECT count(*)::int FROM public.wallets WHERE tenant_id = $1) AS wallets`,
      [partialTenant]
    );
    assert.deepEqual(partialCheck.rows[0], { cats: 0, wallets: 1 });

    // Verify partial pre-existing data in each of the remaining 4 tables also prevents seeding
    for (const partialCase of [
      {
        slug: "partial-cat-only",
        setupSql: `INSERT INTO public.categories (tenant_id, name, sort_order) VALUES ($1, 'قسم عميل قائم', 1)`,
      },
      {
        slug: "partial-offer-only",
        setupSql: `INSERT INTO public.offers (tenant_id, title, badge_text, is_active) VALUES ($1, 'عرض قائم', 'عرض', true)`,
      },
      {
        slug: "partial-notif-only",
        setupSql: `INSERT INTO public.notifications (tenant_id, title, body) VALUES ($1, 'تنبيه قائم', 'محتوى التنبيه')`,
      },
    ]) {
      const pTid = (
        await observer.query(
          `INSERT INTO public.tenants (slug, name_ar, is_active) VALUES ($1, 'جهة قائمة', true) RETURNING id`,
          [partialCase.slug]
        )
      ).rows[0].id;
      await observer.query(partialCase.setupSql, [pTid]);
      const pRes = await seedRichShowcaseMenuIfEmpty(supabaseInstance2, pTid, {
        isPlatformDemo: true,
      });
      assert.equal(pRes.status, "skipped_existing");
      assert.equal(pRes.seeded, false);
      assert.equal(pRes.skippedExisting, true);
    }

    // Scenario D: `p_is_platform_demo = false` (real client tenant template seeding)
    // Seeds ONLY categories (3) & menu_items (6) — NEVER injects demo offers, demo wallet numbers, or demo notifications!
    const templateClientTenant = (
      await observer.query(
        `INSERT INTO public.tenants (slug, name_ar, is_active, is_demo)
         VALUES ('real-client-template', 'مطعم عميل فعلي بقالب أولي', true, false)
         RETURNING id`
      )
    ).rows[0].id;

    const templateRes = await seedRichShowcaseMenuIfEmpty(
      supabaseInstance2,
      templateClientTenant,
      { isPlatformDemo: false }
    );
    assert.equal(templateRes.ok, true);
    assert.equal(templateRes.status, "seeded");
    assert.equal(templateRes.seeded, true);
    assert.equal(templateRes.skippedExisting, false);

    const templateCounts = await observer.query(
      `SELECT
         (SELECT count(*)::int FROM public.categories WHERE tenant_id = $1) AS cats,
         (SELECT count(*)::int FROM public.menu_items WHERE tenant_id = $1) AS items,
         (SELECT count(*)::int FROM public.offers WHERE tenant_id = $1) AS offers,
         (SELECT count(*)::int FROM public.wallets WHERE tenant_id = $1) AS wallets,
         (SELECT count(*)::int FROM public.notifications WHERE tenant_id = $1) AS notifs`,
      [templateClientTenant]
    );
    assert.deepEqual(templateCounts.rows[0], {
      cats: 3,
      items: 6,
      offers: 0,
      wallets: 0,
      notifs: 0,
    });
  } finally {
    await Promise.allSettled([session1.end(), session2.end(), observer.end()]);
    await pgServer.shutdown();
  }
});

// ============================================================================
// 3. SERVER-SIDE FEEDBACK PAGINATION (>250, >500, >1000 ROWS),
//    CURSOR PAGINATION AFTER DELETE (ZERO SKIPPED/DUPLICATES),
//    AND UNIFIED PERIOD CUTOFF BOUNDARY PARITY
// ============================================================================
test("Feedback Pagination (>250/>500/>1000), Delete + Load-More Zero-Skip Cursor Sync, and Exact Time-Boundary Cutoff Parity", async () => {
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

    let activeUserRole = "super_admin";
    let simulateStatsRpcFailure = false;
    let artificialDelayBeforeStatsMs = 0;
    const capturedStatsRpcArgs = [];

    const pgliteSupabaseAdapter = createPgliteFeedbackSupabaseAdapter(db, {
      getActiveRole: () => activeUserRole,
      superUid: SUPER_UID,
      clientUid: CLIENT_UID,
      getSimulateStatsFailure: () => simulateStatsRpcFailure,
      getArtificialDelayBeforeStatsMs: () => artificialDelayBeforeStatsMs,
      onStatsRpcArgs: (args) => capturedStatsRpcArgs.push(args),
    });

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

    const clientPagination = loadTsModule(
      "src/lib/menu-feedback-pagination-client.ts"
    );
    const feedbackService = loadTsModule("src/lib/menu-feedback-service.ts");

    // A. Tenant Admin strictly denied (403)
    activeUserRole = "client_admin";
    assert.equal(
      (
        await feedbackRoute.GET(
          new NextRequest("https://menuz-23.vercel.app/api/menu-feedback?page=1&pageSize=25")
        )
      ).status,
      403
    );

    // B. >250 (320), >500 (640), and >1,000 (1,260) dataset verification via cursor traversal
    activeUserRole = "super_admin";
    const p24hJson = await (
      await feedbackRoute.GET(
        new NextRequest("https://menuz-23.vercel.app/api/menu-feedback?period=24h&page=1&pageSize=25")
      )
    ).json();
    assert.equal(p24hJson.summary.total_count, 320);
    assert.equal(p24hJson.pagination.totalCount, 320);

    const p7dJson = await (
      await feedbackRoute.GET(
        new NextRequest("https://menuz-23.vercel.app/api/menu-feedback?period=7d&page=1&pageSize=50")
      )
    ).json();
    assert.equal(p7dJson.summary.total_count, 640);
    assert.equal(p7dJson.pagination.totalCount, 640);

    const cursorCollected = new Set();
    let cursor = null;
    let cutoffIso = null;
    let pageNum = 1;
    let hasMore = true;
    while (hasMore) {
      const qs = clientPagination.buildClientFeedbackSearchParams(
        { tenantId: "all", rating: "all", channel: "all", period: "all", search: "" },
        { page: pageNum, pageSize: 100, cursor, cutoffIso }
      );
      const res = await feedbackRoute.GET(
        new NextRequest(`https://menuz-23.vercel.app/api/menu-feedback?${qs.toString()}`)
      );
      const json = await res.json();
      assert.equal(json.summary.total_count, 1260);
      for (const r of json.feedback) {
        assert.equal(cursorCollected.has(r.id), false);
        cursorCollected.add(r.id);
      }
      hasMore = json.pagination.hasMore;
      cursor = json.pagination.nextCursor;
      cutoffIso = json.pagination.cutoffIso;
      pageNum++;
    }
    assert.equal(cursorCollected.size, 1260);

    // C. Stats RPC Unavailable Fallback (`statsAvailable: false`, `summary: null`)
    simulateStatsRpcFailure = true;
    const degradedJson = await (
      await feedbackRoute.GET(
        new NextRequest("https://menuz-23.vercel.app/api/menu-feedback?page=1&pageSize=25")
      )
    ).json();
    assert.equal(degradedJson.statsAvailable, false);
    assert.equal(degradedJson.summary, null);
    assert.equal(degradedJson.pagination.totalCount, 1260);
    simulateStatsRpcFailure = false;

    // D. MANDATORY HARDENING TEST #3:
    //    Load 2 pages (25 + 25 = 50 records out of 75), delete a record from Page 1,
    //    then click "Load More" (Page 3), and verify ZERO missing and ZERO duplicate records!
    await db.exec(`DELETE FROM public.menu_feedback;`);
    const baseEpochMs = Date.parse("2026-12-05T12:00:00.000Z");
    const expectedAll75Ids = [];
    for (let i = 1; i <= 75; i++) {
      const rowTs = new Date(baseEpochMs - i * 1000).toISOString();
      const ins = await db.query(
        `INSERT INTO public.menu_feedback (tenant_id, client_submission_id, rating, comment, share_channel, created_at)
         VALUES ($1, gen_random_uuid(), 5, $2, 'whatsapp', $3::timestamptz)
         RETURNING id`,
        [t1, `سجل متسلسل رقم ${i}`, rowTs]
      );
      expectedAll75Ids.push(ins.rows[0].id);
    }

    const uiFilters = {
      tenantId: t1,
      rating: "all",
      channel: "whatsapp",
      period: "all",
      search: "",
    };

    // Step 1: Load Page 1 (items #1..#25)
    let uiState = {
      feedbackList: [],
      statsAvailable: false,
      summary: null,
      pagination: {
        page: 1,
        pageSize: 25,
        totalCount: null,
        totalPages: null,
        hasMore: false,
        nextCursor: null,
        cutoffIso: null,
      },
    };

    {
      const qs1 = clientPagination.buildClientFeedbackSearchParams(uiFilters, {
        page: 1,
        pageSize: 25,
      });
      const j1 = await (
        await feedbackRoute.GET(
          new NextRequest(`https://menuz-23.vercel.app/api/menu-feedback?${qs1.toString()}`)
        )
      ).json();
      uiState = clientPagination.applyFetchedFeedbackPageState({
        prevList: uiState.feedbackList,
        incomingRows: j1.feedback,
        append: false,
        requestedPage: 1,
        pageSize: 25,
        responsePagination: j1.pagination,
        responseSummary: j1.summary,
        responseStatsAvailable: j1.statsAvailable,
      });
      assert.equal(uiState.feedbackList.length, 25);
      assert.equal(uiState.pagination.hasMore, true);
    }

    // Step 2: Load Page 2 (items #26..#50)
    {
      const qs2 = clientPagination.buildClientFeedbackSearchParams(uiFilters, {
        page: 2,
        pageSize: 25,
        cursor: uiState.pagination.nextCursor,
        cutoffIso: uiState.pagination.cutoffIso,
      });
      const j2 = await (
        await feedbackRoute.GET(
          new NextRequest(`https://menuz-23.vercel.app/api/menu-feedback?${qs2.toString()}`)
        )
      ).json();
      uiState = clientPagination.applyFetchedFeedbackPageState({
        prevList: uiState.feedbackList,
        incomingRows: j2.feedback,
        append: true,
        requestedPage: 2,
        pageSize: 25,
        responsePagination: j2.pagination,
        responseSummary: j2.summary,
        responseStatsAvailable: j2.statsAvailable,
      });
      assert.equal(uiState.feedbackList.length, 50);
      assert.equal(uiState.pagination.hasMore, true);
    }

    // Step 3: Delete item #5 from Page 1 (classic offset pagination would skip item #51 on next load!)
    const deletedPage1Id = expectedAll75Ids[4]; // 5th item (on Page 1)
    {
      const remainingPreview = uiState.feedbackList.filter(
        (x) => x.id !== deletedPage1Id
      );
      const delQs = clientPagination.buildClientFeedbackSearchParams(uiFilters, {
        deleteId: deletedPage1Id,
        cursor: clientPagination.deriveFeedbackTailCursor(remainingPreview),
        cutoffIso: uiState.pagination.cutoffIso,
      });
      const delRes = await feedbackRoute.DELETE(
        new NextRequest(
          `https://menuz-23.vercel.app/api/menu-feedback?${delQs.toString()}`,
          { method: "DELETE" }
        )
      );
      const delJson = await delRes.json();
      assert.equal(delRes.status, 200);

      uiState = clientPagination.applyDeletedFeedbackState({
        prevList: uiState.feedbackList,
        deletedId: deletedPage1Id,
        prevPagination: uiState.pagination,
        deleteResponse: delJson,
      });
      assert.equal(uiState.feedbackList.length, 49);
      assert.equal(uiState.summary.total_count, 74);
      assert.equal(uiState.pagination.hasMore, true);
    }

    // Step 4: Load Page 3 ("تحميل المزيد") -> must bring in #51..#75 with ZERO missing & ZERO duplicates!
    {
      const qs3 = clientPagination.buildClientFeedbackSearchParams(uiFilters, {
        page: 3,
        pageSize: 25,
        cursor: uiState.pagination.nextCursor,
        cutoffIso: uiState.pagination.cutoffIso,
      });
      const j3 = await (
        await feedbackRoute.GET(
          new NextRequest(`https://menuz-23.vercel.app/api/menu-feedback?${qs3.toString()}`)
        )
      ).json();
      uiState = clientPagination.applyFetchedFeedbackPageState({
        prevList: uiState.feedbackList,
        incomingRows: j3.feedback,
        append: true,
        requestedPage: 3,
        pageSize: 25,
        responsePagination: j3.pagination,
        responseSummary: j3.summary,
        responseStatsAvailable: j3.statsAvailable,
      });
    }

    const expectedRemaining74 = expectedAll75Ids.filter(
      (id) => id !== deletedPage1Id
    );
    const actualIds = uiState.feedbackList.map((r) => r.id);
    assert.equal(actualIds.length, 74, "Must contain all 74 remaining records");
    assert.equal(new Set(actualIds).size, 74, "Must contain zero duplicate records");
    assert.deepEqual(
      actualIds,
      expectedRemaining74,
      "Boundary record #51 and all remaining records must appear in exact order with zero skips"
    );
    assert.equal(uiState.pagination.hasMore, false);

    // E. MANDATORY HARDENING TEST #4:
    //    Unified Period Cutoff Timestamp Parity at Exact Millisecond Boundary
    //    (even when 120ms elapses between the rows query and get_menu_feedback_stats RPC!)
    await db.exec(`DELETE FROM public.menu_feedback;`);
    const fixedReferenceNowMs = Date.now();

    for (const period of ["24h", "7d", "30d"]) {
      await db.exec(`DELETE FROM public.menu_feedback;`);
      const cutoffIsoExact = feedbackService.resolveFeedbackPeriodCutoff(
        period,
        fixedReferenceNowMs
      );
      const cutoffMs = Date.parse(cutoffIsoExact);

      // Insert 3 boundary rows:
      //  1) cutoff - 1ms -> strictly OUTSIDE period
      //  2) cutoff + 0ms -> ON exact boundary (INSIDE: created_at >= cutoff)
      //  3) cutoff + 20ms -> INSIDE, but would fall OUTSIDE if RPC recomputed `NOW() - interval` after a 120ms delay!
      await db.query(
        `INSERT INTO public.menu_feedback (tenant_id, client_submission_id, rating, comment, share_channel, created_at)
         VALUES
           ($1, gen_random_uuid(), 5, 'خارج الحد بـ 1ms', 'whatsapp', $2::timestamptz),
           ($1, gen_random_uuid(), 4, 'على الحد الزمني تماماً', 'whatsapp', $3::timestamptz),
           ($1, gen_random_uuid(), 5, 'داخل الحد بـ 20ms', 'sms', $4::timestamptz)`,
        [
          t1,
          new Date(cutoffMs - 1).toISOString(),
          new Date(cutoffMs).toISOString(),
          new Date(cutoffMs + 20).toISOString(),
        ]
      );

      // Inject 120ms delay before stats RPC: without unified `p_since`, DB `now() - interval`
      // would advance past `cutoffMs + 20ms` and cause `summary.total_count` to mismatch `rows`!
      artificialDelayBeforeStatsMs = 120;
      capturedStatsRpcArgs.length = 0;

      const boundaryResult = await feedbackService.queryPaginatedFeedbackAndStats(
        pgliteSupabaseAdapter,
        {
          tenantId: t1,
          rating: null,
          channel: null,
          period,
          search: null,
          page: 1,
          pageSize: 25,
          cursor: null,
          cutoffIso: null,
        },
        { nowMs: fixedReferenceNowMs }
      );

      artificialDelayBeforeStatsMs = 0;

      assert.equal(boundaryResult.ok, true);
      assert.equal(
        capturedStatsRpcArgs.at(-1)?.p_since,
        cutoffIsoExact,
        `Exact cutoffIso (${cutoffIsoExact}) must be forwarded to get_menu_feedback_stats for period=${period}`
      );
      assert.equal(boundaryResult.pagination.totalCount, 2);
      assert.equal(boundaryResult.summary.total_count, 2);
      assert.equal(
        boundaryResult.pagination.totalCount,
        boundaryResult.summary.total_count,
        `totalCount and summary.total_count must match identically at boundary for period=${period}`
      );
    }

    // Verify `all` period passes `p_since = null` and includes all 3 rows
    const allBoundaryResult = await feedbackService.queryPaginatedFeedbackAndStats(
      pgliteSupabaseAdapter,
      {
        tenantId: t1,
        rating: null,
        channel: null,
        period: "all",
        search: null,
        page: 1,
        pageSize: 25,
        cursor: null,
        cutoffIso: null,
      },
      { nowMs: fixedReferenceNowMs }
    );
    assert.equal(allBoundaryResult.ok, true);
    assert.equal(allBoundaryResult.pagination.totalCount, 3);
    assert.equal(allBoundaryResult.summary.total_count, 3);
  } finally {
    await db.close();
  }
});

// ============================================================================
// 4 & 5. SERVICE WORKER RUNTIME + OFFLINE STORE:
//        BACKGROUND SYNC RETRY / ERROR CLASSIFICATION & ALLOWLISTED OPAQUE IMAGE CACHING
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
              const req = {
                onsuccess: null,
                onerror: null,
                result: undefined,
                error: null,
              };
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
            createMockResponse({
              status: 200,
              type: "basic",
              headers: { "Content-Type": "image/png" },
              body: "shell",
            })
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
      get: (k) =>
        type === "opaque"
          ? null
          : normalizedHeaders.get(String(k).toLowerCase()) ?? null,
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
        this.method =
          init.method || (typeof input === "object" && input.method) || "GET";
        this.mode =
          init.mode || (typeof input === "object" && input.mode) || "cors";
        this.destination =
          init.destination ||
          (typeof input === "object" && input.destination) ||
          "";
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
    context,
    registeredSyncTags,
    postedMessages,
    classifyTarget(rawUrl, destination = "image") {
      const req = new selfObj.Request(rawUrl, { method: "GET", destination });
      const parsed = new URL(rawUrl, selfObj.location.origin);
      return context.classifyPublicImageTarget(
        req,
        parsed,
        parsed.origin === selfObj.location.origin
      );
    },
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

    for (const transientMode of ["network_error", "timeout", "429", "500", "503"]) {
      currentFetchMode = transientMode;
      await assert.rejects(
        () =>
          sw.dispatchSync("menuz-flush-queues", {
            lastChance: transientMode === "503",
          }),
        /OFFLINE_SYNC_PENDING_RETRY/
      );
      assert.equal(confirmedSubmissions.length, 0);
    }

    assert.equal(sw.registeredSyncTags.includes("menuz-flush-queues"), true);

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

    currentFetchMode = "ok";
    await sw.dispatchSync("menuz-flush-queues");

    assert.equal(confirmedSubmissions.length, 2);
    assert.equal(
      sw.postedMessages.some((m) => m.type === "MENUZ_SW_QUEUE_FLUSHED"),
      true
    );

    await offlineStore.reconcileOfflineMirrorsAfterSwSync();
    assert.equal(lsMap.has("menuz_pending_events_ls"), false);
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

test("Trusted Opaque Image Cache Allowlist & SW/Prewarm Parity: allows trusted opaque & Supabase public media, blocks untrusted HTTPS opaque, signed URLs, private/no-store, HTML/missing Content-Type, enforces caps, and serves offline", async () => {
  const { indexedDB } = createInMemoryIndexedDb();
  const { buckets, caches } = createInMemoryCacheStorage();

  const prevWindow = globalThis.window;
  const prevNavigator = globalThis.navigator;
  const prevCaches = globalThis.caches;
  const prevFetch = globalThis.fetch;

  let isOffline = false;
  const TENANT_UUID = "b43c90a0-b837-4470-b536-8c8dc57bd428";

  const imageFetchImpl = async (req) => {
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
    if (url.includes("/missing-content-type.png")) {
      return createMockResponse({
        status: 200,
        type: "basic",
        headers: {},
        body: "RAW_WITHOUT_MIME",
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
    if (url.includes("/private-visible.webp")) {
      return createMockResponse({
        status: 200,
        type: "cors",
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "private, max-age=60",
        },
        body: "PRIVATE_CORS_IMG",
      });
    }
    if (url.includes("/nostore-visible.webp")) {
      return createMockResponse({
        status: 200,
        type: "cors",
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "no-store",
        },
        body: "NOSTORE_CORS_IMG",
      });
    }
    if (url.startsWith("https://untrusted-cdn.example.com/")) {
      return createMockResponse({
        status: 0,
        type: "opaque",
        body: `UNTRUSTED_OPAQUE:${url}`,
      });
    }
    if (url.startsWith("https://images.unsplash.com/")) {
      return createMockResponse({
        status: 0,
        type: "opaque",
        body: `TRUSTED_UNSPLASH_OPAQUE:${url}`,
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
  };

  Object.defineProperty(globalThis, "window", {
    value: {
      location: { origin: "https://menuz-23.vercel.app" },
      caches,
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: true },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "caches", {
    value: caches,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "fetch", {
    value: imageFetchImpl,
    configurable: true,
    writable: true,
  });

  try {
    const offlineStore = loadTsModule("src/lib/offline-store.ts");
    const sw = createServiceWorkerHarness({
      indexedDB,
      caches,
      fetchImpl: imageFetchImpl,
    });

    // 1. Exact Rule Parity between `classifyPublicImageTarget` (SW) and `isSafePrewarmImageUrl` (offline-store)
    const parityMatrix = [
      {
        url: "https://menuz-23.vercel.app/branding/menuz1_logo.png",
        expectedEligible: true,
        expectedOpaque: false,
      },
      {
        url: "https://menuz-23.vercel.app/api/admin/tenants",
        expectedEligible: false,
        expectedOpaque: false,
      },
      {
        url: `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/dish.webp`,
        expectedEligible: true,
        expectedOpaque: true,
      },
      {
        url: `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/sign/menus-media/${TENANT_UUID}/secret.webp?token=eyJ`,
        expectedEligible: false,
        expectedOpaque: false,
      },
      {
        url: `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/dish.webp?token=leak`,
        expectedEligible: false,
        expectedOpaque: false,
      },
      {
        url: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80",
        expectedEligible: true,
        expectedOpaque: true,
      },
      {
        url: "https://plus.unsplash.com/premium_photo-1661?w=800",
        expectedEligible: true,
        expectedOpaque: true,
      },
      {
        url: "https://untrusted-cdn.example.com/photo-123.jpg",
        expectedEligible: false,
        expectedOpaque: false,
      },
      {
        url: "http://images.unsplash.com/photo-insecure.jpg",
        expectedEligible: false,
        expectedOpaque: false,
      },
      {
        url: "https://images.unsplash.com:8443/photo-nondefault-port.jpg",
        expectedEligible: false,
        expectedOpaque: false,
      },
    ];

    for (const tc of parityMatrix) {
      const swDecision = sw.classifyTarget(tc.url, "image");
      const prewarmDecision = offlineStore.isSafePrewarmImageUrl(tc.url);
      assert.equal(
        swDecision.eligible,
        tc.expectedEligible,
        `SW eligible mismatch for ${tc.url}`
      );
      assert.equal(
        swDecision.allowOpaque,
        tc.expectedOpaque,
        `SW allowOpaque mismatch for ${tc.url}`
      );
      assert.equal(
        prewarmDecision.safe,
        swDecision.eligible,
        `Prewarm safe !== SW eligible for ${tc.url}`
      );
      assert.equal(
        prewarmDecision.allowOpaque,
        swDecision.allowOpaque,
        `Prewarm allowOpaque !== SW allowOpaque for ${tc.url}`
      );
    }

    const localUrl = "https://menuz-23.vercel.app/branding/menuz1_logo.png";
    const supabasePublicUrl = `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/smash-burger.webp`;
    const trustedOpaqueUrl =
      "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=900&q=80";
    const untrustedOpaqueUrl =
      "https://untrusted-cdn.example.com/arbitrary-opaque-image.jpg";

    // 2. Online fetches: trusted sources are cached; untrusted opaque, signed URLs, private/no-store, HTML/missing CT & 500 are BLOCKED
    await sw.dispatchFetch({ url: localUrl, destination: "image" });
    await sw.dispatchFetch({
      url: supabasePublicUrl,
      mode: "no-cors",
      destination: "image",
    });
    await sw.dispatchFetch({
      url: trustedOpaqueUrl,
      mode: "no-cors",
      destination: "image",
    });

    // Untrusted HTTPS opaque -> NOT intercepted (`null`) and NOT cached!
    const untrustedSwRes = await sw.dispatchFetch({
      url: untrustedOpaqueUrl,
      mode: "no-cors",
      destination: "image",
    });
    assert.equal(
      untrustedSwRes,
      null,
      "Untrusted HTTPS host must NOT be intercepted or cached for opaque responses"
    );
    assert.equal(await caches.match(untrustedOpaqueUrl), undefined);

    // Prewarm given a mix of untrusted + private visible + trusted URLs refuses bad ones without breaking trusted images!
    const mixedTrustedUrl =
      "https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=900&q=80";
    const privatePrewarmUrl = `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/private-visible.webp`;
    await offlineStore.prewarmTenantImageCache(TENANT_UUID, [
      untrustedOpaqueUrl,
      privatePrewarmUrl,
      mixedTrustedUrl,
    ]);
    assert.equal(await caches.match(untrustedOpaqueUrl), undefined);
    assert.equal(
      await caches.match(privatePrewarmUrl),
      undefined,
      "Prewarm must never bypass visible Cache-Control: private via no-cors"
    );
    assert.notEqual(
      await caches.match(mixedTrustedUrl),
      undefined,
      "Rejecting an untrusted image must never break prewarming valid menu images"
    );

    // Supabase signed URL -> blocked
    const signedSwRes = await sw.dispatchFetch({
      url: `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/sign/menus-media/${TENANT_UUID}/secret.webp?token=eyJ`,
      destination: "image",
    });
    assert.equal(signedSwRes, null);

    // Visible responses with Cache-Control: private / no-store, HTML, missing Content-Type, or 500 -> blocked from caching!
    const blockedVisibleUrls = [
      `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/private-visible.webp`,
      `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/nostore-visible.webp`,
      "https://menuz-23.vercel.app/branding/broken-html-image.png",
      "https://menuz-23.vercel.app/branding/missing-content-type.png",
      "https://menuz-23.vercel.app/branding/failed-500.png",
    ];
    for (const badUrl of blockedVisibleUrls) {
      await sw.dispatchFetch({ url: badUrl, destination: "image" });
      assert.equal(
        await caches.match(badUrl),
        undefined,
        `Invalid/private visible response MUST NOT be cached: ${badUrl}`
      );
    }

    // 3. Switch offline -> allowed cached images (local, Supabase public, trusted Unsplash opaque) continue rendering!
    isOffline = true;
    assert.equal(
      await (await sw.dispatchFetch({ url: localUrl, destination: "image" })).text(),
      `LOCAL_IMG:${localUrl}`
    );
    assert.equal(
      await (
        await sw.dispatchFetch({
          url: supabasePublicUrl,
          mode: "no-cors",
          destination: "image",
        })
      ).text(),
      `SUPABASE_PUBLIC_OPAQUE:${supabasePublicUrl}`
    );
    assert.equal(
      await (
        await sw.dispatchFetch({
          url: trustedOpaqueUrl,
          mode: "no-cors",
          destination: "image",
        })
      ).text(),
      `TRUSTED_UNSPLASH_OPAQUE:${trustedOpaqueUrl}`
    );

    // 4. Enforce 60 per-tenant & 80 shared image cache caps
    isOffline = false;
    for (let i = 1; i <= 70; i++) {
      await sw.dispatchFetch({
        url: `https://fmdfueuezjhnwwchoock.supabase.co/storage/v1/object/public/menus-media/${TENANT_UUID}/cap-${i}.webp`,
        mode: "no-cors",
        destination: "image",
      });
    }
    for (let i = 1; i <= 90; i++) {
      await sw.dispatchFetch({
        url: `https://images.unsplash.com/photo-cap-${i}?w=400`,
        mode: "no-cors",
        destination: "image",
      });
    }
    assert.equal(
      buckets.get(`menuz-tenant-media-${TENANT_UUID}`).size <= 60,
      true
    );
    // Derive the active SW cache version instead of hardcoding it so version
    // bumps (menuz-v6+) keep this contract test valid across releases.
    const swSource = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    const activeCacheVersion = /const CACHE_VERSION = "([^"]+)"/.exec(swSource)?.[1];
    assert.ok(activeCacheVersion, "CACHE_VERSION must be declared in public/sw.js");
    assert.equal(
      buckets.get(`${activeCacheVersion}-shared-images`).size <= 80,
      true
    );
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevNavigator === undefined) delete globalThis.navigator;
    else globalThis.navigator = prevNavigator;
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});
