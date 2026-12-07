import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import sharp from "sharp";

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

function withBrowserGlobals({ navigator, document }, run) {
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: navigator,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: document,
  });
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (oldNavigator) {
        Object.defineProperty(globalThis, "navigator", oldNavigator);
      } else {
        delete globalThis.navigator;
      }
      if (oldDocument) {
        Object.defineProperty(globalThis, "document", oldDocument);
      } else {
        delete globalThis.document;
      }
    });
}

test("Demo menu photography is local, item-scoped, and optimized WebP", async () => {
  const { getMenuItemImageUrl } = loadTsModule("src/lib/demo-menu-images.ts");
  const catalog = [
    ["5e947997-e002-4d3e-b1db-32da20d5cc7e", "/demo-menu/burger-classic.webp"],
    ["acca82e8-6bf3-4eb1-b47d-d276313e5ca1", "/demo-menu/mango-juice.webp"],
    ["0db127ee-8030-45a0-b1d9-e10db9712211", "/demo-menu/cheesecake-berries.webp"],
    ["2b34e2cf-05b5-4568-90cc-c341170a5968", "/demo-menu/hibiscus-tea.webp"],
    ["3bc7f00b-4bd7-47f1-bc91-a013fb8cddf3", "/demo-menu/french-fries.webp"],
    ["5942e19a-0cf2-4d22-82fa-7047e1ad7415", "/demo-menu/jalapeno-cheese-fries.webp"],
    ["fb6726b5-27e5-420b-aade-2e4f1e890efe", "/demo-menu/ramen-noodles.webp"],
  ];

  for (const [id, url] of catalog) {
    const imageUrl = getMenuItemImageUrl(
      { id, image_url: "https://example.invalid/original.jpg" },
      "DEMO"
    );
    assert.equal(imageUrl, url);
    const imagePath = path.join(ROOT, "public", imageUrl.slice(1));
    assert.ok(fs.existsSync(imagePath), `Missing demo image ${imageUrl}`);
    const metadata = await sharp(imagePath).metadata();
    assert.equal(metadata.format, "webp");
    assert.ok(metadata.width <= 1200 && metadata.height <= 1000);
  }

  const remoteImage = "https://example.invalid/customer-menu.jpg";
  assert.equal(
    getMenuItemImageUrl({ id: catalog[0][0], image_url: remoteImage }, "restaurant-a"),
    remoteImage,
    "Customer-provided menu photos must not be replaced by demo assets"
  );
  assert.equal(
    getMenuItemImageUrl({ id: "unknown-demo-item", image_url: remoteImage }, "demo"),
    remoteImage,
    "Unknown demo items keep their own configured image as a safe fallback"
  );

  const { isSafePrewarmImageUrl } = loadTsModule("src/lib/offline-store.ts");
  assert.equal(
    isSafePrewarmImageUrl("/demo-menu/burger-classic.webp").safe,
    true,
    "Optimized same-origin demo photos must remain eligible for offline prewarming"
  );

  const images = fs.readdirSync(path.join(ROOT, "public/demo-menu"));
  assert.ok(images.length >= 25, "Expected a varied local demo photo set");
  for (const name of images) {
    assert.match(name, /\.webp$/);
    assert.ok(
      fs.statSync(path.join(ROOT, "public/demo-menu", name)).size < 250_000,
      `${name} should remain lightweight for mobile menus`
    );
  }
});

test("PWA standalone route matching keeps platform and tenant installs separate", () => {
  const { matchesPwaRouteScope } = loadTsModule("src/lib/pwa-scope.ts");

  assert.equal(matchesPwaRouteScope("/", undefined), true);
  assert.equal(matchesPwaRouteScope("/contact", undefined), true);
  assert.equal(matchesPwaRouteScope("/m/demo", undefined), false);
  assert.equal(matchesPwaRouteScope("/m/demo/checkout", undefined), false);
  assert.equal(matchesPwaRouteScope("/m/demo", "DEMO"), true);
  assert.equal(matchesPwaRouteScope("/m/demo/checkout", "demo"), true);
  assert.equal(matchesPwaRouteScope("/m/other", "demo"), false);
  assert.equal(matchesPwaRouteScope("/m/demo-plus", "demo"), false);
  assert.equal(matchesPwaRouteScope("/m/", undefined), true);
  assert.equal(matchesPwaRouteScope("/m/demo", "   "), false);
});

test("Clipboard copy reports success and falls back when async permission is denied", async () => {
  const { copyTextToClipboard } = loadTsModule("src/lib/clipboard.ts");
  let writeCalls = 0;
  await withBrowserGlobals(
    {
      navigator: {
        clipboard: {
          async writeText(value) {
            writeCalls += 1;
            assert.equal(value, "copy me");
          },
        },
      },
      document: {},
    },
    async () => {
      assert.equal(await copyTextToClipboard("copy me"), true);
      assert.equal(writeCalls, 1);
    }
  );

  let appended = 0;
  let removed = 0;
  let command = "";
  const field = {
    value: "",
    readOnly: false,
    style: {},
    setAttribute() {},
    focus() {},
    select() {},
    remove() {
      removed += 1;
    },
  };
  const fallbackDocument = {
    createElement(tag) {
      assert.equal(tag, "textarea");
      return field;
    },
    body: {
      appendChild(element) {
        appended += 1;
        assert.equal(element.value, "copy me");
      },
    },
    execCommand(name) {
      command = name;
      return true;
    },
  };
  await withBrowserGlobals(
    {
      navigator: {
        clipboard: {
          async writeText() {
            throw new Error("permission denied");
          },
        },
      },
      document: fallbackDocument,
    },
    async () => {
      assert.equal(await copyTextToClipboard("copy me"), true);
    }
  );
  assert.equal(appended, 1);
  assert.equal(removed, 1);
  assert.equal(command, "copy");
});

test("Clipboard copy fails safely and cleans up the fallback field", async () => {
  const { copyTextToClipboard } = loadTsModule("src/lib/clipboard.ts");
  let removed = 0;
  const field = {
    value: "",
    readOnly: false,
    style: {},
    setAttribute() {},
    focus() {},
    select() {},
    remove() {
      removed += 1;
    },
  };
  const doc = {
    createElement: () => field,
    body: { appendChild() {} },
    execCommand: () => false,
  };
  await withBrowserGlobals(
    { navigator: {}, document: doc },
    async () => {
      assert.equal(await copyTextToClipboard(""), false);
      assert.equal(await copyTextToClipboard("not copied"), false);
    }
  );
  assert.equal(removed, 1);
});

test("Marketing footer uses real contact details and routes that exist", () => {
  const footer = fs.readFileSync(
    path.join(ROOT, "src/components/layout/footer.tsx"),
    "utf8"
  );
  const dictionary = fs.readFileSync(
    path.join(ROOT, "src/lib/i18n/ar.ts"),
    "utf8"
  );
  assert.match(footer, /wa\.me\/\$\{arDictionary\.brand\.supportWhatsapp\}/);
  assert.match(footer, /instagram\.com\/\$\{instagram/);
  assert.match(dictionary, /supportWhatsapp:\s*"967776951100"/);
  assert.match(dictionary, /instagram:\s*"menuz\.app"/);

  for (const route of ["about", "services", "faq", "contact", "login"]) {
    assert.ok(fs.existsSync(path.join(ROOT, `src/app/${route}/page.tsx`)), route);
  }
  assert.match(footer, /href:\s*"\/m\/demo"/);
  assert.doesNotMatch(footer, /href:\s*"\/admin(?:\/|"|\?)/);
});
