import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createServerSupabase } from "@/lib/supabase/server";
import { isAllowedStorageMediaUrl } from "@/lib/security";
import {
  contrastRatio,
  normalizeHexColor,
  pickReadableTextColor,
} from "@/lib/theme-colors";

const MAX_REMOTE_LOGO_BYTES = 4 * 1024 * 1024;
const ALLOWED_SIZES = new Set([64, 180, 192, 512]);
const SLUG_RE = /^[a-z0-9-]+$/;

type IconPurpose = "any" | "maskable" | "apple" | "favicon";

function hexToRgba(hex: string): { r: number; g: number; b: number; alpha: number } {
  const clean = normalizeHexColor(hex, "#0B2D5B").replace("#", "");
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
    alpha: 1,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function renderTenantMonogramPng(
  size: number,
  bgHex: string,
  accentHex: string,
  nameAr: string,
  nameEn: string | null
): Promise<Buffer> {
  const bg = normalizeHexColor(bgHex, "#0B2D5B");
  const accent = normalizeHexColor(accentHex, "#FF7A00");
  const fg = pickReadableTextColor(bg);
  const rawLabel = (nameEn?.trim() || nameAr.trim() || "M")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();
  const initial = (rawLabel.slice(0, 2) || "M").toUpperCase();
  const fontSize = Math.round(size * 0.4);
  const strokeW = Math.max(2, Math.round(size * 0.03));
  const inset = Math.round(size * 0.12);
  const rectSize = size - inset * 2;
  const rx = Math.round(size * 0.22);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" fill="${bg}"/>
    <rect x="${inset}" y="${inset}" width="${rectSize}" height="${rectSize}" rx="${rx}" fill="none" stroke="${accent}" stroke-opacity="0.55" stroke-width="${strokeW}"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${fg}" font-family="system-ui, -apple-system, Segoe UI, Arial, sans-serif" font-weight="800" font-size="${fontSize}">${escapeXml(
      initial
    )}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).png({ compressionLevel: 8 }).toBuffer();
}

async function resolveLogoBuffer(logoUrl: string): Promise<Buffer | null> {
  const trimmed = logoUrl.trim();
  if (!trimmed || !isAllowedStorageMediaUrl(trimmed)) return null;

  if (trimmed.startsWith("/")) {
    const normalizedRel = path.posix
      .normalize(trimmed)
      .replace(/^(\.\.(\/|\\|$))+/, "");
    if (
      !normalizedRel.startsWith("/branding/") &&
      !normalizedRel.startsWith("/icons/")
    ) {
      return null;
    }
    const localPath = path.join(process.cwd(), "public", normalizedRel);
    const resolvedRoot = path.join(process.cwd(), "public");
    if (!localPath.startsWith(resolvedRoot)) return null;
    return fs.readFile(localPath);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(trimmed, {
      signal: controller.signal,
      redirect: "error",
      headers: { Accept: "image/*" },
    });
    if (!res.ok) return null;

    const declaredLength = Number(res.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_REMOTE_LOGO_BYTES) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_REMOTE_LOGO_BYTES) {
      return null;
    }
    return Buffer.from(arrayBuf);
  } finally {
    clearTimeout(timeout);
  }
}

