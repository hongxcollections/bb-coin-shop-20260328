import { z } from "zod";
import { queryMarketIndexFavoriteSummaries, queryMarketIndexRecords } from "./marketIndexRecords";
import { sql } from "drizzle-orm";
import { router, publicProcedure, protectedProcedure, adminProcedure } from "./_core/trpc";
import { getDb, getSiteSetting, setSiteSetting } from "./db";
import {
  claimMarketIndexTrial,
  resolveMarketIndexAccess,
  type MarketIndexTrialRecord,
} from "./marketIndexTrial";
import { canCancelMarketIndexOrder } from "./marketIndexOrderCancellation";

let ensured = false;
async function ensureTable(db: any) {
  if (ensured) return;
  await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS market_index_orders (
    id int AUTO_INCREMENT PRIMARY KEY,
    orderNo varchar(32) NOT NULL UNIQUE,
    userId int NOT NULL,
    plan varchar(16) NOT NULL,
    tier varchar(16) NOT NULL DEFAULT 'basic',
    amount int NOT NULL,
    status varchar(32) NOT NULL DEFAULT 'pending_payment',
    proofImageUrl text NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmedAt timestamp NULL,
    expiresAt timestamp NULL,
    INDEX idx_mio_user (userId),
    INDEX idx_mio_status (status)
  )`));
  try { await db.execute(sql.raw(`ALTER TABLE market_index_orders ADD COLUMN tier varchar(16) NOT NULL DEFAULT 'basic'`)); } catch {}
  await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS market_index_trials (
    id int AUTO_INCREMENT PRIMARY KEY,
    userId int NOT NULL,
    startedAt timestamp NOT NULL,
    expiresAt timestamp NOT NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_mit_user (userId)
  )`));
  ensured = true;
}
async function rows(db: any, q: any): Promise<any[]> {
  const res: any = await db.execute(q);
  return (Array.isArray(res) ? res[0] : res) ?? [];
}
function addMonths(d: Date, m: number) { const x = new Date(d); x.setMonth(x.getMonth() + m); return x; }
const fmt = (d: any) => d ? new Date(d).toISOString() : null;
function mapOrder(o: any) { return o ? { ...o, amount: Number(o.amount), createdAt: fmt(o.createdAt), confirmedAt: fmt(o.confirmedAt), expiresAt: fmt(o.expiresAt) } : null; }

