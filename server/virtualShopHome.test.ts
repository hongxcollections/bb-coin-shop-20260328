import { describe, expect, it } from "vitest";
import { caseDisplayName, caseShortName, groupTabLabel, isHiddenTestItemName, matchesQuickFilter, normalizeDisplayText, pickEditorPicks, presetAnswer, quickFilterForKeyword } from "../client/src/lib/virtualShopHome";

describe("virtualShopHome", () => {
  it("unifies case naming and traditional text", () => {
    expect(normalizeDisplayText("小编柜")).toBe("小編櫃");
    expect(caseShortName("展櫃2：龍銀", 0)).toBe("展櫃2");
    expect(caseDisplayName("小编推介柜", 7)).toBe("展櫃8：小編推介櫃");
    expect(groupTabLabel("龍銀區", [{title:"展櫃1：a",index:0},{title:"展櫃3：b",index:2}])).toBe("龍銀區（展櫃1–3）");
  });
  it("hides test items", () => { expect(isHiddenTestItemName("12 Testung")).toBe(true); expect(isHiddenTestItemName("龍銀")).toBe(false); });
  it("quick filters and keyword synonyms", () => {
    const sale = { id: 1, name: "x", priceType: "sale", salePrice: 90 };
    const fresh = { id: 2, name: "y", createdAt: new Date().toISOString() };
    expect(matchesQuickFilter(sale, "sale")).toBe(true);
    expect(matchesQuickFilter(fresh, "new")).toBe(true);
    expect(matchesQuickFilter({id:3,name:"z"}, "editor", new Set([3]))).toBe(true);
    expect(quickFilterForKeyword("特價")).toBe("sale");
    expect(quickFilterForKeyword("小編推介")).toBe("editor");
  });
  it("picks template three first, falls back to real items", () => {
    const items = [
      { id: 1, name: "柬埔寨銀幣 PCGS MS62", priceType: "inquire" },
      { id: 2, name: "1927 孫中山壹圓 PCGS XF40 錯體", price: 1680 },
      { id: 3, name: "2026 熊貓銀幣 NGC MS70 香港卡版", price: 5000 },
      { id: 4, name: "其他", viewCount: 99 },
    ];
    expect(pickEditorPicks(items).map((i) => i.id)).toEqual([1, 2, 3]);
    expect(pickEditorPicks(items.slice(3)).map((i) => i.id)).toEqual([4]);
  });
  it("preset answers use item data only", () => {
    expect(presetAnswer("price", { id: 1, name: "熊貓", price: 5000 })).toContain("$5,000");
    expect(presetAnswer("price", { id: 1, name: "柬埔寨", priceType: "inquire" })).toContain("查詢價");
    expect(presetAnswer("stock", { id: 1, name: "x", status: "sold" })).toContain("售出");
    expect(presetAnswer("delivery", { id: 1, name: "x" })).toContain("問店主");
  });
});
