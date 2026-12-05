import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { normalizeHexColor } from "@/lib/theme-colors";
import {
  buildTenantIconUrl,
  computeTenantAssetVersion,
} from "@/lib/pwa-version";

const SLUG_RE = /^[a-z0-9-]+$/;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim().toLowerCase();

  if (!slug || !SLUG_RE.test(slug)) {
    return NextResponse.json(
      {
        error: "tenant_not_found",
        message: "معرف المنيو غير صالح أو غير موجود",
      },
      {
        status: 404,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  }

  let tenant: {
    id: string;
    slug: string;
    name_ar: string;
    name_en: string | null;
    description: string | null;
    primary_color: string;
    accent_color?: string | null;
    background_color?: string | null;
    logo_url: string | null;
    is_active: boolean;
    updated_at?: string | null;
  } | null = null;

  try {
    const supabase = await createServerSupabase();
    const res = await supabase
      .from("tenants")
      .select(
        "id, slug, name_ar, name_en, description, primary_color, accent_color, background_color, logo_url, is_active, updated_at"
      )
      .eq("slug", slug)
      .maybeSingle();

    if (res.error) {
      return NextResponse.json(
        {
          error: "manifest_temporarily_unavailable",
          message: "تعذر تحميل بيانات التطبيق مؤقتاً",
        },
        {
          status: 503,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Retry-After": "5",
          },
        }
      );
    }

    tenant = res.data;
  } catch {
    return NextResponse.json(
      {
        error: "manifest_temporarily_unavailable",
        message: "تعذر الاتصال بخدمة البيانات مؤقتاً",
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
          "Retry-After": "5",
        },
      }
    );
  }

  if (!tenant) {
    return NextResponse.json(
      {
        error: "tenant_not_found",
        message: "هذا المنيو غير موجود",
      },
      {
        status: 404,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  }

  if (!tenant.is_active) {
    return NextResponse.json(
      {
        error: "tenant_inactive",
        installable: false,
        message: "هذا المنيو متوقف مؤقتاً ولا يمكن تثبيته حالياً",
      },
      {
        status: 403,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  }

  const encodedSlug = encodeURIComponent(tenant.slug);
  const versionToken = computeTenantAssetVersion({
    id: tenant.id,
    logo_url: tenant.logo_url,
    primary_color: tenant.primary_color,
    accent_color: tenant.accent_color ?? "#FF7A00",
    background_color: tenant.background_color ?? null,
    name_ar: tenant.name_ar,
    name_en: tenant.name_en,
    updated_at: tenant.updated_at ?? undefined,
  });

  const themeColor = normalizeHexColor(tenant.primary_color, "#0B2D5B");
  const backgroundColor = normalizeHexColor(
    tenant.background_color || tenant.primary_color,
    "#040E21"
  );

  const shortName = tenant.name_ar.trim().slice(0, 24) || tenant.slug;
  const fullName =
    tenant.name_en && tenant.name_en.trim()
      ? `${tenant.name_ar} | ${tenant.name_en.trim()}`
      : tenant.name_ar;

  const manifest = {
    id: `/pwa/${tenant.id}`,
    name: fullName,
    short_name: shortName,
    description:
      tenant.description?.trim() ||
      `المنيو الرقمي التفاعلي لـ ${tenant.name_ar}`,
    start_url: `/m/${encodedSlug}?source=pwa&tid=${encodeURIComponent(
      tenant.id
    )}`,
    scope: `/m/${encodedSlug}`,
    display: "standalone",
    orientation: "portrait",
    dir: "rtl",
    lang: "ar",
    background_color: backgroundColor,
    theme_color: themeColor,
    categories: ["food", "shopping", "lifestyle"],
    prefer_related_applications: false,
    icons: [
      {
        src: buildTenantIconUrl(tenant.slug, 192, versionToken, "any"),
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: buildTenantIconUrl(tenant.slug, 512, versionToken, "any"),
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: buildTenantIconUrl(tenant.slug, 192, versionToken, "maskable"),
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: buildTenantIconUrl(tenant.slug, 512, versionToken, "maskable"),
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };

  return new NextResponse(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
