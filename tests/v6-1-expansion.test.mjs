import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

// ---------------------------------------------------------------------------
// 1. Landing hero — prominent, safe PWA install button
// ---------------------------------------------------------------------------
test("v6.1 landing hero exposes a prominent PWA install button", () => {
  const src = read("src/components/marketing/landing-view.tsx");

  // Imported from the tested PWA component (no ad-hoc install logic).
  assert.match(src, /import \{ PwaInstallButton \} from "@\/components\/pwa\/install-button"/);

  // Rendered inside the hero CTA block (before the trust chips).
  const heroCtaIdx = src.indexOf("Primary Mobile-First CTAs");
  const installIdx = src.indexOf("<PwaInstallButton");
  const trustIdx = src.indexOf("Quick Scannable Trust Chips");
  assert.ok(heroCtaIdx !== -1, "hero CTA block missing");
  assert.ok(installIdx > heroCtaIdx, "install button must sit in the hero CTA block");
  assert.ok(trustIdx === -1 || installIdx < trustIdx, "install button must precede trust chips");

  // Platform-level install (no tenant context) with a clear Arabic label.
  const block = src.slice(installIdx, installIdx + 400);
  assert.match(block, /tenantName="مينوز \| MENUZ"/);
  assert.match(block, /label="ثبّت تطبيق مينوز"/);
  assert.match(block, /variant="outline"/);

  // The component itself must stay safe: native prompt with modal fallback.
  const btn = read("src/components/pwa/install-button.tsx");
  assert.match(btn, /beforeinstallprompt/);
  assert.match(btn, /modalOpen/);
});

// ---------------------------------------------------------------------------
// 2. Migration 011 — additive, demo-only, idempotent, no DDL
// ---------------------------------------------------------------------------
test("v6.1 migration 011 adds ONLY the 4 new demo items, guarded and re-runnable", () => {
  const sql = read("supabase/migrations/011_demo_menu_expansion.sql");

  // Guard: aborts unless the demo tenant is positively identified.
  assert.match(sql, /slug = 'demo' and is_demo = true/);
  assert.match(sql, /raise exception/);

  // Category resolution must be tenant-scoped (never by bare name globally).
  assert.match(sql, /where tenant_id = v_tenant and name = 'العصائر والمشروبات'/);
  assert.match(sql, /where tenant_id = v_tenant and name = 'الحلويات'/);

  // The ONLY delete targets this migration's 4 fixed UUIDs (additive-only).
  // Strip comment lines first: the header documents the rollback SQL.
  const executableSql = sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  const deletes = executableSql.match(/delete from public\.menu_items[\s\S]*?;/g) || [];
  assert.equal(deletes.length, 1, "expected exactly one scoped delete");
  for (const stmt of deletes) {
    assert.match(stmt, /where tenant_id = v_tenant/);
    for (const uuid of [
      "1e000000-0000-4000-8000-000000000039",
      "1e000000-0000-4000-8000-000000000040",
      "1e000000-0000-4000-8000-000000000041",
      "1e000000-0000-4000-8000-000000000042",
    ]) {
      assert.ok(stmt.includes(uuid), `delete must list ${uuid}`);
    }
  }
  // Never wipes the whole demo menu (010 owns that destructive rebuild).
  assert.ok(!/delete from public\.categories/i.test(sql), "011 must not delete categories");

  // No schema damage, no cross-tenant writes (comments already stripped).
  assert.ok(!/drop\s+table|truncate\s+table|alter\s+table/i.test(executableSql));
  assert.ok(!/indomito|alwaleed|frieszone|doner/i.test(executableSql));

  // Exactly 4 new items covering the requested sub-categories.
  const itemIds = new Set(sql.match(/1e000000-0000-4000-8000-0000000000(39|40|41|42)/g) || []);
  assert.equal(itemIds.size, 4, "expected 4 new demo items");
  for (const name of ["كولا مثلجة", "مشروب طاقة", "كنافة نابلسية", "كيكة الشوكولاتة"]) {
    assert.ok(sql.includes(name), `missing new item: ${name}`);
  }

  // image_url is deliberately NULL: the preview and production share one
  // database, so the live production build (without the new static files)
  // must render a neutral placeholder instead of a broken image until merge.
  // The photos are resolved by the code-side map — see test 4.
  assert.ok(
    !/\/demo-menu\//.test(executableSql),
    "011 must not store image paths while the new static files are only on the branch"
  );
  assert.match(sql, /image_url is left NULL/i);
  assert.match(sql, /src\/lib\/demo-menu-images\.ts/);
});

// ---------------------------------------------------------------------------
// 3. New demo photography — local, valid WebP, optimized size
// ---------------------------------------------------------------------------
test("v6.1 new demo images are local optimized WebP files", async () => {
  const expected = [
    "soft-drink-cola.webp",
    "energy-drink.webp",
    "kunafa.webp",
    "chocolate-cake.webp",
  ];
  for (const file of expected) {
    const full = path.join(ROOT, "public", "demo-menu", file);
    assert.ok(fs.existsSync(full), `missing image: ${file}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size <= 250 * 1024, `${file} exceeds 250KB (${stat.size} bytes)`);
    const meta = await sharp(full).metadata();
    assert.equal(meta.format, "webp", `${file} must be WebP`);
    assert.ok(meta.width >= 400 && meta.height >= 400, `${file} too small: ${meta.width}x${meta.height}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Image map — new item IDs resolve to their local photos (demo only)
// ---------------------------------------------------------------------------
test("v6.1 demo image map covers the 4 new item IDs", () => {
  const src = read("src/lib/demo-menu-images.ts");
  const map = {
    "1e000000-0000-4000-8000-000000000039": "/demo-menu/soft-drink-cola.webp",
    "1e000000-0000-4000-8000-000000000040": "/demo-menu/energy-drink.webp",
    "1e000000-0000-4000-8000-000000000041": "/demo-menu/kunafa.webp",
    "1e000000-0000-4000-8000-000000000042": "/demo-menu/chocolate-cake.webp",
  };
  for (const [id, img] of Object.entries(map)) {
    assert.ok(src.includes(`"${id}": "${img}"`), `image map missing ${id} -> ${img}`);
    assert.ok(fs.existsSync(path.join(ROOT, "public", img)), `mapped image missing on disk: ${img}`);
  }
});
