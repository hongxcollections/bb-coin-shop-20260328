#!/usr/bin/env tsx
/**
 * One-time UAT Virtual Shop Media Optimizer:
 * - Converts JPEG/PNG wide cabinet images, item photos, and intro poster in UAT S3 to WebP (sharp q=78)
 * - Uploads with Cache-Control: public, max-age=31536000, immutable
 * - Updates URLs in UAT MySQL (virtual_shops, virtual_shop_cases, virtual_shop_item_photos)
 * - Sets Cache-Control: public, max-age=31536000, immutable on intro MP4 video in-place
 * - Refuses to run under NODE_ENV=production
 */
import "dotenv/config";
import sharp from "sharp";
import { getRawPool } from "../server/db";
import { storagePut, storageSetCacheControl } from "../server/storage";
import { VIRTUAL_SHOP_CACHE_CONTROL, invalidateVirtualShopCache } from "../server/virtualShop";

if (process.env.NODE_ENV === "production") {
  console.error("[ABORT] Refusing to run media optimizer in production.");
  process.exit(1);
}

function extractS3Key(url: string): string | null {
  try {
    const u = new URL(url);
    return decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  } catch {
    return null;
  }
}

async function convertUrlToWebp(
  url: string,
  maxWidth: number,
  cache: Map<string, { newUrl: string; before: number; after: number }>
): Promise<{ newUrl: string; before: number; after: number }> {
  if (cache.has(url)) return cache.get(url)!;
  const key = extractS3Key(url);
  if (!key) return { newUrl: url, before: 0, after: 0 };

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  const origBuf = Buffer.from(await res.arrayBuffer());

  if (key.toLowerCase().endsWith(".webp")) {
    await storageSetCacheControl(key, "image/webp", VIRTUAL_SHOP_CACHE_CONTROL);
    const out = { newUrl: url, before: origBuf.length, after: origBuf.length };
    cache.set(url, out);
    return out;
  }

  const webpBuf = await sharp(origBuf)
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true })
    .webp({ quality: 78, effort: 4 })
    .toBuffer();

  const newKey = key.replace(/\.(jpe?g|png)$/i, ".webp");
  const { url: newUrl } = await storagePut(newKey, webpBuf, "image/webp", VIRTUAL_SHOP_CACHE_CONTROL);
  const out = { newUrl, before: origBuf.length, after: webpBuf.length };
  cache.set(url, out);
  return out;
}

async function runPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let idx = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (idx < items.length) {
      const cur = items[idx++];
      await fn(cur);
    }
  });
  await Promise.all(workers);
}

async function main() {
  const pool = await getRawPool();
  const cache = new Map<string, { newUrl: string; before: number; after: number }>();

  let totalBefore = 0;
  let totalAfter = 0;
  let filesConverted = 0;

  // 1. Optimize intro poster + set cache header on intro video
  const [shopsRaw]: any = await pool.execute(
    `SELECT id, introVideoUrl, introPosterUrl FROM virtual_shops`
  );
  const shops = (Array.isArray(shopsRaw[0]) ? shopsRaw[0] : shopsRaw) || [];
  for (const s of shops) {
    if (s.introPosterUrl) {
      const r = await convertUrlToWebp(String(s.introPosterUrl), 1280, cache);
      totalBefore += r.before;
      totalAfter += r.after;
      filesConverted++;
      await pool.execute(`UPDATE virtual_shops SET introPosterUrl = ? WHERE id = ?`, [r.newUrl, s.id]);
      console.log(`Poster: ${(r.before / 1024).toFixed(1)} KB -> ${(r.after / 1024).toFixed(1)} KB`);
    }
    if (s.introVideoUrl) {
      const vKey = extractS3Key(String(s.introVideoUrl));
      if (vKey) {
        await storageSetCacheControl(vKey, "video/mp4", VIRTUAL_SHOP_CACHE_CONTROL);
        console.log(`Video Cache-Control set on ${vKey}`);
      }
    }
  }

  // 2. Optimize 6 cabinet wide photos
  const [casesRaw]: any = await pool.execute(
    `SELECT id, caseCode, wideImageUrl FROM virtual_shop_cases ORDER BY sortOrder ASC`
  );
  const cases = (Array.isArray(casesRaw[0]) ? casesRaw[0] : casesRaw) || [];
  await runPool(cases, 4, async (c: any) => {
    if (!c.wideImageUrl) return;
    const r = await convertUrlToWebp(String(c.wideImageUrl), 1280, cache);
    totalBefore += r.before;
    totalAfter += r.after;
    filesConverted++;
    await pool.execute(`UPDATE virtual_shop_cases SET wideImageUrl = ? WHERE id = ?`, [r.newUrl, c.id]);
    console.log(`Case ${c.caseCode}: ${(r.before / 1024).toFixed(1)} KB -> ${(r.after / 1024).toFixed(1)} KB`);
  });

  // 3. Optimize all item photos (108 rows)
  const [photosRaw]: any = await pool.execute(
    `SELECT id, photoUrl FROM virtual_shop_item_photos ORDER BY id ASC`
  );
  const photos = (Array.isArray(photosRaw[0]) ? photosRaw[0] : photosRaw) || [];
  const countedUrls = new Set<string>();
  await runPool(photos, 8, async (p: any) => {
    const oldUrl = String(p.photoUrl);
    const r = await convertUrlToWebp(oldUrl, 1200, cache);
    if (!countedUrls.has(oldUrl)) {
      countedUrls.add(oldUrl);
      totalBefore += r.before;
      totalAfter += r.after;
      filesConverted++;
    }
    await pool.execute(`UPDATE virtual_shop_item_photos SET photoUrl = ? WHERE id = ?`, [r.newUrl, p.id]);
  });

  invalidateVirtualShopCache();
  console.log(
    `\nDONE! Unique images optimized: ${filesConverted} | Total: ${(totalBefore / 1024 / 1024).toFixed(2)} MB -> ${(totalAfter / 1024 / 1024).toFixed(2)} MB (${Math.round((1 - totalAfter / totalBefore) * 100)}% smaller)`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Optimization failed:", err);
  process.exit(1);
});
