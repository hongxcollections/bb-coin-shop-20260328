import { describe, expect, it } from "vitest";
import {
  addMarketIndexFavorite,
  buildMarketIndexTrend,
  createMarketIndexFavorite,
  hasNewMarketIndexDeals,
  parseMarketIndexSearch,
  removeMarketIndexFavorite,
  type MarketIndexFilters,
} from "../client/src/lib/marketIndexEnhancements";

const defaultFilters: MarketIndexFilters = {
  categories: ["機制幣"],
  subVarieties: ["袁大頭三年"],
  year3Varieties: ["普通版"],
  ratings: ["PCGS"],
  scores: ["MS63"],
};

describe("market index enhancement helpers", () => {
  it("adds a favorite once and removes it by its stable filter key", () => {
    const first = createMarketIndexFavorite(defaultFilters, "袁大頭三年 · 普通版 · PCGS · MS63", {
      count: 7,
      latestDate: "2026-02-01",
    }, "2026-12-25T00:00:00.000Z");
    const added = addMarketIndexFavorite([], first);

    expect(addMarketIndexFavorite(added, first)).toHaveLength(1);
    expect(removeMarketIndexFavorite(added, first.id)).toEqual([]);
  });

  it("marks a favorite when the latest sale date or count advances", () => {
    const baseline = { count: 7, latestDate: "2026-02-01" };

    expect(hasNewMarketIndexDeals({ count: 8, latestDate: "2026-02-01" }, baseline)).toBe(true);
    expect(hasNewMarketIndexDeals({ count: 7, latestDate: "2026-03-01" }, baseline)).toBe(true);
    expect(hasNewMarketIndexDeals({ count: 7, latestDate: "2026-02-01" }, baseline)).toBe(false);
    expect(hasNewMarketIndexDeals(undefined, baseline)).toBe(false);
  });

  it("parses 大頭63 as Yuan Datou year-three PCGS MS63", () => {
    const parsed = parseMarketIndexSearch("大頭63", {
      ...defaultFilters,
      categories: ["紙幣"],
      year3Varieties: ["三角圓"],
      ratings: ["NGC"],
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters.categories).toEqual(["機制幣"]);
    expect(parsed.filters.subVarieties).toEqual(["袁大頭三年"]);
    expect(parsed.filters.year3Varieties).toEqual(["普通版"]);
    expect(parsed.filters.ratings).toEqual(["NGC"]);
    expect(parsed.filters.scores).toEqual(["MS63"]);
    expect(parsed.label).toContain("MS63");
    expect(parseMarketIndexSearch("三年大頭", defaultFilters).ok).toBe(true);
  });

  it("parses year, variety, rating and score without guessing unsupported queries", () => {
    const parsed = parseMarketIndexSearch("八年 MS64 NGC", defaultFilters);
    const nineYear = parseMarketIndexSearch("九年", defaultFilters);
    const tenYear = parseMarketIndexSearch("十年", defaultFilters);
    const scoreOnly = parseMarketIndexSearch("63分", defaultFilters);
    const triangle = parseMarketIndexSearch("三角圓 PCGS", defaultFilters);

    expect(parsed.ok && parsed.filters.subVarieties).toEqual(["袁大頭八年"]);
    expect(parsed.ok && parsed.filters.ratings).toEqual(["NGC"]);
    expect(parsed.ok && parsed.filters.scores).toEqual(["MS64"]);
    expect(nineYear.ok && nineYear.filters.subVarieties).toEqual(["袁大頭九年"]);
    expect(tenYear.ok && tenYear.filters.subVarieties).toEqual(["袁大頭十年"]);
    expect(parsed.ok && parsed.filters.year3Varieties).toEqual([]);
    expect(scoreOnly.ok && scoreOnly.filters.scores).toEqual(["MS63"]);
    expect(triangle.ok && triangle.filters.year3Varieties).toEqual(["三角圓"]);
    expect(parseMarketIndexSearch("未知藏品", defaultFilters).ok).toBe(false);
    expect(parseMarketIndexSearch("紙幣63", defaultFilters).ok).toBe(false);
  });

  it("handles empty, single, duplicate-date, and missing-date chart input", () => {
    expect(buildMarketIndexTrend([], null).points).toEqual([]);

    const single = buildMarketIndexTrend([{ date: "2025-01-01", hammer_hkd: 8720 }], 8720);
    expect(single.points).toHaveLength(1);
    expect(single.points[0].x).toBe(383);
    expect(Number.isFinite(single.points[0].y)).toBe(true);

    const sameDate = buildMarketIndexTrend([
      { date: "2025-01-01", hammer_hkd: 9000 },
      { date: "2025-01-01", hammer_hkd: 8000 },
      { date: null, hammer_hkd: 8500 },
    ], 8500);
    expect(sameDate.points.map((point) => point.date)).toEqual(["2025-01-01", "2025-01-01", "日期未提供"]);
    expect(new Set(sameDate.points.map((point) => point.x)).size).toBe(3);
    expect(sameDate.medianY).not.toBeNull();
  });
});
