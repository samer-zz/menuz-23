/** Match an installed MENUZ PWA to its route scope. */
export function matchesPwaRouteScope(
  pathname: string,
  tenantSlug?: string
): boolean {
  const currentPath = pathname.trim().toLowerCase() || "/";

  if (!tenantSlug) {
    // The platform app has root scope; tenant menus are independent PWAs.
    return !/^\/m\/[^/]+(?:\/|$)/.test(currentPath);
  }

  const tenantPath = `/m/${tenantSlug.trim().toLowerCase()}`;
  if (tenantPath === "/m/") return false;

  return (
    currentPath === tenantPath || currentPath.startsWith(`${tenantPath}/`)
  );
}
