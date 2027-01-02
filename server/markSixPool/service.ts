import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { fetchHkjcResult, parseDividendsJson, sanitizeDividends, type OfficialDividends } from "./hkjc";
import { allocateBettingSets, bettingPlanFromTotal } from "@shared/markSixMultiple";

/**
 * 六合彩夾份團（Yee 2027-01-01）：熟客夾份買六合彩，小編 Joa 亦陪玩夾1份。
 * - 網站收登記同過數單據，Facebook 出帖招募，兩邊運作。
 * - 單據相只存資料庫、只限操作員（超級管理員／大BB錢幣店商戶）喺公開頁管理區睇，公開 API 絕不回傳單據／電話。
 * - 份數：待確認即預留（reserve），拒絕／退款即釋放；確認咗先計派彩。
 * - 時間一律 Asia/Hong_Kong 牆鐘 'YYYY-MM-DD HH:mm:ss' 存 datetime。
 */

export type RoundStatus = "draft" | "open" | "closed" | "cancelled" | "drawn" | "completed";
export type EntryStatus = "pending" | "confirmed" | "rejected" | "refunded" | "cancelled";

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  pending: "待確認", confirmed: "已確認", rejected: "已拒絕", refunded: "已退款", cancelled: "已取消",
};

/** 小編 Joa 每期自動陪玩1份、提名8號（Yee 2027-01-01）；公開名單唔遮掩 */
export const JOA_FB_NAME = "小編 Joa";
export const JOA_SHARES = 2; // $20 = 2個$10單位
export const JOA_AMOUNT = 20;
export const AMOUNT_UNIT = 10;
export function isValidAmount(a:number){return Number.isInteger(a)&&a>=10&&a%10===0;}
export function entryAmount(e:{amount?:number|null;shares?:number},sharePrice=20){const a=Number(e.amount);return a>0?a:(Number(e.shares)||0)*sharePrice;}
export function confirmedAmount(entries:{amount?:number|null;shares?:number;status:string}[],sharePrice=20){return entries.filter(e=>e.status==="confirmed").reduce((s,e)=>s+entryAmount(e,sharePrice),0);}
/** 半注複式盡買：總額先買最大組，餘額續買下一組；回傳全部組別總位數 */
export function multipleCountFromTotal(total:number){return bettingPlanFromTotal(total).totalSlots;}
export { bettingPlanFromTotal };
export function entryPayoutByAmount(totalPrize:number,totalAmount:number,amount:number){if(!(totalPrize>0)||!(totalAmount>0)||!(amount>0))return 0;return Math.floor(totalPrize*amount/totalAmount*100)/100;}
export const JOA_NOMINATED_NUMBER = 8;

/**
 * 係咪要自動加 Joa（純函數，冪等）：未有任何 Joa 登記（任何狀態都計，
 * 操作員取消咗就唔好復活）＋仲有剩餘份數先加。
 */
export function shouldAddJoaEntry(
  entries: { fbName?: string | null; fb_name?: string | null; shares: number; status: string }[],
  totalShares: number,
): boolean {
  const hasJoa = entries.some((e) =>
    String(e.fbName ?? e.fb_name ?? "").trim().replace(/\s+/g, " ") === JOA_FB_NAME);
  if (hasJoa) return false;
  return totalShares>0; // 自由金額無總份數上限
}

/** 香港而家牆鐘時間 'YYYY-MM-DD HH:mm:ss' */
export function nowHktWall(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
}

/** 已預留份數：待確認 + 已確認（拒絕／退款釋放） */
export function reservedShares(entries: { shares: number; status: string }[]): number {
  return entries
    .filter((e) => e.status === "pending" || e.status === "confirmed")
    .reduce((sum, e) => sum + (Number(e.shares) || 0), 0);
}

export function confirmedShares(entries: { shares: number; status: string }[]): number {
  return entries
    .filter((e) => e.status === "confirmed")
    .reduce((sum, e) => sum + (Number(e.shares) || 0), 0);
}

export interface RegisterCheck { ok: boolean; reason?: string; remaining: number }

/** 登記檢查（純函數）：狀態、截止、份數上限 */
export function checkRegistration(
  round: { status: string; totalShares: number; deadline: string; maxSharesPerUser?: number },
  entries: { shares: number; status: string }[],
  wantShares: number,
  nowWall: string,
): RegisterCheck {
  const remaining = Math.max(0, round.totalShares - reservedShares(entries));
  if (round.status !== "open") return { ok: false, reason: "呢期未開放登記", remaining };
  if (nowWall >= round.deadline) return { ok: false, reason: "已過截止時間", remaining };
  if (!Number.isInteger(wantShares) || wantShares < 1) return { ok: false, reason: "份數最少1份", remaining };
  const maxPerUser = Math.max(1, Math.floor(Number(round.maxSharesPerUser) || 1));
  if (wantShares > maxPerUser) return { ok: false, reason: `每人最多夾${maxPerUser}份`, remaining };
  if (wantShares > remaining) {
    return { ok: false, reason: remaining === 0 ? "呢期已經滿額" : `只剩${remaining}份`, remaining };
  }
  return { ok: true, remaining };
}

/**
 * 提名號碼統計：只計待確認＋已確認。
 * 排序：票數 desc → 首次提名先後（seq 細先，seq 用登記 id／次序）→ 號碼 asc；頭8個入複式。
 * 同票爭第8位以提名先後為準（Yee 2027-01-01）。
 */
