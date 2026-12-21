// 虛擬商店首頁優化（UAT 1-6）純邏輯：統一展櫃叫法、快速篩選、
// 小編推介挑選、預設問答。只用貨品既有資料，冇資料就請客人問店主。

export type QuickFilter = "all" | "new" | "sale" | "editor";

export interface HomeItemLike {
  id: number;
  name: string;
  category?: string | null;
  labelText?: string | null;
  description?: string | null;
  priceType?: string | null;
  price?: number | null;
  salePrice?: number | null;
  priceDisplay?: string | null;
  status?: string | null;
  createdAt?: string | Date | null;
  viewCount?: number | null;
}

/** 顯示用繁體化：小编→小編、柜→櫃（唔改資料庫原文）。 */
export function normalizeDisplayText(text: string | null | undefined): string {
  return (text ?? "").replaceAll("小编", "小編").replaceAll("柜", "櫃");
}

/** 測試貨（例如「12 Testung $999」）唔公開俾客人。 */
export function isHiddenTestItemName(name: string | null | undefined): boolean {
  return /testung/i.test(name ?? "");
}

/** 由展櫃標題抽櫃號；標題冇寫號就用排序位置（第 index+1 櫃）。 */
export function caseNumberOf(title: string | null | undefined, index: number): number {
  const m = normalizeDisplayText(title).match(/展櫃\s*(\d+)/);
  return m ? Number(m[1]) : index + 1;
}

/** 統一短名：展櫃N（tab／標籤區／搜尋位置共用）。 */
export function caseShortName(title: string | null | undefined, index: number): string {
  return `展櫃${caseNumberOf(title, index)}`;
}

/** 統一全名：展櫃N：副題（標題／搜尋結果位置／詳情位置共用）。 */
export function caseDisplayName(title: string | null | undefined, index: number): string {
  const clean = normalizeDisplayText(title).trim();
  const rest = clean.replace(/^展櫃\s*\d+\s*[:：\-—|｜]?\s*/, "").trim();
  const short = caseShortName(title, index);
  return rest ? `${short}：${rest}` : short;
}

/** 分組 tab 名：龍銀區（展櫃1–3），客人講邊櫃對得上。 */
export function groupTabLabel(groupName: string, cases: { title: string; index: number }[]): string {
  const nums = cases.map((c) => caseNumberOf(c.title, c.index)).sort((a, b) => a - b);
  const name = normalizeDisplayText(groupName);
  if (!nums.length) return name;
  const range = nums.length === 1 ? `展櫃${nums[0]}` : `展櫃${nums[0]}–${nums[nums.length - 1]}`;
  return name.includes("展櫃") ? name : `${name}（${range}）`;
}

export function isSaleItem(item: HomeItemLike): boolean {
  if (item.priceType === "sale" && item.salePrice != null && item.salePrice > 0) return true;
  const hay = `${item.name} ${item.labelText ?? ""}`;
  return hay.includes("特價");
}

