export type VirtualShopCaseLayout = "wide" | "portrait" | "presenter";

export function normalizeVirtualShopCaseLayout(value: unknown): VirtualShopCaseLayout {
  return value === "portrait" || value === "presenter" ? value : "wide";
}

export function projectVirtualShopCasesForViewer<T extends {
  isOpen?: boolean;
  wideImageUrl: string;
  items: unknown[];
}>(cases: T[], canManage: boolean): T[] {
  if (canManage) return cases;
  return cases.map((cabinet) =>
    cabinet.isOpen === false
      ? { ...cabinet, wideImageUrl: "", items: [] }
      : cabinet
  );
}