export function tallyNominations(
  entries: { nominatedNumber: number | null; status: string; shares: number; amount?: number | null; sharePrice?: number; seq?: number }[],
  multipleCount = 8,
): { number: number; votes: number; inMultiple: boolean }[] {
  const map = new Map<number, { votes: number; firstSeq: number }>();
  entries.forEach((e, idx) => {
    if (e.status !== "pending" && e.status !== "confirmed") return;
    const n = Number(e.nominatedNumber);
    if (!Number.isInteger(n) || n < 1 || n > 49) return;
    const seq = Number.isFinite(Number(e.seq)) ? Number(e.seq) : idx;
    const cur = map.get(n);
    const votes = Math.max(0, entryAmount(e, e.sharePrice ?? 20) / AMOUNT_UNIT);
    if (cur) { cur.votes += votes; cur.firstSeq = Math.min(cur.firstSeq, seq); }
    else map.set(n, { votes, firstSeq: seq });
  });
  return Array.from(map.entries())
    .map(([number, v]) => ({ number, votes: v.votes, firstSeq: v.firstSeq, inMultiple: false }))
    .sort((a, b) => b.votes - a.votes || a.firstSeq - b.firstSeq || a.number - b.number)
    .map((r, i) => ({ number: r.number, votes: r.votes, inMultiple: i < multipleCount }));
}

/**
 * 電腦隨機補號（Yee 2027-01-01）：唔夠8個唔同提名號碼時，
 * 由1-49入面未被提名嘅號碼隨機抽 count 個補足。rng 可注入方便測試。
 */
export function randomFillNumbers(
  existing: number[], count: number, rng: () => number = Math.random,
): number[] {
  if (!Number.isInteger(count) || count <= 0) return [];
  const taken = new Set(existing.filter((n) => Number.isInteger(n) && n >= 1 && n <= 49));
  const pool = Array.from({ length: 49 }, (_, i) => i + 1).filter((n) => !taken.has(n));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length)).sort((a, b) => a - b);
}

/** fill_numbers 欄位（JSON array text）解析，唔啱格式回空 */
export function parseFillNumbers(text: string | null | undefined): number[] {
  try {
    const arr = text ? JSON.parse(text) : [];
    if (!Array.isArray(arr)) return [];
    return Array.from(new Set(arr.map(Number)
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 49))).sort((a, b) => a - b);
  } catch { return []; }
}

/**
 * 公開頁半私隱遮掩 FB 名（Yee 2027-01-01）：唔好全名顯示喺公開頁。
 * 有空格逐段留首字 + ***（Chan Alex → C*** A***）；
 * 中文名無空格留首字 + **（陳大文 → 陳**）；單字留字 + ***。
 * 操作員名單同本人「我嘅登記」唔經呢度遮掩，保留全名。
 */
export function maskFbName(name: string | null | undefined): string {
  const trimmed = String(name ?? "").trim().replace(/\s+/g, " ");
  if (!trimmed) return "***";
  // 小編 Joa 唔使隱蔽（Yee 2027-01-01）
  if (trimmed.includes(JOA_FB_NAME)) return trimmed;
  // 每個 token 只顯示一個字，顯示邊個位置由姓名 hash 決定（同一姓名永遠同一遮法，
  // 唔係永遠頭一個字，避免太易估中全名）。
  const hash = (str: string) => {
    let h = 0x811c9dc5;
    for (const ch of str) {
      h ^= ch.codePointAt(0) ?? 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
  };
  return trimmed
    .split(" ")
    .map((token, i) => {
      const chars = Array.from(token);
      if (chars.length <= 1) return "*";
      const reveal = hash(`${trimmed}#${i}#${token}`) % chars.length;
      return chars.map((c, j) => (j === reveal ? c : "*")).join("");
    })
    .join(" ");
}

/** 每份派彩：總獎金 ÷ 已確認總份數，向下捨入到分（餘數留團，唔超派） */
export function perSharePayout(totalPrize: number, totalConfirmedShares: number): number {
  if (!(totalPrize > 0) || !(totalConfirmedShares > 0)) return 0;
  return Math.floor((totalPrize / totalConfirmedShares) * 100) / 100;
}

export function entryPayout(totalPrize: number, totalConfirmedShares: number, shares: number): number {
  return Math.round(perSharePayout(totalPrize, totalConfirmedShares) * shares * 100) / 100;
}

/** 狀態轉換守衛 */
/** 已取消期數唔公開展示；只限已取消先可以永久刪除 */
export function isPublicRound(status: string): boolean { return status !== "cancelled"; }
export function canDeleteRound(status: string): boolean { return status === "cancelled"; }

/** 待核對付款：登記 pending＋已上載單據＋期數進行中（open／closed 未開獎） */
export function isPendingPaymentEntry(e: {
  status: string;
  receiptImage?: string | null; receipt_image?: string | null;
  roundStatus?: string | null; round_status?: string | null;
}): boolean {
  const receipt = String(e.receiptImage ?? e.receipt_image ?? "").trim();
  const roundStatus = String(e.roundStatus ?? e.round_status ?? "");
  return e.status === "pending" && receipt.length > 0 &&
    (roundStatus === "open" || roundStatus === "closed");
}
export function countPendingPayments(entries: Parameters<typeof isPendingPaymentEntry>[0][]): number {
  return entries.filter(isPendingPaymentEntry).length;
}

/** 操作員待核對付款人數（只回數字，唔回單據／電話） */
export async function pendingPaymentCount(): Promise<{ count: number }> {
  await ensureMarkSixTables();
  const r = await rows(sql`SELECT COUNT(*) AS c FROM mark_six_entries e
    JOIN mark_six_rounds r ON r.id = e.round_id
    WHERE e.status = 'pending'
      AND e.receipt_image IS NOT NULL AND e.receipt_image <> ''
      AND r.status IN ('open', 'closed')`);
  return { count: Number(r[0]?.c ?? 0) || 0 };
}

export function canTransitionEntry(from: string, to: string): boolean {
  const allowed: Record<string, string[]> = {
    pending: ["confirmed", "rejected", "refunded", "cancelled"],
    confirmed: ["refunded", "cancelled"],
    rejected: ["refunded", "cancelled"],
    refunded: [],
    cancelled: [],
  };
  return (allowed[from] ?? []).includes(to);
}

/** 操作員：超級管理員，或已批准且商戶名含「大BB錢幣店」嘅商戶 */
export function isOperatorUser(
  user: { role?: string | null } | null | undefined,
  approvedMerchantNames: (string | null | undefined)[],
): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return approvedMerchantNames.some((n) => String(n ?? "").includes("大BB錢幣店"));
}

