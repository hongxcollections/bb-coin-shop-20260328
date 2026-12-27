export const MARKET_INDEX_YEAR3_VARIETIES = [
  "普通版", "三角圓", "修肩 Recut", "大星 Lg⛤", "中星 Med☆", "O版", "雙O版", "淺O", "竹節花", "山東大扣", "新疆版", "大耳版 Large Ear", "湖南捲髮",
  "甘肅版", "甘肅曲筆民", "甘肅加字版", "甘肃-落叶版 Extra Leaf", "軍閥 Military Issue",
  "開口貝", "福建版", "挑华 Strg Col Wk Patch", "雲南版", "武昌版",
  "燕子版 Bird Rev", "三年八背 Open Leaf Rev", "小嘉禾", "T字邊", "鷹洋邊", "簽字版樣幣", "七分臉 3/4 Facing Bust", "蘇維埃加蓋", "錯體 Error", "半精制 PL",
];

export const MARKET_INDEX_YEAR8_VARIETIES = [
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
  "空心葉", "軍閥 Military Issue", "錯體 Error", "半精制 PL",
] as const;

export const MARKET_INDEX_YEAR9_VARIETIES = [  "精髮 Fine Hair",  "九精三背",  "中髮",  "中髮(小嘉禾)",  "粗髮",  "海南版 Hainan",  "牛口造7點年",  "缺口造",  "大肩章",  "大耳版 Large Ear","軍閥 Military Issue","錯體 Error","半精制 PL"] as const;export const MARKET_INDEX_ANY_SCORE = "任何分數";
export const MARKET_INDEX_YEAR10_VARIETIES_DUP = ["標準版","7點/T點年","豎點年 Vertical 年 CN(名譽品)","六角星 6 Star","方肩章","開口中 Open 中","缺口造 造 Missing Bars","10年8背 Reverse of 1919","10年9像 Type of 1920","大耳版 Large Ear","(P)八九不離十 5 Dots Type of 1920","(N)八九不離十 BUST OF 1920 REVERSE OF 1919","軍閥 Military Issue","錯體 Error","半精制 PL"] as const; export const MARKET_INDEX_XF_OR_BELOW = "XF或以下";
export const MARKET_INDEX_SUN_VARIETIES = ["普通六角星","出頭圓","右三花 3Lvs RT","左右三花 3Lvs L/R","日字花/三大O","單日/雙日開 Var Single/Double 日","海南版","八字貝(南京初版)","軍閥 Military Issue","上五星 High ★s","下五星 Low ★s"] as const; export const MARKET_INDEX_ANY_AU_SCORE = "任何AU分數";
export const MARKET_INDEX_JUNK21_VARIETIES = ["三鳥 Birds","普通版","錯體 Error","半精制 PL"] as const; export const MARKET_INDEX_JUNK22_VARIETIES = ["普通版","錯體 Error","半精制 PL"] as const; export const MARKET_INDEX_JUNK23_VARIETIES = ["標準版","飄帶版","火炬版 Torch","異耳版 Modified ear","美國費城版 Philadelphia Restrike","雲南滇版 Yunnan","幽靈船","一繩版 1 Sail Line","六繩版 6 Sail Lines","錯體 Error","半精制 PL"] as const; export function getDefaultMarketIndexVarietySelection(): {
  subVarieties: string[];
  year3Varieties: string[];
  year8Varieties: string[];  year9Varieties: string[]; year10Varieties: string[]; sunVarieties: string[]; junkVarieties: string[];
} {
  return { subVarieties: [], year3Varieties: [], year8Varieties: [], year9Varieties: [], year10Varieties: [], sunVarieties: [], junkVarieties: [] };
}

export function hasSelectedMarketIndexSubVarieties(subVarieties: string[]): boolean {
  return subVarieties.length > 0;
}

export function getDefaultMarketIndexScores(): string[] {
  return [MARKET_INDEX_ANY_SCORE];
}

