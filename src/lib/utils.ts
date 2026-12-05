import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Offer } from "@/types/database";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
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
  if (!/[0-9]/.test(password))
    errors.push("يجب أن تحتوي على رقم واحد على الأقل");
  if (!/[^A-Za-z0-9]/.test(password))
    errors.push("يجب أن تحتوي على رمز خاص (!@#$%^&*)");
  return { valid: errors.length === 0, errors };
}

export function formatPrice(amount: number, currency = "ر.ي"): string {
  const num = Number(amount);
  if (Number.isNaN(num)) return `0 ${currency}`;
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
  return `${formatted} ${currency}`;
}

export function formatArabicDate(dateStr: string | number | Date): string {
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

export function normalizePhoneForWhatsApp(
  phone: string | null | undefined
): string {
  if (!phone) return "";
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("967")) return digits;
  if (digits.length === 9 && digits.startsWith("7")) return `967${digits}`;
  return digits;
}

export function normalizePhoneForSms(phone: string | null | undefined): string {
  if (!phone) return "";
  const cleaned = phone.trim().replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+")) return cleaned;
  const digits = cleaned.replace(/[^\d]/g, "");
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  return digits;
}

/**
 * Generates an RFC4122 v4 UUID safely across modern & older mobile browsers.
 */
export function generateClientUuid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

/**
 * Legacy helper retained for backward compatibility in local cache keys.
 * Not included in shared WhatsApp/SMS customer invoices in v5.1.
 */
export function generateLocalInvoiceRef(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(4);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 4; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, "0")}${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
  return `MZ-${hhmm}-${suffix}`;
}

export interface InvoiceFormatItem {
  name: string;
  quantity: number;
  price: number;
  variantName?: string | null;
  modifiersSummary?: string[];
}

export interface InvoiceFormatPayload {
  tenantName: string;
  currency: string;
  invoiceRef?: string;
  createdAt?: Date | number | string;
  customerName?: string;
  customerPhone?: string;
  items: InvoiceFormatItem[];
  total: number;
  orderType?: "pickup" | "delivery";
  deliveryAddress?: string;
  paymentMethod: "cash_on_delivery" | "cash" | "wallet";
  walletName?: string;
  walletAccount?: string;
  transactionRef?: string;
  hasAttachedProof?: boolean;
  channel?: "whatsapp" | "sms";
  notes?: string;
  isOffline?: boolean;
}

export type CartOrderPayload = InvoiceFormatPayload;

export function formatInvoiceMessage(payload: InvoiceFormatPayload): string {
  const lines = payload.items
    .map((i, idx) => {
      const lineTotal = formatPrice(i.price * i.quantity, payload.currency);
      const unitFormatted = formatPrice(i.price, payload.currency);
      const customParts: string[] = [];
      if (i.variantName && i.variantName.trim()) {
        customParts.push(`الحجم: ${i.variantName.trim()}`);
      }
      if (i.modifiersSummary && i.modifiersSummary.length > 0) {
        for (const m of i.modifiersSummary) {
          if (m && m.trim() && !m.trim().startsWith("الحجم:")) {
            customParts.push(m.trim());
          }
        }
      }
      const headerLine = `${idx + 1}. ${i.name} × ${i.quantity} (${unitFormatted}) = ${lineTotal}`;
      if (customParts.length === 0) {
        return headerLine;
      }
      return `${headerLine}\n   • ${customParts.join(" | ")}`;
    })
    .join("\n");

  const orderTypeLabel =
    payload.orderType === "delivery" ? "توصيل للموقع" : "استلام من الفرع";

  const paymentSection =
    payload.paymentMethod !== "wallet"
      ? "💵 *الدفع:* نقداً عند الاستلام"
      : [
          `💳 *الدفع:* محفظة إلكترونية (${payload.walletName ?? "محفظة"})`,
          payload.walletAccount?.trim()
            ? `🏦 *حساب التحويل:* ${payload.walletAccount.trim()}`
            : null,
          payload.transactionRef?.trim()
            ? `🔢 *رقم العملية:* ${payload.transactionRef.trim()}`
            : null,
          payload.hasAttachedProof && payload.channel !== "sms"
            ? "📎 *إثبات التحويل:* مرفق صورة الإشعار"
            : null,
        ]
          .filter(Boolean)
          .join("\n");

  const timestamp = formatArabicDate(payload.createdAt ?? new Date());

  return [
    `🧾 *فاتورة طلب — ${payload.tenantName}*`,
    `🕒 *التاريخ والوقت:* ${timestamp}`,
    "━━━━━━━━━━━━━━━━━━",
    payload.customerName?.trim()
      ? `👤 *العميل:* ${payload.customerName.trim()}`
      : null,
    payload.customerPhone?.trim()
      ? `📱 *الجوال:* ${payload.customerPhone.trim()}`
      : null,
    `🚚 *نوع الطلب:* ${orderTypeLabel}`,
    payload.orderType === "delivery" && payload.deliveryAddress?.trim()
      ? `📍 *العنوان:* ${payload.deliveryAddress.trim()}`
      : null,
    "━━━━━━━━━━━━━━━━━━",
    "*الأصناف المطلوبة:*",
    lines,
    "━━━━━━━━━━━━━━━━━━",
    `💰 *الإجمالي:* ${formatPrice(payload.total, payload.currency)}`,
    paymentSection,
    payload.notes?.trim() ? `📝 *ملاحظات:* ${payload.notes.trim()}` : null,
    "━━━━━━━━━━━━━━━━━━",
    "⚡ تم الطلب عبر منصة مينوز | MENUZ",
    "👌 عليك بالعافية، ونأمل أن نكون دائمًا عند حسن ظنك، ونسعد بخدمتك مجددًا.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  message: string
): string {
  const normalized = normalizePhoneForWhatsApp(phone);
  return normalized
    ? `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/**
 * Builds an RFC-5724 cross-platform `sms:` URI (Android + iOS).
 */
export function buildSmsUrl(
  phone: string | null | undefined,
  message: string,
  isIos = false
): string {
  const normalized = normalizePhoneForSms(phone);
  const sep = isIos ? "&" : "?";
  return `sms:${normalized}${sep}body=${encodeURIComponent(message)}`;
}