/** 改提名號碼：截止前、未開獎／未取消先得 */
export function canEditNomination(
  round: { status: string; deadline: string }, nowWall: string,
): { ok: boolean; reason?: string } {
  if (round.status === "drawn" || round.status === "completed" || round.status === "cancelled") {
    return { ok: false, reason: "呢期已開獎／取消，唔可以改號碼" };
  }
  if (nowWall >= round.deadline) return { ok: false, reason: "已過截止時間，號碼已鎖定" };
  return { ok: true };
}

/** 同一用戶同一期只可以有一筆有效登記（拒絕／退款／取消後可再登記） */
export function hasActiveEntry(
  entries: { userId?: number | null; user_id?: number | null; status: string }[],
  userId: number,
): boolean {
  return entries.some((e) =>
    Number(e.userId ?? e.user_id) === userId &&
    (e.status === "pending" || e.status === "confirmed"));
}

/** 完整飛相權限：操作員，或該期已登入且登記 pending/confirmed 嘅參加者先睇到 */
export function canViewFullTicketImages(
  entries: { userId?: number | null; user_id?: number | null; status: string }[],
  viewerUserId?: number | null,
  viewerIsOperator = false,
): boolean {
  if (viewerIsOperator) return true;
  if (viewerUserId == null) return false;
  return entries.some((e) => {
    const uid = e.userId ?? e.user_id;
    return uid != null && Number(uid) === Number(viewerUserId) &&
      (e.status === "pending" || e.status === "confirmed");
  });
}

/** 飛相欄位（JSON array text）解析，唔啱格式回空 */
export function parseTicketImages(text: string | null | undefined): string[] {
  try {
    const arr = text ? JSON.parse(text) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string" && x.startsWith("data:image/")) : [];
  } catch { return []; }
}

/** 完整飛相只回畀有權限嘅人，其他人一律空陣列（公開 API 絕不外洩） */
export function visibleFullTicketImages(
  images: string[],
  entries: { userId?: number | null; user_id?: number | null; status: string }[],
  viewerUserId?: number | null,
  viewerIsOperator = false,
): string[] {
  return canViewFullTicketImages(entries, viewerUserId, viewerIsOperator) ? images : [];
}

export function parseDrawnNumbers(text: string): number[] {
  const nums = String(text || "").split(/[^0-9]+/).filter(Boolean).map(Number);
  const uniq = Array.from(new Set(nums));
  if (uniq.length !== 6 || uniq.some((n) => n < 1 || n > 49)) {
    throw new Error("開獎號碼要6個唔同號碼（1-49）");
  }
  return uniq.sort((a, b) => a - b);
}

let ensured = false;
export async function ensureMarkSixTables(): Promise<void> {
  if (ensured) return;
  const db: any = await getDb();
  if (!db) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS mark_six_rounds (
      id int AUTO_INCREMENT PRIMARY KEY,
      title varchar(255) NOT NULL,
      draw_date date NOT NULL,
      share_price decimal(10,2) NOT NULL DEFAULT 20,
      total_shares int NOT NULL DEFAULT 20,
      max_shares_per_user int NOT NULL DEFAULT 1,
      deadline datetime NOT NULL,
      ticket_plan varchar(500) NULL,
      payment_info text NULL,
      fb_post_url varchar(500) NULL,
      status varchar(16) NOT NULL DEFAULT 'draft',
      drawn_numbers varchar(64) NULL,
      extra_number int NULL,
      total_prize decimal(14,2) NULL,
      ticket_images longtext NULL,
      full_ticket_images longtext NULL,
      fill_numbers text NULL,
      dividends_json text NULL,
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ms_round_status (status),
      INDEX idx_ms_round_draw (draw_date)
    )`,
    `CREATE TABLE IF NOT EXISTS mark_six_entries (
      id int AUTO_INCREMENT PRIMARY KEY,
      round_id int NOT NULL,
      fb_name varchar(255) NOT NULL,
      phone_last4 varchar(4) NOT NULL,
      shares int NOT NULL DEFAULT 1,
      nominated_number int NULL,
      amount decimal(10,2) NOT NULL DEFAULT 0,
      status varchar(16) NOT NULL DEFAULT 'pending',
      receipt_image longtext NULL,
      payout_amount decimal(14,2) NULL,
      payout_done int NOT NULL DEFAULT 0,
      payout_at datetime NULL,
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_ms_entry_round (round_id, status)
    )`,
  ];
  for (const s of stmts) await db.execute(sql.raw(s));
  // 手機登入綁定欄位（舊表冇就加，冪等）
  const cols: any = await db.execute(sql.raw(
    `SELECT COLUMN_NAME AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mark_six_entries'`));
  const colRows = (Array.isArray(cols) ? cols[0] : cols) ?? [];
  const have = new Set(colRows.map((r: any) => String(r.c ?? r.COLUMN_NAME)));
  if (!have.has("user_id")) await db.execute(sql.raw(`ALTER TABLE mark_six_entries ADD COLUMN user_id int NULL, ADD INDEX idx_ms_entry_user (round_id, user_id)`));
  if (!have.has("phone")) await db.execute(sql.raw(`ALTER TABLE mark_six_entries ADD COLUMN phone varchar(32) NULL`));
  // 收款資料欄位（登入後先顯示，舊表冇就加，冪等）
  const rcols: any = await db.execute(sql.raw(
    `SELECT COLUMN_NAME AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mark_six_rounds'`));
  const rcolRows = (Array.isArray(rcols) ? rcols[0] : rcols) ?? [];
  const rhave = new Set(rcolRows.map((r: any) => String(r.c ?? r.COLUMN_NAME)));
  if (!rhave.has("payment_info")) await db.execute(sql.raw(`ALTER TABLE mark_six_rounds ADD COLUMN payment_info text NULL`));
  if (!rhave.has("max_shares_per_user")) await db.execute(sql.raw(`ALTER TABLE mark_six_rounds ADD COLUMN max_shares_per_user int NOT NULL DEFAULT 1`));
  if (!rhave.has("fill_numbers")) await db.execute(sql.raw(`ALTER TABLE mark_six_rounds ADD COLUMN fill_numbers text NULL`));
  if (!rhave.has("full_ticket_images")) await db.execute(sql.raw(`ALTER TABLE mark_six_rounds ADD COLUMN full_ticket_images longtext NULL`));
  if (!rhave.has("dividends_json")) await db.execute(sql.raw(`ALTER TABLE mark_six_rounds ADD COLUMN dividends_json text NULL`));
  // 第一期草稿（只喺完全未有任何期數時建立，唔會覆蓋已有資料）
  const existing: any = await db.execute(sql.raw(`SELECT COUNT(*) AS c FROM mark_six_rounds`));
  const count = Number((Array.isArray(existing) ? existing[0] : existing)?.[0]?.c ?? 0);
  if (count === 0) {
    const seedRes: any = await db.execute(sql`INSERT INTO mark_six_rounds
      (title, draw_date, share_price, total_shares, deadline, ticket_plan, status)
      VALUES (${"2027年1月2日新年金多寶"}, ${"2027-01-02"}, ${20}, ${20},
       ${"2027-01-02 18:00:00"}, ${"8個號碼複式（$280）＋12注電腦單式（$120）"}, ${"draft"})`);
    const seedId = Number((Array.isArray(seedRes) ? seedRes[0] : seedRes)?.insertId);
    if (seedId > 0) {
      await db.execute(sql`INSERT INTO mark_six_entries
        (round_id, user_id, phone, fb_name, phone_last4, shares, nominated_number, amount, status, receipt_image)
        VALUES (${seedId}, ${null}, ${null}, ${JOA_FB_NAME}, ${""}, ${JOA_SHARES},
         ${JOA_NOMINATED_NUMBER}, ${JOA_AMOUNT}, ${"confirmed"}, ${null})`);
    }
  }
  ensured = true;
}

