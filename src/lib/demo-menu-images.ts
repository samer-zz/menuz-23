import type { MenuItem } from "@/types/database";

/** Locally bundled, optimized food photography for the public demo menu. */
const DEMO_IMAGE_BY_ITEM_ID: Readonly<Record<string, string>> = {
  "0c66d9a2-62c7-4bb5-9ee8-8de552ae48c8": "/demo-menu/iced-matcha.webp",
  "0db127ee-8030-45a0-b1d9-e10db9712211": "/demo-menu/cheesecake-berries.webp",
  "27118021-6928-456c-92cb-6b7df9e15668": "/demo-menu/tiramisu.webp",
  "2b34e2cf-05b5-4568-90cc-c341170a5968": "/demo-menu/hibiscus-tea.webp",
  "3bc7f00b-4bd7-47f1-bc91-a013fb8cddf3": "/demo-menu/french-fries.webp",
  "4a379f84-b214-456b-91dd-74ac45ee6190": "/demo-menu/mojito.webp",
  "5942e19a-0cf2-4d22-82fa-7047e1ad7415": "/demo-menu/jalapeno-cheese-fries.webp",
  "5e947997-e002-4d3e-b1db-32da20d5cc7e": "/demo-menu/burger-classic.webp",
  "5f83cf71-75d6-4a44-bd25-473f8412bc69": "/demo-menu/iced-coffee.webp",
  "8a6aeddd-c4e3-4996-a6fb-647bb3e65e51": "/demo-menu/hot-latte.webp",
  "acca82e8-6bf3-4eb1-b47d-d276313e5ca1": "/demo-menu/mango-juice.webp",
  "daf60d83-25b0-4018-9f3d-7b041c55b7a3": "/demo-menu/chicken-strips.webp",
  "f146b18e-daab-4909-a044-321ebbb08958": "/demo-menu/brownie.webp",
  "fa1d89fa-8f72-46a9-8e82-f48caaf4653d": "/demo-menu/pizza-arugula.webp",
  "fb6726b5-27e5-420b-aade-2e4f1e890efe": "/demo-menu/ramen-noodles.webp",
  "1e000000-0000-4000-8000-000000000039": "/demo-menu/soft-drink-cola.webp",
  "1e000000-0000-4000-8000-000000000040": "/demo-menu/energy-drink.webp",
  "1e000000-0000-4000-8000-000000000041": "/demo-menu/kunafa.webp",
  "1e000000-0000-4000-8000-000000000042": "/demo-menu/chocolate-cake.webp",
};

export function getMenuItemImageUrl(
  item: Pick<MenuItem, "id" | "image_url">,
  tenantSlug: string
): string | null {
  if (tenantSlug.trim().toLowerCase() === "demo") {
    return DEMO_IMAGE_BY_ITEM_ID[item.id] ?? item.image_url;
  }

  return item.image_url;
}