function getInnerLogoSize(size: number, purpose: IconPurpose): number {
  if (purpose === "maskable") {
    // 68% guarantees wide/tall/square logos remain 100% inside Android's 80% safe-zone circle/squircle
    return Math.max(16, Math.round(size * 0.68));
  }
  if (purpose === "apple") {
    return Math.max(16, Math.round(size * 0.8));
  }
  if (purpose === "favicon") {
    return Math.max(16, Math.round(size * 0.86));
  }
  return Math.max(16, Math.round(size * 0.82));
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim().toLowerCase();

  const rawSize = Number(request.nextUrl.searchParams.get("size") ?? "192");
  const size = ALLOWED_SIZES.has(rawSize) ? rawSize : 192;

  const rawPurpose = (
    request.nextUrl.searchParams.get("purpose") ?? "any"
  ).toLowerCase();
  const purpose: IconPurpose =
    rawPurpose === "maskable" ||
    rawPurpose === "apple" ||
    rawPurpose === "favicon"
      ? rawPurpose
      : "any";

  const hasVersionParam = Boolean(request.nextUrl.searchParams.get("v"));

  if (!slug || !SLUG_RE.test(slug)) {
    return NextResponse.json(
      { error: "tenant_not_found" },
      {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  let tenant: {
    id: string;
    slug: string;
    name_ar: string;
    name_en: string | null;
    logo_url: string | null;
    primary_color: string;
    accent_color: string;
    background_color?: string | null;
    is_active: boolean;
  } | null = null;

  try {
    const supabase = await createServerSupabase();
    const res = await supabase
      .from("tenants")
      .select(
        "id, slug, name_ar, name_en, logo_url, primary_color, accent_color, background_color, is_active"
      )
      .eq("slug", slug)
      .maybeSingle();

    if (res.error) {
      return NextResponse.json(
        { error: "icon_temporarily_unavailable" },
        {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }
    tenant = res.data;
  } catch {
    return NextResponse.json(
      { error: "icon_temporarily_unavailable" },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  if (!tenant) {
    return NextResponse.json(
      { error: "tenant_not_found" },
      {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  const brandBgHex = normalizeHexColor(
    tenant.background_color || tenant.primary_color,
    "#0B2D5B"
  );
  const brandAccentHex = normalizeHexColor(tenant.accent_color, "#FF7A00");

  const cacheHeader = hasVersionParam
    ? "public, max-age=31536000, immutable"
    : "public, max-age=0, must-revalidate";

  if (tenant.logo_url) {
    try {
      const input = await resolveLogoBuffer(tenant.logo_url);
      if (input) {
        const innerSize = getInnerLogoSize(size, purpose);

        // Preserve 100% of the logo without cropping (fit: "contain")
        const fittedLogo = await sharp(input, {
          failOn: "none",
          limitInputPixels: 25_000_000,
        })
          .rotate()
          .resize(innerSize, innerSize, {
            fit: "contain",
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          })
          .ensureAlpha()
          .png()
          .toBuffer();

        // Choose optimal uncropped canvas background:
        // - If logo is opaque (e.g. JPEG / solid WebP), sample top-left pixel so padding blends seamlessly
        // - If logo has transparency, verify contrast against brandBgHex and switch to white/navy if needed
        const { data: rawPixels, info } = await sharp(fittedLogo)
          .raw()
          .toBuffer({ resolveWithObject: true });

        // Compute visible pixel average color & check corner opacity
        let visR = 0;
        let visG = 0;
        let visB = 0;
        let visCount = 0;
        let transparentPixels = 0;
        const totalPixels = info.width * info.height;

        for (let idx = 0; idx < rawPixels.length; idx += 4) {
          const a = rawPixels[idx + 3];
          if (a < 200) {
            transparentPixels++;
          }
          if (a > 40) {
            visR += rawPixels[idx];
            visG += rawPixels[idx + 1];
            visB += rawPixels[idx + 2];
            visCount++;
          }
        }

        let canvasHex = brandBgHex;
        const transparencyRatio = transparentPixels / Math.max(1, totalPixels);

        if (transparencyRatio < 0.02) {
          // Solid rectangular logo (e.g. white or colored background): sample actual logo corner pixels
          // Find first non-transparent pixel along outer border of resized logo
          let sampledHex: string | null = null;
          for (let idx = 0; idx < rawPixels.length; idx += 4) {
            if (rawPixels[idx + 3] >= 240) {
              sampledHex = rgbToHex(
                rawPixels[idx],
                rawPixels[idx + 1],
                rawPixels[idx + 2]
              );
              break;
            }
          }
          if (sampledHex) {
            canvasHex = sampledHex;
          }
        } else if (visCount > 0) {
          const avgLogoHex = rgbToHex(
            visR / visCount,
            visG / visCount,
            visB / visCount
          );
          if (contrastRatio(avgLogoHex, canvasHex) < 2.4) {
            const whiteContrast = contrastRatio(avgLogoHex, "#FFFFFF");
            const darkContrast = contrastRatio(avgLogoHex, "#0B192C");
            canvasHex = whiteContrast >= darkContrast ? "#FFFFFF" : "#0B192C";
          }
        }

        const offset = Math.floor((size - innerSize) / 2);
        const pngBuffer = await sharp({
          create: {
            width: size,
            height: size,
            channels: 4,
            background: hexToRgba(canvasHex),
          },
        })
          .composite([{ input: fittedLogo, top: offset, left: offset }])
          .png({ compressionLevel: 8 })
          .toBuffer();

        return new NextResponse(new Uint8Array(pngBuffer), {
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": cacheHeader,
          },
        });
      }
    } catch {
      // Fall through to tenant-specific monogram icon (never generic MENUZ icon)
    }
  }

  const monogramBuffer = await renderTenantMonogramPng(
    size,
    brandBgHex,
    brandAccentHex,
    tenant.name_ar,
    tenant.name_en
  );

  return new NextResponse(new Uint8Array(monogramBuffer), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": cacheHeader,
    },
  });
}