async function rows(q: any): Promise<any[]> {
  const db: any = await getDb();
  if (!db) throw new Error("資料庫未就緒");
  const res: any = await db.execute(q);
  return (Array.isArray(res) ? res[0] : res) ?? [];
}
async function exec(q: any): Promise<any> {
  const db: any = await getDb();
  if (!db) throw new Error("資料庫未就緒");
  return db.execute(q);
}
function insertId(res: any): number {
  const header = Array.isArray(res) ? res[0] : res;
  return Number(header.insertId);
}
function fmtDateTime(v: any): string | null {
  if (!v) return null;
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
  }
  return String(v).replace("T", " ").slice(0, 19);
}
function fmtDate(v: any): string {
  if (v instanceof Date) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v ?? "").slice(0, 10);
}

function mapRound(r: any, entries: any[], includePaymentInfo = false, includeFullTicketImages = false) {
  const totalShares = Number(r.total_shares);
  const reserved = reservedShares(entries);
  const confirmed = confirmedShares(entries);
  const totalPrize = r.total_prize == null ? null : Number(r.total_prize);
  const ticketImages = parseTicketImages(r.ticket_images);
  // 完整飛相：冇權限一律空陣列，唔好喺公開 API 出現內容
  const fullTicketImages = includeFullTicketImages ? parseTicketImages(r.full_ticket_images) : [];
  const confAmt = confirmedAmount(entries.map((e:any)=>({amount:e.amount,shares:Number(e.shares),status:e.status})), Number(r.share_price)||20);
  const bettingPlan = bettingPlanFromTotal(confAmt);
  const nominations = tallyNominations(entries.map((e) => ({
    nominatedNumber: e.nominated_number == null ? null : Number(e.nominated_number),
    status: e.status, shares: Number(e.shares), amount: e.amount, sharePrice: Number(r.share_price)||20, seq: Number(e.id),
  })), bettingPlan.totalSlots);
  const fillNeed = Math.max(0, Math.min(bettingPlan.totalSlots, 49) - nominations.length);
  const nominatedSet = new Set(nominations.map((t) => t.number));
  const fillNumbers = fillNeed === 0 ? []
    : parseFillNumbers(r.fill_numbers).filter((n) => !nominatedSet.has(n)).slice(0, fillNeed);
  // 全部複式組別號碼（提名按票數分配，唔夠電腦補；未補齊就少啲）
  const multipleNumbers = [...new Set(
    allocateBettingSets(nominations.map((t) => t.number), fillNumbers, bettingPlan.sets).sets.flat(),
  )].sort((a, b) => a - b);
  return {
    id: Number(r.id),
    title: r.title,
    drawDate: fmtDate(r.draw_date),
    sharePrice: Number(r.share_price),
    totalShares,
    maxSharesPerUser: Math.max(1, Math.floor(Number(r.max_shares_per_user) || 1)),
    deadline: fmtDateTime(r.deadline),
    ticketPlan: r.ticket_plan ?? null,
    // 收款資料：公開頁只喺開放登記時畀登入用戶；操作員管理區照常
    paymentInfo: includePaymentInfo ? (r.payment_info ?? null) : null,
    fbPostUrl: r.fb_post_url ?? null,
    status: r.status as RoundStatus,
    drawnNumbers: r.drawn_numbers ?? null,
    extraNumber: r.extra_number == null ? null : Number(r.extra_number),
    totalPrize,
    dividends: parseDividendsJson(r.dividends_json),
    ticketImages,
    fullTicketImages,
    reservedShares: reserved,
    confirmedShares: confirmed,
    confirmedAmount: confAmt,
    totalAmount: confAmt,
    remainingShares: Math.max(0, totalShares - reserved),
    perSharePayout: totalPrize == null ? null : perSharePayout(totalPrize, confirmed),
    payoutPer10: totalPrize == null || confAmt<=0 ? null : Math.floor(totalPrize/(confAmt/10)*100)/100,
    nominations,
    bettingPlan,
    fillNumbers,
    multipleNumbers,
  };
}

