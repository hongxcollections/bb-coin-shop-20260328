import { z } from "zod";
import { sql } from "drizzle-orm";
import { router, publicProcedure, protectedProcedure, adminProcedure } from "./_core/trpc";
import { getDb, getSiteSetting, setSiteSetting } from "./db";

let ensured = false;
async function ensureTable(db: any) {
  if (ensured) return;
  await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS market_index_orders (
    id int AUTO_INCREMENT PRIMARY KEY,
    orderNo varchar(32) NOT NULL UNIQUE,
    userId int NOT NULL,
    plan varchar(16) NOT NULL,
    amount int NOT NULL,
    status varchar(32) NOT NULL DEFAULT 'pending_payment',
    proofImageUrl text NULL,
    createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmedAt timestamp NULL,
    expiresAt timestamp NULL,
    INDEX idx_mio_user (userId),
    INDEX idx_mio_status (status)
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
  status: publicProcedure.query(async ({ ctx }) => {
    const fpsInfo = (await getSiteSetting("marketIndex.fpsInfo")) || "";
    const fpsQrUrl = (await getSiteSetting("marketIndex.fpsQrUrl")) || "";
    if (!ctx.user) return { loggedIn: false, active: false, expiresAt: null as string | null, order: null as any, fpsInfo, fpsQrUrl };
    const db = await getDb(); if (!db) return { loggedIn: true, active: false, expiresAt: null, order: null, fpsInfo, fpsQrUrl };
    await ensureTable(db);
    const act = await rows(db, sql`SELECT * FROM market_index_orders WHERE userId=${ctx.user.id} AND status='active' AND expiresAt > NOW() ORDER BY expiresAt DESC LIMIT 1`);
    const latest = await rows(db, sql`SELECT * FROM market_index_orders WHERE userId=${ctx.user.id} ORDER BY id DESC LIMIT 1`);
    return { loggedIn: true, active: act.length > 0, expiresAt: act[0] ? fmt(act[0].expiresAt) : null, order: mapOrder(latest[0]), fpsInfo, fpsQrUrl };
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
  adminSetFps: adminProcedure.input(z.object({ fpsInfo: z.string().max(500), fpsQrUrl: z.string().max(1000) })).mutation(async ({ input }) => {
    await setSiteSetting("marketIndex.fpsInfo", input.fpsInfo.trim());
    await setSiteSetting("marketIndex.fpsQrUrl", input.fpsQrUrl.trim());
    return { ok: true };
  }),
});
