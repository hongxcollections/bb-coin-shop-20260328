import { sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  classifyYear3Variety,
  classifyYear8Varieties,  classifyYear9Varieties, classifyYear10Varieties,
  marketIndexScoreQueryPlan,
  marketIndexRecordDedupKey,
  MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN,
} from "../client/src/lib/marketIndexEnhancements";
import dataY3 from "../client/src/data/marketIndexData.json";
import dataY8 from "../client/src/data/marketIndexYear8.json";
import dataY9 from "../client/src/data/marketIndexYear9.json";
import dataY10 from "../client/src/data/marketIndexYear10.json";
import dataVar from "../client/src/data/marketIndexYear3Varieties.json"; import dataSun from "../client/src/data/marketIndexSun.json";
type Rec = Record<string, any>;
type Row = { sub: string; variety: string; score: string; house: string; date: string; hammer: number | null; dedup: string; data: Rec };

function scoreCondition(scores: string[]) {
  const plan = marketIndexScoreQueryPlan(scores);
  if (plan.unrestricted) return sql`1 = 1`;
  const clauses = [];
  if (plan.includeXfOrBelow) {
    clauses.push(sql`score REGEXP ${MARKET_INDEX_XF_OR_BELOW_SCORE_PATTERN}`);
  }
  if (plan.exactScores.length) {
    clauses.push(sql`score IN (${sql.join(plan.exactScores.map((score) => sql`${score}`), sql`, `)})`);
  }
  return clauses.length ? sql`(${sql.join(clauses, sql` OR `)})` : sql`1 = 0`;
}

function seedRows(): Row[] {
  const rows: Row[] = [];
  const push = (sub: string, variety: string, score: string, r: Rec) => rows.push({
    sub,
    variety,
    score,
    house: String(r.house || ""),
    date: String(r.date || ""),
    hammer: typeof r.hammer_hkd === "number" ? r.hammer_hkd : null,
    dedup: sub === "袁大頭八年"
      ? marketIndexRecordDedupKey(sub, score, r)
      : [r.date, r.house, r.lot, r.published_price, r.url].join("|"),
    data: r,
  });
  for (const [score, g] of Object.entries((dataY3 as any).grades)) for (const r of (g as any).records) push("袁大頭三年", /三角[圓圆]/.test((r.variety || "") + "|" + (r.title || "") + "|" + (r.title_zh || "")) ? "三角圓" : "普通版", score, r);
  for (const r of (dataVar as any).records) { const m = String(r.grade || "").match(/MS\d+\+?/); if (m) push("袁大頭三年", classifyYear3Variety(r), m[0], r); }
  for (const [score, g] of Object.entries((dataY8 as any).grades)) {
    for (const r of (g as any).records) {
      for (const variety of classifyYear8Varieties(r)) push("袁大頭八年", variety, score, r);
    }
  }
  for (const [score, g] of Object.entries((dataY9 as any).grades)) for (const r of (g as any).records) for (const variety of classifyYear9Varieties(r)) push("袁大頭九年", variety, score, r);  for (const [score, g] of Object.entries((dataY10 as any).grades)) for (const r of (g as any).records) for (const variety of classifyYear10Varieties(r)) push("袁大頭十年", variety, score, r); const others: [string, any][] = [];
  for (const [sub, d] of others) for (const [score, g] of Object.entries(d.grades)) for (const r of (g as any).records) push(sub, "", score, r);
  for (const [score, g] of Object.entries((dataSun as any).grades)) for (const r of (g as any).records) push("孫小頭", String(r.variety || "普通六角星"), score, r); return rows;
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
  const conds: any[] = [sql`category = ${input.category}`, sql`sub = ${input.sub}`, scoreCondition([input.score])];
  if (input.sub === "袁大頭三年" || input.sub === "袁大頭八年") {
    if (input.varieties.length) conds.push(sql`variety IN (${sql.join(input.varieties.map((v) => sql`${v}`), sql`, `)})`);
    else conds.push(sql`1 = 0`);
  } else if (input.varieties.length) {
    conds.push(sql`variety IN (${sql.join(input.varieties.map((v) => sql`${v}`), sql`, `)})`);
  }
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

export type FavoriteSummaryQuery = {
  id: string;
  filters: {
    categories: string[];
    subVarieties: string[];
    year3Varieties: string[];
    year8Varieties?: string[];
    ratings: string[];
    scores: string[];
  };
};

export async function queryMarketIndexFavoriteSummaries(queries: FavoriteSummaryQuery[]) {
  if (!queries.length) return [];
  const db: any = await getDb();
  if (!db) throw new Error("資料庫未連接");
  await ensureRecordsTable(db);

  const summaries = [];
  for (const query of queries) {
    const { filters } = query;
    const subFilters = filters.subVarieties.map((sub) => {
      if (sub === "袁大頭三年") {
        if (!filters.year3Varieties.length) return sql`1 = 0`;
        return sql`(sub = ${sub} AND variety IN (${sql.join(filters.year3Varieties.map((value) => sql`${value}`), sql`, `)}))`;
      }
      if (sub === "袁大頭八年") {
        const year8Varieties = filters.year8Varieties ?? [];
        if (!year8Varieties.length) return sql`1 = 0`;
        return sql`(sub = ${sub} AND variety IN (${sql.join(year8Varieties.map((value) => sql`${value}`), sql`, `)}))`;
      }
      return sql`(sub = ${sub} AND variety = '')`;
    });
    const categoryFilter = filters.categories.length
      ? sql`category IN (${sql.join(filters.categories.map((value) => sql`${value}`), sql`, `)})`
      : sql`1 = 0`;
    const ratingFilter = filters.ratings.length
      ? sql`rating IN (${sql.join(filters.ratings.map((value) => sql`${value}`), sql`, `)})`
      : sql`1 = 0`;
    const scoreFilter = scoreCondition(filters.scores);
    const subFilter = subFilters.length ? sql`(${sql.join(subFilters, sql` OR `)})` : sql`1 = 0`;
    const [rows]: any = await db.execute(sql`
      SELECT dedup_key, record_date
      FROM market_index_records
      WHERE ${categoryFilter} AND ${ratingFilter} AND ${scoreFilter} AND ${subFilter}
      GROUP BY dedup_key, record_date
    `);
    const uniqueRows = new Map<string, string>();
    for (const row of (rows ?? []) as Array<{ dedup_key: string; record_date: string | null }>) {
      const key = String(row.dedup_key ?? "");
      if (!key || uniqueRows.has(key)) continue;
      uniqueRows.set(key, String(row.record_date ?? ""));
    }
    const validDates = Array.from(uniqueRows.values())
      .filter((date) => date && Number.isFinite(Date.parse(date)))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    summaries.push({
      id: query.id,
      count: uniqueRows.size,
      latestDate: validDates.at(-1) ?? null,
    });
  }
  return summaries;
}