export const MARKET_INDEX_YEAR10_VARIETIES = ["標準版","7點/T點年","豎點年 Vertical 年 CN(名譽品)","六角星 6 Star","方肩章","開口中 Open 中","缺口造 造 Missing Bars","10年8背 Reverse of 1919","10年9像 Type of 1920","大耳版 Large Ear","(P)八九不離十 5 Dots Type of 1920","(N)八九不離十 BUST OF 1920 REVERSE OF 1919","軍閥 Military Issue","錯體 Error","半精制 PL"] as const; export const MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN = "^(XF|VF|F|VG|G|AG|FR|PO)([0-9]+)?$";
export const MARKET_INDEX_AU_SCORES = ["AU50", "AU53", "AU55", "AU58"] as const;
export const MARKET_INDEX_MS_SCORE_FILTER_OPTIONS = [
  "MS61/+", "MS62/+", "MS63/+", "MS64/+", "MS65/+",
  "MS66/+", "MS67/+", "MS68/+", "MS69/+", "MS70",
] as const;
export const MARKET_INDEX_SCORE_OPTIONS = [
  MARKET_INDEX_XF_OR_BELOW,
  ...MARKET_INDEX_AU_SCORES,
  "MS61", "MS62", "MS63", "MS64", "MS65", "MS66", "MS67", "MS68", "MS69", "MS70",
  "MS63+", "MS64+", "MS65+", "MS", "PF", "樣幣",
] as const;
export const MARKET_INDEX_SCORE_FILTER_OPTIONS = [
  MARKET_INDEX_ANY_SCORE,
  MARKET_INDEX_XF_OR_BELOW,
  MARKET_INDEX_ANY_AU_SCORE,
  ...MARKET_INDEX_MS_SCORE_FILTER_OPTIONS,
  "MS", "PF", "樣幣",
] as const;
export const MARKET_INDEX_YEAR8_SCORES = MARKET_INDEX_SCORE_OPTIONS.filter((score) =>
  /^MS(?:6[1-9]|70)$/.test(score),
);

export type MarketIndexScoreQueryPlan = {
  unrestricted: boolean;
  includeXfOrBelow: boolean;
  exactScores: string[];
};

export function marketIndexScoreQueryPlan(selectedScores: string[]): MarketIndexScoreQueryPlan {
  if (!selectedScores.length || selectedScores.includes(MARKET_INDEX_ANY_SCORE)) {
    return { unrestricted: true, includeXfOrBelow: false, exactScores: [] };
  }
  const exactScores = new Set<string>();
  let includeXfOrBelow = false;
  for (const score of selectedScores) {
    if (score === MARKET_INDEX_XF_OR_BELOW) {
      includeXfOrBelow = true;
    } else if (score === MARKET_INDEX_ANY_AU_SCORE) {
      MARKET_INDEX_AU_SCORES.forEach((auScore) => exactScores.add(auScore));
    } else {
      const msWithPlus = score.match(/^(MS6[1-9])\/\+$/);
      if (msWithPlus) {
        exactScores.add(msWithPlus[1]);
        exactScores.add(`${msWithPlus[1]}+`);
      } else {
        exactScores.add(score);
      }
    }
  }
  return { unrestricted: false, includeXfOrBelow, exactScores: Array.from(exactScores) };
}

export function expandMarketIndexScoreSelections(selectedScores: string[]): string[] {
  const plan = marketIndexScoreQueryPlan(selectedScores);
  if (plan.unrestricted) return [...MARKET_INDEX_SCORE_OPTIONS];
  return [
    ...(plan.includeXfOrBelow ? [MARKET_INDEX_XF_OR_BELOW] : []),
    ...plan.exactScores,
  ];
}

