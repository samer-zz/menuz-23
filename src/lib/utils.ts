import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Offer } from "@/types/database";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(amount: number, currency = "ر.ي"): string {
  const clean = Number(amount);
  const formatted = Number.isInteger(clean)
    ? clean.toLocaleString("en-US")
    : clean.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
  return `${formatted} ${currency}`;
}

export function formatArabicDate(dateStr: string | number): string {
  try {
    return new Intl.DateTimeFormat("ar-YE", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(dateStr));
  } catch {
    return String(dateStr);
  }
}

export function isOfferCurrentlyActive(offer: Offer, now = new Date()): boolean {
  if (!offer.is_active) return false;
  if (offer.starts_at && new Date(offer.starts_at) > now) return false;
  if (offer.ends_at && new Date(offer.ends_at) < now) return false;
  return true;
}

export function validateStrongPassword(password: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (password.length < 8) errors.push("يجب أن لا تقل عن 8 أحرف");
  if (!/[A-Z]/.test(password)) errors.push("يجب أن تحتوي على حرف كبير (A-Z)");
  if (!/[a-z]/.test(password)) errors.push("يجب أن تحتوي على حرف صغير (a-z)");
  if (!/[0-9]/.test(password)) errors.push("يجب أن تحتوي على رقم واحد على الأقل");
  if (!/[^A-Za-z0-9]/.test(password))
    errors.push("يجب أن تحتوي على رمز خاص (!@#$%^&*)");
  return { valid: errors.length === 0, errors };
}

export function normalizePhoneForWhatsApp(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("967")) return digits;
  if (digits.startsWith("00967")) return digits.slice(2);
  if (digits.length === 9 && digits.startsWith("7")) return `967${digits}`;
  return digits;
}

export interface CartOrderPayload {
  tenantName: string;
  currency: string;
  invoiceRef?: string;
  createdAt?: string | number;
  items: Array<{
    name: string;
    quantity: number;
    price: number;
  }>;
  total: number;
  customerName?: string;
  customerPhone?: string;
  orderType: "delivery" | "pickup";
  deliveryAddress?: string;
  paymentMethod: "cash" | "wallet";
  walletName?: string;
  walletAccount?: string;
  transactionRef?: string;
  notes?: string;
  isOffline?: boolean;
  hasAttachedProof?: boolean;
}

export function generateLocalInvoiceRef(): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `MZ-${ts}-${rand}`;
}

/**
 * Generates a pure client-side invoice message ready for WhatsApp or SMS.
 * Never persisted on MENUZ servers or sent to analytics.
 */
export function formatInvoiceMessage(payload: CartOrderPayload): string {
  const timestamp = formatArabicDate(payload.createdAt || Date.now());
  const lines: string[] = [`🧾 *فاتورة طلب — ${payload.tenantName}*`];

  if (payload.invoiceRef) {
    lines.push(`🔖 *رقم مرجعي محلي:* ${payload.invoiceRef}`);
  }
  lines.push(`🕒 *التاريخ والوقت:* ${timestamp}`);
  lines.push(`━━━━━━━━━━━━━━━━━━`);

  payload.items.forEach((it, i) => {
    const unit = formatPrice(it.price, payload.currency);
    const sub = formatPrice(it.price * it.quantity, payload.currency);
    lines.push(`${i + 1}. ${it.name} × ${it.quantity} (${unit}) = ${sub}`);
  });

  lines.push(
    `━━━━━━━━━━━━━━━━━━`,
    `💰 *الإجمالي:* ${formatPrice(payload.total, payload.currency)}`,
    `🚚 *نوع الطلب:* ${
      payload.orderType === "delivery" ? "توصيل للموقع" : "استلام من الفرع"
    }`
  );

  if (payload.orderType === "delivery" && payload.deliveryAddress?.trim()) {
    lines.push(`📍 *العنوان:* ${payload.deliveryAddress.trim()}`);
  }

  if (payload.customerName?.trim()) {
    lines.push(`👤 *العميل:* ${payload.customerName.trim()}`);
  }
  if (payload.customerPhone?.trim()) {
    lines.push(`📱 *الجوال:* ${payload.customerPhone.trim()}`);
  }

  if (payload.paymentMethod === "wallet") {
    lines.push(
      `💳 *الدفع:* محفظة إلكترونية (${payload.walletName || "محفظة"})`
    );
    if (payload.walletAccount?.trim()) {
      lines.push(`🏦 *حساب التحويل:* ${payload.walletAccount.trim()}`);
    }
    if (payload.transactionRef?.trim()) {
      lines.push(`🔢 *رقم العملية المرجعي:* ${payload.transactionRef.trim()}`);
    }
    if (payload.hasAttachedProof) {
      lines.push(`📎 *إثبات التحويل:* مرفق صورة الإشعار`);
    }
  } else {
    lines.push(`💵 *الدفع:* نقداً عند الاستلام`);
  }

  if (payload.notes?.trim()) {
    lines.push(`📝 *ملاحظات:* ${payload.notes.trim()}`);
  }

  lines.push(`━━━━━━━━━━━━━━━━━━`);
  lines.push(
    `⚠️ *تنبيه:* فاتورة محلية من جهازك — غير مؤكدة من المطعم حتى يتم استلامها والرد عليك.`
  );
  if (payload.isOffline) {
    lines.push(
      `📡 أُنشئت أثناء عدم الاتصال — يُرجى إرسالها فور توفر الشبكة.`
    );
  }
  lines.push(`⚡ منصة مينوز | MENUZ`);

  return lines.join("\n");
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string
): string {
  const clean = normalizePhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message);
  return clean
    ? `https://wa.me/${clean}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildSmsUrl(
  phone: string | null | undefined,
  message: string
): string {
  const clean = (phone || "").replace(/\s+/g, "");
  return `sms:${clean}?body=${encodeURIComponent(message)}`;
}
