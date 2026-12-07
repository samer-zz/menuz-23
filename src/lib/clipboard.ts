/**
 * Copy user-facing values across modern browsers and older iOS/WebViews.
 * The fallback stays in the click gesture so `execCommand` can work where
 * the async Clipboard API is unavailable or denied.
 */
export async function copyTextToClipboard(value: string): Promise<boolean> {
  if (typeof value !== "string" || value.length === 0) return false;

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Try the selection-based fallback below.
    }
  }

  if (typeof document === "undefined" || !document.body) return false;

  let field: HTMLTextAreaElement | null = null;
  try {
    field = document.createElement("textarea");
    field.value = value;
    field.readOnly = true;
    field.setAttribute("aria-hidden", "true");
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.insetInlineStart = "-10000px";
    field.style.top = "0";
    field.style.opacity = "0";
    field.style.pointerEvents = "none";
    document.body.appendChild(field);
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field?.remove();
  }
}
