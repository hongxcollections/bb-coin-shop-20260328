import { sql } from "drizzle-orm";
import { getDb } from "./db";
import { sendPushToUser } from "./push";

export const INTEREST_CATEGORIES = ["coin", "banknote", "stamp", "dragonball"] as const;
export type InterestCategory = (typeof INTEREST_CATEGORIES)[number];
export const INTEREST_LABELS: Record<InterestCategory, string> = { coin: "錢幣", banknote: "紙幣", stamp: "郵票", dragonball: "龍珠卡" };

const CATEGORY_KEYWORDS: Record<InterestCategory, string[]> = {
  coin: ["coin","錢幣","硬幣","銀幣","金幣","銅幣","袁大頭","袁世凱","銀元","大洋","龍銀","光緒元寶","宣統","孫中山","開國紀念","船洋","站洋","鷹洋","墨西哥鷹","壹圓","一圓","半圓","毫子","仙"],
  banknote: ["banknote","紙幣","鈔票","銀票","港幣鈔","人民幣","舊鈔","連號鈔","豹子號"],
  stamp: ["stamp","郵票","郵品","首日封","小型張","大版票","紀念郵"],
  dragonball: ["dragonball","dragon ball","龍珠","七龍珠","悟空","比達","菲利","斯路","布歐","神龍"],
};
const KNOWN_KEYWORDS = Array.from(new Set(Object.values(CATEGORY_KEYWORDS).flat().filter(k => k.length >= 2)));

export function normalizeInterests(input: unknown): InterestCategory[] {
  if (!Array.isArray(input)) return [];
  return Array.from(new Set(input.filter((x): x is InterestCategory => INTEREST_CATEGORIES.includes(x as InterestCategory))));
}
export function categoriesForText(category: string | null | undefined, title: string): InterestCategory[] {
  const hay = `${category ?? ""} ${title}`.toLowerCase();
  const out: InterestCategory[] = [];
  for (const cat of INTEREST_CATEGORIES) {
    if (hay.includes(cat) || CATEGORY_KEYWORDS[cat].some(k => hay.includes(k.toLowerCase()))) out.push(cat);
  }
  if ((category ?? "").includes("卡") && !out.includes("dragonball")) out.push("dragonball");
  return out;
}
export function keywordsForText(title: string): string[] {
  const hay = title.toLowerCase();
  return KNOWN_KEYWORDS.filter(k => hay.includes(k.toLowerCase()));
}
export function isMatch(interests: string[], bidTitles: { title: string; category?: string | null }[], item: { title: string; category?: string | null }): boolean {
  const itemCats = categoriesForText(item.category, item.title);
  if (interests.some(i => itemCats.includes(i as InterestCategory))) return true;
  const itemKw = keywordsForText(item.title);
  for (const b of bidTitles) {
    const bidCats = categoriesForText(b.category, b.title);
    if (bidCats.some(c => itemCats.includes(c))) return true;
    if (keywordsForText(b.title).some(k => itemKw.includes(k))) return true;
  }
  return false;
}
// Hong Kong time helpers (UTC+8, no DST)
export function hkHour(d = new Date()): number { return new Date(d.getTime() + 8 * 3600e3).getUTCHours(); }
export function isQuietHours(d = new Date()): boolean { const h = hkHour(d); return h >= 23 || h < 9; }
export function nextHkTime(hour: number, from = new Date()): Date {
  const hk = new Date(from.getTime() + 8 * 3600e3);
  const target = Date.UTC(hk.getUTCFullYear(), hk.getUTCMonth(), hk.getUTCDate(), hour, 0, 0) - 8 * 3600e3;
  return new Date(target > from.getTime() ? target : target + 24 * 3600e3);
}
export function scheduledFor(kind: "immediate" | "digest", now = new Date()): Date {
  if (kind === "digest") return nextHkTime(20, now);
  return isQuietHours(now) ? nextHkTime(9, now) : now;
}
export const DAILY_PUSH_LIMIT = 2;
export function canSendToday(sentToday: number): boolean { return sentToday < DAILY_PUSH_LIMIT; }

