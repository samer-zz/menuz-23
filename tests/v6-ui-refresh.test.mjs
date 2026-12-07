import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import ts from "typescript";
import sharp from "sharp";
import QRCode from "qrcode";
import jsQR from "jsqr";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function loadTsModule(relPath) {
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
    if (specifier.startsWith("@/")) {
      const targetRel = path.join("src", specifier.slice(2) + ".ts");
      if (fs.existsSync(path.join(ROOT, targetRel))) {
        return loadTsModule(targetRel);
      }
    }
    return require(specifier);
  };
  new Function("exports", "require", "module", outputText)(
    mod.exports,
    customRequire,
    mod
  );
  return mod.exports;
}

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

// ---------------------------------------------------------------------------
// 1. Demo menu migration — scoped, guarded and re-runnable
// ---------------------------------------------------------------------------
test("v6 migration 010 rebuilds ONLY the platform demo menu, guarded and re-runnable", () => {
  const sql = read("supabase/migrations/010_demo_menu_refresh.sql");

  // Guard: aborts unless the demo tenant is positively identified.
  assert.match(sql, /slug = 'demo' and is_demo = true/);
  assert.match(sql, /raise exception/);

  // Destructive statements must be scoped to the demo tenant variable.
  const deletes = sql.match(/delete from public\.\w+[^\n;]*/g) || [];
  assert.ok(deletes.length >= 2, "expected scoped deletes for items + categories");
  for (const stmt of deletes) {
    assert.match(stmt, /where tenant_id = v_tenant/, `unscoped delete: ${stmt}`);
  }

  // No schema damage, no cross-tenant writes (ignore explanatory comments).
  const executable = sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  assert.ok(!/drop\s+table|truncate\s+table|alter\s+table\s+public\.tenants/i.test(executable));
  assert.ok(!/tenant_id\s*=\s*'[0-9a-f-]{36}'\s*(and|;)/i.test(executable));
  assert.ok(!/indomito|alwaleed|frieszone|doner/i.test(executable));

  // Rich, varied showcase: 10 categories, 38 items, all with local photos.
  const categoryIds = new Set(sql.match(/0e000000-0000-4000-8000-\d{12}/g) || []);
  assert.equal(categoryIds.size, 10, "expected 10 demo categories");
  const itemIds = new Set(sql.match(/1e000000-0000-4000-8000-\d{12}/g) || []);
  assert.equal(itemIds.size, 38, "expected 38 demo items");

  const imageRefs = [...sql.matchAll(/'(\/demo-menu\/[a-z0-9-]+\.webp)'/g)].map(
    (m) => m[1]
  );
  assert.equal(imageRefs.length, 38, "every demo item must carry a local photo");
  for (const ref of new Set(imageRefs)) {
    assert.ok(
      fs.existsSync(path.join(ROOT, "public", ref)),
      `missing bundled photo ${ref}`
    );
    assert.ok(
      fs.statSync(path.join(ROOT, "public", ref)).size < 250_000,
      `${ref} exceeds 250KB budget`
    );
  }

  // Feature coverage expected from the showcase (sizes / modifiers / states).
  assert.match(sql, /variants/);
  assert.match(sql, /modifier_groups/);
  assert.match(sql, /array\['unavailable'\]/);
  assert.match(sql, /is_available,\s*\n?\s*false|false, false, 0, array\['unavailable'\]/);
});

// ---------------------------------------------------------------------------
// 2. Menu footer — wallets, tenant info, socials, install, MENUZ, admin entry
// ---------------------------------------------------------------------------
test("v6 menu footer exposes wallets, tenant info, socials, install, MENUZ home and admin entry", () => {
  const src = read("src/components/menu/public-menu-client.tsx");

  // أ. المحافظ الإلكترونية — provider, holder, full number, real copy action.
  assert.ok(src.includes("المحافظ الإلكترونية"));
  assert.ok(src.includes("نسخ رقم محفظة"));
  assert.ok(src.includes("باسم: {w.account_number}") === false); // holder uses its own field
  assert.ok(src.includes("باسم: {w.account_name}"));
  assert.match(src, /dir="ltr"[\s\S]{0,120}break-all/, "wallet numbers must render LTR without clipping");
  assert.ok(!src.includes("بوابة الدفع"), "wallets must not be presented as a payment gateway");

  // ب. بيانات الجهة — clear labelled rows, not an icon blob.
  assert.ok(src.includes("menu-footer-tenant-heading"));
  assert.ok(src.includes("liveTenant.description"));
  assert.ok(src.includes("liveTenant.address"));
  assert.ok(src.includes("liveTenant.phone"));

  // ج. السوشيال — icon + platform name + stored handle only.
  assert.ok(src.includes("SOCIAL_PLATFORM_LABELS"));
  assert.ok(src.includes("buildSocialProfileUrl"));
  assert.ok(src.includes("isTrustedHost"), "external links must be host-validated");

  // د. تثبيت التطبيق — real install button in the footer.
  const footerIdx = src.indexOf("BOTTOM FOOTER");
  const footer = src.slice(footerIdx);
  assert.ok(footer.includes("PwaInstallButton"));
  assert.ok(footer.includes('label="تثبيت التطبيق"'));

  // هـ. توقيع منيوز + زر الصفحة الرئيسية + الحقوق بسنة محدثة.
  assert.ok(footer.includes("امسح.. اطلب.. واستمتع"));
  assert.ok(footer.includes('href="/"'));
  assert.ok(footer.includes("الصفحة الرئيسية"));
  assert.ok(footer.includes("فكرة وتصميم وبرمجة شركة سامرز للحلول الذكية"));
  assert.ok(footer.includes("new Date().getFullYear()"), "copyright year must be dynamic");

  // و. دخول الإدارة — quiet lock link to /login with an accessible name.
  assert.match(
    footer,
    /href="\/login"[\s\S]{0,200}aria-label="دخول لوحة الإدارة"|aria-label="دخول لوحة Administration"/,
    "admin entry must be an accessible /login link"
  );
  assert.ok(footer.includes('<Lock className="w-3.5 h-3.5"'));
  assert.match(footer, /min-h-\[44px\]/, "admin link needs a comfortable tap target");
});

