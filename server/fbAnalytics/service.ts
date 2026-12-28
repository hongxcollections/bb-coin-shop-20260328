import { sql } from "drizzle-orm";
import { getDb } from "../db";

/**
 * Facebook 拍賣數據入庫（商戶後台大數據分析，Yee 2026-12-28）。
 * - 逐帖匯入：拍賣帖 + 逐口出價（有效／無效），以 comment_id 去重，
 *   重複匯入同一帖只更新狀態／得標／最終價同補新出價，唔會重複計。
 * - 排名：每月有效出價總次數（同一帖多次逐次計），同分先比得標次數，
 *   再比參與帖數。只限管理員後台，唔公開。
 * - 時間一律以 Asia/Hong_Kong 牆鐘時間存入 datetime，月份以香港時間計。
 */

export interface FbBidInput {
  comment_id: string;
  bidder_id?: string | null;
  bidder_name: string;
  amount: number;
  valid: boolean;
  invalid_reason?: string | null;
  comment_time: string;
  source?: "manual" | "proxy";
}

export interface FbPostImportPayload {
  post: {
    post_id: string;
    group?: string | null;
    item: string;
    category?: string | null;
    start: number;
    increment: number;
    cap_price?: number | null;
    posted_at?: string | null;
    end?: string | null;
    status?: string | null;
    winner?: string | null;
    winner_bidder_id?: string | null;
    final_price?: number | null;
    url?: string | null;
    display_auction_id?: number | null;
  };
  bids: FbBidInput[];
}

/** ISO 時間 → 香港牆鐘 'YYYY-MM-DD HH:mm:ss'；無效回 null */
export function toHktWallTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
}

export function normalizeStatus(status: string | null | undefined, winner: string | null | undefined): string {
  if (winner && winner.trim()) return "sold";
  const s = String(status || "").toLowerCase();
  if (s.includes("unsold") || s.includes("流拍") || s === "closed" || s === "ended") return "unsold";
  if (s === "sold") return "sold";
  return s || "active";
}

/** 匯入計劃：分出新出價同重複出價（純函數，可測試） */
export function planImport(existingCommentIds: Set<string>, bids: FbBidInput[]) {
  const seen = new Set(existingCommentIds);
  const newBids: FbBidInput[] = [];
  let duplicates = 0;
  for (const b of bids) {
    const cid = String(b.comment_id || "").trim();
    if (!cid || seen.has(cid)) { duplicates++; continue; }
    seen.add(cid);
    newBids.push(b);
  }
  return { newBids, duplicates };
}

export interface RankRow {
  bidderKey: string;
  displayName: string;
  validBidCount: number;
  postsParticipated: number;
  wins: number;
}

/**
 * 每月排名（純函數）：有效出價總次數 desc → 得標次數 desc → 參與帖數 desc。
 * bids 只傳該月有效出價；wins 以 bidderKey 計該月得標帖數。
 */
export function rankBidders(
  bids: { bidderKey: string; displayName: string; postId: string }[],
  winsByBidder: Map<string, number>,
  limit = 10,
): RankRow[] {
  const map = new Map<string, { displayName: string; count: number; posts: Set<string> }>();
  for (const b of bids) {
    const e = map.get(b.bidderKey) ?? { displayName: b.displayName, count: 0, posts: new Set<string>() };
    e.count++;
    e.posts.add(b.postId);
    e.displayName = b.displayName || e.displayName;
    map.set(b.bidderKey, e);
  }
  return Array.from(map.entries())
    .map(([bidderKey, e]) => ({
      bidderKey,
      displayName: e.displayName,
      validBidCount: e.count,
      postsParticipated: e.posts.size,
      wins: winsByBidder.get(bidderKey) ?? 0,
    }))
    .sort((a, b) =>
      b.validBidCount - a.validBidCount ||
      b.wins - a.wins ||
      b.postsParticipated - a.postsParticipated ||
      a.displayName.localeCompare(b.displayName))
    .slice(0, limit);
}

export function rankingCsv(month: string, rows: RankRow[]): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [["月份", "排名", "出價者", "有效出價次數", "參與帖數", "得標次數"].join(",")];
  rows.forEach((r, i) => lines.push([month, i + 1, esc(r.displayName), r.validBidCount, r.postsParticipated, r.wins].join(",")));
  return "﻿" + lines.join("\n");
}

