import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { PublicMenuClient } from "@/components/menu/public-menu-client";
import {
  buildTenantIconUrl,
  buildTenantManifestUrl,
  computeTenantAssetVersion,
} from "@/lib/pwa-version";
import type {
  Category,
  MenuItem,
  Offer,
  Tenant,
  TenantNotification,
  Wallet,
} from "@/types/database";

export const dynamic = "force-dynamic";

const PUBLIC_TENANT_COLUMNS =
  "id, slug, name_ar, name_en, story, description, address, phone, whatsapp, instagram, facebook, tiktok, has_delivery, delivery_note, logo_url, cover_url, primary_color, accent_color, background_color, card_color, text_color, button_text_color, currency, timezone, is_active, is_demo, updated_at";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = (rawSlug ?? "").trim().toLowerCase();
  if (!slug) {
    return { title: "منيو رقمي | مينوز", manifest: null };
  }

  const supabase = await createServerSupabase();
  const { data: tenant } = await supabase
    .from("tenants")
    .select(
      "id, slug, name_ar, name_en, description, logo_url, cover_url, primary_color, accent_color, background_color, is_active, updated_at"
    )
    .eq("slug", slug)
    .maybeSingle();

  if (!tenant || !tenant.is_active) {
    return {
      title: "منيو رقمي | مينوز",
      manifest: null,
    };
  }

  const versionToken = computeTenantAssetVersion({
    id: tenant.id,
    logo_url: tenant.logo_url,
    primary_color: tenant.primary_color,
    accent_color: tenant.accent_color,
    background_color: tenant.background_color ?? null,
    name_ar: tenant.name_ar,
    name_en: tenant.name_en,
    updated_at: tenant.updated_at ?? undefined,
  });

  const title = tenant.name_en
    ? `${tenant.name_ar} (${tenant.name_en}) | منيو رقمي`
    : `${tenant.name_ar} | منيو رقمي`;

  const description =
    tenant.description ||
    `تصفح قائمة الطعام واطلب مباشرة من ${tenant.name_ar} عبر WhatsApp أو SMS على منصة مينوز MENUZ`;

  return {
    title,
    description,
    manifest: buildTenantManifestUrl(tenant.slug, versionToken),
    appleWebApp: {
      capable: true,
      title: tenant.name_ar,
      statusBarStyle: "black-translucent",
    },
    icons: {
      icon: [
        {
          url: buildTenantIconUrl(tenant.slug, 64, versionToken, "favicon"),
          sizes: "64x64",
          type: "image/png",
        },
        {
          url: buildTenantIconUrl(tenant.slug, 192, versionToken, "any"),
          sizes: "192x192",
          type: "image/png",
        },
        {
          url: buildTenantIconUrl(tenant.slug, 512, versionToken, "any"),
          sizes: "512x512",
          type: "image/png",
        },
      ],
      apple: [
        {
          url: buildTenantIconUrl(tenant.slug, 180, versionToken, "apple"),
          sizes: "180x180",
          type: "image/png",
        },
      ],
    },
    openGraph: {
      title,
      description,
      images: tenant.cover_url
        ? [tenant.cover_url]
        : tenant.logo_url
          ? [tenant.logo_url]
          : ["/branding/menuz_brand_showcase.png"],
    },
  };
}

export default async function PublicMenuPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = (rawSlug ?? "").trim().toLowerCase();
  if (!slug) {
    notFound();
  }
  if (rawSlug !== slug) {
    redirect(`/m/${encodeURIComponent(slug)}`);
  }

  const supabase = await createServerSupabase();

  const { data: activeTenantData } = await supabase
    .from("tenants")
    .select(PUBLIC_TENANT_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();

  if (!activeTenantData) {
    // Check safely on server whether this slug exists in a suspended state
    const admin = createAdminSupabase();
    const { data: suspendedData } = await admin
      .from("tenants")
      .select(
        "id, slug, name_ar, name_en, logo_url, primary_color, accent_color, currency, timezone, is_active, is_demo, suspended_message, updated_at"
      )
      .eq("slug", slug)
      .maybeSingle();

    if (!suspendedData) {
      notFound();
    }

    const sanitizedSuspendedTenant: Tenant = {
      id: suspendedData.id,
      slug: suspendedData.slug,
      name_ar: suspendedData.name_ar,
      name_en: suspendedData.name_en,
      story: null,
      description: null,
      address: null,
      phone: null,
      whatsapp: null,
      instagram: null,
      facebook: null,
      tiktok: null,
      has_delivery: false,
      delivery_note: null,
      logo_url: suspendedData.logo_url,
      cover_url: null,
      primary_color: suspendedData.primary_color,
      accent_color: suspendedData.accent_color,
      currency: suspendedData.currency,
      timezone: suspendedData.timezone || "Asia/Aden",
      is_active: false,
      is_demo: Boolean(suspendedData.is_demo),
      suspended_message:
        suspendedData.suspended_message ||
        "نعتذر، هذا المنيو متوقف مؤقتاً للصيانة والتحديث.",
      created_at: "",
      updated_at: suspendedData.updated_at || "",
    };

    return (
      <PublicMenuClient
        tenant={sanitizedSuspendedTenant}
        categories={[]}
        items={[]}
        offers={[]}
        wallets={[]}
        initialNotifications={[]}
      />
    );
  }

  const tenant = {
    ...(activeTenantData as Omit<Tenant, "suspended_message" | "created_at">),
    suspended_message: "",
    created_at: "",
  } as Tenant;

  if (!tenant.is_active) {
    return (
      <PublicMenuClient
        tenant={tenant}
        categories={[]}
        items={[]}
        offers={[]}
        wallets={[]}
        initialNotifications={[]}
      />
    );
  }

  const nowIso = new Date().toISOString();

  const [catsRes, itemsRes, offersRes, walletsRes, notifRes] =
    await Promise.all([
      supabase
        .from("categories")
        .select("*")
        .eq("tenant_id", tenant.id)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("menu_items")
        .select("*")
        .eq("tenant_id", tenant.id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("offers")
        .select("*")
        .eq("tenant_id", tenant.id)
        .eq("is_active", true)
        .order("created_at", { ascending: false }),
      supabase
        .from("wallets")
        .select("*")
        .eq("tenant_id", tenant.id)
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("notifications")
        .select("*")
        .eq("tenant_id", tenant.id)
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const dueNotifications = (
    (notifRes.data as TenantNotification[]) ?? []
  ).filter(
    (n) =>
      !n.scheduled_for || new Date(n.scheduled_for).getTime() <= Date.now()
  );

  return (
    <PublicMenuClient
      tenant={tenant}
      categories={(catsRes.data as Category[]) ?? []}
      items={(itemsRes.data as MenuItem[]) ?? []}
      offers={(offersRes.data as Offer[]) ?? []}
      wallets={(walletsRes.data as Wallet[]) ?? []}
      initialNotifications={dueNotifications}
    />
  );
}