// ---------------------------------------------------------------------------
// 3. Menu top bar — prominent MENUZ platform mark, visually separated
// ---------------------------------------------------------------------------
test("v6 menu header gives the MENUZ mark a larger, labelled home link", () => {
  const src = read("src/components/menu/public-menu-client.tsx");
  const topBar = src.slice(src.indexOf("Top Utility Bar"), src.indexOf("Notifications Bell Trigger"));
  assert.match(topBar, /<MenuzLogo forceTheme="dark" height=\{2[4-9]\}|<MenuzLogo forceTheme="dark" height=\{3\d\}/,
    "MENUZ logo in the top bar should be at least 24px tall");
  assert.ok(topBar.includes('aria-label="العودة إلى منصة مينوز"'));
  // Tenant identity stays separate (hero block below).
  assert.ok(src.includes("Restaurant Identity"));
});

// ---------------------------------------------------------------------------
// 4. Offers strip — accessible, shows real terms, no autoplay required
// ---------------------------------------------------------------------------
test("v6 offers strip is keyboard-reachable and shows real offer terms", () => {
  const src = read("src/components/menu/public-menu-client.tsx");
  const strip = src.slice(
    src.indexOf("SCHEDULED OFFERS STRIP"),
    src.indexOf("FEATURED ITEMS CAROUSEL")
  );
  assert.ok(strip.includes('role="region"'));
  assert.ok(strip.includes('aria-label="عروض المنيو النشطة"'));
  assert.ok(strip.includes("tabIndex={0}"), "horizontal strip must be focusable");
  assert.ok(strip.includes("offer.discount_text"), "show stored discount text when present");
  assert.ok(strip.includes("formatOfferEndDate"), "show validity end date when present");
  assert.ok(!/setInterval|autoPlay|animate-marquee/i.test(strip), "offers must not auto-scroll");
});

// ---------------------------------------------------------------------------
// 5. Platform PWA icons — correct brand mark, right sizes, no photo mix-ups
// ---------------------------------------------------------------------------
test("v6 platform icons are the MENUZ mark at declared sizes and never demo photos", async () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  for (const icon of manifest.icons) {
    const file = path.join(ROOT, "public", icon.src);
    assert.ok(fs.existsSync(file), `manifest icon missing: ${icon.src}`);
    const meta = await sharp(file).metadata();
    const declared = Number(icon.sizes.split("x")[0]);
    assert.equal(meta.width, declared, `${icon.src} width mismatch`);
    assert.equal(meta.height, declared, `${icon.src} height mismatch`);
    assert.equal(meta.format, "png");

    // Navy-dominant canvas (blue channel clearly above red) — a food photo would not be.
    const { data, info } = await sharp(file)
      .resize(24, 24)
      .raw()
      .toBuffer({ resolveWithObject: true });
    let r = 0;
    let b = 0;
    const n = info.width * info.height;
    for (let i = 0; i < data.length; i += info.channels) {
      r += data[i];
      b += data[i + 2];
    }
    assert.ok(b > r * 1.5, `${icon.src} does not look like the navy MENUZ mark`);
  }

  // Icons must never be byte-identical to any demo food photo.
  const iconHashes = new Set(
    fs.readdirSync(path.join(ROOT, "public/icons")).map((f) =>
      crypto
        .createHash("sha1")
        .update(fs.readFileSync(path.join(ROOT, "public/icons", f)))
        .digest("hex")
    )
  );
  for (const f of fs.readdirSync(path.join(ROOT, "public/demo-menu"))) {
    const h = crypto
      .createHash("sha1")
      .update(fs.readFileSync(path.join(ROOT, "public/demo-menu", f)))
      .digest("hex");
    assert.ok(!iconHashes.has(h), `icon collides with demo photo ${f}`);
  }
});