let ensured = false;
export async function ensureNewListingTables(): Promise<void> {
  if (ensured) return;
  const db = await getDb(); if (!db) return;
  await db.execute(sql`CREATE TABLE IF NOT EXISTS user_interests (user_id INT NOT NULL, category VARCHAR(32) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (user_id, category))`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS user_interest_prompt (user_id INT NOT NULL PRIMARY KEY, prompted_at TIMESTAMP NULL, skipped_at TIMESTAMP NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP)`);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS new_listing_push_queue (id INT AUTO_INCREMENT PRIMARY KEY, source VARCHAR(32) NOT NULL, source_id INT NOT NULL, user_id INT NOT NULL, kind VARCHAR(16) NOT NULL, title VARCHAR(255) NOT NULL, body VARCHAR(500) NOT NULL, url VARCHAR(500) NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', scheduled_at TIMESTAMP NOT NULL, sent_at TIMESTAMP NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_nlp (source, source_id, user_id, kind), KEY idx_nlp_due (status, scheduled_at))`);
  ensured = true;
}
function rowsOf(result: unknown): any[] {
  const r: any = result as any;
  if (Array.isArray(r)) return Array.isArray(r[0]) ? r[0] : r;
  return r?.rows ?? [];
}
export async function getUserInterests(userId: number): Promise<{ interests: InterestCategory[]; needsPrompt: boolean }> {
  await ensureNewListingTables();
  const db = await getDb(); if (!db) return { interests: [], needsPrompt: false };
  const interests = rowsOf(await db.execute(sql`SELECT category FROM user_interests WHERE user_id = ${userId}`)).map(r => r.category);
  const prompt = rowsOf(await db.execute(sql`SELECT user_id FROM user_interest_prompt WHERE user_id = ${userId}`));
  return { interests: normalizeInterests(interests), needsPrompt: interests.length === 0 && prompt.length === 0 };
}
export async function setUserInterests(userId: number, input: unknown): Promise<InterestCategory[]> {
  await ensureNewListingTables();
  const db = await getDb(); const interests = normalizeInterests(input);
  if (!db) return interests;
  await db.execute(sql`DELETE FROM user_interests WHERE user_id = ${userId}`);
  for (const c of interests) await db.execute(sql`INSERT IGNORE INTO user_interests (user_id, category) VALUES (${userId}, ${c})`);
  await db.execute(sql`INSERT INTO user_interest_prompt (user_id, prompted_at) VALUES (${userId}, NOW()) ON DUPLICATE KEY UPDATE prompted_at = NOW()`);
  return interests;
}
export async function skipInterestPrompt(userId: number): Promise<void> {
  await ensureNewListingTables();
  const db = await getDb(); if (!db) return;
  await db.execute(sql`INSERT INTO user_interest_prompt (user_id, prompted_at, skipped_at) VALUES (${userId}, NOW(), NOW()) ON DUPLICATE KEY UPDATE prompted_at = NOW(), skipped_at = NOW()`);
}
function isTestUser(u: any): boolean {
  const ids = (process.env.NEW_LISTING_PUSH_TEST_USER_IDS ?? "").split(",").map(s => Number(s.trim())).filter(Boolean);
  if (ids.includes(Number(u.id))) return true;
  const hay = `${u.email ?? ""} ${u.name ?? ""} ${u.openId ?? ""}`.toLowerCase();
  return u.role === "admin" || hay.includes("test") || hay.includes("uat");
}
// Safety: only test users unless explicitly enabled live (production approval).
export function pushLiveEnabled(): boolean { return process.env.NEW_LISTING_PUSH_LIVE === "true"; }

