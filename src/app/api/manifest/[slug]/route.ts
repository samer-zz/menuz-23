import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const normalizedSlug = slug?.trim().toLowerCase();

  let manifestId = "/";
  let appName = "مينوز | MENUZ — المنيو الرقمي الذكي";
  let shortName = "MENUZ";
  let description =
    "امسح.. اطلب.. واستمتع | القائمة الرقمية الذكية.. لتجربة فريدة";
  let startUrl = "/";
  let scope = "/";
  let themeColor = "#0B2D5B";
  let backgroundColor = "#040E21";
  let iconUrl192 = "/icons/icon-192.png";
  let iconUrl512 = "/icons/icon-512.png";

  if (normalizedSlug && normalizedSlug !== "default") {
    try {
      const supabase = await createServerSupabase();
      const { data: tenant } = await supabase
        .from("tenants")
        .select(
          "id, slug, name_ar, name_en, description, primary_color, background_color, logo_url, is_active"
        )
        .eq("slug", normalizedSlug)
        .maybeSingle();

      if (tenant && tenant.is_active) {
        const encodedSlug = encodeURIComponent(tenant.slug);
        // Immutable tenant UUID-based manifest ID prevents collisions across tenants
        manifestId = `/pwa/${tenant.id}`;
        scope = `/m/${encodedSlug}`;
        startUrl = `/m/${encodedSlug}?source=pwa&tid=${encodeURIComponent(tenant.id)}`;
        appName = `${tenant.name_ar} — منيو مينوز`;
        shortName = (tenant.name_en || tenant.name_ar).slice(0, 18);
        description =
          tenant.description ||
          `تصفح واطلب مباشرة من منيو ${tenant.name_ar} عبر مينوز`;
        themeColor = tenant.primary_color || "#0B2D5B";
        backgroundColor = tenant.background_color || "#040E21";

        const cacheBust = tenant.id.slice(0, 8);
        iconUrl192 = `/api/manifest/${encodedSlug}/icon?size=192&v=${cacheBust}`;
        iconUrl512 = `/api/manifest/${encodedSlug}/icon?size=512&v=${cacheBust}`;
      }
    } catch {
      // Fallback safely to root start_url
    }
  }

  const manifest = {
    id: manifestId,
    name: appName,
    short_name: shortName,
    description,
    start_url: startUrl,
    scope,
    display: "standalone",
    background_color: backgroundColor,
    theme_color: themeColor,
    orientation: "portrait-primary",
    dir: "rtl",
    lang: "ar",
    icons: [
      {
        src: iconUrl192,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: iconUrl192,
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: iconUrl512,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: iconUrl512,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };

  return NextResponse.json(manifest, {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
