import { describe, expect, it } from "vitest";
import {
  addMarketIndexFavorite,
  buildMarketIndexTrend,
  classifyYear3Variety,
  createMarketIndexFavorite,
  dismissMarketIndexFavoriteDealUpdates,
  formatMarketIndexTrialExpiry,
  getDefaultMarketIndexScores,
  getDefaultMarketIndexVarietySelection,
  getMarketIndexFavoriteDealUpdates,
  marketIndexTrialMessage,
  marketIndexTrialDaysRemaining,
  hasMarketIndexResults,
  hasSelectedMarketIndexSubVarieties,
  hasNewMarketIndexDeals,
  MARKET_INDEX_EMPTY_RESULTS_HINT,
  MARKET_INDEX_YEAR3_VARIETIES,
  MARKET_INDEX_YEAR8_VARIETIES,
  MARKET_INDEX_YEAR8_SCORES,
  MARKET_INDEX_SCORE_OPTIONS,
  MARKET_INDEX_SCORE_FILTER_OPTIONS,
  MARKET_INDEX_ANY_AU_SCORE,
  MARKET_INDEX_ANY_SCORE,
  MARKET_INDEX_AU_SCORES,
  MARKET_INDEX_MS_SCORE_FILTER_OPTIONS,
  MARKET_INDEX_XF_OR_BELOW,
  MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN,
  expandMarketIndexScoreSelections,
  marketIndexScoreQueryPlan,
  classifyYear8Varieties,
  marketIndexRecordDedupKey,
  MARKET_INDEX_TOOLS_DEFAULT_EXPANDED,
  MARKET_INDEX_SUBSCRIPTION_RETURN_PATH,
  marketIndexSubscriptionClickAction,
  marketIndexSubscriptionLoginHref,
  marketIndexToolsToggleLabel,
  marketIndexYear3VarietyLabel,
  markMarketIndexFavoriteViewed,
  parseMarketIndexSearch,
  normalizeMarketIndexFilters,
  removeMarketIndexFavorite,
  type MarketIndexFilters,
} from "../client/src/lib/marketIndexEnhancements";
import {
  buildMarketIndexShareTrend,
  getMarketIndexShareFooterLines,
  getMarketIndexShareFooterLayout,
  getMarketIndexShareQrLayout,
  getMarketIndexShareQrUrl,
} from "../client/src/lib/marketIndexShareImage";
import year3VarietyData from "../client/src/data/marketIndexYear3Varieties.json";
import year8Data from "../client/src/data/marketIndexYear8.json";

const defaultFilters: MarketIndexFilters = {
  categories: ["機制幣"],
  subVarieties: ["袁大頭三年"],
  year3Varieties: ["普通版"],
  year8Varieties: [],
  ratings: ["PCGS"],
  scores: ["任何分數"],
};

