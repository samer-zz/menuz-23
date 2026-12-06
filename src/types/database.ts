export type UserRole = "super_admin" | "client_admin";

export type ItemBadge = "new" | "best_seller" | "limited_offer" | "unavailable";
export type MenuBadge = ItemBadge;

export type MenuViewMode = "cards" | "list" | "classic";

export type PaymentMethod = "cash_on_delivery" | "wallet";

export interface Tenant {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string | null;
  story: string | null;
  description: string | null;
  address: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  has_delivery: boolean;
  delivery_note: string | null;
  logo_url: string | null;
  cover_url: string | null;
  primary_color: string;
  accent_color: string;
  background_color?: string | null;
  card_color?: string | null;
  text_color?: string | null;
  button_text_color?: string | null;
  currency: string;
  timezone?: string | null;
  is_active: boolean;
  is_demo?: boolean;
  suspended_message?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  tenant_id: string | null;
  must_change_password: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

export interface MenuItemVariant {
  id: string;
  name: string;
  price: number;
  is_available: boolean;
  sort_order: number;
}

export interface ModifierOption {
  id: string;
  name: string;
  price_delta: number;
  is_available: boolean;
  sort_order: number;
}
export type MenuModifierOption = ModifierOption;

export type ModifierGroupKind = "flavor" | "extra" | "custom";

export interface ModifierGroup {
  id: string;
  name: string;
  group_kind?: ModifierGroupKind;
  required: boolean;
  selection_type: "single" | "multiple";
  min_selection: number;
  max_selection: number;
  sort_order: number;
  options: ModifierOption[];
}
export type MenuModifierGroup = ModifierGroup;

export interface SelectedModifierSummary {
  groupId: string;
  groupName: string;
  groupKind?: ModifierGroupKind;
  optionId: string;
  optionName: string;
  priceDelta: number;
}

export interface MenuItem {
  id: string;
  tenant_id: string;
  category_id: string;
  name: string;
  description: string | null;
  ingredients: string | null;
  price: number;
  original_price: number | null;
  image_url: string | null;
  badges: ItemBadge[];
  is_featured: boolean;
  featured_sort_order?: number | null;
  variants?: MenuItemVariant[];
  modifier_groups?: ModifierGroup[];
  is_available: boolean;
  views_count: number;
  sort_order: number;
  created_at: string;
  updated_at?: string;
}

export interface Offer {
  id: string;
  tenant_id: string;
  title: string;
  description: string | null;
  discount_text: string | null;
  discount_percentage?: number | null;
  badge_text: string | null;
  image_url?: string | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Wallet {
  id: string;
  tenant_id: string;
  name: string;
  account_name: string | null;
  account_number: string;
  logo_url: string | null;
  notes?: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface TenantNotification {
  id: string;
  tenant_id: string;
  title: string;
  body: string;
  scheduled_for?: string | null;
  expires_at: string;
  push_sent?: boolean;
  push_status?:
    | "pending"
    | "sending"
    | "sent"
    | "partial"
    | "failed"
    | "no_subscribers"
    | "vapid_not_configured";
  push_attempts?: number;
  push_last_error?: string | null;
  push_last_attempt_at?: string | null;
  push_sent_at?: string | null;
  created_at: string;
}

export interface PushSubscriptionRow {
  id: string;
  tenant_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AnalyticsEvent {
  id: string;
  tenant_id: string;
  event_type: "menu_scan" | "item_view" | "order_submit" | "pwa_install";
  item_id: string | null;
  client_event_id?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface HourlyBucket {
  hour: number;
  count: number;
}

export interface TenantAnalyticsKpis {
  scans_24h: number;
  scans_7d: number;
  scans_30d: number;
  scans_total: number;
  item_views_24h: number;
  item_views_7d: number;
  item_views_30d: number;
  item_views_total: number;
  orders_24h: number;
  orders_7d: number;
  orders_30d: number;
  orders_total: number;
  orders_whatsapp_total: number;
  orders_sms_total: number;
  orders_whatsapp_period?: number;
  orders_sms_period?: number;
  pwa_installs_24h: number;
  pwa_installs_7d: number;
  pwa_installs_30d: number;
  pwa_installs_total: number;
  pwa_confirmed_total: number;
  pwa_standalone_total: number;
}

export interface TenantAnalyticsSummary {
  tenant_id: string;
  timezone: string;
  period: "24h" | "7d" | "30d";
  kpis: TenantAnalyticsKpis;
  hourly_scans: HourlyBucket[];
  hourly_orders: HourlyBucket[];
}

export interface TenantComparisonRow {
  tenant_id: string;
  slug: string;
  name_ar: string;
  scans_period: number;
  scans_total: number;
  item_views_period: number;
  orders_period: number;
  orders_total: number;
  pwa_installs_total: number;
}

export interface FeedbackSummaryStats {
  total_count: number;
  avg_rating: number;
  stars_1: number;
  stars_2: number;
  stars_3: number;
  stars_4: number;
  stars_5: number;
  positive_count?: number;
  positive_pct?: number;
  with_notes_count?: number;
  whatsapp_count?: number;
  sms_count?: number;
}

export interface FeedbackCursor {
  createdAt: string;
  id: string;
}

export interface FeedbackPaginationMeta {
  page: number;
  pageSize: number;
  totalCount: number | null;
  totalPages: number | null;
  hasMore: boolean;
  nextCursor?: FeedbackCursor | null;
  cutoffIso?: string | null;
}

export interface PlatformAnalyticsSummary {
  period: "24h" | "7d" | "30d";
  timezone: string;
  kpis: TenantAnalyticsKpis;
  hourly_scans: HourlyBucket[];
  hourly_orders: HourlyBucket[];
  tenants_breakdown: TenantComparisonRow[];
  feedback_summary: FeedbackSummaryStats;
}

export interface MenuFeedbackRow {
  id: string;
  tenant_id: string;
  client_submission_id?: string | null;
  rating: number;
  comment: string | null;
  customer_phone?: string | null;
  share_channel?: "whatsapp" | "sms" | "general" | null;
  tenants?: {
    name_ar: string;
    slug: string;
  } | null;
  created_at: string;
}

export type MenuFeedback = MenuFeedbackRow;

export interface ContactMessage {
  id: string;
  name: string;
  phone: string;
  business_name: string | null;
  message: string;
  status: "new" | "reviewed" | "resolved";
  created_at: string;
}

export interface CartItem {
  cartLineId: string;
  item: MenuItem;
  quantity: number;
  unitPrice: number;
  selectedVariant?: MenuItemVariant | null;
  selectedModifiers?: SelectedModifierSummary[];
}
