/**
 * 登入／註冊完成後跳返原頁（returnTo）共用邏輯，前後端共用。
 * 只接受站內相對路徑（單一 / 開頭，不可含 //、協議或反斜線），防止 open redirect。
 */
export function sanitizeReturnPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  let trimmed = raw.trim();
  // state 參數經 OAuth 往返可能被 encode 多一次，嘗試解碼一次
  if (trimmed.startsWith("%2F") || trimmed.startsWith("%2f")) {
    try {
      trimmed = decodeURIComponent(trimmed);
    } catch {
      return "/";
    }
  }
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("://") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return "/";
  }
  // 唔好跳返登入頁本身（避免 loop）
  if (trimmed === "/login" || trimmed.startsWith("/login?") || trimmed.startsWith("/login#")) {
    return "/";
  }
  return trimmed;
}

/** 由 query string 讀 returnTo（兼容舊參數 from / redirect） */
export function getReturnTo(search: string): string {
  const p = new URLSearchParams(search);
  return sanitizeReturnPath(p.get("returnTo") ?? p.get("from") ?? p.get("redirect"));
}

/** 砌登入／註冊連結，帶 returnTo 跳返原頁 */
export function buildLoginUrl(returnTo: string, mode?: "login" | "register"): string {
  const safe = sanitizeReturnPath(returnTo);
  const params = new URLSearchParams();
  if (mode === "register") params.set("mode", "register");
  if (safe !== "/") params.set("returnTo", safe);
  const qs = params.toString();
  return qs ? `/login?${qs}` : "/login";
}
