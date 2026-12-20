// 展櫃分組顯示（方案 B：自己揀分組）共用邏輯：前後端共用同一套組名正規化與分頁建立規則。
export const VIRTUAL_SHOP_CASE_GROUP_NAME_MAX = 64;

/** 組名正規化：去頭尾空白、限長；留空即唔分組（null）。 */
export function normalizeVirtualShopCaseGroupName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, VIRTUAL_SHOP_CASE_GROUP_NAME_MAX).trim();
  return trimmed ? trimmed : null;
}

export interface VirtualShopCaseGroupTabEntry<T> {
  caseObj: T;
  index: number;
}

export interface VirtualShopCaseGroupTab<T> {
  key: string;
  label: string;
  groupName: string | null;
  entries: VirtualShopCaseGroupTabEntry<T>[];
}

/**
 * 由現有展櫃次序建立頂部分頁：
 * - 同一組嘅櫃合併做一個分頁（組名做分頁名），組內次序跟現有櫃次序；
 * - 組分頁位置跟組入面第一個櫃嘅次序；
 * - 唔分組嘅櫃照舊自己一個分頁。
 * 冇任何分組時，結果同逐個櫃分頁完全一樣。
 */
export function buildVirtualShopCaseGroupTabs<T extends { id: number; title: string; groupName?: string | null }> (
  cases: readonly T[],
): VirtualShopCaseGroupTab<T>[] {
  const tabs: VirtualShopCaseGroupTab<T>[] = [];
  const groupTabByName = new Map<string, VirtualShopCaseGroupTab<T>>();
  cases.forEach((caseObj, index) => {
    const groupName = normalizeVirtualShopCaseGroupName(caseObj.groupName);
    if (!groupName) {
      tabs.push({ key: `case-${caseObj.id}`, label: caseObj.title, groupName: null, entries: [{ caseObj, index }] });
      return;
    }
    const existing = groupTabByName.get(groupName);
    if (existing) {
      existing.entries.push({ caseObj, index });
      return;
    }
    const tab: VirtualShopCaseGroupTab<T> = {
      key: `group-${groupName}`,
      label: groupName,
      groupName,
      entries: [{ caseObj, index }],
    };
    groupTabByName.set(groupName, tab);
    tabs.push(tab);
  });
  return tabs;
}

/** 現有組名清單（跟出現次序），俾商戶面板揀現有組用。 */
export function listVirtualShopCaseGroupNames(
  cases: readonly { groupName?: string | null }[],
): string[] {
  const names: string[] = [];
  for (const caseObj of cases) {
    const groupName = normalizeVirtualShopCaseGroupName(caseObj.groupName);
    if (groupName && !names.includes(groupName)) names.push(groupName);
  }
  return names;
}
