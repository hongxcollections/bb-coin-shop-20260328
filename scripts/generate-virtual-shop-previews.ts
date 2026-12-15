#!/usr/bin/env tsx
/**
 * Generate lightweight 600px preview WebP (_preview.webp) for all virtual shop item photos on UAT S3.
 * - Keeps original 1200px .webp for HD / pinch-to-zoom
 * - Uploads _preview.webp with Cache-Control: public, max-age=31536000, immutable
 * - Refuses to run in production
 */
import "dotenv/config";
import sharp from "sharp";
import { getRawPool } from "../server/db";
import { storagePut } from "../server/storage";
import { VIRTUAL_SHOP_CACHE_CONTROL } from "../server/virtualShop";

if (process.env.NODE_ENV === "production") {
  console.error("[ABORT] Refusing to run preview generator in production.");
  process.exit(1);
}

function extractS3Key(url: string): string | null {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ""));
  } catch {
    return null;
  }
}

async function runPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let idx = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (idx < items.length) {
        const cur = items[idx++];
        await fn(cur);
      }
    })
  );
}

async function main() {
  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT DISTINCT photoUrl FROM virtual_shop_item_photos ORDER BY photoUrl ASC`
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  let totalFull = 0;
  let totalPreview = 0;
  let count = 0;

  await runPool(rows, 8, async (row: any) => {
    const url = String(row.photoUrl);
    const key = extractS3Key(url);
    if (!key || !key.endsWith(".webp") || key.endsWith("_preview.webp")) return;
    const previewKey = key.replace(/\.webp$/i, "_preview.webp");

    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed ${url}: HTTP ${res.status}`);
    const fullBuf = Buffer.from(await res.arrayBuffer());
    const previewBuf = await sharp(fullBuf)
      .resize({ width: 600, withoutEnlargement: true })
      .webp({ quality: 72, effort: 4 })
      .toBuffer();

    await storagePut(previewKey, previewBuf, "image/webp", VIRTUAL_SHOP_CACHE_CONTROL);
    totalFull += fullBuf.length;
    totalPreview += previewBuf.length;
    count++;
  });

  console.log(
    `DONE! Generated ${count} preview WebPs | Full 1200px: ${(totalFull / 1024 / 1024).toFixed(2)} MB -> Preview 600px: ${(totalPreview / 1024 / 1024).toFixed(2)} MB (avg ${(totalPreview / Math.max(1, count) / 1024).toFixed(1)} KB/photo, ${Math.round((1 - totalPreview / Math.max(1, totalFull)) * 100)}% smaller)`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Preview generation failed:", err);
  process.exit(1);
});