/** 公開名單：FB 名半私隱遮掩、份數、提名號碼、狀態、派彩——絕無單據／電話 */
function mapPublicEntry(e: any, viewerUserId?: number | null) {
  const isOwn = viewerUserId != null && e.user_id != null && Number(e.user_id) === Number(viewerUserId);
  return {
    id: Number(e.id),
    // 自己嗰行全名，其他人半私隱遮掩
    fbName: isOwn ? e.fb_name : maskFbName(e.fb_name),
    shares: Number(e.shares),
    amount: entryAmount({amount:e.amount,shares:Number(e.shares)}),
    nominatedNumber: e.nominated_number == null ? null : Number(e.nominated_number),
    status: e.status as EntryStatus,
    statusLabel: ENTRY_STATUS_LABEL[e.status as EntryStatus] ?? e.status,
    payoutAmount: e.payout_amount == null ? null : Number(e.payout_amount),
    payoutDone: Number(e.payout_done) === 1,
  };
}

async function getRoundRow(id: number): Promise<any> {
  const r = await rows(sql`SELECT * FROM mark_six_rounds WHERE id = ${id} LIMIT 1`);
  if (!r.length) throw new Error("搵唔到呢期");
  return r[0];
}
async function getEntries(roundId: number): Promise<any[]> {
  return rows(sql`SELECT * FROM mark_six_entries WHERE round_id = ${roundId} ORDER BY id ASC`);
}

/** 以往期數：已截止／已開獎／已派彩（completed）先算以往；取消期數永不公開 */
export const HISTORY_STATUSES = ["closed", "drawn", "completed"] as const;
export function splitCurrentAndHistory<T extends { status: string }>(rounds: T[]): { current: T | null; history: T[] } {
  // 已派彩期數唔再霸住主畫面，落去頁底「以往期數」；未派彩（drawn）仍然係當前期
  const current = rounds.find((r) => r.status !== "completed" && r.status !== "cancelled") ?? null;
  const history = rounds.filter((r) => r !== current && (HISTORY_STATUSES as readonly string[]).includes(r.status));
  return { current, history };
}

/** 公開頁：當前一期（草稿都顯示為未開放，方便試行）＋頁底以往期數全資料 */
export async function publicMarkSix(includePaymentInfo = false, viewerUserId?: number | null, viewerIsOperator = false) {
  await ensureMarkSixTables();
  const rounds = await rows(sql`SELECT * FROM mark_six_rounds WHERE status <> 'cancelled' ORDER BY draw_date DESC, id DESC`);
  if (!rounds.length) return { current: null, entries: [], history: [] };
  const { current: currentRow, history: historyRows } = splitCurrentAndHistory(rounds);
  const entries = currentRow ? await getEntries(Number(currentRow.id)) : [];
  const history = [];
  for (const r of historyRows) {
    const es = await getEntries(Number(r.id));
    // 以往期數只出公開遮碼飛相：完整飛相／收款資料／電話／單據一律唔入公開 API
    history.push({ ...mapRound(r, es, false, false), entries: es.map((e) => mapPublicEntry(e, viewerUserId)) });
  }
  return {
    current: currentRow
      ? mapRound(currentRow, entries, includePaymentInfo && currentRow.status === 'open', canViewFullTicketImages(entries, viewerUserId, viewerIsOperator))
      : null,
    entries: entries.map((e) => mapPublicEntry(e, viewerUserId)),
    history,
  };
}

export interface RegisterInput {
  roundId: number;
  userId: number;
  phone: string;
  fbName: string;
  shares?: number;
  amount?: number;
  nominatedNumber: number;
  receiptImage: string;
}

export async function registerEntry(input: RegisterInput) {
  await ensureMarkSixTables();
  const fbName = String(input.fbName || "").trim();
  if (!fbName) throw new Error("請填 Facebook 名");
  const phone = String(input.phone || "").trim();
  if (!phone) throw new Error("請用手機號碼驗證登入先登記");
  const phoneLast4 = phone.replace(/\D/g, "").slice(-4);
  if (!/^\d{4}$/.test(phoneLast4)) throw new Error("登入手機號碼唔完整，請重新手機登入");
  const nominated = input.nominatedNumber == null ? null : Number(input.nominatedNumber);
  if (nominated != null && (!Number.isInteger(nominated) || nominated < 1 || nominated > 49)) throw new Error("提名號碼要1至49");
  const receipt = String(input.receiptImage || "");
  if (!receipt.startsWith("data:image/")) throw new Error("請上載過數單據相");
  if (receipt.length > 3_000_000) throw new Error("單據相太大，請影細啲再上載");

  const round = await getRoundRow(input.roundId);
  const entries = await getEntries(input.roundId);
  const amountIn = input.amount ?? (input.shares ? input.shares * (Number(round.share_price)||20) : 0);
  if (!isValidAmount(amountIn)) throw new Error("參與金額最少$10，必須係$10倍數");
  if (round.status !== "open") throw new Error("呢期未開放登記");
  if (nowHktWall() >= (fmtDateTime(round.deadline) ?? "")) throw new Error("已過截止時間");
  if (hasActiveEntry(entries, input.userId)) throw new Error("你已經登記咗呢期，喺「我嘅登記」改提名號碼就得");

  const amount = amountIn;
  const res = await exec(sql`INSERT INTO mark_six_entries
    (round_id, user_id, phone, fb_name, phone_last4, shares, nominated_number, amount, status, receipt_image)
    VALUES (${input.roundId}, ${input.userId}, ${phone}, ${fbName}, ${phoneLast4}, ${amount/10}, ${nominated},
     ${amount}, ${"pending"}, ${receipt})`);
  return { entryId: insertId(res), amount, status: "pending" as EntryStatus };
}

/** 操作員管理區：全部期數＋登記（連單據／電話，只限操作員經 router 呼叫） */
export async function operatorMarkSix() {
  await ensureMarkSixTables();
  const rounds = await rows(sql`SELECT * FROM mark_six_rounds ORDER BY draw_date DESC, id DESC LIMIT 50`);
  const out = [];
  for (const r of rounds) {
    const entries = await getEntries(Number(r.id));
    out.push({
      ...mapRound(r, entries, true, true),
      entries: entries.map((e) => ({
        ...mapPublicEntry(e),
        fbName: e.fb_name,
        phoneLast4: e.phone_last4,
        phone: e.phone ?? null,
        userId: e.user_id == null ? null : Number(e.user_id),
        amount: Number(e.amount),
        receiptImage: e.receipt_image ?? null,
        createdAt: fmtDateTime(e.created_at),
      })),
    });
  }
  return { rounds: out };
}