export interface NewListing { source: "merchant" | "virtual"; sourceId: number; title: string; category?: string | null; priceText: string; url: string; featured?: boolean; excludeUserId?: number | null; }
export async function queueNewListingPush(item: NewListing): Promise<number> {
  try {
    await ensureNewListingTables();
    const db = await getDb(); if (!db) return 0;
    const kind = item.featured ? "immediate" : "digest";
    const when = scheduledFor(kind);
    const interestRows = rowsOf(await db.execute(sql`SELECT user_id, category FROM user_interests`));
    const bidRows = rowsOf(await db.execute(sql`SELECT b.userId AS user_id, a.title, a.category FROM bids b JOIN auctions a ON a.id = b.auctionId GROUP BY b.userId, a.id, a.title, a.category`));
    const userRows = rowsOf(await db.execute(sql`SELECT id, email, name, openId, role FROM users`));
    const interestsBy = new Map<number, string[]>();
    for (const r of interestRows) interestsBy.set(Number(r.user_id), [...(interestsBy.get(Number(r.user_id)) ?? []), r.category]);
    const bidsBy = new Map<number, { title: string; category?: string | null }[]>();
    for (const r of bidRows) bidsBy.set(Number(r.user_id), [...(bidsBy.get(Number(r.user_id)) ?? []), { title: r.title, category: r.category }]);
    let queued = 0;
    for (const u of userRows) {
      const uid = Number(u.id);
      if (item.excludeUserId && uid === item.excludeUserId) continue;
      if (!pushLiveEnabled() && !isTestUser(u)) continue;
      if (!isMatch(interestsBy.get(uid) ?? [], bidsBy.get(uid) ?? [], item)) continue;
      if (kind === "immediate") await db.execute(sql`DELETE FROM new_listing_push_queue WHERE source=${item.source} AND source_id=${item.sourceId} AND user_id=${uid} AND kind='digest' AND status='pending'`);
      const body = `${item.title} · ${item.priceText}`.slice(0, 500);
      const title = item.featured ? "小編推介新貨" : "今日新上架";
      await db.execute(sql`INSERT IGNORE INTO new_listing_push_queue (source, source_id, user_id, kind, title, body, url, scheduled_at) VALUES (${item.source}, ${item.sourceId}, ${uid}, ${kind}, ${title}, ${body}, ${item.url}, ${when})`);
      queued++;
    }
    if (kind === "immediate") void processNewListingPushQueue().catch(() => {});
    return queued;
  } catch (e) { console.warn("[newListingPush] queue failed", e); return 0; }
}
async function sentTodayCount(db: any, userId: number): Promise<number> {
  const rows = rowsOf(await db.execute(sql`SELECT COUNT(*) AS c FROM new_listing_push_log WHERE user_id=${userId} AND DATE(CONVERT_TZ(sent_at,'+00:00','+08:00')) = DATE(CONVERT_TZ(NOW(),'+00:00','+08:00'))`));
  return Number(rows[0]?.c ?? 0);
}
export async function processNewListingPushQueue(now = new Date()): Promise<{ sent: number; deferred: number }> {
  await ensureNewListingTables();
  const db: any = await getDb(); if (!db) return { sent: 0, deferred: 0 };
  await db.execute(sql`CREATE TABLE IF NOT EXISTS new_listing_push_log (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, kind VARCHAR(16) NOT NULL, item_count INT NOT NULL DEFAULT 1, sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  if (isQuietHours(now)) return { sent: 0, deferred: 0 };
  let sent = 0, deferred = 0;
  const due = rowsOf(await db.execute(sql`SELECT * FROM new_listing_push_queue WHERE status='pending' AND scheduled_at <= ${now} ORDER BY scheduled_at ASC LIMIT 500`));
  const digestByUser = new Map<number, any[]>();
  for (const row of due) {
    const uid = Number(row.user_id);
    if (row.kind === "digest") { digestByUser.set(uid, [...(digestByUser.get(uid) ?? []), row]); continue; }
    if (!canSendToday(await sentTodayCount(db, uid))) { await db.execute(sql`UPDATE new_listing_push_queue SET scheduled_at=${nextHkTime(9, now)} WHERE id=${row.id}`); deferred++; continue; }
    await sendPushToUser(uid, { title: row.title, body: row.body, url: row.url, tag: `new-listing-${row.source}-${row.source_id}` });
    await db.execute(sql`UPDATE new_listing_push_queue SET status='sent', sent_at=NOW() WHERE id=${row.id}`);
    await db.execute(sql`INSERT INTO new_listing_push_log (user_id, kind, item_count) VALUES (${uid}, 'immediate', 1)`);
    sent++;
  }
  for (const [uid, items] of digestByUser) {
    if (!canSendToday(await sentTodayCount(db, uid))) { for (const r of items) await db.execute(sql`UPDATE new_listing_push_queue SET scheduled_at=${nextHkTime(20, now)} WHERE id=${r.id}`); deferred += items.length; continue; }
    const first = items[0];
    await sendPushToUser(uid, { title: `今日新上架${items.length}件`, body: items.slice(0, 3).map((i: any) => i.body).join("；").slice(0, 500), url: items.length === 1 ? first.url : "/merchant-products", tag: `new-listing-digest-${uid}` });
    for (const r of items) await db.execute(sql`UPDATE new_listing_push_queue SET status='sent', sent_at=NOW() WHERE id=${r.id}`);
    await db.execute(sql`INSERT INTO new_listing_push_log (user_id, kind, item_count) VALUES (${uid}, 'digest', ${items.length})`);
    sent++;
  }
  return { sent, deferred };
}
let timer: ReturnType<typeof setInterval> | null = null;
export function startNewListingPushScheduler(): void {
  if (timer) return;
  void ensureNewListingTables().catch(() => {});
  timer = setInterval(() => { void processNewListingPushQueue().catch(e => console.warn("[newListingPush] scheduler", e)); }, 60_000);
}
export async function queueMerchantFeatured(productId: number): Promise<void> {
  try { const db: any = await getDb(); if (!db) return; const r = rowsOf(await db.execute(sql`SELECT id, merchantId, title, category, price, currency FROM merchant_products WHERE id=${productId}`)); const p = r[0]; if (!p) return; await queueNewListingPush({ source: "merchant", sourceId: p.id, title: p.title, category: p.category, priceText: p.price ? `${p.currency ?? "HKD"} ${p.price}` : "查詢價", url: `/merchant-products/${p.id}`, featured: true, excludeUserId: p.merchantId }); } catch (e) { console.warn("[newListingPush] merchant featured", e); }
}
export async function queueVirtualFeatured(itemIds: number[]): Promise<void> {
  try { const db: any = await getDb(); if (!db) return; for (const id of itemIds) { const r = rowsOf(await db.execute(sql`SELECT id, shopId, name, category, price, priceType, status FROM virtual_shop_items WHERE id=${id}`)); const p = r[0]; if (!p || p.status === "sold") continue; await queueNewListingPush({ source: "virtual", sourceId: p.id, title: p.name, category: p.category, priceText: p.price ? `HK$${p.price}` : "查詢價", url: `/virtual-store?item=${p.id}`, featured: true }); } } catch (e) { console.warn("[newListingPush] virtual featured", e); }
}
