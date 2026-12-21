import { describe, expect, it } from "vitest";
import { caseDisplayName, caseShortName, groupTabLabel, isHiddenTestItemName, matchesQuickFilter, normalizeDisplayText, pickAutoTodayPicks, pickManualTodayPicks, pickTodayPicks, presetAnswer, joaPresetAnswer, joaQuestionLabel, normalizeJoaPresetSettings, DEFAULT_JOA_PRESET_SETTINGS, quickFilterForKeyword } from "../client/src/lib/virtualShopHome";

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
  it("auto picks rotate daily: hot + new + sale, no sold, no duplicates", () => {
    const now = new Date("2026-12-21T04:00:00Z");
    const items = [
      { id: 1, name: "hot1", viewCount: 100, createdAt: "2026-01-01" },
      { id: 2, name: "hot2", viewCount: 90, createdAt: "2026-01-01" },
      { id: 3, name: "new1", viewCount: 1, createdAt: "2026-12-20" },
      { id: 4, name: "new2", viewCount: 1, createdAt: "2026-12-19" },
      { id: 5, name: "sale1", viewCount: 2, priceType: "sale", salePrice: 50, createdAt: "2026-01-01" },
      { id: 6, name: "sale2", viewCount: 3, priceType: "sale", salePrice: 60, createdAt: "2026-01-01" },
      { id: 7, name: "soldhot", viewCount: 999, status: "sold", createdAt: "2026-12-20" },
    ];
    const day1 = pickAutoTodayPicks(items, now);
    const day2 = pickAutoTodayPicks(items, new Date(now.getTime() + 86400000));
    expect(day1).toHaveLength(3);
    expect(new Set(day1.map((i) => i.id)).size).toBe(3);
    expect(day1.map((i) => i.id)).not.toContain(7);
    expect(day1.some((i) => [1, 2].includes(i.id))).toBe(true);
    expect(day1.some((i) => [3, 4].includes(i.id))).toBe(true);
    expect(day1.some((i) => [5, 6].includes(i.id))).toBe(true);
    expect(day2.map((i) => i.id)).not.toEqual(day1.map((i) => i.id));
    expect(pickTodayPicks(items, null, now).map((i) => i.id)).toEqual(day1.map((i) => i.id));
  });
  it("auto fills missing categories with hot items", () => {
    const items = [1, 2, 3, 4].map((id) => ({ id, name: `old${id}`, viewCount: 100 - id, createdAt: "2026-01-01" }));
    const picks = pickAutoTodayPicks(items, new Date("2026-12-21T04:00:00Z"));
    expect(picks).toHaveLength(3);
    expect(new Set(picks.map((i) => i.id)).size).toBe(3);
  });
  it("manual picks keep order and fill sold/missing with hot", () => {
    const items = [
      { id: 1, name: "a", viewCount: 10 },
      { id: 2, name: "b", viewCount: 9, status: "sold" },
      { id: 3, name: "c", viewCount: 8 },
      { id: 4, name: "hotfill", viewCount: 99 },
    ];
    expect(pickManualTodayPicks(items, [3, 2, 999]).map((i) => i.id)).toEqual([3, 4, 1]);
    expect(pickTodayPicks(items, { mode: "manual", itemIds: [1, 3, 4] }).map((i) => i.id)).toEqual([1, 3, 4]);
  });
  it("preset answers use item data only", () => {
    expect(presetAnswer("price", { id: 1, name: "熊貓", price: 5000 })).toContain("$5,000");
    expect(presetAnswer("price", { id: 1, name: "柬埔寨", priceType: "inquire" })).toContain("查詢價");
    expect(presetAnswer("stock", { id: 1, name: "x", status: "sold" })).toContain("售出");
    expect(presetAnswer("delivery", { id: 1, name: "x" })).toContain("問店主");
  });
});

describe("joa preset settings", () => {
  const item = { id: 1, name: "熊貓", price: 5000, status: "available" };
  it("defaults keep current questions and answers exactly", () => {
    expect(joaQuestionLabel(DEFAULT_JOA_PRESET_SETTINGS, "price")).toBe("呢件幾錢？");
    expect(joaQuestionLabel(null, "stock")).toBe("仲有冇貨？");
    expect(joaQuestionLabel(undefined, "delivery")).toBe("點交收？");
    for (const q of ["price", "stock", "delivery"] as const) {
      expect(joaPresetAnswer(q, item, "展櫃2", DEFAULT_JOA_PRESET_SETTINGS)).toBe(presetAnswer(q, item, "展櫃2"));
    }
    const inquire = { id: 2, name: "東埔寨", priceType: "inquire", status: "sold" };
    expect(joaPresetAnswer("price", inquire, "", null)).toBe(presetAnswer("price", inquire, ""));
    expect(joaPresetAnswer("stock", inquire, "", null)).toBe(presetAnswer("stock", inquire, ""));
  });
  it("merchant can rename questions and answers per button", () => {
    const settings = normalizeJoaPresetSettings({
      price: { question: "幾多錢呀？", answer: "{貨品名}喺{位置}，價錢係{價錢}。" },
      delivery: { question: null, answer: "交收請 WhatsApp 店主約時間。" },
    });
    expect(joaQuestionLabel(settings, "price")).toBe("幾多錢呀？");
    expect(joaQuestionLabel(settings, "stock")).toBe("仲有冇貨？");
    expect(joaPresetAnswer("price", item, "展櫃2", settings)).toContain("$5,000");
    expect(joaPresetAnswer("price", item, "展櫃2", settings)).toContain("熊貓喺（展櫃2）");
    expect(joaPresetAnswer("delivery", item, "", settings)).toBe("交收請 WhatsApp 店主約時間。");
  });
  it("auto price/stock is kept even if merchant deletes the token", () => {
    const settings = normalizeJoaPresetSettings({
      price: { question: null, answer: "好抵買，快啲問啦！" },
      stock: { question: null, answer: "應該仲有嘅。" },
    });
    expect(joaPresetAnswer("price", item, "", settings)).toContain("$5,000");
    const sold = { id: 3, name: "x", status: "sold" };
    expect(joaPresetAnswer("stock", sold, "", settings)).toContain("已經售出");
  });
  it("normalize trims, caps length and treats defaults as unset", () => {
    const settings = normalizeJoaPresetSettings({
      price: { question: "  呢件幾錢？  ", answer: "「{貨品名}」{位置}係{價錢}。" },
      stock: { question: "x".repeat(100), answer: "  " },
      bogus: { question: "no" },
    });
    expect(settings.price).toEqual({ question: null, answer: null });
    expect(settings.stock.question).toHaveLength(40);
    expect(settings.stock.answer).toBeNull();
    expect(normalizeJoaPresetSettings("junk")).toEqual(DEFAULT_JOA_PRESET_SETTINGS);
  });
});