export interface RoundInput {
  id?: number;
  title: string;
  drawDate: string;
  sharePrice: number;
  totalShares: number;
  maxSharesPerUser?: number;
  deadline: string;
  ticketPlan?: string | null;
  paymentInfo?: string | null;
  fbPostUrl?: string | null;
  status: RoundStatus;
}

/**
 * 自動加小編 Joa 1份提名8號（手動登記：無戶口／電話／單據、已確認）。
 * 冪等＋尊重容量：已有 Joa 或滿額就唔加。回傳有冇加到。
 */
export async function ensureJoaEntry(roundId: number): Promise<boolean> {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  const entries = await getEntries(roundId);
  if (!shouldAddJoaEntry(
    entries.map((e) => ({ fb_name: e.fb_name, shares: Number(e.shares), status: e.status })),
    Number(round.total_shares))) return false;
  const amount = JOA_AMOUNT;
  await exec(sql`INSERT INTO mark_six_entries
    (round_id, user_id, phone, fb_name, phone_last4, shares, nominated_number, amount, status, receipt_image)
    VALUES (${roundId}, ${null}, ${null}, ${JOA_FB_NAME}, ${""}, ${JOA_SHARES},
     ${JOA_NOMINATED_NUMBER}, ${amount}, ${"confirmed"}, ${null})`);
  return true;
}

export async function saveRound(input: RoundInput) {
  await ensureMarkSixTables();
  if (!input.title.trim()) throw new Error("請填期數標題");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.drawDate)) throw new Error("開獎日期格式要 YYYY-MM-DD");
  if (!(input.sharePrice > 0)) throw new Error("每份金額要大過0");
  if (!Number.isInteger(input.totalShares) || input.totalShares < 1) throw new Error("總份數最少1份");
  const maxSharesPerUser = input.maxSharesPerUser == null ? 1 : Number(input.maxSharesPerUser);
  if (!Number.isInteger(maxSharesPerUser) || maxSharesPerUser < 1) throw new Error("每人最多份數最少1份");
  const deadline = input.deadline.replace("T", " ");
  const deadlineFull = deadline.length === 16 ? `${deadline}:00` : deadline;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(deadlineFull)) throw new Error("截止時間格式唔啱");

  if (input.id) {
    const prev = await getRoundRow(input.id);
    const entries = await getEntries(input.id);
    const reserved = reservedShares(entries.map((e) => ({ shares: Number(e.shares), status: e.status })));
    if (input.totalShares < reserved) throw new Error(`總份數唔可以少過已預留嘅${reserved}份`);
    await exec(sql`UPDATE mark_six_rounds SET title = ${input.title.trim()}, draw_date = ${input.drawDate},
      share_price = ${input.sharePrice}, total_shares = ${input.totalShares}, max_shares_per_user = ${maxSharesPerUser}, deadline = ${deadlineFull},
      ticket_plan = ${input.ticketPlan ?? null}, payment_info = ${input.paymentInfo?.trim() ? input.paymentInfo.trim() : null}, fb_post_url = ${input.fbPostUrl ?? null}, status = ${input.status}
      WHERE id = ${input.id}`);
    // 草稿轉開放：未有 Joa 就自動加（冪等、滿額唔加）
    if (prev.status === "draft" && input.status === "open") await ensureJoaEntry(input.id);
    return { id: input.id };
  }
  const res = await exec(sql`INSERT INTO mark_six_rounds
    (title, draw_date, share_price, total_shares, max_shares_per_user, deadline, ticket_plan, payment_info, fb_post_url, status)
    VALUES (${input.title.trim()}, ${input.drawDate}, ${input.sharePrice}, ${input.totalShares}, ${maxSharesPerUser},
     ${deadlineFull}, ${input.ticketPlan ?? null}, ${input.paymentInfo?.trim() ? input.paymentInfo.trim() : null}, ${input.fbPostUrl ?? null}, ${input.status})`);
  const newId = insertId(res);
  // 新開一期即自動加小編 Joa 1份提名8號
  await ensureJoaEntry(newId);
  return { id: newId };
}

export async function setEntryStatus(entryId: number, to: EntryStatus) {
  await ensureMarkSixTables();
  const r = await rows(sql`SELECT * FROM mark_six_entries WHERE id = ${entryId} LIMIT 1`);
  if (!r.length) throw new Error("搵唔到呢個登記");
  const from = r[0].status as string;
  if (from === to) return { ok: true };
  if (!canTransitionEntry(from, to)) throw new Error(`狀態唔可以由「${ENTRY_STATUS_LABEL[from as EntryStatus] ?? from}」轉去「${ENTRY_STATUS_LABEL[to]}」`);
  await exec(sql`UPDATE mark_six_entries SET status = ${to} WHERE id = ${entryId}`);
  return { ok: true };
}

export async function deleteEntry(entryId: number) {
  await ensureMarkSixTables();
  await exec(sql`DELETE FROM mark_six_entries WHERE id = ${entryId}`);
  return { ok: true };
}

/** 永久刪除已取消期數（連登記一齊刪，唔可以還原） */
export async function deleteRound(roundId: number) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  if (!canDeleteRound(round.status)) throw new Error("只可以永久刪除已取消嘅期數");
  await exec(sql`DELETE FROM mark_six_entries WHERE round_id = ${roundId}`);
  await exec(sql`DELETE FROM mark_six_rounds WHERE id = ${roundId}`);
  return { ok: true };
}

