// 最新發行資訊：加新事件 = 喺 infoEvents 陣列加一個物件。
// 官方公告文案規則：唔提「想入手聯繫乜乜」，直接寫「詳情可聯繫大BB錢幣店」（ownerTip 顯示為「網站提示」）。
// 分類包括錢幣官方公告，以及龍珠卡、Pokemon、One Piece 官方公告（新彈發售、抽選預訂、官方活動）。
export type InfoCategory = "錢幣" | "龍珠卡" | "Pokemon" | "One Piece";
export const infoCategories: InfoCategory[] = ["錢幣", "龍珠卡", "Pokemon", "One Piece"];
export interface InfoEvent {
  id: string;
  category: InfoCategory;
  title: string;
  issuer: string;
  denominations: string;
  reserveStart: string; // YYYY-MM-DD
  reserveEnd: string;
  exchangeStart: string;
  exchangeEnd: string;
  limit: string;
  mintage: string;
  howTo: string;
  ownerTip: string;
  sourceUrl: string;
  whatsappText: string;
}

export const infoEvents: InfoEvent[] = [
  {
    id: "2027-goat-new-year-note-coin",
    category: "錢幣",
    title: "2027年賀歲紀念鈔20元＋賀歲幣10元（羊年）",
    issuer: "中國人民銀行",
    denominations: "紀念鈔20元・紀念幣10元",
    reserveStart: "2026-12-22",
    reserveEnd: "2026-12-23",
    exchangeStart: "2027-01-05",
    exchangeEnd: "2027-01-11",
    limit: "每人10張/10枚，代領最多2人",
    mintage: "各1億",
    howTo: "須第二代居民身份證預約及兌換；兌換地點：承辦銀行網點",
    ownerTip:
      "香港用戶冇內地身份證預約唔到，兌換後先有市價，詳情可向大BB錢幣店查詢。",
    sourceUrl: "https://news.china.com/socialgd/10000169/20261223/50077360.html",
    whatsappText: "你好，我想查詢 2027年羊年賀歲鈔 謝謝",
  },
];

export type InfoEventStatus = "即將兌換" | "進行中" | "已完結";

function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getInfoEventStatus(event: InfoEvent, now = new Date()): InfoEventStatus {
  const today = todayKey(now);
  if (today < event.exchangeStart) return "即將兌換";
  if (today > event.exchangeEnd) return "已完結";
  return "進行中";
}

// 未完結在前（按兌換開始日），已完結沉底。
export function sortedInfoEvents(events: InfoEvent[] = infoEvents): InfoEvent[] {
  return [...events].sort((a, b) => {
    const aDone = getInfoEventStatus(a) === "已完結";
    const bDone = getInfoEventStatus(b) === "已完結";
    if (aDone !== bDone) return aDone ? 1 : -1;
    if (aDone) return b.exchangeEnd.localeCompare(a.exchangeEnd);
    return a.exchangeStart.localeCompare(b.exchangeStart);
  });
}
