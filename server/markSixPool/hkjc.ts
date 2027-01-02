import { createHash } from "node:crypto";

/** 馬會官方六合彩 GraphQL（bet.hkjc.com 結果頁背後介面） */
export const HKJC_GRAPHQL_ENDPOINT = "https://info.cld.hkjc.com/graphql/base/";
export const HKJC_RESULT_SOURCE = "香港賽馬會官方結果";
export const HKJC_RESULT_SOURCE_URL = "https://bet.hkjc.com/ch/marksix/results";

export const HKJC_MARKSIX_QUERY = `query marksixResult($lastNDraw: Int, $startDate: String, $endDate: String, $drawType: LotteryDrawType) {
    lotteryDraws(lastNDraw: $lastNDraw, startDate: $startDate, endDate: $endDate, drawType: $drawType) {
      ...lotteryDrawsFragment
    }
}

fragment lotteryDrawsFragment on LotteryDraw {
    id
    year
    no
    openDate
    closeDate
    drawDate
    status
    snowballCode
    snowballName_en
    snowballName_ch
    lotteryPool {
      sell
      status
      totalInvestment
      jackpot
      unitBet
      estimatedPrize
      derivedFirstPrizeDiv
      lotteryPrizes {
        type
        winningUnit
        dividend
      }
    }
    drawResult {
      drawnNo
      xDrawnNo
    }
  }
`;

export const PRIZE_LABELS: Record<number, string> = {
  1: "頭獎", 2: "二獎", 3: "三獎", 4: "四獎", 5: "五獎", 6: "六獎", 7: "七獎",
};

export interface OfficialPrize {
  type: number;
  label: string;
  dividend: number;
  winningUnits: number;
}

export interface OfficialDividends {
  source: string;
  sourceUrl: string;
  drawId: string | null;
  drawNo: string | null;
  drawDate: string;
  fetchedAt: string;
  poolStatus: string | null;
  totalInvestment: number | null;
  jackpot: number | null;
  unitBet: number;
  prizes: OfficialPrize[];
}

export interface OfficialResult {
  drawnNumbers: number[];
  extraNumber: number;
  dividends: OfficialDividends;
  dividendsPublished: boolean;
}

