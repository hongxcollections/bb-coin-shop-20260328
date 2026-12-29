export type VirtualShopCaseLayout = "wide" | "portrait" | "presenter";

export function normalizeVirtualShopCaseLayout(value: unknown): VirtualShopCaseLayout {
  return value === "portrait" || value === "presenter" ? value : "wide";
}

/** 測試貨（例如「12 Testung $999」）唔公開俾客人，店主仍見到可管理。 */
export function isHiddenTestItem(item: {name?:unknown;isTestItem?:unknown}): boolean {
  return item?.isTestItem===undefined||item?.isTestItem===null
    ? isHiddenTestItemName(item?.name)
    : Boolean(item.isTestItem);
}
export function isHiddenTestItemName(name: unknown): boolean {
  return typeof name === "string" && /testung/i.test(name);
}

export type SoldVisibility = "public" | "hidden";
export function normalizeSoldVisibility(v: unknown): SoldVisibility { return v === "hidden" ? "hidden" : "public"; }
export function isSoldHiddenItem(it: { status?: unknown; soldVisibility?: unknown } | null | undefined): boolean { return !!it && it.status === "sold" && it.soldVisibility === "hidden"; }
export function projectVirtualShopItemForViewer<T extends Record<string, unknown>>(item: T, canManage: boolean): T {
  if (canManage) return item;
  if (isHiddenTestItem(item)) {
    return {
      id: item.id,
      shopId: item.shopId,
      caseId: item.caseId,
      itemCode: "",
      itemNumber: item.itemNumber,
      name: "",
      tagLabel: null,
      category: "",
      priceType: "fixed",
      price: null,
      salePrice: null,
      priceDisplay: null,
      isMerged: false,
      isDualPrice: false,
      status: "available",
      soldVisibility: "public",
      dotX: item.dotX,
      dotY: item.dotY,
      boxX: item.boxX ?? null,
      boxY: item.boxY ?? null,
      boxW: item.boxW ?? null,
      boxH: item.boxH ?? null,
      infoText: null,
      isTestItem: true,
      priceUnit: "all",
      conditionText: null,
      certificateText: null,
      flawText: null,
      handoverText: null,
      editVersion: 0,
      sortOrder: item.sortOrder,
      viewCount: 0,
      videoUrl: null,
      videoPosterUrl: null,
      videoDurationSec: null,
      videoSizeBytes: null,
  videoSortOrder: null,
      createdAt: null,
      thumbnailUrl: null,
      firstPhotoUrl: null,
      photos: [],
      subItems: [],
      imageUrl: null,
      photoUrl: null,
      privateNote: null,
    } as unknown as T;
  }
  if (!isSoldHiddenItem(item as {status?:unknown;soldVisibility?:unknown})) return item;
  const out: Record<string, unknown> = { ...item };
  const blank: Record<string, unknown> = { itemCode: "", itemNumber: 0, name: "已售出", tagLabel: null, category: "", priceType: "fixed", price: null, salePrice: null, priceDisplay: null, isDualPrice: false, infoText: null, priceUnit: "all", conditionText: null, certificateText: null, flawText: null, handoverText: null, privateNote: null, viewCount: 0, editVersion: 0, photos: [], subItems: [], videoUrl: null, videoDurationSec: null, videoSizeBytes: null, videoSortOrder: null, videoPosterUrl: null, thumbnailUrl: null, firstPhotoUrl: null, imageUrl: null, photoUrl: null };
  for (const k of Object.keys(blank)) if (k in out) out[k] = blank[k];
  out.name = "已售出"; out.status = "sold"; out.soldVisibility = "hidden";
  return out as T;
}
export function projectVirtualShopItemsForViewer<T extends Record<string, unknown>>(items: T[], canManage: boolean): T[] { return canManage ? items : items.map((it) => projectVirtualShopItemForViewer(it, false)); }
export function filterVirtualShopItemDetailsForViewer<T extends Record<string, unknown>>(
  details: Record<number, T>,
  canManage: boolean,
): Record<number, T> {
  if (canManage) return details;
  return Object.fromEntries(
    Object.entries(details).filter(([, item]) => !isHiddenTestItem(item)),
  ) as Record<number, T>;
}

export function projectVirtualShopCasesForViewer<T extends {
  isOpen?: boolean;
  wideImageUrl: string;
  items: unknown[];
}>(cases: T[], canManage: boolean): T[] {
  if (canManage) return cases;
  return cases.map((cabinet) => {
    const visibleItems = (cabinet.items as Record<string, unknown>[]).map((it) => projectVirtualShopItemForViewer(it, false));
    return cabinet.isOpen === false
      ? { ...cabinet, wideImageUrl: "", items: [] }
      : { ...cabinet, items: visibleItems };
  });
}