let ensured = false;
export async function ensureFbAnalyticsTables(): Promise<void> {
  if (ensured) return;
  const db: any = await getDb();
  if (!db) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS fb_auction_posts (
      id int AUTO_INCREMENT PRIMARY KEY,
      facebook_post_id varchar(64) NOT NULL,
      group_name varchar(255) NULL,
      item_name varchar(500) NOT NULL,
      category varchar(100) NULL,
      start_price decimal(12,2) NOT NULL DEFAULT 0,
      increment_amount decimal(12,2) NOT NULL DEFAULT 0,
      cap_price decimal(12,2) NULL,
      posted_at datetime NULL,
      ends_at datetime NULL,
      status varchar(32) NOT NULL DEFAULT 'active',
      winner_name varchar(255) NULL,
      winner_bidder_id int NULL,
      final_price decimal(12,2) NULL,
      post_url varchar(500) NULL,
      display_auction_id int NULL,
      imported_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fb_post (facebook_post_id),
      INDEX idx_fb_post_ends (ends_at),
      INDEX idx_fb_post_status (status)
    )`,
    `CREATE TABLE IF NOT EXISTS fb_bidders (
      id int AUTO_INCREMENT PRIMARY KEY,
      facebook_user_id varchar(64) NULL,
      display_name varchar(255) NOT NULL,
      first_seen_at datetime NULL,
      last_seen_at datetime NULL,
      website_user_id int NULL,
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fb_bidder_fb (facebook_user_id),
      INDEX idx_fb_bidder_name (display_name)
    )`,
    `CREATE TABLE IF NOT EXISTS fb_bids (
      id int AUTO_INCREMENT PRIMARY KEY,
      comment_id varchar(64) NOT NULL,
      post_id int NOT NULL,
      bidder_id int NOT NULL,
      amount decimal(12,2) NOT NULL,
      is_valid int NOT NULL DEFAULT 0,
      invalid_reason varchar(100) NULL,
      bid_at datetime NULL,
      source varchar(16) NOT NULL DEFAULT 'manual',
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fb_bid_comment (comment_id),
      INDEX idx_fb_bid_post (post_id),
      INDEX idx_fb_bid_bidder_time (bidder_id, bid_at),
      INDEX idx_fb_bid_valid_time (is_valid, bid_at)
    )`,
    `CREATE TABLE IF NOT EXISTS fb_monthly_gifts (
      id int AUTO_INCREMENT PRIMARY KEY,
      month varchar(7) NOT NULL,
      rank_no int NOT NULL,
      bidder_id int NOT NULL,
      valid_bid_count int NOT NULL DEFAULT 0,
      gift_name varchar(255) NULL,
      gift_sent_at datetime NULL,
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fb_gift_month_rank (month, rank_no)
    )`,
  ];
  for (const s of stmts) await db.execute(sql.raw(s));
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

async function upsertBidder(facebookUserId: string | null, displayName: string, seenAt: string | null): Promise<number> {
  const name = (displayName || "").trim() || "（無名）";
  if (facebookUserId) {
    await exec(sql`INSERT INTO fb_bidders (facebook_user_id, display_name, first_seen_at, last_seen_at)
      VALUES (${facebookUserId}, ${name}, ${seenAt}, ${seenAt})
      ON DUPLICATE KEY UPDATE display_name = VALUES(display_name),
        first_seen_at = LEAST(COALESCE(first_seen_at, VALUES(first_seen_at)), COALESCE(VALUES(first_seen_at), first_seen_at)),
        last_seen_at = GREATEST(COALESCE(last_seen_at, VALUES(last_seen_at)), COALESCE(VALUES(last_seen_at), last_seen_at))`);
    const r = await rows(sql`SELECT id FROM fb_bidders WHERE facebook_user_id = ${facebookUserId} LIMIT 1`);
    return Number(r[0].id);
  }
  const existing = await rows(sql`SELECT id FROM fb_bidders WHERE facebook_user_id IS NULL AND display_name = ${name} LIMIT 1`);
  if (existing.length) {
    await exec(sql`UPDATE fb_bidders SET
      first_seen_at = LEAST(COALESCE(first_seen_at, ${seenAt}), COALESCE(${seenAt}, first_seen_at)),
      last_seen_at = GREATEST(COALESCE(last_seen_at, ${seenAt}), COALESCE(${seenAt}, last_seen_at))
      WHERE id = ${existing[0].id}`);
    return Number(existing[0].id);
  }
  const res: any = await exec(sql`INSERT INTO fb_bidders (facebook_user_id, display_name, first_seen_at, last_seen_at)
    VALUES (NULL, ${name}, ${seenAt}, ${seenAt})`);
  const header = Array.isArray(res) ? res[0] : res;
  return Number(header.insertId);
}

export async function importFbAuctionPost(payload: FbPostImportPayload) {
  await ensureFbAnalyticsTables();
  const p = payload?.post;
  if (!p?.post_id || !p?.item) throw new Error("缺少 post_id 或 item");
  const bids = Array.isArray(payload.bids) ? payload.bids : [];
  const status = normalizeStatus(p.status, p.winner);

  await exec(sql`INSERT INTO fb_auction_posts
    (facebook_post_id, group_name, item_name, category, start_price, increment_amount, cap_price,
     posted_at, ends_at, status, winner_name, final_price, post_url, display_auction_id)
    VALUES (${String(p.post_id)}, ${p.group ?? null}, ${p.item}, ${p.category ?? null},
     ${Number(p.start) || 0}, ${Number(p.increment) || 0}, ${p.cap_price ?? null},
     ${toHktWallTime(p.posted_at)}, ${toHktWallTime(p.end)}, ${status},
     ${p.winner ?? null}, ${p.final_price ?? null}, ${p.url ?? null}, ${p.display_auction_id ?? null})
    ON DUPLICATE KEY UPDATE group_name = VALUES(group_name), item_name = VALUES(item_name),
     category = COALESCE(VALUES(category), category), start_price = VALUES(start_price),
     increment_amount = VALUES(increment_amount), cap_price = VALUES(cap_price),
     posted_at = COALESCE(VALUES(posted_at), posted_at), ends_at = COALESCE(VALUES(ends_at), ends_at),
     status = VALUES(status), winner_name = VALUES(winner_name), final_price = VALUES(final_price),
     post_url = COALESCE(VALUES(post_url), post_url),
     display_auction_id = COALESCE(VALUES(display_auction_id), display_auction_id)`);
  const postRows = await rows(sql`SELECT id FROM fb_auction_posts WHERE facebook_post_id = ${String(p.post_id)} LIMIT 1`);
  const postDbId = Number(postRows[0].id);

  const existing = await rows(sql`SELECT comment_id FROM fb_bids WHERE post_id = ${postDbId}`);
  const { newBids, duplicates } = planImport(new Set(existing.map((r: any) => String(r.comment_id))), bids);

  const bidderIdByKey = new Map<string, number>();
  let imported = 0;
  for (const b of newBids) {
    const fbId = b.bidder_id ? String(b.bidder_id) : null;
    const key = fbId ?? `name:${b.bidder_name}`;
    if (!bidderIdByKey.has(key)) {
      bidderIdByKey.set(key, await upsertBidder(fbId, b.bidder_name, toHktWallTime(b.comment_time)));
    }
    await exec(sql`INSERT IGNORE INTO fb_bids
      (comment_id, post_id, bidder_id, amount, is_valid, invalid_reason, bid_at, source)
      VALUES (${String(b.comment_id)}, ${postDbId}, ${bidderIdByKey.get(key)},
       ${Number(b.amount) || 0}, ${b.valid ? 1 : 0}, ${b.valid ? null : (b.invalid_reason ?? "invalid")},
       ${toHktWallTime(b.comment_time)}, ${b.source === "proxy" ? "proxy" : "manual"})`);
    imported++;
  }

  // 得標者對應 bidder：先用 facebook id，冇就用本帖出價者名對 winner 名
  let winnerBidderId: number | null = null;
  if (p.winner_bidder_id) {
    winnerBidderId = await upsertBidder(String(p.winner_bidder_id), p.winner ?? "", toHktWallTime(p.end));
  } else if (p.winner) {
    const r = await rows(sql`SELECT b.bidder_id AS id FROM fb_bids b
      JOIN fb_bidders u ON u.id = b.bidder_id
      WHERE b.post_id = ${postDbId} AND u.display_name = ${p.winner} LIMIT 1`);
    if (r.length) winnerBidderId = Number(r[0].id);
  }
  await exec(sql`UPDATE fb_auction_posts SET winner_bidder_id = ${winnerBidderId} WHERE id = ${postDbId}`);

  return { postDbId, importedBids: imported, duplicateBids: duplicates, status };
}

export async function fbMonthlyStats(month: string) {
  await ensureFbAnalyticsTables();
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("月份格式要 YYYY-MM");
  const bidRows = await rows(sql`SELECT b.bidder_id AS bidderId, u.display_name AS displayName,
      p.facebook_post_id AS postId
    FROM fb_bids b
    JOIN fb_bidders u ON u.id = b.bidder_id
    JOIN fb_auction_posts p ON p.id = b.post_id
    WHERE b.is_valid = 1 AND DATE_FORMAT(b.bid_at, '%Y-%m') = ${month}`);
  const winRows = await rows(sql`SELECT winner_bidder_id AS bidderId, COUNT(*) AS wins
    FROM fb_auction_posts
    WHERE winner_bidder_id IS NOT NULL AND DATE_FORMAT(ends_at, '%Y-%m') = ${month}
    GROUP BY winner_bidder_id`);
  const wins = new Map<string, number>(winRows.map((r: any) => [String(r.bidderId), Number(r.wins)]));
  const ranking = rankBidders(
    bidRows.map((r: any) => ({ bidderKey: String(r.bidderId), displayName: r.displayName, postId: String(r.postId) })),
    wins, 10);
  const totals = await rows(sql`SELECT
    (SELECT COUNT(*) FROM fb_auction_posts WHERE DATE_FORMAT(ends_at, '%Y-%m') = ${month}) AS posts,
    (SELECT COUNT(*) FROM fb_auction_posts WHERE DATE_FORMAT(ends_at, '%Y-%m') = ${month} AND status = 'sold') AS sold,
    (SELECT COUNT(*) FROM fb_auction_posts WHERE DATE_FORMAT(ends_at, '%Y-%m') = ${month} AND status = 'unsold') AS unsold,
    (SELECT COUNT(*) FROM fb_bids WHERE is_valid = 1 AND DATE_FORMAT(bid_at, '%Y-%m') = ${month}) AS validBids,
    (SELECT COUNT(DISTINCT bidder_id) FROM fb_bids WHERE is_valid = 1 AND DATE_FORMAT(bid_at, '%Y-%m') = ${month}) AS bidders`);
  const recentPosts = await rows(sql`SELECT facebook_post_id AS postId, item_name AS item, status,
      winner_name AS winner, final_price AS finalPrice, ends_at AS endsAt, post_url AS url,
      (SELECT COUNT(*) FROM fb_bids WHERE post_id = fb_auction_posts.id AND is_valid = 1) AS validBids
    FROM fb_auction_posts ORDER BY imported_at DESC, id DESC LIMIT 20`);
  const gifts = await rows(sql`SELECT g.rank_no AS rankNo, u.display_name AS displayName,
      g.valid_bid_count AS validBidCount, g.gift_name AS giftName, g.gift_sent_at AS giftSentAt
    FROM fb_monthly_gifts g JOIN fb_bidders u ON u.id = g.bidder_id
    WHERE g.month = ${month} ORDER BY g.rank_no`);
  const t = totals[0] ?? {};
  return {
    month,
    ranking,
    totals: {
      posts: Number(t.posts ?? 0), sold: Number(t.sold ?? 0), unsold: Number(t.unsold ?? 0),
      validBids: Number(t.validBids ?? 0), bidders: Number(t.bidders ?? 0),
    },
    recentPosts: recentPosts.map((r: any) => ({ ...r, finalPrice: r.finalPrice == null ? null : Number(r.finalPrice), validBids: Number(r.validBids) })),
    gifts,
    csv: rankingCsv(month, ranking),
  };
}
