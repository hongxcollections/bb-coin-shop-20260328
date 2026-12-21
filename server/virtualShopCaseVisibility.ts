export type VirtualShopCaseLayout = "wide" | "portrait" | "presenter";

export function normalizeVirtualShopCaseLayout(value: unknown): VirtualShopCaseLayout {
  return value === "portrait" || value === "presenter" ? value : "wide";
}

/** 測試貨（例如「12 Testung $999」）唔公開俾客人，店主仍見到可管理。 */
export function isHiddenTestItemName(name: unknown): boolean {
  return typeof name === "string" && /testung/i.test(name);
}

export function projectVirtualShopCasesForViewer<T extends {
  isOpen?: boolean;
  wideImageUrl: string;
  items: unknown[];
}>(cases: T[], canManage: boolean): T[] {
  if (canManage) return cases;
  return cases.map((cabinet) => {
    const visibleItems = cabinet.items.filter(
      (it) => !isHiddenTestItemName((it as { name?: unknown })?.name),
    );
    return cabinet.isOpen === false
      ? { ...cabinet, wideImageUrl: "", items: [] }
      : { ...cabinet, items: visibleItems };
  });
}