describe("market index enhancement helpers", () => {
  it("returns an isolated any-score selection for initial load and variety changes", () => {
    const initialScores = getDefaultMarketIndexScores();
    const scoresAfterVarietyChange = getDefaultMarketIndexScores();

    expect(initialScores).toEqual([MARKET_INDEX_ANY_SCORE]);
    expect(scoresAfterVarietyChange).toEqual([MARKET_INDEX_ANY_SCORE]);
    expect(scoresAfterVarietyChange).not.toBe(initialScores);
  });

  it("starts with every market-index subcategory and child variety unselected", () => {
    const selection = getDefaultMarketIndexVarietySelection();

    expect(selection).toEqual({
      subVarieties: [],
      year3Varieties: [],
      year8Varieties: [],
    });
    expect(hasSelectedMarketIndexSubVarieties(selection.subVarieties)).toBe(false);
    expect(hasSelectedMarketIndexSubVarieties(["袁大頭三年"])).toBe(true);
  });

  it("defines all Year 8 filters and classifies known variant text without inventing records", () => {
    expect(MARKET_INDEX_YEAR8_VARIETIES).toEqual([
      "普通版",
      "牛口造",
      "缺口造",
      "缺口中(名譽版)",
      "廠點年(田華、小扁口)",
      "T點年",
      "豎點年",
      "下5珠 5Dots",
      "結上點 Ribbon Dots",
      "開口貝(實心葉)",
      "空心葉",
    ]);
    expect(classifyYear8Varieties({ variety: "牛口造" })).toEqual(["牛口造"]);
    expect(classifyYear8Varieties({ title: "缺口造版 PCGS MS63" })).toEqual(["缺口造"]);
    expect(classifyYear8Varieties({ title: "缺口“造”版 PCGS MS64" })).toEqual(["缺口造"]);
    expect(classifyYear8Varieties({ variety: "缺口中版" })).toEqual(["缺口中(名譽版)"]);
    expect(classifyYear8Varieties({ title: "田華、空心葉版" })).toEqual([
      "空心葉",
      "廠點年(田華、小扁口)",
    ]);
    expect(classifyYear8Varieties({ variety: "連口造下五珠" })).toEqual(["下5珠 5Dots"]);
    expect(classifyYear8Varieties({ title: "未標明子版" })).toEqual(["普通版"]);
    expect(MARKET_INDEX_YEAR8_SCORES).toEqual([
      "MS61", "MS62", "MS63", "MS64", "MS65",
      "MS66", "MS67", "MS68", "MS69", "MS70",
    ]);
    expect(MARKET_INDEX_YEAR8_SCORES.every((score) => Object.hasOwn(year8Data.grades, score))).toBe(true);
    expect(MARKET_INDEX_AU_SCORES.every((score) => !Object.hasOwn(year8Data.grades, score))).toBe(true);
    expect(Object.hasOwn(year8Data.grades, "XF或以下")).toBe(false);
    expect(MARKET_INDEX_SCORE_OPTIONS).toEqual([
      "XF或以下",
      "AU50", "AU53", "AU55", "AU58",
      ...MARKET_INDEX_YEAR8_SCORES.slice(0, 3),
      ...MARKET_INDEX_YEAR8_SCORES.slice(3),
      "MS63+", "MS64+", "MS65+", "MS", "PF", "樣幣",
    ]);
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS.slice(0, 13)).toEqual([
      "任何分數", "XF或以下", "任何AU分數",
      "MS61/+", "MS62/+", "MS63/+", "MS64/+", "MS65/+",
      "MS66/+", "MS67/+", "MS68/+", "MS69/+", "MS70",
    ]);
    expect(MARKET_INDEX_MS_SCORE_FILTER_OPTIONS).toEqual([
      "MS61/+", "MS62/+", "MS63/+", "MS64/+", "MS65/+",
      "MS66/+", "MS67/+", "MS68/+", "MS69/+", "MS70",
    ]);
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("MS63+");
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("MS64+");
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("MS65+");
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("AU50");
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("AU53");
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("AU55");
    expect(MARKET_INDEX_SCORE_FILTER_OPTIONS).not.toContain("AU58");
  });

  it("expands aggregate grade filters with OR semantics and keeps any-score unrestricted", () => {
    expect(expandMarketIndexScoreSelections([MARKET_INDEX_ANY_AU_SCORE])).toEqual([
      "AU50", "AU53", "AU55", "AU58",
    ]);
    expect(expandMarketIndexScoreSelections([MARKET_INDEX_ANY_AU_SCORE, "AU50", "MS61"])).toEqual([
      "AU50", "AU53", "AU55", "AU58", "MS61",
    ]);
    expect(expandMarketIndexScoreSelections([MARKET_INDEX_XF_OR_BELOW, "MS61"])).toEqual([
      "XF或以下", "MS61",
    ]);
    expect(expandMarketIndexScoreSelections(["MS63/+"])).toEqual(["MS63", "MS63+"]);
    expect(marketIndexScoreQueryPlan(["MS63/+"]).exactScores).toEqual(["MS63", "MS63+"]);
    expect(marketIndexScoreQueryPlan(["MS61/+", "MS63/+", "AU50"]).exactScores).toEqual([
      "MS61", "MS61+", "MS63", "MS63+", "AU50",
    ]);
    expect(marketIndexScoreQueryPlan([
      MARKET_INDEX_ANY_AU_SCORE,
      MARKET_INDEX_XF_OR_BELOW,
      "MS63/+",
      "MS70",
    ])).toEqual({
      unrestricted: false,
      includeXfOrBelow: true,
      exactScores: ["AU50", "AU53", "AU55", "AU58", "MS63", "MS63+", "MS70"],
    });
    for (let grade = 61; grade <= 69; grade += 1) {
      expect(marketIndexScoreQueryPlan([`MS${grade}/+`]).exactScores).toEqual([
        `MS${grade}`,
        `MS${grade}+`,
      ]);
    }
    expect(marketIndexScoreQueryPlan([MARKET_INDEX_ANY_SCORE, "AU50"]).unrestricted).toBe(true);
    expect(marketIndexScoreQueryPlan([MARKET_INDEX_XF_OR_BELOW, "AU50"]).includeXfOrBelow).toBe(true);
    const xfOrBelow = new RegExp(MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN);
    expect(["XF", "XF45", "VF35", "F12", "VG8", "G4", "AG3", "FR2", "PO1"].every((score) => xfOrBelow.test(score))).toBe(true);
    expect(["AU50", "MS61"].some((score) => xfOrBelow.test(score))).toBe(false);
  });

  it("keeps only audited Year 8 sales once and records source exclusions", () => {
    let sourceCount = 0;
    let dedupCount = 0;
    for (const [score, grade] of Object.entries(year8Data.grades)) {
      sourceCount += grade.records.length;
      const seen = new Set<string>();
      for (const record of grade.records) {
        const key = marketIndexRecordDedupKey("袁大頭八年", score, record);
        if (!seen.has(key)) {
          seen.add(key);
          dedupCount++;
        }
      }
      expect(seen.size).toBe(grade.records.length);
    }
    expect(sourceCount).toBe(21);
    expect(dedupCount).toBe(sourceCount);
    expect(year8Data.excluded_record_count).toBe(9);
    expect(
      year8Data.audit_excluded.reduce(
        (count, record) => count + (record.excluded_records ?? 1),
        0,
      ),
    ).toBe(9);
  });

  it("reports audited Year 8 counts by grade and classified variety", () => {
    const byGrade: Record<string, number> = {};
    const byVariety: Record<string, number> = {};
    for (const [score, grade] of Object.entries(year8Data.grades)) {
      byGrade[score] = grade.records.length;
      expect(grade.summary.count).toBe(grade.records.length);
      for (const record of grade.records) {
        for (const variety of classifyYear8Varieties(record)) {
          byVariety[variety] = (byVariety[variety] ?? 0) + 1;
        }
      }
    }
    expect(byGrade).toEqual({
      MS61: 2, MS62: 3, MS63: 8, MS64: 8, MS65: 0,
      MS66: 0, MS67: 0, MS68: 0, MS69: 0, MS70: 0,
    });
    expect(byVariety).toEqual({
      "下5珠 5Dots": 1,
      "普通版": 18,
      "豎點年": 1,
      "空心葉": 1,
    });
  });

  it("keeps Year 8 grade and yearly price summaries synchronized with records", () => {
    for (const grade of Object.values(year8Data.grades)) {
      const rows = grade.records as unknown as Array<{
        date: string;
        hammer_hkd: number;
      }>;
      const amounts = rows.map((record) => record.hammer_hkd).sort((a, b) => a - b);
      const middle = Math.floor(amounts.length / 2);
      const median =
        amounts.length === 0
          ? null
          : amounts.length % 2 === 0
            ? (amounts[middle - 1] + amounts[middle]) / 2
            : amounts[middle];
      expect(grade.summary.median_hkd).toBe(median);
      expect(grade.summary.low_hkd).toBe(amounts[0] ?? null);
      expect(grade.summary.high_hkd).toBe(amounts.at(-1) ?? null);

      const grouped = new Map<string, number[]>();
      for (const record of rows) {
        const year = record.date.slice(0, 4);
        grouped.set(year, [...(grouped.get(year) ?? []), record.hammer_hkd]);
      }
      const yearly = Object.fromEntries(
        [...grouped.entries()].map(([year, values]) => [
          year,
          {
            avg_hkd: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
            count: values.length,
          },
        ]),
      );
      if (!Object.keys(yearly).length) {
        expect(grade.summary.yearly_index).toBeNull();
      } else {
        const base = Object.values(yearly)[0].avg_hkd;
        expect(grade.summary.yearly_index).toEqual(
          Object.fromEntries(
            Object.entries(yearly).map(([year, value]) => [
              year,
              { ...value, index: Math.round((value.avg_hkd / base) * 100) },
            ]),
          ),
        );
      }
    }
  });

  it("requires verifiable PCGS grade, hammer basis, source and correct HKD conversion", () => {
    for (const [score, grade] of Object.entries(year8Data.grades)) {
      for (const rawRecord of grade.records) {
        const record = rawRecord as unknown as {
          date?: string;
          house?: string;
          auction_name?: string;
          rating?: string;
          grade?: string;
          original_currency?: string;
          original_amount?: number;
          original_price_basis?: string;
          buyer_premium_rate?: number;
          hammer_currency_amount?: number;
          fx_rate_hkd?: number;
          hammer_hkd?: number;
          url?: string;
          price_source_url?: string;
        };
        expect(record.date).toBeTruthy();
        expect(record.house).toBeTruthy();
        expect(record.auction_name).toBeTruthy();
        expect(record.rating).toBe("PCGS");
        expect(record.grade).toBe(score);
        expect(["RMB", "USD"]).toContain(record.original_currency);
        expect(record.original_amount).toBeGreaterThan(0);
        expect(record.original_price_basis).toBeTruthy();
        expect(record.buyer_premium_rate).toBeGreaterThanOrEqual(0);
        expect(record.hammer_currency_amount).toBeGreaterThan(0);
        expect(record.fx_rate_hkd).toBeGreaterThan(0);
        expect(record.hammer_hkd).toBe(
          Math.round(record.hammer_currency_amount! * record.fx_rate_hkd!),
        );
        expect(record.url).toMatch(/^https?:\/\//);
        expect(record.price_source_url).toMatch(/^https?:\/\//);

        const expectedHammerAmount =
          record.original_price_basis === "hammer"
            ? record.original_amount!
            : record.original_amount! / (1 + record.buyer_premium_rate!);
        expect(record.hammer_currency_amount).toBe(expectedHammerAmount);
      }
    }
  });

  it("parses Year 8 keyword searches into an enabled variety filter", () => {
    const parsed = parseMarketIndexSearch("袁大頭八年 MS64", defaultFilters);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.filters.subVarieties).toEqual(["袁大頭八年"]);
    expect(parsed.filters.year8Varieties).toEqual(["普通版"]);
    expect(parsed.filters.scores).toEqual(["MS64"]);
    expect(normalizeMarketIndexFilters(parsed.filters).year3Varieties).toEqual([]);
  });

  it("deduplicates repeat imports by auction lot and keeps distinct unticketed lots separate", () => {
    const lotOne = { house: "Heritage", auction_name: "Sale A", lot: "100", title: "coin A" };
    const sameLot = { ...lotOne, title: "coin A alternate text" };
    const noLotOne = { house: "ACG", date: "2026-12-20", url: "report", title: "coin A" };
    const noLotTwo = { house: "ACG", date: "2026-12-20", url: "report", title: "coin B" };
    expect(marketIndexRecordDedupKey("袁大頭八年", "MS63", lotOne))
      .toBe(marketIndexRecordDedupKey("袁大頭八年", "MS63", sameLot));
    expect(marketIndexRecordDedupKey("袁大頭八年", "MS63", noLotOne))
      .not.toBe(marketIndexRecordDedupKey("袁大頭八年", "MS63", noLotTwo));
  });

  it("states that unpopulated filter combinations are omitted and hides empty result cards", () => {
    expect(MARKET_INDEX_EMPTY_RESULTS_HINT).toBe("* 已選擇的品種/分數 未有數據的不會顯示 *");
    expect(hasMarketIndexResults(0)).toBe(false);
    expect(hasMarketIndexResults(1)).toBe(true);
    expect(hasMarketIndexResults(Number.NaN)).toBe(false);
  });

  it("starts the tools panel collapsed and labels both disclosure states", () => {
    expect(MARKET_INDEX_TOOLS_DEFAULT_EXPANDED).toBe(false);
    expect(marketIndexToolsToggleLabel(false)).toBe("搜尋");
    expect(marketIndexToolsToggleLabel(true)).toBe("收起搜尋");
  });

  it("returns unauthenticated subscription clicks to the market page and reopens subscribe", () => {
    expect(MARKET_INDEX_SUBSCRIPTION_RETURN_PATH).toBe("/market-index?subscribe=1");
    expect(marketIndexSubscriptionLoginHref()).toBe("/login?from=%2Fmarket-index%3Fsubscribe%3D1");
    expect(marketIndexSubscriptionClickAction(false)).toEqual({
      type: "login",
      href: "/login?from=%2Fmarket-index%3Fsubscribe%3D1",
    });
    expect(marketIndexSubscriptionClickAction(true)).toEqual({ type: "open-subscription" });
  });

  it("formats trial expiry dates in Hong Kong time", () => {
    expect(formatMarketIndexTrialExpiry("2026-01-01T16:30:00.000Z")).toBe("2026-01-02");
    expect(formatMarketIndexTrialExpiry(null)).toBeNull();
  });

  it("counts trial days by Hong Kong calendar dates and handles same-day expiry", () => {
    expect(marketIndexTrialDaysRemaining("2026-01-03T00:00:00.000Z", new Date("2026-01-01T16:30:00.000Z"))).toBe(1);
    expect(marketIndexTrialDaysRemaining("2026-01-02T15:00:00.000Z", new Date("2026-01-02T01:00:00.000Z"))).toBe(0);
    expect(marketIndexTrialDaysRemaining("2026-01-01T15:00:00.000Z", new Date("2026-01-02T01:00:00.000Z"))).toBe(0);
    expect(marketIndexTrialDaysRemaining(null)).toBeNull();
  });

  it("formats the one-line trial message with only the remaining-days segment highlighted", () => {
    const trial = marketIndexTrialMessage(
      true,
      "2027-01-25T12:00:00.000Z",
      new Date("2026-12-26T04:00:00.000Z"),
    );

    expect(trial).toEqual({
      expiryDate: "2027-01-25",
      daysRemaining: 30,
      remainingText: "剩餘 30 日",
      text: "基本版 免費試用至 2027-01-25 剩餘 30 日",
    });
    expect(marketIndexTrialMessage(
      true,
      "2026-12-26T12:00:00.000Z",
      new Date("2026-12-26T04:00:00.000Z"),
    )?.remainingText).toBe("剩餘 0 日（今日到期）");
    expect(marketIndexTrialMessage(
      false,
      "2027-01-25T12:00:00.000Z",
      new Date("2026-12-26T04:00:00.000Z"),
    )).toBeNull();
    expect(marketIndexTrialMessage(true, null)).toBeNull();
  });

  it("splits Gansu curved-stroke records from Gansu and removes the obsolete variety", () => {
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("甘肅版");
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("甘肅曲筆民");
    expect(MARKET_INDEX_YEAR3_VARIETIES.indexOf("甘肅曲筆民")).toBe(
      MARKET_INDEX_YEAR3_VARIETIES.indexOf("甘肅版") + 1,
    );
    expect(marketIndexYear3VarietyLabel("甘肅版")).toBe("甘肅版 Kansu");
    expect(marketIndexYear3VarietyLabel("甘肅曲筆民")).toBe("甘肅曲筆民 Kansu Curved");
    expect(MARKET_INDEX_YEAR3_VARIETIES.indexOf("甘肅加字版")).toBe(
      MARKET_INDEX_YEAR3_VARIETIES.indexOf("甘肅曲筆民") + 1,
    );
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("挑华 Strg Col Wk Patch");
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("甘肃-落叶版 Extra Leaf");
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("軍阀 Military");
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("燕子版 Bird Rev");
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("三年八背 Open Leaf Rev");
    expect(MARKET_INDEX_YEAR3_VARIETIES).not.toContain("粗髮");
    expect(marketIndexYear3VarietyLabel("竹節花")).toBe("竹節花 Bold Leaves / 粗葉");
    expect(marketIndexYear3VarietyLabel("雲南版")).toBe("雲南版 Lg Char");
    expect(marketIndexYear3VarietyLabel("湖南捲髮")).toBe("湖南版 Curly Hair/Hunan Long Denticle");
    expect(marketIndexYear3VarietyLabel("新疆版")).toBe("新疆版 SinKiang");
    expect(marketIndexYear3VarietyLabel("小嘉禾")).toBe("小嘉禾 Small Leaves");
    expect(marketIndexYear3VarietyLabel("三角圓")).toBe("三角圓 圓CN");
    expect(marketIndexYear3VarietyLabel("T字邊")).toBe("T字邊 T Edge");
    expect(marketIndexYear3VarietyLabel("鷹洋邊")).toBe("鷹洋邊 8R Edge");
    expect(marketIndexYear3VarietyLabel("簽字版樣幣")).toBe("簽字樣幣 L.Giorgi");
    expect(MARKET_INDEX_YEAR3_VARIETIES).toContain("七分臉 3/4 Facing Bust");
    expect(marketIndexYear3VarietyLabel("七分臉 3/4 Facing Bust")).toBe("七分臉 3/4 Facing Bust");
    expect(marketIndexYear3VarietyLabel("山東大扣")).toBe("山東大扣 Big Button");
    expect(marketIndexYear3VarietyLabel("福建版")).toBe("福建 Fukien");
    expect(marketIndexYear3VarietyLabel("淺O")).toBe("淺O Weak O");
    expect(marketIndexYear3VarietyLabel("O版")).toBe("O版");
    expect(classifyYear3Variety({ variety: "淺O", title_zh: "袁大頭三年淺O" })).toBe("淺O");
    expect(classifyYear3Variety({ variety: "O版", title_zh: "袁大頭三年 O版" })).toBe("O版");
    expect(classifyYear3Variety({ variety: "甘肅版", title: "民国三年袁世凯像壹圆甘肃曲笔“民”版" })).toBe("甘肅曲筆民");
    expect(classifyYear3Variety({ variety: "甘肅版", title: "甘肃曲笔民版" })).toBe("甘肅曲筆民");
    expect(classifyYear3Variety({ variety: "甘肅版", title_zh: "甘肅版，直筆「民」" })).toBe("甘肅版");
    expect(classifyYear3Variety({ variety: "甘肅加字版", title: "甘肅曲筆民版" })).toBe("甘肅加字版");
  });

  it("keeps the single Double O sale separate and between O and Weak O", () => {
    const records = year3VarietyData.records.filter((record) => record.variety === "雙O版");

    expect(MARKET_INDEX_YEAR3_VARIETIES.indexOf("雙O版")).toBe(
      MARKET_INDEX_YEAR3_VARIETIES.indexOf("O版") + 1,
    );
    expect(MARKET_INDEX_YEAR3_VARIETIES.indexOf("淺O")).toBe(
      MARKET_INDEX_YEAR3_VARIETIES.indexOf("雙O版") + 1,
    );
    expect(marketIndexYear3VarietyLabel("雙O版")).toBe("雙O版");
    expect(records).toHaveLength(1);
    expect(classifyYear3Variety(records[0])).toBe("雙O版");
    expect(records[0].grade).toBe("PCGS MS64");
    expect(records[0].hammer_hkd).toBe(87200);
  });

  it("loads and normalizes all three Tiaohua records into the searchable variety", () => {
    const records = year3VarietyData.records.filter((record) =>
      ["挑华", "挑華版"].includes(record.variety),
    );

    expect(records).toHaveLength(3);
    expect(records.map((record) => classifyYear3Variety(record))).toEqual([
      "挑华 Strg Col Wk Patch",
      "挑华 Strg Col Wk Patch",
      "挑华 Strg Col Wk Patch",
    ]);
    expect(records.map((record) => record.grade)).toEqual([
      "PCGS MS63+",
      "PCGS MS64",
      "PCGS MS65+",
    ]);
  });

  it("keeps the four explicitly empty varieties separate from all existing records", () => {
    const emptyVarieties = [
      "甘肃-落叶版 Extra Leaf",
      "軍阀 Military",
      "燕子版 Bird Rev",
      "三年八背 Open Leaf Rev",
    ];
    const classifiedData = year3VarietyData.records.map((record) => classifyYear3Variety(record));

    for (const variety of emptyVarieties) {
      expect(MARKET_INDEX_YEAR3_VARIETIES).toContain(variety);
      expect(classifiedData).not.toContain(variety);
    }
  });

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

  it("calculates separate and aggregate new-sale counts for multiple favorites", () => {
    const first = createMarketIndexFavorite(defaultFilters, "MS63", {
      count: 7,
      latestDate: "2026-01-01",
    });
    const secondFilters = { ...defaultFilters, scores: ["MS64"] };
    const second = createMarketIndexFavorite(secondFilters, "MS64", {
      count: 3,
      latestDate: "2026-01-02",
    });
    const updates = getMarketIndexFavoriteDealUpdates([first, second], [
      { id: first.id, count: 9, latestDate: "2026-03-01" },
      { id: second.id, count: 5, latestDate: "2026-03-02" },
    ]);

    expect(updates.map(({ favoriteId, newDeals }) => [favoriteId, newDeals])).toEqual([
      [first.id, 2],
      [second.id, 2],
    ]);
    expect(updates.reduce((total, update) => total + update.newDeals, 0)).toBe(4);
  });

  it("does not notify for unchanged or decreased counts and ignores unowned summaries", () => {
    const favorite = createMarketIndexFavorite(defaultFilters, "MS63", {
      count: 7,
      latestDate: "2026-01-01",
    });
    expect(getMarketIndexFavoriteDealUpdates([favorite], [
      { id: favorite.id, count: 7, latestDate: "2026-03-01" },
    ])).toEqual([]);
    expect(getMarketIndexFavoriteDealUpdates([favorite], [
      { id: favorite.id, count: 6, latestDate: "2025-12-01" },
    ])).toEqual([]);
    expect(getMarketIndexFavoriteDealUpdates([favorite], [
      { id: "another-user-favorite", count: 9, latestDate: "2026-03-01" },
    ])).toEqual([]);
    expect(getMarketIndexFavoriteDealUpdates([], [
      { id: favorite.id, count: 9, latestDate: "2026-03-01" },
    ])).toEqual([]);
  });

  it("persists dismissed counts to avoid repeat popups and advances the viewed baseline", () => {
    const favorite = createMarketIndexFavorite(defaultFilters, "MS63", {
      count: 7,
      latestDate: "2026-01-01",
    });
    const current = [{ id: favorite.id, count: 9, latestDate: "2026-03-01" }];
    const dismissed = dismissMarketIndexFavoriteDealUpdates([favorite], current);

    expect(dismissed[0].baseline.count).toBe(7);
    expect(dismissed[0].dismissedCount).toBe(9);
    expect(getMarketIndexFavoriteDealUpdates(dismissed, current)).toEqual([]);
    expect(getMarketIndexFavoriteDealUpdates(dismissed, [
      { id: favorite.id, count: 10, latestDate: "2026-04-01" },
    ])[0].newDeals).toBe(1);

    const viewed = markMarketIndexFavoriteViewed(dismissed, favorite.id, current[0]);
    expect(viewed[0].baseline).toEqual({ count: 9, latestDate: "2026-03-01" });
    expect(viewed[0].dismissedCount).toBe(9);
    expect(getMarketIndexFavoriteDealUpdates(viewed, current)).toEqual([]);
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

  it("parses slash-plus grade searches as base and plus-grade selections", () => {
    const parsedWithPrefix = parseMarketIndexSearch("袁大頭八年 MS63/+", defaultFilters);
    const parsedWithoutPrefix = parseMarketIndexSearch("63/+", defaultFilters);

    expect(parsedWithPrefix.ok && parsedWithPrefix.filters.scores).toEqual(["MS63/+"]);
    expect(parsedWithoutPrefix.ok && parsedWithoutPrefix.filters.scores).toEqual(["MS63/+"]);
    expect(parsedWithPrefix.ok && expandMarketIndexScoreSelections(parsedWithPrefix.filters.scores))
      .toEqual(["MS63", "MS63+"]);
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

  it("lays out share-image trends safely for zero, one, and dated sales", () => {
    const empty = buildMarketIndexShareTrend([], null);
    expect(empty.points).toEqual([]);
    expect(empty.medianY).toBeNull();

    const single = buildMarketIndexShareTrend([
      { date: "2026-03-01", hammer_hkd: 8720 },
    ], 8720);
    expect(single.points).toHaveLength(1);
    expect(single.points[0].x).toBeCloseTo((245 + 988) / 2);
    expect(single.points[0].y).toBeGreaterThanOrEqual(1070);
    expect(single.points[0].y).toBeLessThanOrEqual(1158);
    expect(single.medianY).toBeCloseTo(single.points[0].y);

    const multiple = buildMarketIndexShareTrend([
      { date: "2026-03-01", hammer_hkd: 9200 },
      { date: "2026-01-01", hammer_hkd: 7800 },
      { date: null, hammer_hkd: 8500 },
    ], 8500);
    expect(multiple.points.map((point) => point.date)).toEqual([
      "2026-01-01",
      "2026-03-01",
      "日期未提供",
    ]);
    expect(multiple.points.every((point) => point.x >= 245 && point.x <= 988)).toBe(true);
    expect(multiple.points.every((point) => point.y >= 1070 && point.y <= 1158)).toBe(true);
    expect(multiple.medianY).not.toBeNull();
  });

  it("keeps the exact three share-image footer lines in the requested order", () => {
    expect(getMarketIndexShareFooterLines()).toEqual([
      "全部成交拍賣以落槌價計算，不含佣金",
      "數據來源：Spink、Stack's Bowers、Heritage、北京阿城哥、上海泓盛、中國嘉德、北京誠軒、北京保利",
      "hongxcollections.com® | 大BB錢幣店®",
    ]);
  });

  it("leaves a 30px gap above the brand and at least 30px below it", () => {
    const layout = getMarketIndexShareFooterLayout(1280, 4, 14, 4);

    expect(layout.gap).toBe(30);
    expect(layout.brandBaseline).toBe(1328);
    expect(layout.minCanvasHeight - (layout.brandBaseline + 4)).toBeGreaterThanOrEqual(30);
  });

  it("encodes the current site market page and places the QR card at the upper right", () => {
    expect(getMarketIndexShareQrUrl("https://uat.hongxcollections.com")).toBe(
      "https://uat.hongxcollections.com/market-index",
    );
    const qr = getMarketIndexShareQrLayout();
    expect(qr.card.x).toBeGreaterThan(800);
    expect(qr.card.top).toBeLessThan(60);
    expect(qr.x).toBeGreaterThan(qr.card.x);
    expect(qr.x + qr.size).toBeLessThan(qr.card.x + qr.card.width);
    expect(qr.labelX).toBe(qr.card.x + qr.card.width / 2);
    expect(qr.labelBaseline).toBeLessThan(230);
    expect(qr.card.top + qr.card.height).toBeLessThan(240);
    expect(qr.canvasHeight).toBe(1350);
  });
});