// ---------------------------------------------------------------------------
// 6. QR readability — decodes even with the centered logo badge (level H)
// ---------------------------------------------------------------------------
test("v6 QR codes decode with jsQR, including with a centered logo badge", () => {
  const url = "https://menuz-23.vercel.app/m/demo";
  const qr = QRCode.create(url, { errorCorrectionLevel: "H" });
  const size = qr.modules.size;
  const scale = 8;
  const quiet = 4;
  const dim = (size + quiet * 2) * scale;

  function render(overlayLogo) {
    const px = new Uint8ClampedArray(dim * dim * 4).fill(255);
    const paint = (x0, y0, w, h, [rr, gg, bb]) => {
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          const i = (y * dim + x) * 4;
          px[i] = rr;
          px[i + 1] = gg;
          px[i + 2] = bb;
          px[i + 3] = 255;
        }
      }
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (qr.modules.data[y * size + x]) {
          paint((x + quiet) * scale, (y + quiet) * scale, scale, scale, [11, 45, 91]);
        }
      }
    }
    if (overlayLogo) {
      const badge = Math.floor(dim * 0.18);
      const x0 = Math.floor((dim - badge) / 2);
      const y0 = Math.floor((dim - badge) / 2);
      paint(x0, y0, badge, badge, [255, 255, 255]);
      paint(x0 + 4, y0 + 4, badge - 8, badge - 8, [255, 122, 0]);
    }
    return px;
  }

  const plain = jsQR(render(false), dim, dim);
  assert.ok(plain, "clean QR must decode");
  assert.equal(plain.data, url);

  const withLogo = jsQR(render(true), dim, dim);
  assert.ok(withLogo, "QR with centered logo badge must still decode at level H");
  assert.equal(withLogo.data, url);

  // The production generator must keep using level H + dark-on-light colors.
  const modal = read("src/components/dashboard/qr-generator-modal.tsx");
  assert.ok((modal.match(/errorCorrectionLevel:\s*"H"/g) || []).length >= 2);
});

// ---------------------------------------------------------------------------
// 7. Version isolation — SW cache bump, route scope, reduced motion
// ---------------------------------------------------------------------------
test("v6 bumps the service worker cache version and keeps old-cache cleanup", () => {
  const sw = read("public/sw.js");
  assert.match(sw, /const CACHE_VERSION = "menuz-v6\.0\.0"/);
  assert.match(sw, /caches\.delete\(key\)/, "activate must drop previous version caches");
});

test("v6 respects prefers-reduced-motion in global styles", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /scroll-behavior: auto/);
});

test("v6 homepage keeps working routes and drops stale version badges", () => {
  const src = read("src/components/marketing/landing-view.tsx");
  assert.ok(!/v5\.1/.test(src), "stale version badges should be gone");
  for (const href of ["/contact?trial=1", "/services", "/about"]) {
    assert.ok(src.includes(`href="${href}"`), `missing working link ${href}`);
  }
  assert.ok(src.includes("handleOpenDemo"));
  // v3-inspired section chips + signature fold pattern retained.
  assert.ok(src.includes("menuz-fold-pattern"));
  assert.match(src, /rounded-full text-xs font-bold bg-brand-orange\/15/);
});

test("v6 demo data and homepage carry no fake discount claims", () => {
  const sql = read("supabase/migrations/010_demo_menu_refresh.sql");
  // No crossed-out "was" prices baked into the demo menu rows.
  assert.ok(!/2200,\s*2500/.test(sql) && !/2600,\s*3000/.test(sql));
  assert.ok(
    /2200, null, '\/demo-menu\/burger-cheese\.webp'/.test(sql) &&
      /2600, null, '\/demo-menu\/pizza-pepperoni\.webp'/.test(sql)
  );
  // No invented percentage discounts or stale version promo copy.
  assert.ok(!/limited_offer/.test(sql));
  assert.ok(!/وفر\s*\d+\s*%/i.test(sql));
  assert.ok(!/v3\.0/.test(sql));
  assert.match(sql, /discount_text = 'سعر موحد'/);

  // Homepage preview must not show a struck-through original price either.
  const landing = read("src/components/marketing/landing-view.tsx");
  assert.ok(!/originalPrice:\s*\d/.test(landing));
});

test("v6 internal hrefs used by the menu page resolve to real routes", () => {
  const src = read("src/components/menu/public-menu-client.tsx");
  const hrefs = [...src.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 3, "expected internal links in the menu client");
  for (const raw of new Set(hrefs)) {
    const clean = raw.split("?")[0].split("#")[0];
    if (clean.startsWith("/m/")) {
      assert.ok(fs.existsSync(path.join(ROOT, "src/app/m/[slug]/page.tsx")));
      continue;
    }
    const page = clean === "/" ? "src/app/page.tsx" : `src/app${clean}/page.tsx`;
    assert.ok(fs.existsSync(path.join(ROOT, page)), `dead link: ${raw}`);
  }
});
