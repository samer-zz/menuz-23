import type { Tenant } from "@/types/database";

/**
 * Deterministic FNV-1a 32-bit hash (works identically in Node SSR, Edge, and Browser).
 * Ensures every tenant icon & manifest URL automatically busts HTTP and Service Worker
 * caches the instant a tenant updates its logo, name, or brand colors.
 */
export function hashStringDeterministic(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function computeTenantAssetVersion(
  tenant: Partial<
    Pick<
      Tenant,
      | "id"
      | "logo_url"
      | "primary_color"
      | "accent_color"
      | "background_color"
      | "name_ar"
      | "name_en"
      | "is_active"
      | "updated_at"
    >
  >
): string {
  const raw = [
    tenant.id || "",
    tenant.logo_url || "no-logo",
    tenant.primary_color || "",
    tenant.accent_color || "",
    tenant.background_color || "",
    tenant.name_ar || "",
    tenant.name_en || "",
    tenant.is_active === false ? "suspended" : "active",
    tenant.updated_at || "",
    "v51",
  ].join("|");
  return hashStringDeterministic(raw);
}

export function buildTenantManifestUrl(
  slug: string,
  versionToken: string
): string {
  const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
  return `/api/manifest/${cleanSlug}?v=${encodeURIComponent(versionToken)}`;
}

export function buildTenantIconUrl(
  slug: string,
  size: 64 | 180 | 192 | 512,
  versionToken: string,
  purpose: "any" | "maskable" | "apple" | "favicon" = "any"
): string {
  const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
  return `/api/manifest/${cleanSlug}/icon?size=${size}&purpose=${purpose}&v=${encodeURIComponent(
    versionToken
  )}`;
}
