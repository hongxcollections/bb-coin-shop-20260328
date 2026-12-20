import { describe, expect, it } from "vitest";
import {
  buildVirtualShopCaseGroupTabs,
  listVirtualShopCaseGroupNames,
  normalizeVirtualShopCaseGroupName,
} from "../shared/virtualShopCaseGroups";

const c = (id: number, title: string, groupName: string | null = null) => ({ id, title, groupName });

describe("normalizeVirtualShopCaseGroupName", () => {
  it("留空即唔分組", () => {
    expect(normalizeVirtualShopCaseGroupName("")).toBeNull();
    expect(normalizeVirtualShopCaseGroupName("   ")).toBeNull();
    expect(normalizeVirtualShopCaseGroupName(null)).toBeNull();
    expect(normalizeVirtualShopCaseGroupName(undefined)).toBeNull();
  });
  it("去頭尾空白並限長 64", () => {
    expect(normalizeVirtualShopCaseGroupName(" 龍銀區 ")).toBe("龍銀區");
    expect(normalizeVirtualShopCaseGroupName("x".repeat(80))?.length).toBe(64);
  });
});

describe("buildVirtualShopCaseGroupTabs", () => {
  it("冇分組時逐個櫃自己一個分頁，次序不變", () => {
    const tabs = buildVirtualShopCaseGroupTabs([c(1, "A"), c(2, "B"), c(3, "C")]);
    expect(tabs.map(t => t.label)).toEqual(["A", "B", "C"]);
    expect(tabs.every(t => t.groupName === null && t.entries.length === 1)).toBe(true);
  });
  it("同組櫃合併，組位置跟第一個櫃，組內跟現有次序", () => {
    const tabs = buildVirtualShopCaseGroupTabs([
      c(1, "A", "龍銀區"),
      c(2, "B"),
      c(3, "C", "龍銀區"),
      c(4, "D", "紙鈔區"),
      c(5, "E", "紙鈔區"),
    ]);
    expect(tabs.map(t => t.label)).toEqual(["龍銀區", "B", "紙鈔區"]);
    expect(tabs[0].entries.map(e => e.caseObj.id)).toEqual([1, 3]);
    expect(tabs[0].entries.map(e => e.index)).toEqual([0, 2]);
    expect(tabs[2].entries.map(e => e.caseObj.id)).toEqual([4, 5]);
  });
  it("組名空白差異視為同一組；單櫃組照用組名做分頁", () => {
    const tabs = buildVirtualShopCaseGroupTabs([c(1, "A", " 龍銀區"), c(2, "B", "龍銀區 "), c(3, "C", "金幣區")]);
    expect(tabs.map(t => t.label)).toEqual(["龍銀區", "金幣區"]);
    expect(tabs[1].entries).toHaveLength(1);
  });
});

describe("listVirtualShopCaseGroupNames", () => {
  it("跟出現次序去重", () => {
    expect(listVirtualShopCaseGroupNames([c(1, "A", "龍銀區"), c(2, "B"), c(3, "C", "龍銀區"), c(4, "D", "紙鈔區")])).toEqual(["龍銀區", "紙鈔區"]);
  });
});