export const NEW_ITEM_DAYS = 30;
export function isNewItem(item: HomeItemLike, now: Date = new Date()): boolean {
  if (!item.createdAt) return false;
  const t = new Date(item.createdAt).getTime();
  if (Number.isNaN(t)) return false;
  const diff = now.getTime() - t;
  return diff >= 0 && diff <= NEW_ITEM_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * 小編推介判定：喺主持人（presenter）櫃入面、或者名／標籤寫明小編推介。
 * editorPickIds 由呼叫方按 presenter 櫃貨品 id 傳入。
 */
export function isEditorPick(item: HomeItemLike, displayedPickIds?: ReadonlySet<number>): boolean {
  return !!displayedPickIds?.has(item.id);
}

export function matchesQuickFilter(
  item: HomeItemLike,
  filter: QuickFilter,
  displayedPickIds?: ReadonlySet<number>,
  now: Date = new Date(),
): boolean {
  switch (filter) {
    case "new": return isNewItem(item, now);
    case "sale": return isSaleItem(item);
    case "editor": return isEditorPick(item, displayedPickIds);
    default: return true;
  }
}

/** 搜尋關鍵字同義：搜「特價」要出晒所有特價貨，唔係只出標題含字嗰件。 */
export function quickFilterForKeyword(query: string): QuickFilter | null {
  const q = normalizeDisplayText(query).trim().toLowerCase();
  if (["特價", "sale", "減價", "優惠"].includes(q)) return "sale";
  if (["new", "新貨", "新到", "最新"].includes(q)) return "new";
  if (["小編推介", "小編", "推介", "joa"].includes(q)) return "editor";
  return null;
}

export type TodayPickMode = "auto" | "manual";
export interface TodayPickSettings { mode: TodayPickMode; itemIds: number[]; }
export const DEFAULT_TODAY_PICK_SETTINGS: TodayPickSettings = { mode: "auto", itemIds: [] };

export function normalizeTodayPickSettings(raw: unknown): TodayPickSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_TODAY_PICK_SETTINGS };
  const r = raw as { mode?: unknown; itemIds?: unknown };
  const ids = Array.isArray(r.itemIds) ? r.itemIds.filter((x): x is number => typeof x === "number" && Number.isInteger(x) && x > 0) : [];
  return { mode: r.mode === "manual" ? "manual" : "auto", itemIds: Array.from(new Set(ids)).slice(0, 3) };
}
function availableItems<T extends HomeItemLike>(items: readonly T[]): T[] {
  return items.filter((item) => item.status !== "sold" && !isHiddenTestItemName(item.name));
}
function hotSorted<T extends HomeItemLike>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0) || b.id - a.id);
}
function hkDayNumber(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = parts.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}
/** 自動輪換：每日（香港日期）換三件 — 熱門一件、新貨一件、特價一件；冇嗰類用熱門補；已售唔展示、唔重複。 */
export function pickAutoTodayPicks<T extends HomeItemLike>(items: readonly T[], now: Date = new Date(), limit = 3): T[] {
  const available = availableItems(items);
  if (!available.length || limit <= 0) return [];
  const hotPool = hotSorted(available).slice(0, 12);
  const newPool = available.filter((i) => isNewItem(i, now)).sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime() || b.id - a.id).slice(0, 12);
  const salePool = hotSorted(available.filter((i) => isSaleItem(i))).slice(0, 12);
  const day = hkDayNumber(now);
  const chosen: T[] = [];
  const pools = [hotPool, newPool, salePool];
  for (let slot = 0; slot < Math.min(limit, 3); slot++) {
    let candidates = pools[slot].filter((i) => !chosen.some((c) => c.id === i.id));
    if (!candidates.length) candidates = hotPool.filter((i) => !chosen.some((c) => c.id === i.id));
    if (!candidates.length) candidates = available.filter((i) => !chosen.some((c) => c.id === i.id));
    if (!candidates.length) break;
    chosen.push(candidates[(day + slot) % candidates.length]);
  }
  for (const item of hotSorted(available)) {
    if (chosen.length >= limit) break;
    if (!chosen.some((c) => c.id === item.id)) chosen.push(item);
  }
  return chosen.slice(0, limit);
}
/** 自己揀：跟商戶揀定次序；揀咗嘅賣出/唔存在用熱門補位，唔吉位、唔重複。 */
export function pickManualTodayPicks<T extends HomeItemLike>(items: readonly T[], itemIds: readonly number[], limit = 3): T[] {
  const available = availableItems(items);
  const byId = new Map(available.map((i) => [i.id, i]));
  const chosen: T[] = [];
  for (const id of itemIds) {
    const item = byId.get(id);
    if (item && !chosen.some((c) => c.id === id)) chosen.push(item);
    if (chosen.length >= limit) break;
  }
  for (const item of hotSorted(available)) {
    if (chosen.length >= limit) break;
    if (!chosen.some((c) => c.id === item.id)) chosen.push(item);
  }
  return chosen.slice(0, limit);
}
export function pickTodayPicks<T extends HomeItemLike>(items: readonly T[], settings?: TodayPickSettings | null, now: Date = new Date(), limit = 3): T[] {
  const normalized = normalizeTodayPickSettings(settings);
  return normalized.mode === "manual" ? pickManualTodayPicks(items, normalized.itemIds, limit) : pickAutoTodayPicks(items, now, limit);
}

export type PresetQuestion = "price" | "stock" | "delivery";

export function formatItemPrice(item: HomeItemLike): string | null {
  if (item.priceType === "inquire") return null;
  if (item.priceType === "sale" && item.salePrice != null && item.salePrice > 0)
    return `$${item.salePrice.toLocaleString("en-HK")}`;
  if (item.priceDisplay?.trim()) return item.priceDisplay.trim();
  if (item.price != null && item.price > 0) return `$${item.price.toLocaleString("en-HK")}`;
  return null;
}

/** 預設問答：只答貨品資料有嘅嘢，冇資料就請客人問店主，唔亂答。 */
export function presetAnswer(
  question: PresetQuestion,
  item: HomeItemLike | null,
  locationText?: string,
): string {
  if (!item) return "你想問邊件貨呀？撳下面推介貨，或者直接問店主啦。";
  const where = locationText ? `（${locationText}）` : "";
  if (question === "price") {
    const price = formatItemPrice(item);
    return price
      ? `「${item.name}」${where}係 ${price}。想留貨就撳「問店主」或者加入查詢清單啦。`
      : `「${item.name}」${where}係查詢價，價錢要問店主先知，撳「問店主」啦。`;
  }
  if (question === "stock") {
    if (item.status === "sold") return `「${item.name}」${where}已經售出喇。想搵類似嘅，問店主啦。`;
    if (item.status === "reserved") return `「${item.name}」${where}而家有人預留緊，仲有冇貨要問店主確認。`;
    if (item.status === "available") return `「${item.name}」${where}仲有貨，存貨以店內為準，嚟之前最好問店主留貨。`;
    return `「${item.name}」${where}仲有冇貨，我手頭冇資料，請問店主確認。`;
  }
  return "交收方式要同店主夾（門市交收／郵寄安排以店主回覆為準），撳「問店主」用 WhatsApp 問啦。";
}
