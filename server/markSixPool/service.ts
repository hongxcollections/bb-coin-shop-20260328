import { sql } from "drizzle-orm";
import { getDb } from "../db";

/**
 * 六合彩夾份團（Yee 2027-01-01）：熟客夾份買六合彩，店主唔抽佣、自己都夾一份。
 * - 網站收登記同過數單據，Facebook 出帖招募，兩邊運作。
 * - 單據相只存資料庫、只限管理員後台睇，公開 API 絕不回傳單據／電話。
 * - 份數：待確認即預留（reserve），拒絕／退款即釋放；確認咗先計派彩。
 * - 時間一律 Asia/Hong_Kong 牆鐘 'YYYY-MM-DD HH:mm:ss' 存 datetime。
 */

export type RoundStatus = "draft" | "open" | "closed" | "cancelled" | "drawn" | "completed";
export type EntryStatus = "pending" | "confirmed" | "rejected" | "refunded";

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  pending: "待確認", confirmed: "已確認", rejected: "已拒絕", refunded: "已退款",
};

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
  round: { status: string; totalShares: number; deadline: string },
  entries: { shares: number; status: string }[],
  wantShares: number,
  nowWall: string,
): RegisterCheck {
  const remaining = Math.max(0, round.totalShares - reservedShares(entries));
  if (round.status !== "open") return { ok: false, reason: "呢期未開放登記", remaining };
  if (nowWall >= round.deadline) return { ok: false, reason: "已過截止時間", remaining };
  if (!Number.isInteger(wantShares) || wantShares < 1) return { ok: false, reason: "份數最少1份", remaining };
  if (wantShares > remaining) {
    return { ok: false, reason: remaining === 0 ? "呢期已經滿額" : `只剩${remaining}份`, remaining };
  }
  return { ok: true, remaining };
}