export const marketIndexRouter = router({
  records: publicProcedure.input(z.object({ category: z.string(), sub: z.string(), varieties: z.array(z.string()), score: z.string(), ratings: z.array(z.string()), houses: z.array(z.string()) })).query(async ({ input }) => queryMarketIndexRecords(input)),
  favoriteSummaries: protectedProcedure
    .input(z.array(z.object({
      id: z.string().max(500),
      filters: z.object({
        categories: z.array(z.string().max(32)).max(2),
        subVarieties: z.array(z.string().max(64)).max(4),
        year3Varieties: z.array(z.string().max(64)).max(20),
        year8Varieties: z.array(z.string().max(64)).max(20).optional(),
        ratings: z.array(z.string().max(16)).max(4),
        scores: z.array(z.string().max(16)).max(20),
      }),
    })).max(20))
    .query(async ({ input }) => queryMarketIndexFavoriteSummaries(input)),
  adminExtendPreview: adminProcedure.input(z.object({ days: z.union([z.literal(0), z.literal(7), z.literal(14), z.literal(21), z.literal(30)]), userId: z.number().optional() })).query(async ({ input }) => {
    const db: any = await getDb(); if (!db) throw new Error("資料庫未連接"); await ensureTable(db);
    const cond = input.userId ? sql` AND userId = ${input.userId}` : sql``;
    const found = await rows(db, sql`SELECT COUNT(DISTINCT userId) AS users, COUNT(*) AS orders, MIN(CASE WHEN ${input.days} = 0 THEN '2037-12-31 23:59:59' ELSE DATE_ADD(expiresAt, INTERVAL ${input.days} DAY) END) AS minNew, MAX(CASE WHEN ${input.days} = 0 THEN '2037-12-31 23:59:59' ELSE DATE_ADD(expiresAt, INTERVAL ${input.days} DAY) END) AS maxNew FROM market_index_orders WHERE status = 'active' AND expiresAt > NOW()${cond}`);
    const r = found[0] || {};
    return { users: Number(r.users ?? 0), orders: Number(r.orders ?? 0), minNewExpiry: fmt(r.minNew), maxNewExpiry: fmt(r.maxNew), days: input.days };
  }),
  adminExtendExpiry: adminProcedure.input(z.object({ days: z.union([z.literal(0), z.literal(7), z.literal(14), z.literal(21), z.literal(30)]), userId: z.number().optional() })).mutation(async ({ input }) => {
    const db: any = await getDb(); if (!db) throw new Error("資料庫未連接"); await ensureTable(db);
    const cond = input.userId ? sql` AND userId = ${input.userId}` : sql``;
    const before = await rows(db, sql`SELECT COUNT(DISTINCT userId) AS users FROM market_index_orders WHERE status = 'active' AND expiresAt > NOW()${cond}`);
    await db.execute(sql`UPDATE market_index_orders SET expiresAt = CASE WHEN ${input.days} = 0 THEN '2037-12-31 23:59:59' ELSE DATE_ADD(expiresAt, INTERVAL ${input.days} DAY) END WHERE status = 'active' AND expiresAt > NOW()${cond}`);
    const after = await rows(db, sql`SELECT MIN(expiresAt) AS minNew, MAX(expiresAt) AS maxNew FROM market_index_orders WHERE status = 'active' AND expiresAt > NOW()${cond}`);
    return { users: Number(before[0]?.users ?? 0), days: input.days, minNewExpiry: fmt(after[0]?.minNew), maxNewExpiry: fmt(after[0]?.maxNew) };
  }),
  status: publicProcedure.query(async ({ ctx }) => {
    const fpsInfo = (await getSiteSetting("marketIndex.fpsInfo")) || "";
    const fpsQrUrl = (await getSiteSetting("marketIndex.fpsQrUrl")) || "";
    if (!ctx.user) return { loggedIn: false, active: false, tier: 'basic', expiresAt: null as string | null, order: null as any, trial: { status: 'unavailable' as const, startedAt: null, expiresAt: null }, fpsInfo, fpsQrUrl };
    const db = await getDb(); if (!db) return { loggedIn: true, active: false, tier: 'basic', expiresAt: null, order: null, trial: { status: 'unavailable' as const, startedAt: null, expiresAt: null }, fpsInfo, fpsQrUrl };
    await ensureTable(db);
    const act = await rows(db, sql`SELECT * FROM market_index_orders WHERE userId=${ctx.user.id} AND status='active' AND expiresAt > NOW() ORDER BY expiresAt DESC LIMIT 1`);
    const latest = await rows(db, sql`SELECT * FROM market_index_orders WHERE userId=${ctx.user.id} ORDER BY id DESC LIMIT 1`);
    const trialRows = await rows(db, sql`SELECT startedAt, expiresAt FROM market_index_trials WHERE userId=${ctx.user.id} LIMIT 1`);
    const trial = (trialRows[0] as MarketIndexTrialRecord | undefined) ?? null;
    const access = resolveMarketIndexAccess(
      act[0] ? { tier: act[0].tier === 'pro' ? 'pro' : 'basic', expiresAt: act[0].expiresAt } : null,
      trial,
    );
    return {
      loggedIn: true,
      active: access.active,
      isTrial: access.isTrial,
      tier: access.tier,
      expiresAt: access.expiresAt ? fmt(access.expiresAt) : null,
      order: mapOrder(latest[0]),
      trial: {
        status: access.trialStatus,
        startedAt: trial ? fmt(trial.startedAt) : null,
        expiresAt: trial ? fmt(trial.expiresAt) : null,
      },
      fpsInfo,
      fpsQrUrl,
    };
  }),
  claimBasicTrial: protectedProcedure.mutation(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const result = await claimMarketIndexTrial({
      getActivePaidAccess: async () => {
        const active = await rows(db, sql`SELECT tier, expiresAt FROM market_index_orders WHERE userId=${ctx.user.id} AND status='active' AND expiresAt > NOW() ORDER BY expiresAt DESC LIMIT 1`);
        if (!active[0]) return null;
        return {
          tier: active[0].tier === 'pro' ? 'pro' : 'basic',
          expiresAt: active[0].expiresAt,
        };
      },
      getTrial: async () => {
        const existing = await rows(db, sql`SELECT startedAt, expiresAt FROM market_index_trials WHERE userId=${ctx.user.id} LIMIT 1`);
        return (existing[0] as MarketIndexTrialRecord | undefined) ?? null;
      },
      createTrial: async (trial) => {
        await db.execute(sql`INSERT INTO market_index_trials (userId, startedAt, expiresAt) VALUES (${ctx.user.id}, ${trial.startedAt}, ${trial.expiresAt})`);
      },
    });
    if (result.status === "paid-active") {
      return { status: result.status, expiresAt: fmt(result.expiresAt) };
    }
    return {
      status: result.status,
      startedAt: fmt(result.trial.startedAt),
      expiresAt: fmt(result.trial.expiresAt),
    };
  }),
  paymentReadiness: publicProcedure.query(async () => {
    const fpsInfo = (await getSiteSetting("marketIndex.fpsInfo")) || "";
    const fpsQrUrl = (await getSiteSetting("marketIndex.fpsQrUrl")) || "";
    return { fpsConfigured: Boolean(fpsInfo.trim() || fpsQrUrl.trim()) };
  }),
  createOrder: protectedProcedure.input(z.object({ plan: z.enum(["monthly", "yearly"]) })).mutation(async ({ ctx, input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const amount = input.plan === "yearly" ? 880 : 38;
    const d = new Date(); const ymd = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;
    const cnt = await rows(db, sql`SELECT COUNT(*) AS c FROM market_index_orders WHERE orderNo LIKE ${"MI-"+ymd+"-%"}`);
    const orderNo = `MI-${ymd}-${String(Number(cnt[0]?.c ?? 0) + 1).padStart(3, "0")}`;
    await db.execute(sql`INSERT INTO market_index_orders (orderNo, userId, plan, amount, status) VALUES (${orderNo}, ${ctx.user.id}, ${input.plan}, ${amount}, 'pending_payment')`);
    const created = await rows(db, sql`SELECT * FROM market_index_orders WHERE orderNo=${orderNo} LIMIT 1`);
    return mapOrder(created[0]);
  }),
  submitProof: protectedProcedure.input(z.object({ orderNo: z.string().min(1), proofImageUrl: z.string().url() })).mutation(async ({ ctx, input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const found = await rows(db, sql`SELECT * FROM market_index_orders WHERE orderNo=${input.orderNo} AND userId=${ctx.user.id} LIMIT 1`);
    if (!found[0]) throw new Error("訂單不存在");
    if (!["pending_payment", "pending_confirmation"].includes(found[0].status)) throw new Error("此訂單狀態不可提交付款證明");
    await db.execute(sql`UPDATE market_index_orders SET proofImageUrl=${input.proofImageUrl}, status='pending_confirmation' WHERE id=${found[0].id}`);
    const updated = await rows(db, sql`SELECT * FROM market_index_orders WHERE id=${found[0].id} LIMIT 1`);
    return mapOrder(updated[0]);
  }),
  cancelPendingOrder: protectedProcedure.input(z.object({ orderNo: z.string().min(1).max(32) })).mutation(async ({ ctx, input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const found = await rows(db, sql`SELECT id, status FROM market_index_orders WHERE orderNo=${input.orderNo} AND userId=${ctx.user.id} LIMIT 1`);
    if (!found[0] || !canCancelMarketIndexOrder(found[0].status)) return { ok: true, cancelled: false };
    await db.execute(sql`UPDATE market_index_orders SET status='cancelled' WHERE id=${found[0].id} AND userId=${ctx.user.id} AND status='pending_payment'`);
    const updated = await rows(db, sql`SELECT status FROM market_index_orders WHERE id=${found[0].id} AND userId=${ctx.user.id} LIMIT 1`);
    return { ok: true, cancelled: updated[0]?.status === "cancelled" };
  }),
  adminList: adminProcedure.query(async () => {
    const db = await getDb(); if (!db) return { orders: [] as any[], fpsInfo: "", fpsQrUrl: "" };
    await ensureTable(db);
    const list = await rows(db, sql`SELECT o.*, u.name AS userName, u.email AS userEmail FROM market_index_orders o LEFT JOIN users u ON u.id=o.userId ORDER BY o.id DESC LIMIT 200`);
    return { orders: list.map(mapOrder), fpsInfo: (await getSiteSetting("marketIndex.fpsInfo")) || "", fpsQrUrl: (await getSiteSetting("marketIndex.fpsQrUrl")) || "" };
  }),
  adminConfirm: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const found = await rows(db, sql`SELECT * FROM market_index_orders WHERE id=${input.id} LIMIT 1`);
    if (!found[0]) throw new Error("訂單不存在");
    const months = found[0].plan === "yearly" ? 14 : 1;
    const existing = await rows(db, sql`SELECT expiresAt FROM market_index_orders WHERE userId=${found[0].userId} AND status='active' AND expiresAt > NOW() ORDER BY expiresAt DESC LIMIT 1`);
    const base = existing[0]?.expiresAt ? new Date(existing[0].expiresAt) : new Date();
    const expiresAt = addMonths(base, months);
    await db.execute(sql`UPDATE market_index_orders SET status='active', confirmedAt=NOW(), expiresAt=${expiresAt} WHERE id=${input.id}`);
    return { ok: true, expiresAt: expiresAt.toISOString() };
  }),
  adminReject: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    await db.execute(sql`UPDATE market_index_orders SET status='rejected' WHERE id=${input.id} AND status IN ('pending_payment','pending_confirmation')`);
    return { ok: true };
  }),
  adminDisable: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const found = await rows(db, sql`SELECT * FROM market_index_orders WHERE id=${input.id} LIMIT 1`);
    if (!found[0]) throw new Error("訂單不存在");
    await db.execute(sql`UPDATE market_index_orders SET status='disabled' WHERE userId=${found[0].userId} AND status='active'`);
    return { ok: true };
  }),
  adminSearchUsers: adminProcedure.input(z.object({ q: z.string().max(100) })).query(async ({ input }) => {
    const db = await getDb(); if (!db) return [] as any[];
    await ensureTable(db);
    const like = `%${input.q.trim()}%`;
    const list = input.q.trim() ? await rows(db, sql`SELECT u.id, u.name, u.email, u.phone, o.tier AS subTier, o.expiresAt AS subExpiresAt FROM users u LEFT JOIN market_index_orders o ON o.userId=u.id AND o.status='active' AND o.expiresAt > NOW() WHERE u.name LIKE ${like} OR u.email LIKE ${like} OR u.phone LIKE ${like} OR CAST(u.id AS CHAR) = ${input.q.trim()} ORDER BY u.id DESC LIMIT 20`) : await rows(db, sql`SELECT u.id, u.name, u.email, u.phone, o.tier AS subTier, o.expiresAt AS subExpiresAt FROM users u LEFT JOIN market_index_orders o ON o.userId=u.id AND o.status='active' AND o.expiresAt > NOW() ORDER BY u.id DESC LIMIT 20`);
    const seen = new Set(); return list.filter((u:any)=>{ if(seen.has(u.id)) return false; seen.add(u.id); return true; }).map((u:any)=>({ ...u, subExpiresAt: fmt(u.subExpiresAt) }));
  }),
  adminGrant: adminProcedure.input(z.object({ userId: z.number(), tier: z.enum(["basic","pro"]), months: z.number().int().min(1).max(36) })).mutation(async ({ input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    const user = await rows(db, sql`SELECT id FROM users WHERE id=${input.userId} LIMIT 1`);
    if (!user[0]) throw new Error("用戶不存在");
    await db.execute(sql`UPDATE market_index_orders SET status='disabled' WHERE userId=${input.userId} AND status='active'`);
    const expiresAt = addMonths(new Date(), input.months);
    const orderNo = `MI-ADM-${Date.now().toString(36).toUpperCase()}`;
    await db.execute(sql`INSERT INTO market_index_orders (orderNo, userId, plan, tier, amount, status, confirmedAt, expiresAt) VALUES (${orderNo}, ${input.userId}, ${input.months >= 12 ? 'yearly' : 'monthly'}, ${input.tier}, 0, 'active', NOW(), ${expiresAt})`);
    return { ok: true, orderNo, expiresAt: expiresAt.toISOString() };
  }),
  adminDisableUser: adminProcedure.input(z.object({ userId: z.number() })).mutation(async ({ input }) => {
    const db = await getDb(); if (!db) throw new Error("資料庫未連接");
    await ensureTable(db);
    await db.execute(sql`UPDATE market_index_orders SET status='disabled' WHERE userId=${input.userId} AND status='active'`);
    return { ok: true };
  }),
  adminSetFps: adminProcedure.input(z.object({ fpsInfo: z.string().max(500), fpsQrUrl: z.string().max(1000) })).mutation(async ({ input }) => {
    await setSiteSetting("marketIndex.fpsInfo", input.fpsInfo.trim());
    await setSiteSetting("marketIndex.fpsQrUrl", input.fpsQrUrl.trim());
    return { ok: true };
  }),
});
