import { sql } from "drizzle-orm";
import { getDb } from "./db";
import dataY3 from "../client/src/data/marketIndexData.json";
import dataY8 from "../client/src/data/marketIndexYear8.json";
import dataY9 from "../client/src/data/marketIndexYear9.json";
import dataY10 from "../client/src/data/marketIndexYear10.json";
import dataVar from "../client/src/data/marketIndexYear3Varieties.json";
type Rec = Record<string, any>;
type Row = { sub: string; variety: string; score: string; house: string; date: string; hammer: number | null; dedup: string; data: Rec };
function seedRows(): Row[] {
  const rows: Row[] = [];
  const push = (sub: string, variety: string, score: string, r: Rec) => rows.push({ sub, variety, score, house: String(r.house || ""), date: String(r.date || ""), hammer: typeof r.hammer_hkd === "number" ? r.hammer_hkd : null, dedup: [r.date, r.house, r.lot, r.published_price, r.url].join("|"), data: r });
  for (const [score, g] of Object.entries((dataY3 as any).grades)) for (const r of (g as any).records) push("袁大頭三年", /三角[圓圆]/.test((r.variety || "") + "|" + (r.title || "") + "|" + (r.title_zh || "")) ? "三角圓" : "普通版", score, r);
  for (const r of (dataVar as any).records) { const m = String(r.grade || "").match(/MS\d+\+?/); if (m) push("袁大頭三年", String(r.variety || ""), m[0], r); }
  const others: [string, any][] = [["袁大頭八年", dataY8], ["袁大頭九年", dataY9], ["袁大頭十年", dataY10]];
  for (const [sub, d] of others) for (const [score, g] of Object.entries(d.grades)) for (const r of (g as any).records) push(sub, "", score, r);
  return rows;
}
let ensured = false; let ensuring: Promise<void> | null = null;
async function ensureRecordsTable(db: any) {
  if (ensured) return;
  if (ensuring) return ensuring;
  ensuring = (async () => {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS market_index_records (id INT AUTO_INCREMENT PRIMARY KEY, category VARCHAR(32) NOT NULL, sub VARCHAR(64) NOT NULL, variety VARCHAR(64) NOT NULL DEFAULT '', score VARCHAR(16) NOT NULL, rating VARCHAR(16) NOT NULL DEFAULT 'PCGS', house VARCHAR(128) NOT NULL, record_date VARCHAR(16) NOT NULL, hammer_hkd INT NULL, dedup_key VARCHAR(512) NOT NULL, data JSON NOT NULL, UNIQUE KEY uq_mir_seed (sub, variety, score, dedup_key), KEY idx_mir_query (category, sub, score, rating))`);
  const rows = seedRows();
  const values = rows.map((r) => sql`(${"機制幣"}, ${r.sub}, ${r.variety}, ${r.score}, ${"PCGS"}, ${r.house}, ${r.date}, ${r.hammer}, ${r.dedup}, ${JSON.stringify(r.data)})`);
  await db.execute(sql`INSERT INTO market_index_records (category, sub, variety, score, rating, house, record_date, hammer_hkd, dedup_key, data) VALUES ${sql.join(values, sql`, `)} ON DUPLICATE KEY UPDATE house = VALUES(house), record_date = VALUES(record_date), hammer_hkd = VALUES(hammer_hkd), data = VALUES(data)`);
  const keys = rows.map((r) => sql`(${r.sub}, ${r.variety}, ${r.score}, ${r.dedup})`);
  await db.execute(sql`DELETE FROM market_index_records WHERE (sub, variety, score, dedup_key) NOT IN (${sql.join(keys, sql`, `)})`);
  })();
  try { await ensuring; ensured = true; } finally { ensuring = null; }
}
export async function queryMarketIndexRecords(input: { category: string; sub: string; varieties: string[]; score: string; ratings: string[]; houses: string[] }) {
  const db: any = await getDb(); if (!db) throw new Error("資料庫未連接");
  await ensureRecordsTable(db);
  const conds: any[] = [sql`category = ${input.category}`, sql`sub = ${input.sub}`, sql`score = ${input.score}`];
  if (input.varieties.length) conds.push(sql`variety IN (${sql.join(input.varieties.map((v) => sql`${v}`), sql`, `)})`);
  if (input.ratings.length) conds.push(sql`rating IN (${sql.join(input.ratings.map((v) => sql`${v}`), sql`, `)})`); else conds.push(sql`1 = 0`);
  const houses = input.houses.filter((h) => h !== "全部");
  if (houses.length) conds.push(sql`(${sql.join(houses.map((h) => sql`house LIKE ${"%" + h + "%"}`), sql` OR `)})`);
  const where = sql.join(conds, sql` AND `);
  const [rows]: any = await db.execute(sql`SELECT data FROM market_index_records WHERE id IN (SELECT MIN(id) FROM market_index_records WHERE ${where} GROUP BY dedup_key) ORDER BY record_date DESC, id ASC`);
  const [cnt]: any = await db.execute(sql`SELECT COUNT(*) AS c FROM market_index_records`);
  const baseConds = conds.slice(0, input.varieties.length ? 4 : 3).concat(input.ratings.length ? [sql`rating IN (${sql.join(input.ratings.map((v) => sql`${v}`), sql`, `)})`] : [sql`1 = 0`]);
  const [allRows]: any = await db.execute(sql`SELECT data FROM market_index_records WHERE id IN (SELECT MIN(id) FROM market_index_records WHERE ${sql.join(baseConds, sql` AND `)} GROUP BY dedup_key)`);
  const byYear: Record<string, number[]> = {};
  for (const r of allRows as any[]) { const d = typeof r.data === "string" ? JSON.parse(r.data) : r.data; const y = String(d.date || "").slice(0, 4); if (y && typeof d.hammer_hkd === "number") (byYear[y] ||= []).push(d.hammer_hkd); }
  const years = Object.keys(byYear).sort(); const baseAvg = years.length ? byYear[years[0]].reduce((a, b) => a + b, 0) / byYear[years[0]].length : 0;
  const yearly: Record<string, any> = {}; for (const y of years) { const avg = Math.round(byYear[y].reduce((a, b) => a + b, 0) / byYear[y].length); yearly[y] = { avg_hkd: avg, index: baseAvg ? Math.round(avg / baseAvg * 100) : 100, count: byYear[y].length }; }
  return { records: (rows as any[]).map((r) => (typeof r.data === "string" ? JSON.parse(r.data) : r.data)), tableTotal: Number(cnt[0]?.c ?? 0), yearly };
}