/** 提名號碼統計：只計待確認＋已確認，按票數 desc、號碼 asc；頭8個標記入複式 */
export function tallyNominations(
  entries: { nominatedNumber: number | null; status: string; shares: number }[],
): { number: number; votes: number; inMultiple: boolean }[] {
  const map = new Map<number, number>();
  for (const e of entries) {
    if (e.status !== "pending" && e.status !== "confirmed") continue;
    const n = Number(e.nominatedNumber);
    if (!Number.isInteger(n) || n < 1 || n > 49) continue;
    map.set(n, (map.get(n) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([number, votes]) => ({ number, votes, inMultiple: false }))
    .sort((a, b) => b.votes - a.votes || a.number - b.number)
    .map((r, i) => ({ ...r, inMultiple: i < 8 }));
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
export function canTransitionEntry(from: string, to: string): boolean {
  const allowed: Record<string, string[]> = {
    pending: ["confirmed", "rejected", "refunded"],
    confirmed: ["refunded"],
    rejected: ["refunded"],
    refunded: [],
  };
  return (allowed[from] ?? []).includes(to);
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
      deadline datetime NOT NULL,
      ticket_plan varchar(500) NULL,
      fb_post_url varchar(500) NULL,
      status varchar(16) NOT NULL DEFAULT 'draft',
      drawn_numbers varchar(64) NULL,
      extra_number int NULL,
      total_prize decimal(14,2) NULL,
      ticket_images longtext NULL,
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
  // 第一期草稿（只喺完全未有任何期數時建立，唔會覆蓋已有資料）
  const existing: any = await db.execute(sql.raw(`SELECT COUNT(*) AS c FROM mark_six_rounds`));
  const count = Number((Array.isArray(existing) ? existing[0] : existing)?.[0]?.c ?? 0);
  if (count === 0) {
    await db.execute(sql`INSERT INTO mark_six_rounds
      (title, draw_date, share_price, total_shares, deadline, ticket_plan, status)
      VALUES (${"2027年1月2日新年金多寶"}, ${"2027-01-02"}, ${20}, ${20},
       ${"2027-01-02 18:00:00"}, ${"8個號碼複式（$280）＋12注電腦單式（$120）"}, ${"draft"})`);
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

function mapRound(r: any, entries: any[]) {
  const totalShares = Number(r.total_shares);
  const reserved = reservedShares(entries);
  const confirmed = confirmedShares(entries);
  const totalPrize = r.total_prize == null ? null : Number(r.total_prize);
  let ticketImages: string[] = [];
  try { ticketImages = r.ticket_images ? JSON.parse(r.ticket_images) : []; } catch { ticketImages = []; }
  return {
    id: Number(r.id),
    title: r.title,
    drawDate: fmtDate(r.draw_date),
    sharePrice: Number(r.share_price),
    totalShares,
    deadline: fmtDateTime(r.deadline),
    ticketPlan: r.ticket_plan ?? null,
    fbPostUrl: r.fb_post_url ?? null,
    status: r.status as RoundStatus,
    drawnNumbers: r.drawn_numbers ?? null,
    extraNumber: r.extra_number == null ? null : Number(r.extra_number),
    totalPrize,
    ticketImages,
    reservedShares: reserved,
    confirmedShares: confirmed,
    remainingShares: Math.max(0, totalShares - reserved),
    perSharePayout: totalPrize == null ? null : perSharePayout(totalPrize, confirmed),
    nominations: tallyNominations(entries.map((e) => ({
      nominatedNumber: e.nominated_number == null ? null : Number(e.nominated_number),
      status: e.status, shares: Number(e.shares),
    }))),
  };
}

/** 公開名單：只有 FB 名、份數、提名號碼、狀態、派彩——絕無單據／電話 */
function mapPublicEntry(e: any) {
  return {
    id: Number(e.id),
    fbName: e.fb_name,
    shares: Number(e.shares),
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

/** 公開頁：最新一期（草稿都顯示為未開放，方便試行）＋歷史期數 */
export async function publicMarkSix() {
  await ensureMarkSixTables();
  const rounds = await rows(sql`SELECT * FROM mark_six_rounds ORDER BY draw_date DESC, id DESC LIMIT 20`);
  if (!rounds.length) return { current: null, entries: [], history: [] };
  const currentRow = rounds[0];
  const entries = await getEntries(Number(currentRow.id));
  const history = [];
  for (const r of rounds.slice(1)) {
    const es = await getEntries(Number(r.id));
    history.push({ ...mapRound(r, es), entries: es.map(mapPublicEntry) });
  }
  return {
    current: mapRound(currentRow, entries),
    entries: entries.map(mapPublicEntry),
    history,
  };
}

export interface RegisterInput {
  roundId: number;
  fbName: string;
  phoneLast4: string;
  shares: number;
  nominatedNumber: number;
  receiptImage: string;
}

export async function registerEntry(input: RegisterInput) {
  await ensureMarkSixTables();
  const fbName = String(input.fbName || "").trim();
  if (!fbName) throw new Error("請填 Facebook 名");
  if (!/^\d{4}$/.test(String(input.phoneLast4 || ""))) throw new Error("電話尾4位要4個數字");
  const nominated = Number(input.nominatedNumber);
  if (!Number.isInteger(nominated) || nominated < 1 || nominated > 49) throw new Error("提名號碼要1至49");
  const receipt = String(input.receiptImage || "");
  if (!receipt.startsWith("data:image/")) throw new Error("請上載過數單據相");
  if (receipt.length > 3_000_000) throw new Error("單據相太大，請影細啲再上載");

  const round = await getRoundRow(input.roundId);
  const entries = await getEntries(input.roundId);
  const check = checkRegistration(
    { status: round.status, totalShares: Number(round.total_shares), deadline: fmtDateTime(round.deadline) ?? "" },
    entries.map((e) => ({ shares: Number(e.shares), status: e.status })),
    input.shares, nowHktWall());
  if (!check.ok) throw new Error(check.reason);

  const amount = Math.round(Number(round.share_price) * input.shares * 100) / 100;
  const res = await exec(sql`INSERT INTO mark_six_entries
    (round_id, fb_name, phone_last4, shares, nominated_number, amount, status, receipt_image)
    VALUES (${input.roundId}, ${fbName}, ${input.phoneLast4}, ${input.shares}, ${nominated},
     ${amount}, ${"pending"}, ${receipt})`);
  return { entryId: insertId(res), amount, status: "pending" as EntryStatus };
}

/** 後台：全部期數＋登記（連單據，只限管理員經 router 呼叫） */
export async function adminMarkSix() {
  await ensureMarkSixTables();
  const rounds = await rows(sql`SELECT * FROM mark_six_rounds ORDER BY draw_date DESC, id DESC LIMIT 50`);
  const out = [];
  for (const r of rounds) {
    const entries = await getEntries(Number(r.id));
    out.push({
      ...mapRound(r, entries),
      entries: entries.map((e) => ({
        ...mapPublicEntry(e),
        phoneLast4: e.phone_last4,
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
  deadline: string;
  ticketPlan?: string | null;
  fbPostUrl?: string | null;
  status: RoundStatus;
}

export async function saveRound(input: RoundInput) {
  await ensureMarkSixTables();
  if (!input.title.trim()) throw new Error("請填期數標題");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.drawDate)) throw new Error("開獎日期格式要 YYYY-MM-DD");
  if (!(input.sharePrice > 0)) throw new Error("每份金額要大過0");
  if (!Number.isInteger(input.totalShares) || input.totalShares < 1) throw new Error("總份數最少1份");
  const deadline = input.deadline.replace("T", " ");
  const deadlineFull = deadline.length === 16 ? `${deadline}:00` : deadline;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(deadlineFull)) throw new Error("截止時間格式唔啱");

  if (input.id) {
    const entries = await getEntries(input.id);
    const reserved = reservedShares(entries.map((e) => ({ shares: Number(e.shares), status: e.status })));
    if (input.totalShares < reserved) throw new Error(`總份數唔可以少過已預留嘅${reserved}份`);
    await exec(sql`UPDATE mark_six_rounds SET title = ${input.title.trim()}, draw_date = ${input.drawDate},
      share_price = ${input.sharePrice}, total_shares = ${input.totalShares}, deadline = ${deadlineFull},
      ticket_plan = ${input.ticketPlan ?? null}, fb_post_url = ${input.fbPostUrl ?? null}, status = ${input.status}
      WHERE id = ${input.id}`);
    return { id: input.id };
  }
  const res = await exec(sql`INSERT INTO mark_six_rounds
    (title, draw_date, share_price, total_shares, deadline, ticket_plan, fb_post_url, status)
    VALUES (${input.title.trim()}, ${input.drawDate}, ${input.sharePrice}, ${input.totalShares},
     ${deadlineFull}, ${input.ticketPlan ?? null}, ${input.fbPostUrl ?? null}, ${input.status})`);
  return { id: insertId(res) };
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

export async function addTicketImages(roundId: number, images: string[]) {
  await ensureMarkSixTables();
  const round = await getRoundRow(roundId);
  let existing: string[] = [];
  try { existing = round.ticket_images ? JSON.parse(round.ticket_images) : []; } catch { existing = []; }
  for (const img of images) {
    if (!String(img).startsWith("data:image/")) throw new Error("飛相格式唔啱");
    if (String(img).length > 3_000_000) throw new Error("飛相太大");
  }
  const all = [...existing, ...images].slice(0, 10);
  await exec(sql`UPDATE mark_six_rounds SET ticket_images = ${JSON.stringify(all)} WHERE id = ${roundId}`);
  return { count: all.length };
}

export async function setResult(roundId: number, drawnNumbersText: string, extraNumber: number | null, totalPrize: number) {
  await ensureMarkSixTables();
  const nums = parseDrawnNumbers(drawnNumbersText);
  if (extraNumber != null && (!Number.isInteger(extraNumber) || extraNumber < 1 || extraNumber > 49 || nums.includes(extraNumber))) {
    throw new Error("特別號碼要1至49，唔可以同開獎號碼重複");
  }
  if (!(totalPrize >= 0)) throw new Error("總獎金唔可以係負數");
  const entries = await getEntries(roundId);
  const confirmed = confirmedShares(entries.map((e) => ({ shares: Number(e.shares), status: e.status })));
  if (totalPrize > 0 && confirmed === 0) throw new Error("未有已確認份數，計唔到派彩");
  await exec(sql`UPDATE mark_six_rounds SET drawn_numbers = ${nums.join(",")},
    extra_number = ${extraNumber}, total_prize = ${totalPrize}, status = ${"drawn"} WHERE id = ${roundId}`);
  for (const e of entries) {
    const payout = e.status === "confirmed" ? entryPayout(totalPrize, confirmed, Number(e.shares)) : null;
    await exec(sql`UPDATE mark_six_entries SET payout_amount = ${payout} WHERE id = ${e.id}`);
  }
  return { drawnNumbers: nums, perSharePayout: perSharePayout(totalPrize, confirmed), confirmedShares: confirmed };
}

export async function setPayoutDone(entryId: number, done: boolean) {
  await ensureMarkSixTables();
  await exec(sql`UPDATE mark_six_entries SET payout_done = ${done ? 1 : 0},
    payout_at = ${done ? nowHktWall() : null} WHERE id = ${entryId}`);
  return { ok: true };
}