/** 操作員手動加入 Facebook 用戶（無單據／電話／戶口，預設已確認；只受剩餘份數限制） */
export async function addManualEntry(input: {
  roundId: number; fbName: string; shares?: number; amount?: number; nominatedNumber: number | null;
}) {
  await ensureMarkSixTables();
  const fbName = String(input.fbName || "").trim();
  if (!fbName) throw new Error("請填 Facebook 名");
  const nominated = input.nominatedNumber == null ? null : Number(input.nominatedNumber);
  if (nominated != null && (!Number.isInteger(nominated) || nominated < 1 || nominated > 49)) throw new Error("提名號碼要1至49");
  const round = await getRoundRow(input.roundId);
  const amount = input.amount ?? (input.shares ? input.shares * (Number(round.share_price)||20) : 0);
  if (!isValidAmount(amount)) throw new Error("參與金額最少$10，必須係$10倍數");
  const res = await exec(sql`INSERT INTO mark_six_entries
    (round_id, user_id, phone, fb_name, phone_last4, shares, nominated_number, amount, status, receipt_image)
    VALUES (${input.roundId}, ${null}, ${null}, ${fbName}, ${""}, ${amount/10}, ${nominated},
     ${amount}, ${"confirmed"}, ${null})`);
  return { entryId: insertId(res), amount, status: "confirmed" as EntryStatus };
}

export async function updateEntryAmount(entryId:number, amount:number, nominatedNumber?:number|null, confirmDecrease=false){
  await ensureMarkSixTables();
  if(!isValidAmount(amount)) throw new Error("參與金額最少$10，必須係$10倍數");
  if(nominatedNumber!=null && (!Number.isInteger(nominatedNumber)||nominatedNumber<1||nominatedNumber>49)) throw new Error("提名號碼要1至49");
  const r=await rows(sql`SELECT * FROM mark_six_entries WHERE id=${entryId} LIMIT 1`);
  if(!r.length) throw new Error("搵唔到呢個登記");
  const oldAmount=entryAmount({amount:r[0].amount,shares:Number(r[0].shares)});
  if(r[0].status==="confirmed" && amount<oldAmount && !confirmDecrease) throw new Error("已確認付款金額唔可以減少；如係管理員更正錯誤，請再確認先減少");
  if(nominatedNumber!==undefined) await exec(sql`UPDATE mark_six_entries SET amount=${amount}, shares=${amount/10}, nominated_number=${nominatedNumber} WHERE id=${entryId}`);
  else await exec(sql`UPDATE mark_six_entries SET amount=${amount}, shares=${amount/10} WHERE id=${entryId}`);
  return {ok:true,amount};
}
export type TicketImageKind = "masked" | "full";

/** 上載飛相：masked=公開遮碼版（ticket_images）；full=完整版（full_ticket_images，只限參加者／操作員睇） */
export function removeTicketImageFromList(images: string[], index: number): string[] {
  if (!Number.isInteger(index) || index < 0 || index >= images.length) throw new Error("飛相唔存在");
  return images.filter((_, i) => i !== index);
}

async function writeTicketImages(roundId: number, images: string[], kind: TicketImageKind) {
  if (kind === "full") {
    await exec(sql`UPDATE mark_six_rounds SET full_ticket_images = ${JSON.stringify(images)} WHERE id = ${roundId}`);
  } else {
    await exec(sql`UPDATE mark_six_rounds SET ticket_images = ${JSON.stringify(images)} WHERE id = ${roundId}`);
  }
  return { count: images.length, kind };
}

export async function addTicketImages(roundId: number, images: string[], kind: TicketImageKind = "masked", replace = false) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  const existing = replace ? [] : parseTicketImages(kind === "full" ? round.full_ticket_images : round.ticket_images);
  for (const img of images) {
    if (!String(img).startsWith("data:image/")) throw new Error("飛相格式唔啱");
    if (String(img).length > 3_000_000) throw new Error("飛相太大");
  }
  return writeTicketImages(roundId, [...existing, ...images].slice(0, 10), kind);
}

/** 操作員刪除單張飛相（masked/full 分開） */
export async function removeTicketImage(roundId: number, kind: TicketImageKind, index: number) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  const existing = parseTicketImages(kind === "full" ? round.full_ticket_images : round.ticket_images);
  return writeTicketImages(roundId, removeTicketImageFromList(existing, index), kind);
}

/** 操作員清空某一版全部飛相 */
export async function clearTicketImages(roundId: number, kind: TicketImageKind) {
  await ensureMarkSixTables();
  await getRoundRow(roundId);
  return writeTicketImages(roundId, [], kind);
}

/**
 * 操作員撳「電腦隨機補號」：唔夠8個唔同提名號碼先補，開獎前可重新抽。
 * 已有8個或以上唔同提名就唔使補（同時清走舊補號）。
 */
export async function generateFillNumbers(roundId: number) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  if (round.status === "drawn" || round.status === "completed" || round.status === "cancelled") {
    throw new Error("呢期已開獎／取消，唔可以再補號");
  }
  const entries = await getEntries(roundId);
  const confAmt = confirmedAmount(entries.map((e:any)=>({amount:e.amount,shares:Number(e.shares),status:e.status})), Number(round.share_price)||20);
  const bettingPlan = bettingPlanFromTotal(confAmt);
  const tally = tallyNominations(entries.map((e) => ({
    nominatedNumber: e.nominated_number == null ? null : Number(e.nominated_number),
    status: e.status, shares: Number(e.shares), amount: e.amount, sharePrice: Number(round.share_price)||20, seq: Number(e.id),
  })), bettingPlan.totalSlots);
  const need = Math.max(0, Math.min(bettingPlan.totalSlots, 49) - tally.length);
  if (need === 0) {
    await exec(sql`UPDATE mark_six_rounds SET fill_numbers = ${null} WHERE id = ${roundId}`);
    return { fillNumbers: [] as number[], distinctNominated: tally.length, need: 0 };
  }
  const fill = randomFillNumbers(tally.map((t) => t.number), need);
  await exec(sql`UPDATE mark_six_rounds SET fill_numbers = ${JSON.stringify(fill)} WHERE id = ${roundId}`);
  return { fillNumbers: fill, distinctNominated: tally.length, need };
}

/** 操作員自動搵馬會官方結果：只回填表預覽，唔自動儲存 */
export async function fetchOfficialResult(roundId: number) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  return fetchHkjcResult(fmtDate(round.draw_date), nowHktWall());
}