export function classifyYear9Varieties(record: { variety?: string | null; title?: string | null; title_zh?: string | null; excerpt?: string | null }): string[] {   const text = [record.variety, record.title, record.title_zh, record.excerpt].filter(Boolean).join(" ").toLowerCase();   const found: string[] = []; if (/軍閥|军阀|military/i.test(text)) found.push("軍閥 Military Issue");   if (/九精三背/.test(text)) found.push("九精三背");   else if (/精髮|精发|fine hair/.test(text)) found.push("精髮 Fine Hair");   if (/中髮.*小嘉禾|中发.*小嘉禾/.test(text)) found.push("中髮(小嘉禾)");   else if (/中髮|中发|medium hair/.test(text)) found.push("中髮");   if (/粗髮|粗发|coarse hair/.test(text)) found.push("粗髮");   if (/海南|hainan/.test(text)) found.push("海南版 Hainan");   if (/牛口造.*7|7點年|7点年/.test(text)) found.push("牛口造7點年");   if (/缺口造|missing bar/.test(text)) found.push("缺口造");   if (/大肩章/.test(text)) found.push("大肩章");   if (/大耳|large ear/.test(text)) found.push("大耳版 Large Ear");   return found; }  export function classifyYear10Varieties(record: { variety?: string | null; title?: string | null; title_zh?: string | null; excerpt?: string | null }): string[] { const text = [record.variety, record.title, record.title_zh, record.excerpt].filter(Boolean).join(" ").toLowerCase(); const found: string[] = []; if (/軍閥|军阀|military/i.test(text)) found.push("軍閥 Military Issue"); if (/八九不離十|八九不离十/.test(text) && /\(n\)|bust/.test(text)) found.push("(N)八九不離十 BUST OF 1920 REVERSE OF 1919"); else if (/八九不離十|八九不离十|5 dots|五點|五点/.test(text)) found.push("(P)八九不離十 5 Dots Type of 1920"); else if (/10年8背|reverse of 1919/.test(text)) found.push("10年8背 Reverse of 1919"); else if (/10年9像|type of 1920/.test(text)) found.push("10年9像 Type of 1920"); if (/大耳|large ear/.test(text)) found.push("大耳版 Large Ear"); if (/六角星|6 star/.test(text)) found.push("六角星 6 Star"); if (/方肩章/.test(text)) found.push("方肩章"); if (/開口中|开口中|open 中/.test(text)) found.push("開口中 Open 中"); if (/缺口造|missing bars/.test(text)) found.push("缺口造 造 Missing Bars"); if (/豎點|竖点|vertical|年字不相連|年字不相连/.test(text)) found.push("豎點年 Vertical 年 CN(名譽品)"); if (/t點|t点|7點|7点/.test(text)) found.push("7點/T點年"); if (found.length === 0 && /普通|標準|标准/.test(text)) found.push("標準版"); return found; } export function classifyYear8Varieties(record: {
  variety?: string | null;
  title?: string | null;
  title_zh?: string | null;
  excerpt?: string | null;
}): string[] {
  const text = [
    record.variety,
    record.title,
    record.title_zh,
    record.excerpt,
  ].filter(Boolean).join(" ").toLowerCase();
  const found: string[] = []; if (/軍閥|军阀|military/i.test(text)) found.push("軍閥 Military Issue");

  if (/缺口中|缺中/.test(text)) found.push("缺口中(名譽版)");
  if (/牛口造|牛造/.test(text)) found.push("牛口造");
  if (/缺口[“"'「『]?造|missing bar in ["“]?zao/.test(text)) found.push("缺口造");
  if (/廠點年|厂点年|田華|田[“"'「『]?\s*华|小扁口|factory dot nien/.test(text)) {
    found.push("廠點年(田華、小扁口)");
  }
  if (/\bt[\s-]*dot[\s-]*nien\b|t點年|t点年/.test(text)) found.push("T點年");
  if (/豎點年|竖点年|vertical dot (?:in )?nien/.test(text)) found.push("豎點年");
  if (/下\s*5\s*珠|下五珠|5\s*dots|five dots/.test(text)) found.push("下5珠 5Dots");
  if (/結上點|结上点|ribbon dots?|back ribbon with dot/.test(text)) {
    found.push("結上點 Ribbon Dots");
  }
  if (/開口貝|开口贝/.test(text) && /實心葉|实心叶|solid leaf/.test(text)) {
    found.push("開口貝(實心葉)");
  }
  if (/空心葉|空心叶|hollow leaf/.test(text)) found.push("空心葉");

  return found.length ? Array.from(new Set(found)).sort((a, b) => a.localeCompare(b, "zh-Hant")) : ["普通版"];
}

export function marketIndexRecordDedupKey(
  sub: string,
  score: string,
  record: {
    date?: string | null;
    house?: string | null;
    lot?: string | number | null;
    auction?: string | null;
    auction_name?: string | null;
    published_price?: string | null;
    url?: string | null;
    title?: string | null;
    title_zh?: string | null;
  },
): string {
  const auction = record.auction_name || record.auction || "";
  if (record.lot != null && String(record.lot).trim()) {
    return [
      sub,
      score,
      record.house || "",
      auction,
      String(record.lot).trim(),
    ].join("|");
  }
  return [
    sub,
    score,
    record.date || "",
    record.house || "",
    auction,
    record.published_price || "",
    record.url || "",
    record.title || record.title_zh || "",
  ].join("|");
}

export function classifyYear3Variety(record: Record<string, unknown>): string {
  const variety = typeof record.variety === "string" ? record.variety : "";
  if (/^挑[華华](?:版)?$/.test(variety)) return "挑华 Strg Col Wk Patch";
  if (variety !== "甘肅版") return variety;
  const descriptiveText = [record.title, record.title_zh, record.excerpt]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .replace(/\s+/g, "");
  return /曲[笔筆]\s*[“”"'「『]?\s*民/.test(descriptiveText) ? "甘肅曲筆民" : "甘肅版";
}

export function marketIndexYear3VarietyLabel(variety: string): string {
  const labels: Record<string, string> = {
    "淺O": "淺O Weak O",
    "竹節花": "竹節花 Bold Leaves / 粗葉",
    "甘肅版": "甘肅版 Kansu",
    "開口貝": "甘肅版(開口貝)",
    "甘肅曲筆民": "甘肅曲筆民 Kansu Curved",
    "湖南捲髮": "湖南版 Curly Hair/Hunan Long Denticle",
    "新疆版": "新疆版 SinKiang",
    "山東大扣": "山東大扣 Big Button",
    "福建版": "福建 Fukien",
    "雲南版": "雲南版 Lg Char",
    "小嘉禾": "小嘉禾 Small Leaves",
    "三角圓": "三角圓 圓CN",
    "T字邊": "T字邊 T Edge",
    "鷹洋邊": "鷹洋邊 8R Edge",
    "簽字版樣幣": "簽字樣幣 L.Giorgi",
  };
  return labels[variety] ?? variety;
}

export const MARKET_INDEX_TOOLS_DEFAULT_EXPANDED = false;
export const MARKET_INDEX_EMPTY_RESULTS_HINT = "* 已選擇的品種/分數 未有數據的不會顯示 *";

export function hasMarketIndexResults(recordCount: number): boolean {
  return Number.isFinite(recordCount) && recordCount > 0;
}

export function marketIndexToolsToggleLabel(expanded: boolean): string {
  return expanded ? "收起搜尋" : "搜尋";
}

export const MARKET_INDEX_SUBSCRIPTION_RETURN_PATH = "/market-index?subscribe=1";

export function marketIndexSubscriptionLoginHref(): string {
  return `/login?from=${encodeURIComponent(MARKET_INDEX_SUBSCRIPTION_RETURN_PATH)}`;
}

export function marketIndexSubscriptionClickAction(isAuthenticated: boolean):
  | { type: "login"; href: string }
  | { type: "open-subscription" } {
  return isAuthenticated
    ? { type: "open-subscription" }
    : { type: "login", href: marketIndexSubscriptionLoginHref() };
}

export function formatMarketIndexTrialExpiry(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function marketIndexTrialDaysRemaining(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): number | null {
  const expiryDate = formatMarketIndexTrialExpiry(expiresAt);
  const today = formatMarketIndexTrialExpiry(now);
  if (!expiryDate || !today) return null;

  const toUtcDay = (date: string) => {
    const [year, month, day] = date.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.max(0, Math.floor((toUtcDay(expiryDate) - toUtcDay(today)) / 86_400_000));
}

export function marketIndexTrialMessage(
  isTrial: boolean,
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): { expiryDate: string; daysRemaining: number; remainingText: string; text: string } | null {
  if (!isTrial) return null;
  const expiryDate = formatMarketIndexTrialExpiry(expiresAt);
  const daysRemaining = marketIndexTrialDaysRemaining(expiresAt, now);
  if (!expiryDate || daysRemaining == null) return null;
  const remainingText = daysRemaining === 0
    ? "剩餘 0 日（今日到期）"
    : `剩餘 ${daysRemaining} 日`;
  return {
    expiryDate,
    daysRemaining,
    remainingText,
    text: `基本版 免費試用至 ${expiryDate} ${remainingText}`,
  };
}

export type MarketIndexFilters = {
  categories: string[];
  subVarieties: string[];
  year3Varieties: string[];
  year8Varieties?: string[];
  ratings: string[];
  scores: string[];
};

export type MarketIndexSnapshot = {
  count: number;
  latestDate: string | null;
};

export type MarketIndexTrendRecord = {
  date?: string | null;
  hammer_hkd?: number | null;
};

export type MarketIndexTrendPoint = {
  x: number;
  y: number;
  date: string;
  price: number;
  key: string;
};

export type MarketIndexTrendModel = {
  points: MarketIndexTrendPoint[];
  medianY: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  firstDate: string | null;
  lastDate: string | null;
};

export type MarketIndexFavorite = {
  id: string;
  label: string;
  filters: MarketIndexFilters;
  baseline: MarketIndexSnapshot;
  createdAt: string;
  dismissedCount?: number;
};

export type MarketIndexFavoriteSummaryInput = Pick<MarketIndexFavorite, "id" | "filters">;
export type MarketIndexFavoriteSummary = { id: string } & MarketIndexSnapshot;

const sortedUnique = (values: string[]) => Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "zh-Hant"));

export function normalizeMarketIndexFilters(filters: MarketIndexFilters): MarketIndexFilters {
  const normalized: MarketIndexFilters = {
    categories: sortedUnique(filters.categories),
    subVarieties: sortedUnique(filters.subVarieties),
    year3Varieties: filters.subVarieties.includes("袁大頭三年")
      ? sortedUnique(filters.year3Varieties)
      : [],
    ratings: sortedUnique(filters.ratings),
    scores: sortedUnique(filters.scores),
  };
  // Keep the serialized shape (and stable IDs) of existing Year 3 favorites.
  if (normalized.subVarieties.includes("袁大頭八年")) {
    normalized.year8Varieties = sortedUnique(filters.year8Varieties ?? []);
  }
  return normalized;
}

export function marketIndexFavoriteId(filters: MarketIndexFilters): string {
  return JSON.stringify(normalizeMarketIndexFilters(filters));
}

export function createMarketIndexFavorite(
  filters: MarketIndexFilters,
  label: string,
  baseline: MarketIndexSnapshot,
  createdAt = new Date().toISOString(),
): MarketIndexFavorite {
  const normalizedFilters = normalizeMarketIndexFilters(filters);
  return {
    id: marketIndexFavoriteId(normalizedFilters),
    label,
    filters: normalizedFilters,
    baseline: { count: Math.max(0, baseline.count), latestDate: baseline.latestDate || null },
    createdAt,
    dismissedCount: Math.max(0, baseline.count),
  };
}

export function addMarketIndexFavorite(
  favorites: MarketIndexFavorite[],
  favorite: MarketIndexFavorite,
): MarketIndexFavorite[] {
  return [favorite, ...favorites.filter((entry) => entry.id !== favorite.id)];
}

export function removeMarketIndexFavorite(
  favorites: MarketIndexFavorite[],
  favoriteId: string,
): MarketIndexFavorite[] {
  return favorites.filter((entry) => entry.id !== favoriteId);
}

export function hasNewMarketIndexDeals(
  current: MarketIndexSnapshot | undefined,
  baseline: MarketIndexSnapshot,
): boolean {
  if (!current) return false;
  if (current.count > baseline.count) return true;
  if (!current.latestDate || !baseline.latestDate) return false;
  const currentTime = Date.parse(current.latestDate);
  const baselineTime = Date.parse(baseline.latestDate);
  return Number.isFinite(currentTime) && Number.isFinite(baselineTime) && currentTime > baselineTime;
}

export type MarketIndexFavoriteDealUpdate = {
  favoriteId: string;
  label: string;
  newDeals: number;
  snapshot: MarketIndexSnapshot;
};

export function getMarketIndexFavoriteDealUpdates(
  favorites: MarketIndexFavorite[],
  summaries: MarketIndexFavoriteSummary[] | undefined,
): MarketIndexFavoriteDealUpdate[] {
  if (!summaries?.length) return [];
  const summaryById = new Map(summaries.map((summary) => [summary.id, summary]));
  return favorites.flatMap((favorite) => {
    const summary = summaryById.get(favorite.id);
    if (!summary || !Number.isFinite(summary.count)) return [];
    const baselineCount = Number.isFinite(favorite.baseline.count)
      ? Math.max(0, favorite.baseline.count)
      : 0;
    const dismissedCount = Number.isFinite(favorite.dismissedCount)
      ? Math.max(baselineCount, favorite.dismissedCount as number)
      : baselineCount;
    const newDeals = Math.max(0, summary.count - dismissedCount);
    return newDeals > 0
      ? [{
          favoriteId: favorite.id,
          label: favorite.label,
          newDeals,
          snapshot: { count: summary.count, latestDate: summary.latestDate || null },
        }]
      : [];
  });
}

export function markMarketIndexFavoriteViewed(
  favorites: MarketIndexFavorite[],
  favoriteId: string,
  snapshot: MarketIndexSnapshot,
): MarketIndexFavorite[] {
  return favorites.map((favorite) => favorite.id === favoriteId
    ? {
        ...favorite,
        baseline: { count: Math.max(0, snapshot.count), latestDate: snapshot.latestDate || null },
        dismissedCount: Math.max(0, snapshot.count),
      }
    : favorite);
}

export function dismissMarketIndexFavoriteDealUpdates(
  favorites: MarketIndexFavorite[],
  summaries: MarketIndexFavoriteSummary[] | undefined,
): MarketIndexFavorite[] {
  if (!summaries?.length) return favorites;
  const summaryById = new Map(summaries.map((summary) => [summary.id, summary]));
  return favorites.map((favorite) => {
    const summary = summaryById.get(favorite.id);
    if (!summary || !Number.isFinite(summary.count)) return favorite;
    return {
      ...favorite,
      dismissedCount: Math.max(
        favorite.baseline.count,
        Number.isFinite(favorite.dismissedCount) ? favorite.dismissedCount as number : favorite.baseline.count,
        summary.count,
      ),
    };
  });
}

export function buildMarketIndexTrend(
  records: MarketIndexTrendRecord[],
  median: number | null,
): MarketIndexTrendModel {
  const dated = records
    .map((record, index) => {
      const price = Number(record.hammer_hkd);
      if (!Number.isFinite(price) || price < 0) return null;
      const date = typeof record.date === "string" ? record.date.trim() : "";
      const parsedDate = date ? Date.parse(date) : Number.NaN;
      return { date, parsedDate, price, index };
    })
    .filter((record): record is NonNullable<typeof record> => record !== null)
    .sort((a, b) => {
      const aValid = Number.isFinite(a.parsedDate);
      const bValid = Number.isFinite(b.parsedDate);
      if (aValid && bValid && a.parsedDate !== b.parsedDate) return a.parsedDate - b.parsedDate;
      if (aValid !== bValid) return aValid ? -1 : 1;
      return a.index - b.index;
    });

  if (!dated.length) {
    return { points: [], medianY: null, minPrice: null, maxPrice: null, firstDate: null, lastDate: null };
  }

  const prices = dated.map((record) => record.price);
  const scaleValues = median != null && Number.isFinite(median) ? [...prices, median] : prices;
  const rawMin = Math.min(...scaleValues);
  const rawMax = Math.max(...scaleValues);
  const pad = rawMin === rawMax ? Math.max(1, Math.abs(rawMin) * 0.08) : (rawMax - rawMin) * 0.1;
  const minPrice = Math.max(0, rawMin - pad);
  const maxPrice = rawMax + pad || 1;
  const plotLeft = 72;
  const plotRight = 694;
  const plotTop = 26;
  const plotBottom = 202;
  const yFor = (price: number) => plotBottom - ((price - minPrice) / (maxPrice - minPrice)) * (plotBottom - plotTop);
  const points = dated.map((record, index) => {
    const x = dated.length === 1
      ? (plotLeft + plotRight) / 2
      : plotLeft + (index / (dated.length - 1)) * (plotRight - plotLeft);
    return {
      x,
      y: yFor(record.price),
      date: record.date || "日期未提供",
      price: record.price,
      key: `${record.date || "no-date"}-${record.index}`,
    };
  });
  return {
    points,
    medianY: median != null && Number.isFinite(median) ? yFor(median) : null,
    minPrice,
    maxPrice,
    firstDate: points[0]?.date ?? null,
    lastDate: points[points.length - 1]?.date ?? null,
  };
}

export function marketIndexFavoriteStorageKey(userId: string | number): string {
  return `market-index-favorites:${String(userId)}`;
}

export function readMarketIndexFavorites(storageKey: string): MarketIndexFavorite[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is MarketIndexFavorite => {
      if (!item || typeof item !== "object") return false;
      const value = item as Partial<MarketIndexFavorite>;
      return typeof value.id === "string"
        && typeof value.label === "string"
        && !!value.filters
        && Array.isArray(value.filters.categories)
        && Array.isArray(value.filters.subVarieties)
        && Array.isArray(value.filters.year3Varieties)
        && (value.filters.year8Varieties === undefined || Array.isArray(value.filters.year8Varieties))
        && Array.isArray(value.filters.ratings)
        && Array.isArray(value.filters.scores)
        && !!value.baseline
        && typeof value.baseline.count === "number";
    });
  } catch {
    return [];
  }
}