function num(v: any): number | null {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** 清洗／驗證派彩 JSON（儲存前同讀取時都經呢度，唔信 client 原樣） */
export function sanitizeDividends(input: any): OfficialDividends | null {
  if (!input || typeof input !== "object") return null;
  const drawDate = String(input.drawDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(drawDate)) return null;
  const unitBet = num(input.unitBet) || 10;
  const prizes: OfficialPrize[] = [];
  for (const p of Array.isArray(input.prizes) ? input.prizes : []) {
    const type = Math.floor(Number(p?.type));
    if (!(type >= 1 && type <= 7)) continue;
    const dividend = num(p?.dividend);
    const winningUnits = num(p?.winningUnits);
    if (dividend == null || dividend < 0 || winningUnits == null || winningUnits < 0) continue;
    if (prizes.some((x) => x.type === type)) continue;
    prizes.push({ type, label: PRIZE_LABELS[type], dividend, winningUnits });
  }
  prizes.sort((a, b) => a.type - b.type);
  return {
    source: String(input.source || HKJC_RESULT_SOURCE).slice(0, 100),
    sourceUrl: String(input.sourceUrl || HKJC_RESULT_SOURCE_URL).slice(0, 500),
    drawId: input.drawId ? String(input.drawId).slice(0, 32) : null,
    drawNo: input.drawNo ? String(input.drawNo).slice(0, 16) : null,
    drawDate,
    fetchedAt: String(input.fetchedAt || "").slice(0, 32),
    poolStatus: input.poolStatus ? String(input.poolStatus).slice(0, 32) : null,
    totalInvestment: num(input.totalInvestment),
    jackpot: num(input.jackpot),
    unitBet,
    prizes,
  };
}

export function parseDividendsJson(text: string | null | undefined): OfficialDividends | null {
  try { return text ? sanitizeDividends(JSON.parse(text)) : null; }
  catch { return null; }
}

/**
 * 解析馬會 GraphQL 回應，搵返指定開獎日期嗰期。
 * 號碼未公佈（冇嗰期／status 未係 Result／冇 drawResult）就 throw，唔填錯期。
 * 號碼出咗但派彩表未出（lotteryPrizes 空）照回號碼，dividendsPublished=false。
 */
export function parseHkjcResult(payload: any, drawDate: string, fetchedAt = ""): OfficialResult {
  const draws = payload?.data?.lotteryDraws;
  if (!Array.isArray(draws)) throw new Error("馬會結果格式唔啱，暫時搵唔到");
  const draw = draws.find((d: any) => String(d?.drawDate ?? "").slice(0, 10) === drawDate);
  if (!draw) throw new Error(`馬會未公佈 ${drawDate} 呢期結果，遲啲再試`);
  const drawn = Array.isArray(draw.drawResult?.drawnNo)
    ? draw.drawResult.drawnNo.map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 49)
    : [];
  const extra = Number(draw.drawResult?.xDrawnNo);
  if (draw.status !== "Result" || drawn.length !== 6 || new Set(drawn).size !== 6 ||
      !Number.isInteger(extra) || extra < 1 || extra > 49 || drawn.includes(extra)) {
    throw new Error(`馬會未公佈 ${drawDate} 呢期開獎號碼，遲啲再試`);
  }
  const pool = draw.lotteryPool ?? {};
  const unitBet = num(pool.unitBet) || 10;
  const prizes: OfficialPrize[] = [];
  for (const p of Array.isArray(pool.lotteryPrizes) ? pool.lotteryPrizes : []) {
    const type = Math.floor(Number(p?.type));
    if (!(type >= 1 && type <= 7) || prizes.some((x) => x.type === type)) continue;
    prizes.push({
      type,
      label: PRIZE_LABELS[type],
      dividend: num(p?.dividend) ?? 0,
      // 馬會 winningUnit = 中獎注數 × unitBet（例 811087 ÷ 10 = 81108.7 注）
      winningUnits: Math.round(((num(p?.winningUnit) ?? 0) / unitBet) * 10) / 10,
    });
  }
  prizes.sort((a, b) => a.type - b.type);
  const year = Number(draw.year);
  const no = Number(draw.no);
  const dividends = sanitizeDividends({
    source: HKJC_RESULT_SOURCE,
    sourceUrl: HKJC_RESULT_SOURCE_URL,
    drawId: draw.id ?? null,
    drawNo: Number.isFinite(year) && Number.isFinite(no)
      ? `${String(year % 100).padStart(2, "0")}/${String(no).padStart(3, "0")}` : null,
    drawDate,
    fetchedAt,
    poolStatus: pool.status ?? null,
    totalInvestment: num(pool.totalInvestment),
    jackpot: num(pool.jackpot),
    unitBet,
    prizes,
  })!;
  return {
    drawnNumbers: [...drawn].sort((a, b) => a - b),
    extraNumber: extra,
    dividends,
    dividendsPublished: prizes.length > 0,
  };
}

/** 向馬會官方 GraphQL 搵指定日期結果（只查嗰日，唔會拎錯期） */
export async function fetchHkjcResult(
  drawDate: string,
  fetchedAt = "",
  fetchImpl: typeof fetch = fetch,
): Promise<OfficialResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(drawDate)) throw new Error("開獎日期格式唔啱");
  const ymd = drawDate.replace(/-/g, "");
  const body = {
    operationName: "marksixResult",
    variables: { drawType: "All", startDate: ymd, endDate: ymd },
    extensions: {
      persistedQuery: {
        version: 1,
        sha256Hash: createHash("sha256").update(HKJC_MARKSIX_QUERY).digest("hex"),
      },
    },
    query: HKJC_MARKSIX_QUERY,
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  let payload: any;
  try {
    const res = await fetchImpl(HKJC_GRAPHQL_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://bet.hkjc.com",
        "User-Agent": "Mozilla/5.0 (compatible; hongxcollections mark-six-pool)",
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`馬會結果暫時搵唔到（${res.status}），遲啲再試`);
    payload = await res.json();
  } catch (e: any) {
    if (e?.message?.startsWith("馬會")) throw e;
    throw new Error("連唔到馬會官方結果，遲啲再試");
  } finally {
    clearTimeout(timer);
  }
  return parseHkjcResult(payload, drawDate, fetchedAt);
}