export async function setResult(roundId: number, drawnNumbersText: string, extraNumber: number | null, totalPrize: number, dividendsInput?: OfficialDividends | null) {
  await ensureMarkSixTables();
  const nums = parseDrawnNumbers(drawnNumbersText);
  if (extraNumber != null && (!Number.isInteger(extraNumber) || extraNumber < 1 || extraNumber > 49 || nums.includes(extraNumber))) {
    throw new Error("特別號碼要1至49，唔可以同開獎號碼重複");
  }
  if (!(totalPrize >= 0)) throw new Error("總獎金唔可以係負數");
  const entries = await getEntries(roundId);
  const confirmed = confirmedShares(entries.map((e) => ({ shares: Number(e.shares), status: e.status })));
  const roundRow = await getRoundRow(roundId);
  const confAmt = confirmedAmount(entries.map((e:any)=>({amount:e.amount,shares:Number(e.shares),status:e.status})), Number(roundRow.share_price)||20);
  if (totalPrize > 0 && confAmt === 0) throw new Error("未有已確認金額，計唔到派彩");
  const dividends = dividendsInput === undefined ? undefined : sanitizeDividends(dividendsInput);
  if (dividends === undefined) {
    await exec(sql`UPDATE mark_six_rounds SET drawn_numbers = ${nums.join(",")},
      extra_number = ${extraNumber}, total_prize = ${totalPrize}, status = ${"drawn"} WHERE id = ${roundId}`);
  } else {
    await exec(sql`UPDATE mark_six_rounds SET drawn_numbers = ${nums.join(",")},
      extra_number = ${extraNumber}, total_prize = ${totalPrize}, status = ${"drawn"},
      dividends_json = ${dividends ? JSON.stringify(dividends) : null} WHERE id = ${roundId}`);
  }
  for (const e of entries) {
    const payout = e.status === "confirmed" ? entryPayoutByAmount(totalPrize, confAmt, entryAmount({amount:e.amount,shares:Number(e.shares)}, Number(roundRow.share_price)||20)) : null;
    await exec(sql`UPDATE mark_six_entries SET payout_amount = ${payout} WHERE id = ${e.id}`);
  }
  return { drawnNumbers: nums, perSharePayout: perSharePayout(totalPrize, confirmed), confirmedShares: confirmed };
}

/** 已完成派彩：只限已儲存開獎結果（drawn + 有開獎號碼）嘅期數 */
export function canCompleteRound(status: string, drawnNumbers: unknown): boolean {
  return status === "drawn" && !!String(drawnNumbers ?? "").trim();
}

export async function completeRound(roundId: number) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  if (round.status === "completed") return { ok: true, status: "completed" as const };
  if (!canCompleteRound(round.status, round.drawn_numbers)) {
    throw new Error("要先儲存開獎結果，先可以標記已完成派彩");
  }
  await exec(sql`UPDATE mark_six_rounds SET status = ${"completed"} WHERE id = ${roundId}`);
  return { ok: true, status: "completed" as const };
}

export async function setPayoutDone(entryId: number, done: boolean) {
  await ensureMarkSixTables();
  await exec(sql`UPDATE mark_six_entries SET payout_done = ${done ? 1 : 0},
    payout_at = ${done ? nowHktWall() : null} WHERE id = ${entryId}`);
  return { ok: true };
}

/** 操作員身份（server-side 查 merchantApplications，唔信 client） */
export async function isOperator(user: { id: number; role?: string | null } | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (user.role === "admin") return true;
  await ensureMarkSixTables();
  const r = await rows(sql`SELECT merchantName FROM merchantApplications
    WHERE userId = ${user.id} AND status = 'approved'`);
  return isOperatorUser(user, r.map((x: any) => x.merchantName));
}

/** 我嘅登記（最新一期，自己嗰筆） */
export async function myEntry(userId: number) {
  await ensureMarkSixTables();
  const rounds = await rows(sql`SELECT * FROM mark_six_rounds WHERE status <> 'cancelled' ORDER BY draw_date DESC, id DESC LIMIT 1`);
  if (!rounds.length) return { entry: null, canEdit: false };
  const round = rounds[0];
  const entries = await getEntries(Number(round.id));
  const mine = entries.filter((e) => Number(e.user_id) === userId &&
    (e.status === "pending" || e.status === "confirmed")).pop();
  if (!mine) return { entry: null, canEdit: false };
  const edit = canEditNomination(
    { status: round.status, deadline: fmtDateTime(round.deadline) ?? "" }, nowHktWall());
  return {
    entry: {
      ...mapPublicEntry(mine),
      fbName: mine.fb_name,
      amount: Number(mine.amount),
      roundId: Number(round.id),
    },
    canEdit: edit.ok,
    editLockReason: edit.ok ? null : edit.reason,
  };
}

/** 改提名號碼：只限本人、截止前 */
export async function updateNomination(userId: number, entryId: number, nominatedNumber: number | null) {
  await ensureMarkSixTables();
  const n = nominatedNumber == null ? null : Number(nominatedNumber);
  if (n != null && (!Number.isInteger(n) || n < 1 || n > 49)) throw new Error("提名號碼要1至49");
  const r = await rows(sql`SELECT * FROM mark_six_entries WHERE id = ${entryId} LIMIT 1`);
  if (!r.length) throw new Error("搵唔到呢個登記");
  if (Number(r[0].user_id) !== userId) throw new Error("只可以改自己嘅提名號碼");
  if (r[0].status !== "pending" && r[0].status !== "confirmed") throw new Error("呢筆登記已拒絕／退款／取消，唔可以改號碼");
  const round = await getRoundRow(Number(r[0].round_id));
  const edit = canEditNomination(
    { status: round.status, deadline: fmtDateTime(round.deadline) ?? "" }, nowHktWall());
  if (!edit.ok) throw new Error(edit.reason);
  await exec(sql`UPDATE mark_six_entries SET nominated_number = ${n} WHERE id = ${entryId}`);
  return { ok: true, nominatedNumber: n };
}