export function writeMarketIndexFavorites(storageKey: string, favorites: MarketIndexFavorite[]): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(favorites));
    return true;
  } catch {
    return false;
  }
}

export type SearchParseResult =
  | { ok: true; filters: MarketIndexFilters; label: string }
  | { ok: false; reason: string };

const YEAR_NAMES: Record<string, string> = {
  "三": "袁大頭三年",
  "八": "袁大頭八年",
  "九": "袁大頭九年",
  "十": "袁大頭十年",
};

export function parseMarketIndexSearch(
  rawQuery: string,
  current: MarketIndexFilters,
): SearchParseResult {
  const query = rawQuery.trim().replace(/\s+/g, " ");
  if (!query) return { ok: false, reason: "請輸入品種、版式或評級，例如「大頭63」或「三角圓 MS63」。" };
  if (/紙幣/.test(query)) {
    return { ok: false, reason: "紙幣數據暫時未開放查詢；可以搜尋袁大頭、版式或評級。" };
  }

  const next = normalizeMarketIndexFilters(current);
  let recognized = false;
  let sub = "";

  const yearMatch = query.match(/(?:袁大頭)?(三|八|九|十)年(?:大頭)?|(?:三|八|九|十)年袁大頭/);
  if (yearMatch) {
    const year = yearMatch[1] ?? query.match(/(三|八|九|十)年/)?.[1];
    if (year) {
      sub = YEAR_NAMES[year];
      next.subVarieties = [sub];
      if (sub === "袁大頭八年") next.year8Varieties = ["普通版"];
      recognized = true;
    }
  } else if (/袁大頭|大頭|袁頭/.test(query)) {
    sub = "袁大頭三年";
    next.subVarieties = [sub];
    recognized = true;
  }

  const variety = MARKET_INDEX_YEAR3_VARIETIES.find((value) => query.includes(value));
  let explicitYear3Variety = false;
  if (variety) {
    next.subVarieties = ["袁大頭三年"];
    next.year3Varieties = [variety];
    sub = "袁大頭三年";
    explicitYear3Variety = true;
    recognized = true;
  } else if (/三角圆/.test(query)) {
    next.subVarieties = ["袁大頭三年"];
    next.year3Varieties = ["三角圓"];
    sub = "袁大頭三年";
    explicitYear3Variety = true;
    recognized = true;
  }
  if (sub === "袁大頭三年" && !explicitYear3Variety) {
    next.year3Varieties = ["普通版"];
  }

  const combinedMsPlusMatch = query.match(/(?:MS\s*)?(6[1-9])\s*\/\s*\+/i);
  const scoreMatch = query.match(/MS\s*(6[1-9]|70)(\+)?/i)
    ?? query.match(/(?:^|\D)(6[1-9]|70)\s*分/)
    ?? query.match(/大頭\s*(6[1-9]|70)(?!\d)/);
  if (combinedMsPlusMatch) {
    next.scores = [`MS${combinedMsPlusMatch[1]}/+`];
    recognized = true;
  } else if (scoreMatch) {
    const score = `MS${scoreMatch[1]}${scoreMatch[2] ? "+" : ""}`;
    next.scores = [score];
    recognized = true;
  }

  const ratings = ["PCGS", "NGC"].filter((rating) => new RegExp(rating, "i").test(query));
  if (ratings.length) {
    next.ratings = ratings;
    recognized = true;
  }
  if (/機制幣|機制/.test(query)) {
    next.categories = ["機制幣"];
    recognized = true;
  }

  if (!recognized) {
    return { ok: false, reason: "未能識別呢個查詢，試下「大頭63」、「八年 MS64」或「三角圓 PCGS」。" };
  }
  const normalized = normalizeMarketIndexFilters({ ...next, categories: ["機制幣"] });

  const resolvedSub = sub || normalized.subVarieties[0] || "袁大頭三年";
  const varietyLabel = resolvedSub === "袁大頭三年" ? (normalized.year3Varieties.join("、") || "普通版") : "";
  const label = [
    normalized.categories.join("、") || "機制幣",
    resolvedSub,
    varietyLabel,
    normalized.ratings.join("、") || "PCGS",
    normalized.scores.join("、") || "任何分數",
  ].filter(Boolean).join(" · ");
  return { ok: true, filters: normalized, label };
}
