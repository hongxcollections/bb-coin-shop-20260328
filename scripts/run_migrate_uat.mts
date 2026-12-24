import { drizzle } from 'drizzle-orm/mysql2';
import { createPool } from 'mysql2/promise';
import { migrate } from 'drizzle-orm/mysql2/migrator';

const databaseUrl = process.env.UAT_DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error('Missing required environment variable: UAT_DATABASE_URL');
}

const parsed = new URL(databaseUrl);
if (decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) !== 'bbcoinshop_uat') {
  throw new Error('UAT_DATABASE_URL must target the UAT database');
}

const pool = createPool(databaseUrl);
const db = drizzle(pool);
console.log('開始跑 UAT migrations...');
await migrate(db, { migrationsFolder: './drizzle' });
console.log('✅ Migrations 完成，所有資料表已重建！');
await pool.end();
