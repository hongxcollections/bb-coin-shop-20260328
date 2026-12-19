import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getRawPool } from "./db";
import { normalizeVirtualShopCaseLayout, projectVirtualShopCasesForViewer, type VirtualShopCaseLayout } from "./virtualShopCaseVisibility";
import { storagePut, storageDelete, extractS3KeyFromUrl } from "./storage";
import { ENV } from "./_core/env";
import sharp from "sharp";

export const VIRTUAL_SHOP_CATEGORIES = [
  "現代幣",
  "機制幣",
  "中港澳紙幣",
  "外國硬幣紙幣",
  "龍珠卡牌",
  "Pokemon卡牌",
  "其他類別卡牌",
  "中港澳紀念鈔",
] as const;

export type VirtualShopCategory = (typeof VIRTUAL_SHOP_CATEGORIES)[number];
export type VirtualShopAccessMode = "all_members" | "whitelist" | "min_level";
export type VirtualShopPriceType = "fixed" | "sale" | "inquire" | "dual";
export type VirtualShopItemStatus = "available" | "reserved" | "sold";
export type VirtualShopPhotoType = "merged" | "closeup";

export const DEFAULT_STOCK_NOTICE =
  "所有貨品以店內存貨為準，來店前請先網上查詢確認。";

const MEMBER_LEVEL_RANK: Record<string, number> = {
  bronze: 1,
  silver: 2,
  gold: 3,
  vip: 4,
};

export interface VirtualShopRecord {
  id: number;
  merchantUserId: number;
  shopName: string;
  enabled: boolean;
  accessMode: VirtualShopAccessMode;
  minMemberLevel: string | null;
  allowedUserIds: number[];
  introVideoUrl: string | null;
  introPosterUrl: string | null;
  whatsapp: string | null;
  messengerUrl: string | null;
  stockNotice: string;
}

export interface VirtualShopPhotoRecord {
  id: number;
  itemId: number;
  photoUrl: string;
  photoType: VirtualShopPhotoType;
  caption: string | null;
  sortOrder: number;
}

export interface VirtualShopItemRecord {
  id: number;
  shopId: number;
  caseId: number | null;
  itemCode: string;
  itemNumber: number;
  name: string;
  tagLabel: string | null;
  category: string;
  priceType: VirtualShopPriceType;
  price: number | null;
  salePrice: number | null;
  priceDisplay: string | null;
  isMerged: boolean;
  isDualPrice: boolean;
  status: VirtualShopItemStatus;
  dotX: number;
  dotY: number;
  boxX: number | null;
  boxY: number | null;
  boxW: number | null;
  boxH: number | null;
  infoText: string | null;
  editVersion: number;
  sortOrder: number;
  viewCount: number;
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSec: number | null;
  videoSizeBytes: number | null;
  createdAt: string | null;
  thumbnailUrl: string | null;
  photos: VirtualShopPhotoRecord[];
}

export interface VirtualShopCoverRecord {
  id: number;
  shopId: number;
  imageUrl: string;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string | null;
}

export interface VirtualShopCaseRecord {
  id: number;
  shopId: number;
  caseCode: string;
  title: string;
  sortOrder: number;
  manualSortLocked: boolean;
  isOpen: boolean;
  displayLayout: VirtualShopCaseLayout;
  wideImageUrl: string;
  wideImageWidth: number | null;
  wideImageHeight: number | null;
  createdAt: string | null;
  items: VirtualShopItemRecord[];
}

const NEW_CASE_AUTO_FRONT_MS = 7 * 24 * 60 * 60 * 1000;

export function isVirtualShopCaseAutoFronted(
  c: { createdAt?: string | Date | null; manualSortLocked?: boolean | number | null },
  nowMs = Date.now()
): boolean {
  if (Boolean(c.manualSortLocked)) return false;
  if (!c.createdAt) return false;
  const ts = typeof c.createdAt === "string" ? Date.parse(c.createdAt) : c.createdAt.getTime();
  if (!Number.isFinite(ts)) return false;
  const ageMs = nowMs - ts;
  return ageMs >= 0 && ageMs < NEW_CASE_AUTO_FRONT_MS;
}

export function sortVirtualShopCasesForDisplay<
  T extends { id: number; sortOrder: number; createdAt?: string | Date | null; manualSortLocked?: boolean | number | null }
>(cases: T[], nowMs = Date.now()): T[] {
  const autoFronted: T[] = [];
  const normal: T[] = [];
  for (const c of cases) {
    if (isVirtualShopCaseAutoFronted(c, nowMs)) {
      autoFronted.push(c);
    } else {
      normal.push(c);
    }
  }
  autoFronted.sort((a, b) => {
    const ta = a.createdAt ? (typeof a.createdAt === "string" ? Date.parse(a.createdAt) : a.createdAt.getTime()) : 0;
    const tb = b.createdAt ? (typeof b.createdAt === "string" ? Date.parse(b.createdAt) : b.createdAt.getTime()) : 0;
    return tb - ta || b.id - a.id;
  });
  normal.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  return [...autoFronted, ...normal];
}

let _tablesEnsured = false;

export async function ensureVirtualShopTables(): Promise<void> {
  if (_tablesEnsured) return;
  const pool = await getRawPool();

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shops (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      merchantUserId INT NOT NULL,
      shopName VARCHAR(120) NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      accessMode ENUM('all_members','whitelist','min_level') NOT NULL DEFAULT 'all_members',
      minMemberLevel VARCHAR(20) NULL,
      allowedUserIdsJson TEXT NULL,
      introVideoUrl VARCHAR(500) NULL,
      introPosterUrl VARCHAR(500) NULL,
      whatsapp VARCHAR(40) NULL,
      messengerUrl VARCHAR(500) NULL,
      stockNotice VARCHAR(300) NOT NULL DEFAULT '所有貨品以店內存貨為準，來店前請先網上查詢確認。',
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_virtual_shops_merchant (merchantUserId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_cases (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      caseCode VARCHAR(64) NOT NULL,
      title VARCHAR(160) NOT NULL,
      sortOrder INT NOT NULL DEFAULT 0,
      wideImageUrl VARCHAR(500) NOT NULL,
      wideImageWidth INT NULL,
      wideImageHeight INT NULL,
      isOpen TINYINT(1) NOT NULL DEFAULT 1,
      displayLayout VARCHAR(20) NOT NULL DEFAULT 'wide',
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_vsc_shop_code (shopId, caseCode),
      KEY idx_vsc_shop_sort (shopId, sortOrder)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_items (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      caseId INT NULL,
      itemCode VARCHAR(64) NOT NULL,
      itemNumber INT NOT NULL DEFAULT 1,
      name VARCHAR(255) NOT NULL,
      category VARCHAR(64) NOT NULL DEFAULT '現代幣',
      priceType ENUM('fixed','sale','inquire','dual') NOT NULL DEFAULT 'inquire',
      price DECIMAL(12,2) NULL,
      salePrice DECIMAL(12,2) NULL,
      priceDisplay VARCHAR(120) NULL,
      isMerged TINYINT(1) NOT NULL DEFAULT 0,
      isDualPrice TINYINT(1) NOT NULL DEFAULT 0,
      status ENUM('available','reserved','sold') NOT NULL DEFAULT 'available',
      dotX DECIMAL(6,3) NOT NULL DEFAULT 50.000,
      dotY DECIMAL(6,3) NOT NULL DEFAULT 50.000,
      boxX DECIMAL(6,3) NULL,
      boxY DECIMAL(6,3) NULL,
      boxW DECIMAL(6,3) NULL,
      boxH DECIMAL(6,3) NULL,
      infoText TEXT NULL,
      privateNote TEXT NULL,
      editVersion BIGINT NOT NULL DEFAULT 0,
      sortOrder INT NOT NULL DEFAULT 0,
      viewCount INT NOT NULL DEFAULT 0,
      videoUrl VARCHAR(500) NULL,
      videoPosterUrl VARCHAR(500) NULL,
      videoDurationSec INT NULL,
      videoSizeBytes INT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_vsi_shop_code (shopId, itemCode),
      KEY idx_vsi_shop_case (shopId, caseId, sortOrder),
      KEY idx_vsi_category (shopId, category)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Ensure caseId is nullable & unique key on (shopId, itemCode) exists on pre-existing UAT tables
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items MODIFY COLUMN caseId INT NULL`);
  } catch { /* ignore if already nullable */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD UNIQUE KEY uq_vsi_shop_code (shopId, itemCode)`);
  } catch { /* ignore if index already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN tagLabel VARCHAR(120) NULL AFTER name`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN privateNote TEXT NULL AFTER infoText`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN editVersion BIGINT NOT NULL DEFAULT 0 AFTER privateNote`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN viewCount INT NOT NULL DEFAULT 0 AFTER sortOrder`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoUrl VARCHAR(500) NULL AFTER viewCount`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoPosterUrl VARCHAR(500) NULL AFTER videoUrl`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoDurationSec INT NULL AFTER videoPosterUrl`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_items ADD COLUMN videoSizeBytes INT NULL AFTER videoDurationSec`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shops ADD COLUMN newBadgeBackfilled TINYINT(1) NOT NULL DEFAULT 0`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_cases ADD COLUMN manualSortLocked TINYINT(1) NOT NULL DEFAULT 0 AFTER sortOrder`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_cases ADD COLUMN isOpen TINYINT(1) NOT NULL DEFAULT 1 AFTER wideImageHeight`);
  } catch { /* ignore if column already exists */ }
  try {
    await pool.execute(`ALTER TABLE virtual_shop_cases ADD COLUMN displayLayout VARCHAR(20) NOT NULL DEFAULT 'wide' AFTER isOpen`);
  } catch { /* ignore if column already exists */ }

  // 一次性回填既有舊展櫃與舊貨品 createdAt 為 30 日前，避免首次上線 NEW 徽章時全部舊資料誤顯 NEW；
  // 完成回填後標記 newBadgeBackfilled = 1，此後新建的展櫃與貨品自動記錄實際建立時間。
  try {
    const [pendingShopsRaw]: any = await pool.execute(
      `SELECT id FROM virtual_shops WHERE COALESCE(newBadgeBackfilled, 0) = 0`
    );
    const pendingShops = (Array.isArray(pendingShopsRaw[0]) ? pendingShopsRaw[0] : pendingShopsRaw) || [];
    for (const s of pendingShops) {
      const sid = Number(s.id);
      await pool.execute(
        `UPDATE virtual_shop_items SET createdAt = DATE_SUB(NOW(), INTERVAL 30 DAY) WHERE shopId = ?`,
        [sid]
      );
      await pool.execute(
        `UPDATE virtual_shop_cases SET createdAt = DATE_SUB(NOW(), INTERVAL 30 DAY) WHERE shopId = ?`,
        [sid]
      );
      await pool.execute(
        `UPDATE virtual_shops SET newBadgeBackfilled = 1 WHERE id = ?`,
        [sid]
      );
    }
  } catch { /* ignore */ }

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_item_photos (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      itemId INT NOT NULL,
      photoUrl VARCHAR(500) NOT NULL,
      photoType ENUM('merged','closeup') NOT NULL DEFAULT 'closeup',
      caption VARCHAR(200) NULL,
      sortOrder INT NOT NULL DEFAULT 0,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_vsip_item_sort (itemId, photoType, sortOrder)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_covers (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      imageUrl VARCHAR(500) NOT NULL,
      isDefault TINYINT(1) NOT NULL DEFAULT 0,
      sortOrder INT NOT NULL DEFAULT 0,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_vscover_shop (shopId, isDefault, sortOrder)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // 將既有商戶的 introPosterUrl 自動轉為第一張預設封面（若尚無封面記錄），確保既有封面不遺失
  try {
    const [shopsWithPosterRaw]: any = await pool.execute(
      `SELECT id, introPosterUrl FROM virtual_shops WHERE introPosterUrl IS NOT NULL AND introPosterUrl <> ''`
    );
    const shopsWithPoster = (Array.isArray(shopsWithPosterRaw[0]) ? shopsWithPosterRaw[0] : shopsWithPosterRaw) || [];
    for (const s of shopsWithPoster) {
      const sid = Number(s.id);
      const [cntRaw]: any = await pool.execute(
        `SELECT COUNT(*) AS cnt FROM virtual_shop_covers WHERE shopId = ?`,
        [sid]
      );
      const cntRows = Array.isArray(cntRaw[0]) ? cntRaw[0] : cntRaw;
      if (Number(cntRows?.[0]?.cnt ?? 0) === 0) {
        await pool.execute(
          `INSERT INTO virtual_shop_covers (shopId, imageUrl, isDefault, sortOrder) VALUES (?, ?, 1, 1)`,
          [sid, String(s.introPosterUrl)]
        );
      }
    }
  } catch { /* ignore */ }

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_guest_links (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      token VARCHAR(64) NOT NULL,
      durationHours DECIMAL(8,2) NOT NULL DEFAULT 24.00,
      label VARCHAR(120) NULL,
      createdByUserId INT NOT NULL,
      activatedAt TIMESTAMP NULL DEFAULT NULL,
      expiresAt TIMESTAMP NULL DEFAULT NULL,
      boundDeviceHash VARCHAR(128) NULL DEFAULT NULL,
      boundUserAgent VARCHAR(255) NULL DEFAULT NULL,
      revokedAt TIMESTAMP NULL DEFAULT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_vsgl_token (token),
      KEY idx_vsgl_shop_created (shopId, createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  try {
    await pool.execute(`ALTER TABLE virtual_shop_guest_links ADD COLUMN useCount INT NOT NULL DEFAULT 0`);
  } catch { /* ignore if column exists */ }

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_events (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      eventType ENUM('shop_view','case_view','item_view','guest_link_use','inquiry_add') NOT NULL,
      visitorType ENUM('member','guest') NOT NULL,
      visitorKey VARCHAR(64) NOT NULL,
      caseId INT NULL,
      itemId INT NULL,
      guestLinkId INT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_vse_shop_type_time (shopId, eventType, createdAt),
      KEY idx_vse_shop_case (shopId, caseId),
      KEY idx_vse_shop_item (shopId, itemId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_favorites (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      userId INT NOT NULL,
      shopId INT NOT NULL,
      itemId INT NOT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_vsfav_user_item (userId, itemId),
      KEY idx_vsfav_user_shop (userId, shopId, createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_item_links (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      merchantUserId INT NOT NULL,
      itemId INT NOT NULL,
      tokenHash CHAR(64) NOT NULL,
      tokenPrefix VARCHAR(12) NOT NULL,
      durationHours INT NOT NULL,
      expiresAt TIMESTAMP NOT NULL,
      revokedAt TIMESTAMP NULL,
      viewCount INT NOT NULL DEFAULT 0,
      lastViewedAt TIMESTAMP NULL,
      createdByUserId INT NOT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_vsil_token_hash (tokenHash),
      KEY idx_vsil_item (itemId, createdAt),
      KEY idx_vsil_shop (shopId, itemId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS virtual_shop_promo_queue (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      shopId INT NOT NULL,
      merchantUserId INT NOT NULL,
      itemId INT NOT NULL,
      itemName VARCHAR(255) NOT NULL,
      firstPhotoUrl VARCHAR(500) NULL,
      originalPrice DECIMAL(12,2) NULL,
      originalPriceDisplay VARCHAR(255) NULL,
      promoPrice DECIMAL(12,2) NOT NULL,
      expiresAt TIMESTAMP NOT NULL,
      publicLinkId INT NOT NULL,
      publicToken VARCHAR(96) NOT NULL,
      status ENUM('pending','posted','closed') NOT NULL DEFAULT 'pending',
      facebookPostUrl VARCHAR(500) NULL,
      postedAt TIMESTAMP NULL,
      closedAt TIMESTAMP NULL,
      createdByUserId INT NOT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_vspq_status_expires (status, expiresAt),
      KEY idx_vspq_shop_created (shopId, createdAt),
      KEY idx_vspq_link (publicLinkId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  _tablesEnsured = true;

  // Ensure the flagship merchant ("大BB錢幣店") has an enabled virtual_shops row by default (no fake items)
  try {
    const [mRows]: any = await pool.execute(
      `SELECT userId, merchantName, whatsapp, facebook
       FROM merchantApplications
       WHERE status = 'approved' AND (merchantName LIKE '%大BB%' OR merchantName LIKE '%BB%')
       ORDER BY id ASC
       LIMIT 1`
    );
    const list = Array.isArray(mRows[0]) ? mRows[0] : mRows;
    const flagship = list?.[0];
    if (flagship?.userId) {
      await pool.execute(
        `INSERT IGNORE INTO virtual_shops
           (merchantUserId, shopName, enabled, accessMode, whatsapp, messengerUrl, stockNotice)
         VALUES (?, ?, 1, 'all_members', ?, ?, ?)`,
        [
          Number(flagship.userId),
          String(flagship.merchantName || "大BB錢幣店"),
          flagship.whatsapp ? String(flagship.whatsapp) : null,
          flagship.facebook ? String(flagship.facebook) : null,
          DEFAULT_STOCK_NOTICE,
        ]
      );
      // Idempotent initial snapshot seed (only runs when flagship shop has 0 cases yet; never overwrites existing data)
      const [shopRows]: any = await pool.execute(
        `SELECT id FROM virtual_shops WHERE merchantUserId = ? LIMIT 1`,
        [Number(flagship.userId)]
      );
      const shopList = Array.isArray(shopRows[0]) ? shopRows[0] : shopRows;
      const flagshipShopId = Number(shopList?.[0]?.id || 0);
      if (flagshipShopId > 0) {
        await seedVirtualShopSnapshotIfEmpty(pool, flagshipShopId);
      }
    }
  } catch (err) {
    console.warn("[VirtualShop] Default flagship shop seed skipped:", (err as Error)?.message);
  }
}

async function seedVirtualShopSnapshotIfEmpty(pool: any, shopId: number): Promise<void> {
  const [cntRows]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt FROM virtual_shop_cases WHERE shopId = ?`,
    [shopId]
  );
  const cntList = Array.isArray(cntRows[0]) ? cntRows[0] : cntRows;
  if (Number(cntList?.[0]?.cnt || 0) > 0) {
    return; // Already seeded — 100% idempotent no-op
  }

  const candidatePaths = [
    path.resolve(process.cwd(), "dist/virtual-shop-seed-snapshot.json"),
    path.resolve(process.cwd(), "server/virtual-shop-seed-snapshot.json"),
  ];
  const snapshotPath = candidatePaths.find((p) => fs.existsSync(p));
  if (!snapshotPath) {
    console.warn("[VirtualShop] Seed snapshot JSON not found, skipping auto-seed.");
    return;
  }

  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  if (!snapshot || !Array.isArray(snapshot.cases) || !Array.isArray(snapshot.items)) {
    return;
  }

  // Update shop metadata (intro video/poster, contact, notice) without touching merchantUserId
  if (snapshot.shop) {
    await pool.execute(
      `UPDATE virtual_shops
         SET shopName = COALESCE(?, shopName),
             enabled = 1,
             accessMode = COALESCE(?, 'all_members'),
             introVideoUrl = COALESCE(introVideoUrl, ?),
             introPosterUrl = COALESCE(introPosterUrl, ?),
             whatsapp = COALESCE(whatsapp, ?),
             messengerUrl = COALESCE(messengerUrl, ?),
             stockNotice = COALESCE(stockNotice, ?)
       WHERE id = ?`,
      [
        snapshot.shop.shopName || null,
        snapshot.shop.accessMode || "all_members",
        snapshot.shop.introVideoUrl || null,
        snapshot.shop.introPosterUrl || null,
        snapshot.shop.whatsapp || null,
        snapshot.shop.messengerUrl || null,
        snapshot.shop.stockNotice || DEFAULT_STOCK_NOTICE,
        shopId,
      ]
    );
  }

  // Insert cases idempotently and resolve caseCode -> caseId
  const caseIdByCode = new Map<string, number>();
  for (const c of snapshot.cases) {
    await pool.execute(
      `INSERT IGNORE INTO virtual_shop_cases
         (shopId, caseCode, title, sortOrder, wideImageUrl, wideImageWidth, wideImageHeight)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        shopId,
        c.caseCode,
        c.title,
        Number(c.sortOrder || 0),
        c.wideImageUrl,
        c.wideImageWidth ?? null,
        c.wideImageHeight ?? null,
      ]
    );
    const [cRows]: any = await pool.execute(
      `SELECT id FROM virtual_shop_cases WHERE shopId = ? AND caseCode = ? LIMIT 1`,
      [shopId, c.caseCode]
    );
    const cList = Array.isArray(cRows[0]) ? cRows[0] : cRows;
    if (cList?.[0]?.id) {
      caseIdByCode.set(c.caseCode, Number(cList[0].id));
    }
  }

  // Insert items & photos idempotently
  let seededItems = 0;
  let seededPhotos = 0;
  for (const it of snapshot.items) {
    const resolvedCaseId = it.caseCode ? (caseIdByCode.get(it.caseCode) ?? null) : null;
    await pool.execute(
      `INSERT IGNORE INTO virtual_shop_items
         (shopId, caseId, itemCode, itemNumber, name, tagLabel, category, priceType, price, salePrice, priceDisplay, isMerged, isDualPrice, status, dotX, dotY, boxX, boxY, boxW, boxH, infoText, sortOrder)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shopId,
        resolvedCaseId,
        it.itemCode,
        Number(it.itemNumber || 0),
        it.name,
        it.tagLabel ?? null,
        it.category || "中港澳紙幣",
        it.priceType || "fixed",
        it.price != null ? Number(it.price) : null,
        it.salePrice != null ? Number(it.salePrice) : null,
        it.priceDisplay ?? null,
        it.isMerged ? 1 : 0,
        it.isDualPrice ? 1 : 0,
        it.status || "available",
        Number(it.dotX ?? 50),
        Number(it.dotY ?? 50),
        it.boxX != null ? Number(it.boxX) : null,
        it.boxY != null ? Number(it.boxY) : null,
        it.boxW != null ? Number(it.boxW) : null,
        it.boxH != null ? Number(it.boxH) : null,
        it.infoText ?? null,
        Number(it.sortOrder ?? it.itemNumber ?? 0),
      ]
    );
    const [iRows]: any = await pool.execute(
      `SELECT id FROM virtual_shop_items WHERE shopId = ? AND itemCode = ? LIMIT 1`,
      [shopId, it.itemCode]
    );
    const iList = Array.isArray(iRows[0]) ? iRows[0] : iRows;
    const itemId = Number(iList?.[0]?.id || 0);
    if (!itemId) continue;
    seededItems++;

    if (Array.isArray(it.photos) && it.photos.length > 0) {
      const [pCntRows]: any = await pool.execute(
        `SELECT COUNT(*) AS cnt FROM virtual_shop_item_photos WHERE itemId = ?`,
        [itemId]
      );
      const pCntList = Array.isArray(pCntRows[0]) ? pCntRows[0] : pCntRows;
      if (Number(pCntList?.[0]?.cnt || 0) === 0) {
        for (const p of it.photos) {
          await pool.execute(
            `INSERT INTO virtual_shop_item_photos (itemId, photoUrl, photoType, caption, sortOrder)
             VALUES (?, ?, ?, ?, ?)`,
            [
              itemId,
              p.photoUrl,
              p.photoType === "merged" ? "merged" : "closeup",
              p.caption ?? null,
              Number(p.sortOrder || 0),
            ]
          );
          seededPhotos++;
        }
      }
    }
  }
  console.log(`[VirtualShop] Seeded initial snapshot for shopId=${shopId}: ${caseIdByCode.size} cases, ${seededItems} items, ${seededPhotos} photos.`);
}

function parseNumberList(raw: unknown): number[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

/**
 * 將虛擬商店 S3 圖片網址轉為同源 Cloudflare Edge 快取路徑（/vs-media/...）
 * - 零額外 DNS / TLS 握手、經 Cloudflare HKG 邊緣節點快取 1 年
 * - 原圖位元組無損直出（不降解像度、不再壓縮）
 * - MP4 影片與外部連結維持原樣
 */
export function toVirtualShopCdnUrl(rawUrl: string): string {
  const s = (rawUrl || "").trim();
  if (!s) return s;
  if (s.startsWith("/vs-media/")) return s;
  const match = s.match(/^https?:\/\/[^/]+\/(?:[^/]+\/)?(virtual-shop\/.+\.(?:webp|jpg|jpeg|png))(?:\?.*)?$/i);
  if (match?.[1]) {
    return `/vs-media/${match[1]}`;
  }
  return s;
}

function mapShopRow(r: any): VirtualShopRecord {
  return {
    id: Number(r.id),
    merchantUserId: Number(r.merchantUserId),
    shopName: String(r.shopName || r.merchantName || "虛擬商店"),
    enabled: Number(r.enabled ?? 0) === 1,
    accessMode:
      r.accessMode === "whitelist" || r.accessMode === "min_level"
        ? r.accessMode
        : "all_members",
    minMemberLevel: r.minMemberLevel ? String(r.minMemberLevel) : null,
    allowedUserIds: parseNumberList(r.allowedUserIdsJson),
    introVideoUrl: r.introVideoUrl ? String(r.introVideoUrl) : null,
    introPosterUrl: r.introPosterUrl ? toVirtualShopCdnUrl(String(r.introPosterUrl)) : null,
    whatsapp: r.whatsapp ? String(r.whatsapp) : r.merchantWhatsapp ? String(r.merchantWhatsapp) : null,
    messengerUrl: r.messengerUrl
      ? String(r.messengerUrl)
      : r.merchantFacebook
        ? String(r.merchantFacebook)
        : null,
    stockNotice: r.stockNotice ? String(r.stockNotice) : DEFAULT_STOCK_NOTICE,
  };
}

export function canMemberAccessShop(
  shop: VirtualShopRecord,
  user: { id: number; role?: string | null; memberLevel?: string | null }
): boolean {
  if (user.role === "admin") return true;
  if (user.role === "guest" && shop.enabled) return true;
  if (user.id === shop.merchantUserId && shop.enabled) return true;
  if (!shop.enabled) return false;

  if (shop.accessMode === "all_members") return true;
  if (shop.accessMode === "whitelist") {
    return shop.allowedUserIds.includes(user.id);
  }
  if (shop.accessMode === "min_level") {
    const reqRank = MEMBER_LEVEL_RANK[shop.minMemberLevel || "bronze"] ?? 1;
    const userRank = MEMBER_LEVEL_RANK[user.memberLevel || "bronze"] ?? 1;
    return userRank >= reqRank;
  }
  return true;
}

export async function getVirtualShopStatusForMerchant(
  merchantUserId: number
): Promise<{ enabled: boolean; shopName: string | null }> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT enabled, shopName FROM virtual_shops WHERE merchantUserId = ? LIMIT 1`,
    [merchantUserId]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)?.[0];
  if (!r) return { enabled: false, shopName: null };
  return {
    enabled: Number(r.enabled ?? 0) === 1,
    shopName: r.shopName ? String(r.shopName) : null,
  };
}

export async function listAllVirtualShops(): Promise<
  Array<VirtualShopRecord & { merchantIcon: string | null; caseCount: number; itemCount: number }>
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(`
    SELECT vs.*,
           ma.merchantName,
           ma.merchantIcon,
           ma.whatsapp AS merchantWhatsapp,
           ma.facebook AS merchantFacebook,
           (SELECT COUNT(*) FROM virtual_shop_cases c WHERE c.shopId = vs.id) AS caseCount,
           (SELECT COUNT(*) FROM virtual_shop_items i WHERE i.shopId = vs.id) AS itemCount
    FROM virtual_shops vs
    LEFT JOIN merchantApplications ma
      ON ma.userId = vs.merchantUserId AND ma.status = 'approved'
    ORDER BY vs.id ASC
  `);
  const list = Array.isArray(rows[0]) ? rows[0] : rows;
  return (list || []).map((r: any) => ({
    ...mapShopRow(r),
    merchantIcon: r.merchantIcon ? String(r.merchantIcon) : null,
    caseCount: Number(r.caseCount ?? 0),
    itemCount: Number(r.itemCount ?? 0),
  }));
}

export async function listAccessibleVirtualShops(user: {
  id: number;
  role?: string | null;
  memberLevel?: string | null;
}) {
  const all = await listAllVirtualShops();
  return all.filter((s) => s.enabled && canMemberAccessShop(s, user));
}

export async function getVirtualShopByMerchant(
  merchantUserId: number
): Promise<(VirtualShopRecord & { merchantIcon: string | null }) | null> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT vs.*,
            ma.merchantName,
            ma.merchantIcon,
            ma.whatsapp AS merchantWhatsapp,
            ma.facebook AS merchantFacebook
     FROM virtual_shops vs
     LEFT JOIN merchantApplications ma
       ON ma.userId = vs.merchantUserId AND ma.status = 'approved'
     WHERE vs.merchantUserId = ?
     LIMIT 1`,
    [merchantUserId]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)?.[0];
  if (!r) return null;
  return {
    ...mapShopRow(r),
    merchantIcon: r.merchantIcon ? String(r.merchantIcon) : null,
  };
}

export const VIRTUAL_SHOP_CACHE_CONTROL = "public, max-age=31536000, immutable";

export interface VirtualShopItemDetailPayload {
  itemId: number;
  infoText: string | null;
  viewCount: number;
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSec: number | null;
  videoSizeBytes: number | null;
  photos: VirtualShopPhotoRecord[];
}

// In-memory short-TTL cache for lightweight shop payload (invalidated on admin edits / imports)
const SHOP_CACHE_TTL_MS = 60_000;
const _shopCasesCache = new Map<
  number,
  {
    expiresAt: number;
    covers: VirtualShopCoverRecord[];
    cases: VirtualShopCaseRecord[];
    unassignedItems: VirtualShopItemRecord[];
  }
>();
const _caseDetailsCache = new Map<
  number,
  {
    expiresAt: number;
    shopMerchantUserId: number;
    details: Record<number, VirtualShopItemDetailPayload>;
  }
>();
const _itemDetailCache = new Map<
  number,
  {
    expiresAt: number;
    shopMerchantUserId: number;
    detail: VirtualShopItemDetailPayload;
  }
>();

export function invalidateVirtualShopCache(shopId?: number): void {
  if (shopId != null) _shopCasesCache.delete(shopId);
  else _shopCasesCache.clear();
  _caseDetailsCache.clear();
  _itemDetailCache.clear();
}

export async function getVirtualShopFullData(params: {
  merchantUserId?: number;
  user: { id: number; role?: string | null; memberLevel?: string | null };
  lightweight?: boolean;
}): Promise<
  | {
      ok: true;
      shop: VirtualShopRecord & { merchantIcon: string | null };
      covers: VirtualShopCoverRecord[];
      cases: VirtualShopCaseRecord[];
      unassignedItems: VirtualShopItemRecord[];
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  let shop: (VirtualShopRecord & { merchantIcon: string | null }) | null = null;

  if (params.merchantUserId) {
    shop = await getVirtualShopByMerchant(params.merchantUserId);
    if (!shop) {
      return { ok: false, code: "NOT_FOUND", message: "此商戶尚未開通虛擬商店" };
    }
  } else {
    const accessible = await listAccessibleVirtualShops(params.user);
    if (accessible.length === 0) {
      return { ok: false, code: "NOT_FOUND", message: "目前尚未有已開通的虛擬商店" };
    }
    shop = accessible[0];
  }

  if (!canMemberAccessShop(shop, params.user)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: shop.enabled
        ? "你目前的會員權限暫未能進入此虛擬商店，請聯絡管理員或商戶"
        : "此商戶的虛擬商店目前暫停開放",
    };
  }
  const canManageCases = canManageVirtualShopItemOwner(shop.merchantUserId, params.user);

  const lightweight = Boolean(params.lightweight);
  if (lightweight) {
    const cached = _shopCasesCache.get(shop.id);
    if (cached && cached.expiresAt > Date.now()) {
      // Re-check live case visibility on every cache hit so another server instance
      // cannot keep serving a case that the owner has just closed.
      const pool = await getRawPool();
      const [caseStateRaw]: any = await pool.execute(
        `SELECT id, isOpen, displayLayout FROM virtual_shop_cases WHERE shopId = ?`,
        [shop.id]
      );
      const caseStateRows = (Array.isArray(caseStateRaw[0]) ? caseStateRaw[0] : caseStateRaw) || [];
      const caseStateById = new Map<number, any>(caseStateRows.map((row: any) => [Number(row.id), row]));
      const freshCases = cached.cases
        .filter((cabinet) => caseStateById.has(cabinet.id))
        .map((cabinet) => {
          const current = caseStateById.get(cabinet.id);
          return {
            ...cabinet,
            isOpen: Number(current.isOpen ?? 1) === 1,
            displayLayout: normalizeVirtualShopCaseLayout(current.displayLayout),
          };
        });
      const defCover = cached.covers.find((c) => c.isDefault) ?? cached.covers[0] ?? null;
      const shopWithCover = defCover ? { ...shop, introPosterUrl: defCover.imageUrl } : shop;
      return {
        ok: true,
        shop: shopWithCover,
        covers: cached.covers,
        cases: projectVirtualShopCasesForViewer(freshCases, canManageCases),
        unassignedItems: cached.unassignedItems,
      };
    }
  }

  const pool = await getRawPool();
  const [[caseRowsRaw], [itemRowsRaw], [coverRowsRaw]]: any = await Promise.all([
    pool.execute(
      `SELECT id, shopId, caseCode, title, sortOrder, manualSortLocked, wideImageUrl, wideImageWidth, wideImageHeight, isOpen, displayLayout, createdAt
       FROM virtual_shop_cases
       WHERE shopId = ?
       ORDER BY sortOrder ASC, id ASC`,
      [shop.id]
    ),
    pool.execute(
      `SELECT id, shopId, caseId, itemCode, itemNumber, name, tagLabel, category,
              priceType, price, salePrice, priceDisplay, isMerged, isDualPrice,
              status, dotX, dotY, boxX, boxY, boxW, boxH, infoText, editVersion, sortOrder, viewCount,
              videoUrl, videoPosterUrl, videoDurationSec, videoSizeBytes, createdAt
       FROM virtual_shop_items
       WHERE shopId = ?
       ORDER BY sortOrder ASC, itemNumber ASC, id ASC`,
      [shop.id]
    ),
    pool.execute(
      `SELECT id, shopId, imageUrl, isDefault, sortOrder, createdAt
       FROM virtual_shop_covers
       WHERE shopId = ?
       ORDER BY isDefault DESC, sortOrder ASC, id ASC`,
      [shop.id]
    ),
  ]);
  const caseRows = (Array.isArray(caseRowsRaw[0]) ? caseRowsRaw[0] : caseRowsRaw) || [];
  const itemRows = (Array.isArray(itemRowsRaw[0]) ? itemRowsRaw[0] : itemRowsRaw) || [];
  const coverRows = (Array.isArray(coverRowsRaw[0]) ? coverRowsRaw[0] : coverRowsRaw) || [];
  const covers: VirtualShopCoverRecord[] = coverRows.map((c: any) => ({
    id: Number(c.id),
    shopId: Number(c.shopId),
    imageUrl: toVirtualShopCdnUrl(String(c.imageUrl)),
    isDefault: Boolean(c.isDefault),
    sortOrder: Number(c.sortOrder ?? 0),
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
  }));
  const activeDefCover = covers.find((c) => c.isDefault) ?? covers[0] ?? null;
  if (activeDefCover) {
    shop = { ...shop, introPosterUrl: activeDefCover.imageUrl };
  }

  const itemIds = itemRows.map((it: any) => Number(it.id));
  const photoMap = new Map<number, VirtualShopPhotoRecord[]>();
  const thumbnailMap = new Map<number, string>();

  if (itemIds.length > 0) {
    const placeholders = itemIds.map(() => "?").join(",");
    if (!lightweight) {
      const [photoRowsRaw]: any = await pool.execute(
        `SELECT id, itemId, photoUrl, photoType, caption, sortOrder
         FROM virtual_shop_item_photos
         WHERE itemId IN (${placeholders})
         ORDER BY sortOrder ASC, FIELD(photoType, 'merged', 'closeup') ASC, id ASC`,
        itemIds
      );
      const photoRows = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw) || [];
      for (const p of photoRows) {
        const iid = Number(p.itemId);
        const cdnUrl = toVirtualShopCdnUrl(String(p.photoUrl));
        if (!thumbnailMap.has(iid)) thumbnailMap.set(iid, cdnUrl);
        if (!photoMap.has(iid)) photoMap.set(iid, []);
        photoMap.get(iid)!.push({
          id: Number(p.id),
          itemId: iid,
          photoUrl: cdnUrl,
          photoType: p.photoType === "merged" ? "merged" : "closeup",
          caption: p.caption ? String(p.caption) : null,
          sortOrder: Number(p.sortOrder ?? 0),
        });
      }
    } else {
      // Lightweight mode: only fetch primary thumbnail URL per item (no private fields)
      const [thumbRowsRaw]: any = await pool.execute(
        `SELECT itemId, photoUrl
         FROM virtual_shop_item_photos
         WHERE itemId IN (${placeholders})
         ORDER BY sortOrder ASC, FIELD(photoType, 'merged', 'closeup') ASC, id ASC`,
        itemIds
      );
      const thumbRows = (Array.isArray(thumbRowsRaw[0]) ? thumbRowsRaw[0] : thumbRowsRaw) || [];
      for (const p of thumbRows) {
        const iid = Number(p.itemId);
        if (!thumbnailMap.has(iid) && p.photoUrl) {
          thumbnailMap.set(iid, toVirtualShopCdnUrl(String(p.photoUrl)));
        }
      }
    }
  }

  const itemsByCase = new Map<number, VirtualShopItemRecord[]>();
  const unassignedItems: VirtualShopItemRecord[] = [];
  for (const r of itemRows) {
    const cid = r.caseId != null ? Number(r.caseId) : null;
    const iid = Number(r.id);
    const mapped: VirtualShopItemRecord = {
      id: iid,
      shopId: Number(r.shopId),
      caseId: cid,
      itemCode: String(r.itemCode),
      itemNumber: Number(r.itemNumber ?? 1),
      name: String(r.name),
      tagLabel: r.tagLabel ? String(r.tagLabel) : null,
      category: String(r.category || "現代幣"),
      priceType:
        r.priceType === "fixed" || r.priceType === "sale" || r.priceType === "dual"
          ? r.priceType
          : "inquire",
      price: r.price != null ? Number(r.price) : null,
      salePrice: r.salePrice != null ? Number(r.salePrice) : null,
      priceDisplay: r.priceDisplay ? String(r.priceDisplay) : null,
      isMerged: Number(r.isMerged ?? 0) === 1,
      isDualPrice: Number(r.isDualPrice ?? 0) === 1,
      status:
        r.status === "sold" || r.status === "reserved" ? r.status : "available",
      dotX: Number(r.dotX ?? 50),
      dotY: Number(r.dotY ?? 50),
      boxX: r.boxX != null ? Number(r.boxX) : null,
      boxY: r.boxY != null ? Number(r.boxY) : null,
      boxW: r.boxW != null ? Number(r.boxW) : null,
      boxH: r.boxH != null ? Number(r.boxH) : null,
      infoText: r.infoText ? String(r.infoText) : null,
      editVersion: Number(r.editVersion ?? 0),
      sortOrder: Number(r.sortOrder ?? 0),
      viewCount: Number(r.viewCount ?? 0),
      videoUrl: r.videoUrl ? String(r.videoUrl) : null,
      videoPosterUrl: r.videoPosterUrl ? toVirtualShopCdnUrl(String(r.videoPosterUrl)) : null,
      videoDurationSec: r.videoDurationSec != null ? Number(r.videoDurationSec) : null,
      videoSizeBytes: r.videoSizeBytes != null ? Number(r.videoSizeBytes) : null,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
      thumbnailUrl: thumbnailMap.get(iid) ?? null,
      photos: photoMap.get(iid) ?? [],
    };
    if (cid === null) {
      unassignedItems.push(mapped);
    } else {
      if (!itemsByCase.has(cid)) itemsByCase.set(cid, []);
      itemsByCase.get(cid)!.push(mapped);
    }
  }

  const cases: VirtualShopCaseRecord[] = sortVirtualShopCasesForDisplay(
    caseRows.map((c: any) => ({
      id: Number(c.id),
      shopId: Number(c.shopId),
      caseCode: String(c.caseCode),
      title: String(c.title),
      sortOrder: Number(c.sortOrder ?? 0),
      manualSortLocked: Boolean(c.manualSortLocked),
      isOpen: Number(c.isOpen ?? 1) === 1,
      displayLayout: normalizeVirtualShopCaseLayout(c.displayLayout),
      wideImageUrl: toVirtualShopCdnUrl(String(c.wideImageUrl)),
      wideImageWidth: c.wideImageWidth != null ? Number(c.wideImageWidth) : null,
      wideImageHeight: c.wideImageHeight != null ? Number(c.wideImageHeight) : null,
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
      items: itemsByCase.get(Number(c.id)) ?? [],
    }))
  );

  if (lightweight) {
    _shopCasesCache.set(shop.id, {
      expiresAt: Date.now() + SHOP_CACHE_TTL_MS,
      covers,
      cases,
      unassignedItems,
    });
  }

  return {
    ok: true,
    shop,
    covers,
    cases: projectVirtualShopCasesForViewer(cases, canManageCases),
    unassignedItems,
  };
}

export async function getVirtualShopCaseDetails(params: {
  caseId: number;
  user: { id: number; role?: string | null; memberLevel?: string | null };
}): Promise<
  | {
      ok: true;
      details: Record<number, VirtualShopItemDetailPayload>;
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [caseRowsRaw]: any = await pool.execute(
    `SELECT c.id, c.shopId, c.isOpen, vs.merchantUserId
     FROM virtual_shop_cases c
     INNER JOIN virtual_shops vs ON vs.id = c.shopId
     WHERE c.id = ?
     LIMIT 1`,
    [params.caseId]
  );
  const caseRow = (Array.isArray(caseRowsRaw[0]) ? caseRowsRaw[0] : caseRowsRaw)?.[0];
  if (!caseRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該展櫃" };
  }
  const merchantUserId = Number(caseRow.merchantUserId);
  const shop = await getVirtualShopByMerchant(merchantUserId);
  if (!shop || !canMemberAccessShop(shop, params.user)) {
    return { ok: false, code: "FORBIDDEN", message: "你目前的會員權限暫未能查看此展櫃" };
  }
  if (Number(caseRow.isOpen ?? 1) !== 1 && !canManageVirtualShopItemOwner(merchantUserId, params.user)) {
    return { ok: false, code: "FORBIDDEN", message: "此展櫃目前更新中" };
  }

  const cached = _caseDetailsCache.get(params.caseId);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, details: cached.details };
  }

  const [[itemRowsRaw], [photoRowsRaw]]: any = await Promise.all([
    pool.execute(
      `SELECT id, infoText, viewCount, videoUrl, videoPosterUrl, videoDurationSec, videoSizeBytes
       FROM virtual_shop_items WHERE caseId = ? ORDER BY sortOrder ASC, itemNumber ASC, id ASC`,
      [params.caseId]
    ),
    pool.execute(
      `SELECT p.id, p.itemId, p.photoUrl, p.photoType, p.caption, p.sortOrder
       FROM virtual_shop_item_photos p
       INNER JOIN virtual_shop_items i ON i.id = p.itemId
       WHERE i.caseId = ?
       ORDER BY p.itemId ASC, p.sortOrder ASC, FIELD(p.photoType, 'merged', 'closeup') ASC, p.id ASC`,
      [params.caseId]
    ),
  ]);

  const itemRows = (Array.isArray(itemRowsRaw[0]) ? itemRowsRaw[0] : itemRowsRaw) || [];
  const photoRows = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw) || [];

  const details: Record<number, VirtualShopItemDetailPayload> = {};
  for (const r of itemRows) {
    const iid = Number(r.id);
    details[iid] = {
      itemId: iid,
      infoText: r.infoText ? String(r.infoText) : null,
      viewCount: Number(r.viewCount ?? 0),
      videoUrl: r.videoUrl ? String(r.videoUrl) : null,
      videoPosterUrl: r.videoPosterUrl ? toVirtualShopCdnUrl(String(r.videoPosterUrl)) : null,
      videoDurationSec: r.videoDurationSec != null ? Number(r.videoDurationSec) : null,
      videoSizeBytes: r.videoSizeBytes != null ? Number(r.videoSizeBytes) : null,
      photos: [],
    };
  }
  for (const p of photoRows) {
    const iid = Number(p.itemId);
    if (!details[iid]) continue;
    details[iid].photos.push({
      id: Number(p.id),
      itemId: iid,
      photoUrl: toVirtualShopCdnUrl(String(p.photoUrl)),
      photoType: p.photoType === "merged" ? "merged" : "closeup",
      caption: p.caption ? String(p.caption) : null,
      sortOrder: Number(p.sortOrder ?? 0),
    });
  }

  const expiresAt = Date.now() + SHOP_CACHE_TTL_MS;
  _caseDetailsCache.set(params.caseId, { expiresAt, shopMerchantUserId: merchantUserId, details });
  for (const d of Object.values(details)) {
    _itemDetailCache.set(d.itemId, { expiresAt, shopMerchantUserId: merchantUserId, detail: d });
  }

  return { ok: true, details };
}

export async function getVirtualShopItemDetail(params: {
  itemId: number;
  user: { id: number; role?: string | null; memberLevel?: string | null };
}): Promise<
  | { ok: true; detail: VirtualShopItemDetailPayload }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();

  const pool = await getRawPool();
  const [accessRowsRaw]: any = await pool.execute(
    `SELECT i.caseId, c.isOpen, vs.merchantUserId
     FROM virtual_shop_items i
     INNER JOIN virtual_shops vs ON vs.id = i.shopId
     LEFT JOIN virtual_shop_cases c ON c.id = i.caseId AND c.shopId = i.shopId
     WHERE i.id = ?
     LIMIT 1`,
    [params.itemId]
  );
  const accessRow = (Array.isArray(accessRowsRaw[0]) ? accessRowsRaw[0] : accessRowsRaw)?.[0];
  if (!accessRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店貨品" };
  }
  const merchantUserId = Number(accessRow.merchantUserId);
  const shop = await getVirtualShopByMerchant(merchantUserId);
  if (!shop || !canMemberAccessShop(shop, params.user)) {
    return { ok: false, code: "FORBIDDEN", message: "你目前的會員權限暫未能查看此貨品" };
  }
  if (
    accessRow.caseId != null &&
    Number(accessRow.isOpen ?? 1) !== 1 &&
    !canManageVirtualShopItemOwner(merchantUserId, params.user)
  ) {
    return { ok: false, code: "FORBIDDEN", message: "此展櫃目前更新中" };
  }

  const cached = _itemDetailCache.get(params.itemId);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, detail: cached.detail };
  }

  const [[itemRowsRaw], [photoRowsRaw]]: any = await Promise.all([
    pool.execute(
      `SELECT i.id, i.shopId, i.infoText, i.viewCount,
              i.videoUrl, i.videoPosterUrl, i.videoDurationSec, i.videoSizeBytes,
              vs.merchantUserId
       FROM virtual_shop_items i
       INNER JOIN virtual_shops vs ON vs.id = i.shopId
       WHERE i.id = ?
       LIMIT 1`,
      [params.itemId]
    ),
    pool.execute(
      `SELECT id, itemId, photoUrl, photoType, caption, sortOrder
       FROM virtual_shop_item_photos
       WHERE itemId = ?
       ORDER BY sortOrder ASC, FIELD(photoType, 'merged', 'closeup') ASC, id ASC`,
      [params.itemId]
    ),
  ]);
  const itemRow = (Array.isArray(itemRowsRaw[0]) ? itemRowsRaw[0] : itemRowsRaw)?.[0];
  if (!itemRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店貨品" };
  }
  const photoRows = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw) || [];
  const photos: VirtualShopPhotoRecord[] = photoRows.map((p: any) => ({
    id: Number(p.id),
    itemId: Number(p.itemId),
    photoUrl: toVirtualShopCdnUrl(String(p.photoUrl)),
    photoType: p.photoType === "merged" ? "merged" : "closeup",
    caption: p.caption ? String(p.caption) : null,
    sortOrder: Number(p.sortOrder ?? 0),
  }));

  const detail: VirtualShopItemDetailPayload = {
    itemId: Number(itemRow.id),
    infoText: itemRow.infoText ? String(itemRow.infoText) : null,
    viewCount: Number(itemRow.viewCount ?? 0),
    videoUrl: itemRow.videoUrl ? String(itemRow.videoUrl) : null,
    videoPosterUrl: itemRow.videoPosterUrl ? toVirtualShopCdnUrl(String(itemRow.videoPosterUrl)) : null,
    videoDurationSec: itemRow.videoDurationSec != null ? Number(itemRow.videoDurationSec) : null,
    videoSizeBytes: itemRow.videoSizeBytes != null ? Number(itemRow.videoSizeBytes) : null,
    photos,
  };
  _itemDetailCache.set(params.itemId, {
    expiresAt: Date.now() + SHOP_CACHE_TTL_MS,
    shopMerchantUserId: merchantUserId,
    detail,
  });

  return { ok: true, detail };
}

export async function adminSetMerchantVirtualShopEnabled(
  merchantUserId: number,
  enabled: boolean | number,
  extra?: {
    accessMode?: VirtualShopAccessMode;
    minMemberLevel?: string | null;
    allowedUserIds?: number[];
    whatsapp?: string | null;
    messengerUrl?: string | null;
    introVideoUrl?: string | null;
    introPosterUrl?: string | null;
  }
): Promise<boolean> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const enabledVal = enabled ? 1 : 0;

  // Lookup merchant name & contact defaults if creating row for first time
  const [mRows]: any = await pool.execute(
    `SELECT merchantName, whatsapp, facebook
     FROM merchantApplications
     WHERE userId = ? AND status = 'approved'
     ORDER BY id DESC LIMIT 1`,
    [merchantUserId]
  );
  const m = (Array.isArray(mRows[0]) ? mRows[0] : mRows)?.[0];
  const shopName = m?.merchantName ? String(m.merchantName) : `商戶 #${merchantUserId}`;

  await pool.execute(
    `INSERT INTO virtual_shops
       (merchantUserId, shopName, enabled, accessMode, minMemberLevel, allowedUserIdsJson, whatsapp, messengerUrl, stockNotice)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       shopName = COALESCE(NULLIF(VALUES(shopName), ''), shopName)`,
    [
      merchantUserId,
      shopName,
      enabledVal,
      extra?.accessMode ?? "all_members",
      extra?.minMemberLevel ?? null,
      extra?.allowedUserIds ? JSON.stringify(extra.allowedUserIds) : null,
      extra?.whatsapp !== undefined ? extra.whatsapp : m?.whatsapp ?? null,
      extra?.messengerUrl !== undefined ? extra.messengerUrl : m?.facebook ?? null,
      DEFAULT_STOCK_NOTICE,
    ]
  );

  if (extra) {
    const sets: string[] = [];
    const vals: any[] = [];
    if (extra.accessMode !== undefined) {
      sets.push("accessMode = ?");
      vals.push(extra.accessMode);
    }
    if (extra.minMemberLevel !== undefined) {
      sets.push("minMemberLevel = ?");
      vals.push(extra.minMemberLevel);
    }
    if (extra.allowedUserIds !== undefined) {
      sets.push("allowedUserIdsJson = ?");
      vals.push(JSON.stringify(extra.allowedUserIds));
    }
    if (extra.whatsapp !== undefined) {
      sets.push("whatsapp = ?");
      vals.push(extra.whatsapp);
    }
    if (extra.messengerUrl !== undefined) {
      sets.push("messengerUrl = ?");
      vals.push(extra.messengerUrl);
    }
    if (extra.introVideoUrl !== undefined) {
      sets.push("introVideoUrl = ?");
      vals.push(extra.introVideoUrl);
    }
    if (extra.introPosterUrl !== undefined) {
      sets.push("introPosterUrl = ?");
      vals.push(extra.introPosterUrl);
    }
    if (sets.length > 0) {
      vals.push(merchantUserId);
      await pool.execute(
        `UPDATE virtual_shops SET ${sets.join(", ")} WHERE merchantUserId = ?`,
        vals
      );
    }
  }
  invalidateVirtualShopCache();

  return true;
}

export async function adminUpdateVirtualShopItem(
  itemId: number,
  patch: {
    name?: string;
    category?: string;
    priceType?: VirtualShopPriceType;
    price?: number | null;
    salePrice?: number | null;
    priceDisplay?: string | null;
    isMerged?: boolean;
    isDualPrice?: boolean;
    status?: VirtualShopItemStatus;
    dotX?: number;
    dotY?: number;
    boxX?: number | null;
    boxY?: number | null;
    boxW?: number | null;
    boxH?: number | null;
    infoText?: string | null;
    expectedVersion?: number;
  }
): Promise<
  | { ok: true; itemId: number; editVersion: number }
  | { ok: false; code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST"; error: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const connection = await pool.getConnection();
  const sets: string[] = [];
  const vals: any[] = [];
  const push = (col: string, val: any) => {
    sets.push(`${col} = ?`);
    vals.push(val);
  };

  if (patch.name !== undefined) push("name", patch.name.trim());
  if (patch.category !== undefined) push("category", patch.category.trim());
  if (patch.priceType !== undefined) push("priceType", patch.priceType);
  if (patch.price !== undefined) push("price", patch.price);
  if (patch.salePrice !== undefined) push("salePrice", patch.salePrice);
  if (patch.priceDisplay !== undefined) push("priceDisplay", patch.priceDisplay);
  if (patch.isMerged !== undefined) push("isMerged", patch.isMerged ? 1 : 0);
  if (patch.isDualPrice !== undefined) push("isDualPrice", patch.isDualPrice ? 1 : 0);
  if (patch.status !== undefined) push("status", patch.status);
  if (patch.dotX !== undefined) push("dotX", patch.dotX);
  if (patch.dotY !== undefined) push("dotY", patch.dotY);
  if (patch.boxX !== undefined) push("boxX", patch.boxX);
  if (patch.boxY !== undefined) push("boxY", patch.boxY);
  if (patch.boxW !== undefined) push("boxW", patch.boxW);
  if (patch.boxH !== undefined) push("boxH", patch.boxH);
  if (patch.infoText !== undefined) push("infoText", patch.infoText);

  if (sets.length === 0) {
    connection.release();
    return { ok: false, code: "BAD_REQUEST", error: "未提供任何更新欄位" };
  }

  let nextVersion = 0;
  try {
    await connection.beginTransaction();
    const [rowsRaw]: any = await connection.execute(
      `SELECT shopId, name, price, salePrice, priceDisplay, editVersion
       FROM virtual_shop_items
       WHERE id = ?
       FOR UPDATE`,
      [itemId]
    );
    const current = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
    if (!current) {
      await connection.rollback();
      return { ok: false, code: "NOT_FOUND", error: `找不到貨品 #${itemId}` };
    }
    const currentVersion = Number(current.editVersion ?? 0);
    if (patch.expectedVersion !== undefined && patch.expectedVersion !== currentVersion) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        error: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : String(current.name ?? "");
    const nextPrice = patch.price !== undefined ? patch.price : (current.price != null ? Number(current.price) : null);
    const nextSalePrice =
      patch.salePrice !== undefined ? patch.salePrice : (current.salePrice != null ? Number(current.salePrice) : null);
    const nextPriceDisplay =
      patch.priceDisplay !== undefined ? patch.priceDisplay : (current.priceDisplay ? String(current.priceDisplay) : null);
    sets.push("editVersion = editVersion + 1");
    vals.push(itemId, currentVersion);
    const [resRaw]: any = await connection.execute(
      `UPDATE virtual_shop_items
       SET ${sets.join(", ")}
       WHERE id = ? AND editVersion = ?`,
      vals
    );
    const res = Array.isArray(resRaw[0]) ? resRaw[0] : resRaw;
    if (Number(res?.affectedRows ?? 0) !== 1) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        error: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }

    const originalPrice =
      nextPrice != null && nextPrice > 0
        ? nextPrice
        : nextSalePrice != null && nextSalePrice > 0
          ? nextSalePrice
          : null;
    await connection.execute(
      `UPDATE virtual_shop_promo_queue
       SET itemName = ?, originalPrice = ?, originalPriceDisplay = ?
       WHERE itemId = ? AND status = 'pending'`,
      [nextName, originalPrice, nextPriceDisplay, itemId]
    );
    await connection.commit();
    nextVersion = currentVersion + 1;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    connection.release();
  }

  invalidateVirtualShopCache();
  return { ok: true, itemId, editVersion: nextVersion };
}

// ─── Zip / Directory Package Importer (S3 + MySQL Idempotent Upsert) ──────────

function guessContentType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".mp4":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".webm":
      return "video/webm";
    default:
      return "application/octet-stream";
  }
}

function normalizeCategory(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "現代幣";
  const exact = VIRTUAL_SHOP_CATEGORIES.find((c) => c === s);
  if (exact) return exact;
  if (/pokemon|寶可夢|精靈寶可夢/i.test(s)) return "Pokemon卡牌";
  if (/龍珠|dragon\s*ball/i.test(s)) return "龍珠卡牌";
  if (/卡牌|card/i.test(s)) return "其他類別卡牌";
  if (/紀念鈔/i.test(s)) return "中港澳紀念鈔";
  if (/中港澳.*紙幣|紙幣.*中港澳/i.test(s)) return "中港澳紙幣";
  if (/外國/i.test(s)) return "外國硬幣紙幣";
  if (/機制/i.test(s)) return "機制幣";
  return s;
}

export interface VirtualShopImportSummary {
  shopId: number;
  merchantUserId: number;
  shopName: string;
  casesImported: number;
  itemsImported: number;
  photosImported: number;
  mediaUploaded: number;
  dryRun: boolean;
}

/**
 * Imports a `virtual-shop-import.zip` or extracted folder into S3 + UAT MySQL.
 * Idempotent: re-running updates existing cases/items/photos cleanly without duplicates.
 */
export async function importVirtualShopPackage(params: {
  sourcePath: string;
  merchantUserId?: number;
  merchantName?: string;
  dryRun?: boolean;
}): Promise<VirtualShopImportSummary> {
  const { sourcePath, dryRun = false } = params;
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`找不到匯入檔案或目錄：${sourcePath}`);
  }

  // Build normalized virtual file map (relative POSIX path -> Buffer)
  const fileMap = new Map<string, Buffer>();
  const stat = fs.statSync(sourcePath);

  if (stat.isFile()) {
    const { unzipSync } = await import("fflate");
    const zipBytes = fs.readFileSync(sourcePath);
    const unzipped = unzipSync(new Uint8Array(zipBytes));
    for (const [entryName, data] of Object.entries(unzipped)) {
      if (entryName.endsWith("/") || entryName.includes("__MACOSX/")) continue;
      const clean = entryName.replace(/\\/g, "/").replace(/^\/+/, "");
      fileMap.set(clean, Buffer.from(data));
    }
  } else if (stat.isDirectory()) {
    const walk = (dir: string, relBase = "") => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name === "__MACOSX" || ent.name.startsWith(".")) continue;
        const full = path.join(dir, ent.name);
        const rel = relBase ? `${relBase}/${ent.name}` : ent.name;
        if (ent.isDirectory()) walk(full, rel);
        else fileMap.set(rel, fs.readFileSync(full));
      }
    };
    walk(sourcePath);
  } else {
    throw new Error(`不支援的匯入來源：${sourcePath}`);
  }

  // Locate manifest JSON (pilot-data.json / manifest.json / data.json / shop.json / cases.json)
  const manifestCandidates = [
    "pilot-data.json",
    "manifest.json",
    "data.json",
    "shop.json",
    "cases.json",
  ];
  let manifestEntry: string | null = null;
  let rootPrefix = "";

  for (const key of Array.from(fileMap.keys())) {
    const base = path.posix.basename(key).toLowerCase();
    if (manifestCandidates.includes(base)) {
      manifestEntry = key;
      const dir = path.posix.dirname(key);
      rootPrefix = dir === "." ? "" : `${dir}/`;
      break;
    }
  }
  if (!manifestEntry) {
    throw new Error(
      "資料包內找不到 manifest.json（或 data.json / shop.json / cases.json）"
    );
  }

  const manifest: any = JSON.parse(fileMap.get(manifestEntry)!.toString("utf8"));

  // Resolve file buffer by relative path (tolerant to rootPrefix or basename)
  const findFile = (ref: string | null | undefined): { key: string; buf: Buffer } | null => {
    if (!ref || typeof ref !== "string") return null;
    if (/^https?:\/\//i.test(ref)) return null;
    const norm = ref.replace(/\\/g, "/").replace(/^\.?\//, "");
    const tries = [
      rootPrefix ? `${rootPrefix}${norm}` : norm,
      norm,
    ];
    for (const t of tries) {
      if (fileMap.has(t)) return { key: t, buf: fileMap.get(t)! };
    }
    const lowerTarget = norm.toLowerCase();
    for (const [k, buf] of Array.from(fileMap.entries())) {
      if (k.toLowerCase() === lowerTarget || k.toLowerCase().endsWith(`/${lowerTarget}`)) {
        return { key: k, buf };
      }
    }
    return null;
  };

  let mediaUploaded = 0;
  const uploadedUrlCache = new Map<string, string>();

  const resolveMediaUrl = async (
    ref: string | null | undefined,
    s3SubPath: string,
    merchantUserId: number
  ): Promise<string | null> => {
    if (!ref || typeof ref !== "string" || !ref.trim()) return null;
    if (/^https?:\/\//i.test(ref.trim())) return ref.trim();
    const found = findFile(ref);
    if (!found) {
      throw new Error(`資料包內找不到媒體檔案：${ref}`);
    }
    if (uploadedUrlCache.has(found.key)) {
      return uploadedUrlCache.get(found.key)!;
    }
    const rawExt = (path.extname(found.key) || ".bin").toLowerCase();
    const isCompressibleImage = [".jpg", ".jpeg", ".png"].includes(rawExt);
    let uploadBuf = found.buf;
    let uploadExt = rawExt;
    let uploadContentType = guessContentType(found.key);

    if (!dryRun && isCompressibleImage) {
      try {
        const sharpMod = await import("sharp");
        const sharp = sharpMod.default;
        // Preserve original full resolution (NO downscaling), high-quality WebP (q=92) for crisp pinch-zoom
        uploadBuf = await sharp(found.buf)
          .rotate()
          .webp({ quality: 92, smartSubsample: true, effort: 4 })
          .toBuffer();
        uploadExt = ".webp";
        uploadContentType = "image/webp";
      } catch {
        // fallback to original buffer if sharp fails
      }
    }

    const safeName = path.basename(found.key, rawExt).replace(/[^a-zA-Z0-9_-]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || "media";
    const keyHash = crypto.createHash("sha256").update(found.key).digest("hex").slice(0, 8);
    const relKey = `virtual-shop/${merchantUserId}/${s3SubPath}/${safeName}_${keyHash}_hq${uploadExt}`;
    if (dryRun) {
      const fakeUrl = `[dry-run] s3://${relKey}`;
      uploadedUrlCache.set(found.key, fakeUrl);
      mediaUploaded++;
      return fakeUrl;
    }
    const { url } = await storagePut(relKey, uploadBuf, uploadContentType, VIRTUAL_SHOP_CACHE_CONTROL);
    uploadedUrlCache.set(found.key, url);
    mediaUploaded++;
    return url;
  };

  await ensureVirtualShopTables();
  const pool = await getRawPool();

  // Resolve target merchantUserId
  let merchantUserId = params.merchantUserId ?? (manifest.merchantUserId ? Number(manifest.merchantUserId) : 0);
  let shopName = String(
    manifest.shopName || params.merchantName || "大BB錢幣店"
  ).trim();

  if (!merchantUserId) {
    const searchName = params.merchantName || manifest.merchantName || shopName;
    const [mRows]: any = await pool.execute(
      `SELECT userId, merchantName FROM merchantApplications
       WHERE status = 'approved' AND merchantName LIKE ?
       ORDER BY id ASC LIMIT 1`,
      [`%${searchName}%`]
    );
    const m = (Array.isArray(mRows[0]) ? mRows[0] : mRows)?.[0];
    if (!m?.userId) {
      throw new Error(`找不到已核准商戶「${searchName}」，請以 --merchant-id 指定商戶 userId`);
    }
    merchantUserId = Number(m.userId);
    shopName = String(manifest.shopName || m.merchantName || shopName);
  }

  const introVideoUrl = await resolveMediaUrl(
    manifest.introVideo ||
      manifest.introVideoUrl ||
      manifest.video ||
      manifest.siteAssets?.entranceVideo?.file,
    "intro",
    merchantUserId
  );
  const introPosterUrl = await resolveMediaUrl(
    manifest.introPoster ||
      manifest.introPosterUrl ||
      manifest.poster ||
      manifest.siteAssets?.entrancePoster?.file,
    "intro",
    merchantUserId
  );

  let shopId = 0;
  if (!dryRun) {
    await adminSetMerchantVirtualShopEnabled(merchantUserId, true, {
      whatsapp: manifest.whatsapp ?? undefined,
      messengerUrl: manifest.messengerUrl ?? manifest.messenger ?? undefined,
      introVideoUrl: introVideoUrl ?? undefined,
      introPosterUrl: introPosterUrl ?? undefined,
    });
    const [sRows]: any = await pool.execute(
      `SELECT id FROM virtual_shops WHERE merchantUserId = ? LIMIT 1`,
      [merchantUserId]
    );
    shopId = Number(((Array.isArray(sRows[0]) ? sRows[0] : sRows)?.[0])?.id ?? 0);
    if (!shopId) throw new Error("無法建立或讀取 virtual_shops 紀錄");

    if (manifest.shopName || manifest.siteCopy?.shopName) {
      const targetShopName = String(manifest.shopName || manifest.siteCopy?.shopName || shopName).trim();
      await pool.execute(
        `UPDATE virtual_shops SET shopName = ? WHERE id = ?`,
        [targetShopName, shopId]
      );
      shopName = targetShopName;
    }
    if (manifest.stockNotice) {
      await pool.execute(
        `UPDATE virtual_shops SET stockNotice = ? WHERE id = ?`,
        [String(manifest.stockNotice), shopId]
      );
    }
  }

  // Normalize cases + unassigned items (supports both pilot-data.json {cabinets, items} and nested {cases: [{items}]})
  const rawCases: Array<{
    caseCode: string;
    title: string;
    sortOrder: number;
    wideRef: string | null;
    width: number | null;
    height: number | null;
    fallbackCategory: string;
    items: any[];
  }> = [];
  const rawUnassignedItems: any[] = [];

  if (Array.isArray(manifest.cabinets) && Array.isArray(manifest.items)) {
    const itemsByCabinet = new Map<number, any[]>();
    for (const it of manifest.items) {
      if (it.cabinet == null) {
        rawUnassignedItems.push(it);
      } else {
        const cabNo = Number(it.cabinet);
        if (!itemsByCabinet.has(cabNo)) itemsByCabinet.set(cabNo, []);
        itemsByCabinet.get(cabNo)!.push(it);
      }
    }
    for (let idx = 0; idx < manifest.cabinets.length; idx++) {
      const cab = manifest.cabinets[idx];
      const cabNo = Number(cab.cabinet ?? idx + 1);
      const fallbackCat =
        Array.isArray(cab.categories) && cab.categories[0]?.name
          ? String(cab.categories[0].name)
          : "現代幣";
      rawCases.push({
        caseCode: `cabinet-${cabNo}`,
        title: String(cab.caption || (cab.description ? `${cab.name}：${cab.description}` : cab.name) || `展櫃 ${cabNo}`).trim(),
        sortOrder: cabNo,
        wideRef: cab.image?.file || cab.wideImage || cab.image || null,
        width: cab.image?.width ? Number(cab.image.width) : null,
        height: cab.image?.height ? Number(cab.image.height) : null,
        fallbackCategory: fallbackCat,
        items: itemsByCabinet.get(cabNo) ?? [],
      });
    }
  } else {
    const nestedCases: any[] = Array.isArray(manifest.cases)
      ? manifest.cases
      : Array.isArray(manifest.showcases)
        ? manifest.showcases
        : [];
    for (let idx = 0; idx < nestedCases.length; idx++) {
      const c = nestedCases[idx];
      rawCases.push({
        caseCode: String(c.caseCode || c.code || c.id || `case-${idx + 1}`).trim(),
        title: String(c.title || c.name || `展櫃 ${idx + 1}`).trim(),
        sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1,
        wideRef: c.wideImage || c.wideImageUrl || c.image || c.photo || null,
        width: c.width ? Number(c.width) : null,
        height: c.height ? Number(c.height) : null,
        fallbackCategory: "現代幣",
        items: Array.isArray(c.items) ? c.items : Array.isArray(c.products) ? c.products : [],
      });
    }
  }

  let casesImported = 0;
  let itemsImported = 0;
  let photosImported = 0;

  const formatInfoFields = (it: any): string | null => {
    if (typeof it.infoText === "string" && it.infoText.trim()) return it.infoText.trim();
    if (typeof it.info === "string" && it.info.trim()) return it.info.trim();
    if (it.info && typeof it.info === "object" && it.info.fields && typeof it.info.fields === "object") {
      const lines: string[] = [];
      for (const [k, v] of Object.entries(it.info.fields)) {
        if (v != null && String(v).trim()) {
          lines.push(`${k}：${String(v).trim()}`);
        }
      }
      return lines.length > 0 ? lines.join("\n") : null;
    }
    if (typeof it.background === "string" && it.background.trim()) return it.background.trim();
    return null;
  };

  const parseItemPrice = (it: any): {
    priceType: VirtualShopPriceType;
    price: number | null;
    salePrice: number | null;
    priceDisplay: string | null;
    isDualPrice: boolean;
  } => {
    const parseSafeNum = (v: unknown): number | null => {
      if (v == null || v === "") return null;
      const cleaned = typeof v === "string" ? v.replace(/HKD|HK\$|\$|,|\s/gi, "") : v;
      const n = Number(cleaned);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    const rawPriceStr = typeof it.price === "string" ? it.price.trim() : "";
    const explicitDisplay = it.priceDisplay ? String(it.priceDisplay).trim() : rawPriceStr || null;

    // Detect inquiry-only strings ("價錢請查詢", "見橙牌價目", "查詢")
    const dollarMatches = rawPriceStr.match(/\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)/g) || [];
    const isInquireText =
      rawPriceStr.length > 0 &&
      dollarMatches.length === 0 &&
      (/查詢|價目|面議/.test(rawPriceStr) || parseSafeNum(rawPriceStr) === null);

    // Detect dual/multi-price merged items (2+ distinct $ prices in one string)
    const isDualPrice = Boolean(
      it.isDualPrice || it.dualPrice || it.priceType === "dual" || dollarMatches.length >= 2
    );

    const rawSalePrice = parseSafeNum(it.salePrice);
    let numericPrice: number | null = null;
    if (!isDualPrice && !isInquireText) {
      if (dollarMatches.length === 1) {
        numericPrice = parseSafeNum(dollarMatches[0]);
      } else {
        numericPrice = parseSafeNum(it.price);
      }
    }

    let priceType: VirtualShopPriceType = "inquire";
    if (it.priceType === "fixed" || it.priceType === "sale" || it.priceType === "inquire" || it.priceType === "dual") {
      priceType = it.priceType;
    } else if (isDualPrice) {
      priceType = "dual";
    } else if (isInquireText) {
      priceType = "inquire";
    } else if (rawSalePrice != null && rawSalePrice > 0) {
      priceType = "sale";
    } else if (numericPrice != null && numericPrice > 0) {
      priceType = "fixed";
    }

    return {
      priceType,
      price: numericPrice,
      salePrice: rawSalePrice,
      priceDisplay: explicitDisplay,
      isDualPrice,
    };
  };

  const upsertSingleItem = async (
    it: any,
    caseId: number | null,
    caseCodeForS3: string,
    indexInCase: number,
    fallbackCategory: string
  ) => {
    const itemNumber = Number.isFinite(Number(it.itemNumber ?? it.number ?? it.no))
      ? Number(it.itemNumber ?? it.number ?? it.no)
      : indexInCase + 1;
    const itemCode = String(it.itemCode || it.code || it.id || `item-${itemNumber}`).trim();
    const name = String(it.name || it.title || `貨品 #${itemNumber}`).trim();

    let rawCat: unknown = it.category;
    if (!rawCat && Array.isArray(it.categories) && it.categories.length > 0) {
      rawCat = it.categories[0]?.name || it.categories[0];
    }
    if (!rawCat) {
      rawCat = /pokemon|寶可夢/i.test(`${name} ${itemCode}`) ? "Pokemon卡牌" : fallbackCategory;
    }
    const category = normalizeCategory(rawCat);

    const parsedPrice = parseItemPrice(it);

    // Collect photos: preserve merged-first order
    const photoSpecs: Array<{ ref: string; type: VirtualShopPhotoType; caption?: string }> = [];
    if (typeof it.mergedPhoto === "string" && it.mergedPhoto.trim()) {
      photoSpecs.push({ ref: it.mergedPhoto.trim(), type: "merged" });
    }
    if (Array.isArray(it.mergedPhotos)) {
      for (const p of it.mergedPhotos) {
        if (typeof p === "string" && p.trim()) photoSpecs.push({ ref: p.trim(), type: "merged" });
        else if (p?.url || p?.file) photoSpecs.push({ ref: String(p.url || p.file), type: "merged", caption: p.caption || p.label });
      }
    }
    const closeupList = Array.isArray(it.images)
      ? it.images
      : Array.isArray(it.closeups)
        ? it.closeups
        : Array.isArray(it.photos)
          ? it.photos
          : typeof it.photo === "string"
            ? [it.photo]
            : [];
    for (const p of closeupList) {
      if (typeof p === "string" && p.trim()) {
        photoSpecs.push({ ref: p.trim(), type: "closeup" });
      } else if (p && (p.url || p.file || p.src)) {
        const cap = p.caption ?? p.label ?? undefined;
        const isMergedPic =
          p.type === "merged" ||
          p.photoType === "merged" ||
          (typeof cap === "string" && cap.includes("合併"));
        photoSpecs.push({
          ref: String(p.url || p.file || p.src),
          type: isMergedPic ? "merged" : "closeup",
          caption: cap ? String(cap) : undefined,
        });
      }
    }

    const hasMergedPhoto = photoSpecs.some((p) => p.type === "merged");
    const isMerged = Boolean(it.isMerged || it.merged || parsedPrice.isDualPrice || hasMergedPhoto);

    const status: VirtualShopItemStatus =
      it.status === "sold" || it.status === "reserved" ? it.status : "available";

    const dotX = Number(it.dotX ?? it.hotspot?.xPercent ?? it.dot?.x ?? it.x ?? 50);
    const dotY = Number(it.dotY ?? it.hotspot?.yPercent ?? it.dot?.y ?? it.y ?? 50);
    const boxX = it.boxX ?? it.box?.x ?? it.bbox?.x ?? null;
    const boxY = it.boxY ?? it.box?.y ?? it.bbox?.y ?? null;
    const boxW = it.boxW ?? it.box?.w ?? it.bbox?.w ?? null;
    const boxH = it.boxH ?? it.box?.h ?? it.bbox?.h ?? null;
    const infoText = formatInfoFields(it);

    let itemId = indexInCase + 1;
    if (!dryRun) {
      await pool.execute(
        `INSERT INTO virtual_shop_items
           (shopId, caseId, itemCode, itemNumber, name, category, priceType, price, salePrice, priceDisplay,
            isMerged, isDualPrice, status, dotX, dotY, boxX, boxY, boxW, boxH, infoText, sortOrder)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           caseId = VALUES(caseId),
           itemNumber = VALUES(itemNumber),
           name = VALUES(name),
           category = VALUES(category),
           priceType = VALUES(priceType),
           price = VALUES(price),
           salePrice = VALUES(salePrice),
           priceDisplay = VALUES(priceDisplay),
           isMerged = VALUES(isMerged),
           isDualPrice = VALUES(isDualPrice),
           status = VALUES(status),
           dotX = VALUES(dotX),
           dotY = VALUES(dotY),
           boxX = VALUES(boxX),
           boxY = VALUES(boxY),
           boxW = VALUES(boxW),
           boxH = VALUES(boxH),
           infoText = VALUES(infoText),
           editVersion = editVersion + 1,
           sortOrder = VALUES(sortOrder)`,
        [
          shopId,
          caseId,
          itemCode,
          itemNumber,
          name,
          category,
          parsedPrice.priceType,
          parsedPrice.price,
          parsedPrice.salePrice,
          parsedPrice.priceDisplay,
          isMerged ? 1 : 0,
          parsedPrice.isDualPrice ? 1 : 0,
          status,
          dotX,
          dotY,
          boxX != null ? Number(boxX) : null,
          boxY != null ? Number(boxY) : null,
          boxW != null ? Number(boxW) : null,
          boxH != null ? Number(boxH) : null,
          infoText,
          indexInCase + 1,
        ]
      );
      const [iRows]: any = await pool.execute(
        `SELECT id FROM virtual_shop_items WHERE shopId = ? AND itemCode = ? LIMIT 1`,
        [shopId, itemCode]
      );
      itemId = Number(((Array.isArray(iRows[0]) ? iRows[0] : iRows)?.[0])?.id ?? 0);
    }
    itemsImported++;

    if (!dryRun && itemId) {
      await pool.execute(`DELETE FROM virtual_shop_item_photos WHERE itemId = ?`, [itemId]);
    }
    photoSpecs.sort((a, b) => (a.type === b.type ? 0 : a.type === "merged" ? -1 : 1));
    for (let pIdx = 0; pIdx < photoSpecs.length; pIdx++) {
      const spec = photoSpecs[pIdx];
      const url = await resolveMediaUrl(
        spec.ref,
        `cases/${caseCodeForS3}/${itemCode}`,
        merchantUserId
      );
      if (!url) continue;
      if (!dryRun && itemId) {
        await pool.execute(
          `INSERT INTO virtual_shop_item_photos (itemId, photoUrl, photoType, caption, sortOrder)
           VALUES (?, ?, ?, ?, ?)`,
          [itemId, url, spec.type, spec.caption ?? null, pIdx + 1]
        );
      }
      photosImported++;
    }
  };

  for (let cIdx = 0; cIdx < rawCases.length; cIdx++) {
    const c = rawCases[cIdx];
    const wideImageUrl =
      (await resolveMediaUrl(c.wideRef, `cases/${c.caseCode}`, merchantUserId)) || "";

    let caseId = cIdx + 1;
    if (!dryRun) {
      await pool.execute(
        `INSERT INTO virtual_shop_cases (shopId, caseCode, title, sortOrder, wideImageUrl, wideImageWidth, wideImageHeight)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           title = VALUES(title),
           sortOrder = VALUES(sortOrder),
           wideImageUrl = VALUES(wideImageUrl),
           wideImageWidth = VALUES(wideImageWidth),
           wideImageHeight = VALUES(wideImageHeight)`,
        [
          shopId,
          c.caseCode,
          c.title,
          c.sortOrder,
          wideImageUrl,
          c.width,
          c.height,
        ]
      );
      const [cRows]: any = await pool.execute(
        `SELECT id FROM virtual_shop_cases WHERE shopId = ? AND caseCode = ? LIMIT 1`,
        [shopId, c.caseCode]
      );
      caseId = Number(((Array.isArray(cRows[0]) ? cRows[0] : cRows)?.[0])?.id ?? 0);
    }
    casesImported++;

    for (let iIdx = 0; iIdx < c.items.length; iIdx++) {
      await upsertSingleItem(c.items[iIdx], caseId, c.caseCode, iIdx, c.fallbackCategory);
    }
  }

  // Import unassigned items (cabinet: null) with caseId = NULL — do NOT place in any cabinet
  for (let uIdx = 0; uIdx < rawUnassignedItems.length; uIdx++) {
    await upsertSingleItem(rawUnassignedItems[uIdx], null, "unassigned", uIdx, "龍珠卡牌");
  }

  if (!dryRun) invalidateVirtualShopCache(shopId);
  return {
    shopId,
    merchantUserId,
    shopName,
    casesImported,
    itemsImported,
    photosImported,
    mediaUploaded,
    dryRun,
  };
}

// ─── 商戶相片管理（超級管理員可管理全部商店，普通商戶只可管理自己商店）────────────────

const ALLOWED_PHOTO_MIME_EXT: Record<string, { ext: string; mime: string }> = {
  "image/jpeg": { ext: "jpg", mime: "image/jpeg" },
  "image/jpg": { ext: "jpg", mime: "image/jpeg" },
  "image/png": { ext: "png", mime: "image/png" },
  "image/webp": { ext: "webp", mime: "image/webp" },
};

const MAX_UPLOAD_PHOTO_BYTES = 20 * 1024 * 1024; // 20MB per photo, original HD resolution preserved

export async function assertCanManageVirtualShopItem(
  itemId: number,
  user: { id: number; role?: string | null }
): Promise<
  | { ok: true; itemId: number; shopId: number; caseId: number | null; merchantUserId: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT i.id, i.shopId, i.caseId, vs.merchantUserId
     FROM virtual_shop_items i
     INNER JOIN virtual_shops vs ON vs.id = i.shopId
     WHERE i.id = ?
     LIMIT 1`,
    [itemId]
  );
  const row = (Array.isArray(rows[0]) ? rows[0] : rows)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店貨品" };
  }
  const merchantUserId = Number(row.merchantUserId);
  if (!canManageVirtualShopItemOwner(merchantUserId, user)) {
    return { ok: false, code: "FORBIDDEN", message: "你沒有權限管理此商店的貨品相片" };
  }
  return {
    ok: true,
    itemId: Number(row.id),
    shopId: Number(row.shopId),
    caseId: row.caseId != null ? Number(row.caseId) : null,
    merchantUserId,
  };
}

export function canManageVirtualShopItemOwner(
  merchantUserId: number,
  user: { id: number; role?: string | null }
): boolean {
  return user.role === "admin" || Number(user.id) === Number(merchantUserId);
}

export async function updateVirtualShopItemDotPosition(params: {
  itemId: number;
  dotX: number;
  dotY: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; itemId: number; dotX: number; dotY: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const dotX = Number(params.dotX);
  const dotY = Number(params.dotY);
  if (!Number.isFinite(dotX) || dotX < 0 || dotX > 100 || !Number.isFinite(dotY) || dotY < 0 || dotY > 100) {
    return { ok: false, code: "BAD_REQUEST", message: "圓點座標必須介乎 0 至 100%" };
  }

  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  const nextX = Number(dotX.toFixed(3));
  const nextY = Number(dotY.toFixed(3));
  const pool = await getRawPool();
  await pool.execute(
    `UPDATE virtual_shop_items SET dotX = ?, dotY = ? WHERE id = ? AND shopId = ?`,
    [nextX, nextY, auth.itemId, auth.shopId]
  );
  invalidateVirtualShopCache(auth.shopId);
  return { ok: true, itemId: auth.itemId, dotX: nextX, dotY: nextY };
}

/**
 * 原解像度無損上載單張相片至 S3，經同源 /vs-media/ CDN 派送。
 * 不壓縮、不縮放、不降低解像度。
 */
export async function uploadVirtualShopItemPhoto(params: {
  itemId: number;
  base64Data: string;
  mimeType: string;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; photoUrl: string; rawUrl: string; bytes: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  const cleanMime = params.mimeType.split(";")[0].trim().toLowerCase();
  const mapped = ALLOWED_PHOTO_MIME_EXT[cleanMime];
  if (!mapped) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: "只支援 JPG、PNG 或 WebP 格式相片",
    };
  }

  const stripped = params.base64Data.replace(/^data:[^;]+;base64,/, "").trim();
  if (!stripped) {
    return { ok: false, code: "BAD_REQUEST", message: "相片內容不能為空" };
  }
  const buf = Buffer.from(stripped, "base64");
  if (buf.length === 0) {
    return { ok: false, code: "BAD_REQUEST", message: "無效的相片資料" };
  }
  if (buf.length > MAX_UPLOAD_PHOTO_BYTES) {
    return { ok: false, code: "BAD_REQUEST", message: "單張相片不可超過 20MB" };
  }

  const rand = crypto.randomBytes(6).toString("hex");
  const key = `virtual-shop/shop-${auth.shopId}/items/item-${auth.itemId}-${Date.now()}-${rand}.${mapped.ext}`;
  const { url } = await storagePut(key, buf, mapped.mime, VIRTUAL_SHOP_CACHE_CONTROL);
  return {
    ok: true,
    photoUrl: toVirtualShopCdnUrl(url),
    rawUrl: url,
    bytes: buf.length,
  };
}

/**
 * 儲存貨品相片清單（支援新增已上載相片、刪除、排序、設為第一張）。
 * 儲存後即時清除伺服器端快取並回傳最新相片列。
 */
type VirtualShopPhotoInput = {
  id?: number | null;
  photoUrl: string;
  photoType?: VirtualShopPhotoType;
  caption?: string | null;
};

function validateVirtualShopPhotoInputs(
  photos: VirtualShopPhotoInput[]
): string | null {
  for (const photo of photos) {
    const url = (photo.photoUrl || "").trim();
    if (!url.startsWith("/vs-media/virtual-shop/") && !/^https:\/\/[^/]+\/.+/i.test(url)) {
      return "包含無效的相片網址";
    }
  }
  return null;
}

async function persistVirtualShopItemPhotos(
  connection: any,
  itemId: number,
  photos: VirtualShopPhotoInput[]
): Promise<void> {
  const [existingRowsRaw]: any = await connection.execute(
    `SELECT id FROM virtual_shop_item_photos WHERE itemId = ? FOR UPDATE`,
    [itemId]
  );
  const existingRows = (Array.isArray(existingRowsRaw[0]) ? existingRowsRaw[0] : existingRowsRaw) || [];
  const existingIdSet = new Set<number>(existingRows.map((row: any) => Number(row.id)));
  const keepIds = photos
    .filter((photo) => photo.id != null && existingIdSet.has(Number(photo.id)))
    .map((photo) => Number(photo.id));

  if (keepIds.length === 0) {
    await connection.execute(`DELETE FROM virtual_shop_item_photos WHERE itemId = ?`, [itemId]);
  } else {
    const placeholders = keepIds.map(() => "?").join(",");
    await connection.execute(
      `DELETE FROM virtual_shop_item_photos WHERE itemId = ? AND id NOT IN (${placeholders})`,
      [itemId, ...keepIds]
    );
  }

  for (let index = 0; index < photos.length; index++) {
    const photo = photos[index];
    const sortOrder = index + 1;
    if (photo.id != null && existingIdSet.has(Number(photo.id))) {
      await connection.execute(
        `UPDATE virtual_shop_item_photos SET sortOrder = ? WHERE id = ? AND itemId = ?`,
        [sortOrder, Number(photo.id), itemId]
      );
    } else {
      const normalizedUrl = toVirtualShopCdnUrl(photo.photoUrl.trim());
      const photoType: VirtualShopPhotoType = photo.photoType === "merged" ? "merged" : "closeup";
      await connection.execute(
        `INSERT INTO virtual_shop_item_photos (itemId, photoUrl, photoType, caption, sortOrder)
         VALUES (?, ?, ?, ?, ?)`,
        [itemId, normalizedUrl, photoType, photo.caption ?? null, sortOrder]
      );
    }
  }
}

async function readVirtualShopItemPhotos(
  pool: any,
  itemId: number
): Promise<VirtualShopPhotoRecord[]> {
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, itemId, photoUrl, photoType, caption, sortOrder
     FROM virtual_shop_item_photos
     WHERE itemId = ?
     ORDER BY sortOrder ASC, FIELD(photoType, 'merged', 'closeup') ASC, id ASC`,
    [itemId]
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  return rows.map((row: any) => ({
    id: Number(row.id),
    itemId: Number(row.itemId),
    photoUrl: toVirtualShopCdnUrl(String(row.photoUrl)),
    photoType: row.photoType === "merged" ? "merged" : "closeup",
    caption: row.caption ? String(row.caption) : null,
    sortOrder: Number(row.sortOrder ?? 0),
  }));
}

export async function saveVirtualShopItemPhotos(params: {
  itemId: number;
  photos: VirtualShopPhotoInput[];
  expectedVersion?: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; photos: VirtualShopPhotoRecord[]; caseId: number | null; editVersion: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST" | "CONFLICT"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;
  const validationError = validateVirtualShopPhotoInputs(params.photos);
  if (validationError) return { ok: false, code: "BAD_REQUEST", message: validationError };

  const pool = await getRawPool();
  const connection = await pool.getConnection();
  let nextVersion = 0;
  try {
    await connection.beginTransaction();
    const [itemRowsRaw]: any = await connection.execute(
      `SELECT editVersion FROM virtual_shop_items WHERE id = ? AND shopId = ? FOR UPDATE`,
      [auth.itemId, auth.shopId]
    );
    const itemRow = (Array.isArray(itemRowsRaw[0]) ? itemRowsRaw[0] : itemRowsRaw)?.[0];
    if (!itemRow) {
      await connection.rollback();
      return { ok: false, code: "NOT_FOUND", message: "找不到該貨品" };
    }
    const currentVersion = Number(itemRow.editVersion ?? 0);
    if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        message: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }

    const [versionUpdateRaw]: any = await connection.execute(
      `UPDATE virtual_shop_items
       SET editVersion = editVersion + 1
       WHERE id = ? AND shopId = ? AND editVersion = ?`,
      [auth.itemId, auth.shopId, currentVersion]
    );
    const versionUpdate = Array.isArray(versionUpdateRaw[0]) ? versionUpdateRaw[0] : versionUpdateRaw;
    if (Number(versionUpdate?.affectedRows ?? 0) !== 1) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        message: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }

    await persistVirtualShopItemPhotos(connection, auth.itemId, params.photos);
    await connection.execute(
      `UPDATE virtual_shop_promo_queue
       SET firstPhotoUrl = ?
       WHERE itemId = ? AND status = 'pending'`,
      [
        params.photos[0]?.photoUrl
          ? toVirtualShopCdnUrl(params.photos[0].photoUrl.trim())
          : null,
        auth.itemId,
      ]
    );
    await connection.commit();
    nextVersion = currentVersion + 1;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    connection.release();
  }

  invalidateVirtualShopCache(auth.shopId);
  return {
    ok: true,
    photos: await readVirtualShopItemPhotos(pool, auth.itemId),
    caseId: auth.caseId,
    editVersion: nextVersion,
  };
}

function syncTagLabelWithPrice(
  currentTagLabel: string | null,
  priceType: VirtualShopPriceType,
  price: number | null,
  salePrice: number | null
): string | null {
  if (!currentTagLabel || !currentTagLabel.trim()) return currentTagLabel;
  const raw = currentTagLabel.trim();

  if (priceType === "inquire") {
    // Replace "$123/張" or "$123" or "特價 $123" with "查詢"
    if (/(?:特價\s*)?\$[\d,]+(?:\.\d+)?(?:\/[^\s]+)?/.test(raw)) {
      return raw.replace(/(?:特價\s*)?\$[\d,]+(?:\.\d+)?(?:\/[^\s]+)?/, "查詢").slice(0, 120);
    }
    if (raw.includes("查詢")) return raw;
    return `${raw} 查詢`.slice(0, 120);
  }

  const effectiveNum = priceType === "sale" && salePrice != null ? salePrice : price;
  if (effectiveNum == null || !Number.isFinite(effectiveNum) || effectiveNum <= 0) {
    return syncTagLabelWithPrice(raw, "inquire", null, null);
  }
  const formatted = `$${Math.round(effectiveNum) === effectiveNum ? effectiveNum.toLocaleString() : effectiveNum.toLocaleString()}`;

  if (/\$[\d,]+(?:\.\d+)?/.test(raw)) {
    return raw.replace(/\$[\d,]+(?:\.\d+)?/, formatted).slice(0, 120);
  }
  if (raw.includes("查詢")) {
    return raw.replace("查詢", formatted).slice(0, 120);
  }
  return `${raw} ${formatted}`.slice(0, 120);
}

function syncPriceDisplayWithPrice(
  currentPriceDisplay: string | null,
  priceType: VirtualShopPriceType,
  price: number | null,
  salePrice: number | null
): string | null {
  if (priceType === "inquire") return null;
  if (priceType === "sale" && salePrice != null && salePrice > 0) {
    return `特價 $${salePrice.toLocaleString()}`;
  }
  if (priceType === "fixed" && price != null && price > 0) {
    const formatted = `$${price.toLocaleString()}`;
    if (currentPriceDisplay && /\$[\d,]+(?:\.\d+)?/.test(currentPriceDisplay)) {
      return currentPriceDisplay.replace(/\$[\d,]+(?:\.\d+)?/, formatted).slice(0, 120);
    }
    return formatted;
  }
  return null;
}

/**
 * 商戶（僅限自己商店）或超級管理員（全部商店）更新貨品狀態與售價。
 * 售價更新時自動同步 priceDisplay 與 tagLabel，確保詳情、標籤、列表、搜尋及查詢清單小計一致。
 */
function normalizeSubItemPriceText(raw: string): string {
  const t = raw.trim();
  if (!t) return "查詢";
  if (/^\d+(?:\.\d+)?$/.test(t)) {
    const n = Number(t);
    return Number.isFinite(n) && n > 0 ? `$${n.toLocaleString()}` : "查詢";
  }
  return t;
}

function buildCompactTagLabel(params: {
  name: string;
  priceType: VirtualShopPriceType;
  price: number | null;
  salePrice: number | null;
  priceDisplay: string | null;
  subItems?: Array<{ name: string; priceText: string }>;
}): string {
  const cleanName = params.name.trim();
  const shortTitle = cleanName.length > 14 ? cleanName.slice(0, 14) : cleanName;

  if (params.priceType === "dual") {
    if (params.subItems && params.subItems.length > 0) {
      const compact = params.subItems
        .slice(0, 2)
        .map((s) => {
          const sn = s.name.trim();
          const snShort = sn.length > 8 ? sn.slice(0, 8) : sn;
          return `${snShort} ${normalizeSubItemPriceText(s.priceText)}`;
        })
        .join(" ");
      const suffix = params.subItems.length > 2 ? "…" : "";
      const joined = `${compact}${suffix}`.trim();
      return joined.length > 42 ? joined.slice(0, 42) : joined;
    }
    const firstLine = (params.priceDisplay ?? "").split("\n")[0]?.replace(/^[・•\-]\s*/, "").trim() || "";
    if (firstLine) {
      const candidate = firstLine.length > 36 ? `${firstLine.slice(0, 35)}…` : firstLine;
      return candidate;
    }
    return `${shortTitle} 多價`;
  }

  if (params.priceType === "sale" && params.salePrice != null && params.salePrice > 0) {
    return `${shortTitle} 特價$${params.salePrice.toLocaleString()}`;
  }
  if (params.priceType === "fixed" && params.price != null && params.price > 0) {
    return `${shortTitle} $${params.price.toLocaleString()}`;
  }
  return `${shortTitle} 查詢`;
}

export async function merchantUpdateVirtualShopItem(params: {
  itemId: number;
  expectedVersion?: number;
  name?: string;
  infoText?: string | null;
  privateNote?: string | null;
  status?: VirtualShopItemStatus;
  priceType?: "fixed" | "sale" | "inquire" | "dual";
  price?: number | null;
  salePrice?: number | null;
  priceDisplay?: string | null;
  subItems?: Array<{ name: string; priceText: string }>;
  photos?: VirtualShopPhotoInput[];
  user: { id: number; role?: string | null };
}): Promise<
  | {
      ok: true;
      item: {
        id: number;
        name: string;
        infoText: string | null;
        status: VirtualShopItemStatus;
        priceType: VirtualShopPriceType;
        price: number | null;
        salePrice: number | null;
        priceDisplay: string | null;
        tagLabel: string | null;
        isDualPrice: boolean;
        editVersion: number;
      };
      photos?: VirtualShopPhotoRecord[];
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST" | "CONFLICT"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  if (
    params.name === undefined &&
    params.infoText === undefined &&
    params.privateNote === undefined &&
    params.status === undefined &&
    params.priceType === undefined &&
    params.price === undefined &&
    params.salePrice === undefined &&
    params.priceDisplay === undefined &&
    params.subItems === undefined &&
    params.photos === undefined
  ) {
    return { ok: false, code: "BAD_REQUEST", message: "未提供任何更新欄位" };
  }
  if (params.photos !== undefined) {
    const validationError = validateVirtualShopPhotoInputs(params.photos);
    if (validationError) return { ok: false, code: "BAD_REQUEST", message: validationError };
  }

  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, name, infoText, privateNote, editVersion, status, priceType, price, salePrice,
            priceDisplay, tagLabel, isDualPrice
     FROM virtual_shop_items
     WHERE id = ?
     LIMIT 1`,
    [auth.itemId]
  );
  const cur = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!cur) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該貨品" };
  }
  const currentVersion = Number(cur.editVersion ?? 0);
  if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
    return {
      ok: false,
      code: "CONFLICT",
      message: "貨品資料已被其他操作更新，請重新載入再編輯。",
    };
  }

  let nextInfoText: string | null = cur.infoText ? String(cur.infoText) : null;
  if (params.infoText !== undefined) {
    const cleanedInfo = params.infoText == null ? "" : String(params.infoText).trim();
    if (cleanedInfo.length > 4000) {
      return { ok: false, code: "BAD_REQUEST", message: "貨品資訊不可超過 4000 個字元" };
    }
    nextInfoText = cleanedInfo.length > 0 ? cleanedInfo : null;
  }

  let nextName: string = String(cur.name ?? "").trim();
  let nameChanged = false;
  if (params.name !== undefined) {
    const trimmedName = params.name.trim();
    if (!trimmedName) {
      return { ok: false, code: "BAD_REQUEST", message: "貨品標題不可空白" };
    }
    if (trimmedName !== nextName) {
      nextName = trimmedName;
      nameChanged = true;
    }
  }
  let nextPrivateNote: string | null = cur.privateNote != null ? String(cur.privateNote) : null;
  if (params.privateNote !== undefined) {
    const cleanedPrivateNote = params.privateNote == null ? "" : String(params.privateNote).trim();
    if (cleanedPrivateNote.length > 4000) {
      return { ok: false, code: "BAD_REQUEST", message: "私人備註不可超過 4000 個字元" };
    }
    nextPrivateNote = cleanedPrivateNote.length > 0 ? cleanedPrivateNote : null;
  }

  let nextStatus: VirtualShopItemStatus =
    cur.status === "sold" || cur.status === "reserved" ? cur.status : "available";
  if (params.status) {
    nextStatus = params.status;
  }

  let nextPriceType: VirtualShopPriceType =
    cur.priceType === "fixed" || cur.priceType === "sale" || cur.priceType === "dual"
      ? cur.priceType
      : "inquire";
  let nextPrice: number | null = cur.price != null ? Number(cur.price) : null;
  let nextSalePrice: number | null = cur.salePrice != null ? Number(cur.salePrice) : null;
  let nextPriceDisplay: string | null = cur.priceDisplay ? String(cur.priceDisplay) : null;
  let nextTagLabel: string | null = cur.tagLabel ? String(cur.tagLabel) : null;
  let nextIsDualPrice = Number(cur.isDualPrice ?? 0) === 1;

  const priceChanged =
    params.priceType !== undefined ||
    params.price !== undefined ||
    params.salePrice !== undefined ||
    params.priceDisplay !== undefined ||
    params.subItems !== undefined;

  let normalizedSubItems: Array<{ name: string; priceText: string }> | undefined;

  if (priceChanged) {
    const requestedType =
      params.subItems !== undefined
        ? "dual"
        : (params.priceType ?? (nextPriceType === "dual" ? "dual" : nextPriceType));

    if (requestedType === "dual") {
      if (params.subItems !== undefined) {
        const cleaned = params.subItems
          .map((s) => ({ name: s.name.trim(), priceText: normalizeSubItemPriceText(s.priceText) }))
          .filter((s) => s.name.length > 0 || s.priceText.length > 0);
        if (cleaned.length === 0) {
          return { ok: false, code: "BAD_REQUEST", message: "請至少保留一個合併子項" };
        }
        for (const row of cleaned) {
          if (!row.name) {
            return { ok: false, code: "BAD_REQUEST", message: "每個子項必須填寫名稱" };
          }
          if (!row.priceText) {
            return { ok: false, code: "BAD_REQUEST", message: "每個子項必須填寫價錢" };
          }
        }
        normalizedSubItems = cleaned;
        nextPriceDisplay = cleaned.map((row) => `${row.name} ${row.priceText}`).join("\n");
      } else if (params.priceDisplay !== undefined) {
        const rawText = (params.priceDisplay ?? "").trim();
        if (!rawText) {
          return { ok: false, code: "BAD_REQUEST", message: "多價貨品必須填寫價錢文字" };
        }
        nextPriceDisplay = rawText;
      }
      nextPriceType = "dual";
      nextPrice = null;
      nextSalePrice = null;
      nextIsDualPrice = true;
      nextTagLabel = buildCompactTagLabel({
        name: nextName,
        priceType: nextPriceType,
        price: nextPrice,
        salePrice: nextSalePrice,
        priceDisplay: nextPriceDisplay,
        subItems: normalizedSubItems,
      });
    } else if (requestedType === "inquire") {
      nextPriceType = "inquire";
      nextPrice = null;
      nextSalePrice = null;
      nextIsDualPrice = false;
      nextPriceDisplay = syncPriceDisplayWithPrice(nextPriceDisplay, nextPriceType, nextPrice, nextSalePrice);
      nextTagLabel = nameChanged
        ? buildCompactTagLabel({ name: nextName, priceType: nextPriceType, price: nextPrice, salePrice: nextSalePrice, priceDisplay: nextPriceDisplay })
        : syncTagLabelWithPrice(nextTagLabel, nextPriceType, nextPrice, nextSalePrice);
    } else if (requestedType === "fixed") {
      const pVal = params.price !== undefined ? params.price : nextPrice;
      if (pVal == null || !Number.isFinite(pVal) || pVal <= 0) {
        nextPriceType = "inquire";
        nextPrice = null;
        nextSalePrice = null;
        nextIsDualPrice = false;
      } else {
        nextPriceType = "fixed";
        nextPrice = pVal;
        nextSalePrice = null;
        nextIsDualPrice = false;
      }
      nextPriceDisplay = syncPriceDisplayWithPrice(nextPriceDisplay, nextPriceType, nextPrice, nextSalePrice);
      nextTagLabel = nameChanged
        ? buildCompactTagLabel({ name: nextName, priceType: nextPriceType, price: nextPrice, salePrice: nextSalePrice, priceDisplay: nextPriceDisplay })
        : syncTagLabelWithPrice(nextTagLabel, nextPriceType, nextPrice, nextSalePrice);
    } else if (requestedType === "sale") {
      const spVal = params.salePrice !== undefined ? params.salePrice : nextSalePrice;
      const pVal = params.price !== undefined ? params.price : nextPrice;
      if (spVal == null || !Number.isFinite(spVal) || spVal <= 0) {
        return { ok: false, code: "BAD_REQUEST", message: "請輸入有效的特價金額" };
      }
      nextPriceType = "sale";
      nextSalePrice = spVal;
      nextPrice = pVal != null && Number.isFinite(pVal) && pVal > 0 ? pVal : null;
      nextIsDualPrice = false;
      nextPriceDisplay = syncPriceDisplayWithPrice(nextPriceDisplay, nextPriceType, nextPrice, nextSalePrice);
      nextTagLabel = nameChanged
        ? buildCompactTagLabel({ name: nextName, priceType: nextPriceType, price: nextPrice, salePrice: nextSalePrice, priceDisplay: nextPriceDisplay })
        : syncTagLabelWithPrice(nextTagLabel, nextPriceType, nextPrice, nextSalePrice);
    }
  } else if (nameChanged) {
    nextTagLabel = buildCompactTagLabel({
      name: nextName,
      priceType: nextPriceType,
      price: nextPrice,
      salePrice: nextSalePrice,
      priceDisplay: nextPriceDisplay,
    });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [updateRaw]: any = await connection.execute(
      `UPDATE virtual_shop_items
       SET name = ?,
           infoText = ?,
           privateNote = ?,
           status = ?,
           priceType = ?,
           price = ?,
           salePrice = ?,
           priceDisplay = ?,
           tagLabel = ?,
           isDualPrice = ?,
           editVersion = editVersion + 1
       WHERE id = ? AND shopId = ? AND editVersion = ?`,
      [
        nextName,
        nextInfoText,
        nextPrivateNote,
        nextStatus,
        nextPriceType,
        nextPrice,
        nextSalePrice,
        nextPriceDisplay,
        nextTagLabel,
        nextIsDualPrice ? 1 : 0,
        auth.itemId,
        auth.shopId,
        currentVersion,
      ]
    );
    const updateResult = Array.isArray(updateRaw[0]) ? updateRaw[0] : updateRaw;
    if (Number(updateResult?.affectedRows ?? 0) !== 1) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        message: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }

    if (params.photos !== undefined) {
      await persistVirtualShopItemPhotos(connection, auth.itemId, params.photos);
    }

    const originalPrice =
      nextPrice != null && nextPrice > 0
        ? nextPrice
        : nextSalePrice != null && nextSalePrice > 0
          ? nextSalePrice
          : null;
    const promoSets = ["itemName = ?", "originalPrice = ?", "originalPriceDisplay = ?"];
    const promoValues: any[] = [nextName, originalPrice, nextPriceDisplay];
    if (params.photos !== undefined) {
      promoSets.push("firstPhotoUrl = ?");
      promoValues.push(params.photos[0]?.photoUrl ? toVirtualShopCdnUrl(params.photos[0].photoUrl.trim()) : null);
    }
    await connection.execute(
      `UPDATE virtual_shop_promo_queue
       SET ${promoSets.join(", ")}
       WHERE itemId = ? AND status = 'pending'`,
      [...promoValues, auth.itemId]
    );
    await connection.commit();
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    connection.release();
  }

  invalidateVirtualShopCache(auth.shopId);

  return {
    ok: true,
    item: {
      id: auth.itemId,
      name: nextName,
      infoText: nextInfoText,
      status: nextStatus,
      priceType: nextPriceType,
      price: nextPrice,
      salePrice: nextSalePrice,
      priceDisplay: nextPriceDisplay,
      tagLabel: nextTagLabel,
      isDualPrice: nextIsDualPrice,
      editVersion: currentVersion + 1,
    },
    ...(params.photos !== undefined
      ? { photos: await readVirtualShopItemPhotos(pool, auth.itemId) }
      : {}),
  };
}

/**
 * 讀取虛擬商店單件貨品的「私人備註」。
 * 僅限該貨品所屬商戶本人（shop.merchantUserId）或超級管理員（role === "admin"），
 * 其他用戶一律回傳 FORBIDDEN，且永不進入公開快取或公開 API。
 */
export async function getVirtualShopItemPrivateNote(params: {
  itemId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; itemId: number; privateNote: string | null }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "你沒有權限查看此貨品的私人備註"
          : auth.message,
    };
  }

  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT privateNote FROM virtual_shop_items WHERE id = ? LIMIT 1`,
    [auth.itemId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店貨品" };
  }
  const raw = row.privateNote != null ? String(row.privateNote) : null;
  return {
    ok: true,
    itemId: auth.itemId,
    privateNote: raw && raw.length > 0 ? raw : null,
  };
}

/**
 * 儲存／修改／清空虛擬商店單件貨品的「私人備註」。
 * 僅限該貨品所屬商戶本人或超級管理員；不影響貨品狀態、售價或相片。
 */
export async function updateVirtualShopItemPrivateNote(params: {
  itemId: number;
  privateNote: string | null;
  expectedVersion?: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; itemId: number; privateNote: string | null; editVersion: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST" | "CONFLICT"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "你沒有權限編輯此貨品的私人備註"
          : auth.message,
    };
  }

  let normalized: string | null = null;
  if (params.privateNote != null) {
    const str = String(params.privateNote);
    if (str.trim().length > 0) {
      normalized = str.slice(0, 4000);
    }
  }

  const pool = await getRawPool();
  const connection = await pool.getConnection();
  let nextVersion = 0;
  try {
    await connection.beginTransaction();
    const [rowsRaw]: any = await connection.execute(
      `SELECT editVersion FROM virtual_shop_items WHERE id = ? AND shopId = ? FOR UPDATE`,
      [auth.itemId, auth.shopId]
    );
    const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
    if (!row) {
      await connection.rollback();
      return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店貨品" };
    }
    const currentVersion = Number(row.editVersion ?? 0);
    if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        message: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }
    const [updatedRaw]: any = await connection.execute(
      `UPDATE virtual_shop_items
       SET privateNote = ?, editVersion = editVersion + 1
       WHERE id = ? AND shopId = ? AND editVersion = ?`,
      [normalized, auth.itemId, auth.shopId, currentVersion]
    );
    const updated = Array.isArray(updatedRaw[0]) ? updatedRaw[0] : updatedRaw;
    if (Number(updated?.affectedRows ?? 0) !== 1) {
      await connection.rollback();
      return {
        ok: false,
        code: "CONFLICT",
        message: "貨品資料已被其他操作更新，請重新載入再編輯。",
      };
    }
    await connection.commit();
    nextVersion = currentVersion + 1;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Preserve the original error.
    }
    throw error;
  } finally {
    connection.release();
  }
  invalidateVirtualShopCache(auth.shopId);

  return {
    ok: true,
    itemId: auth.itemId,
    privateNote: normalized,
    editVersion: nextVersion,
  };
}

// ─── 虛擬商店訪客通行連結（Guest Pass Links）──────────────────────────────────
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";

export const GUEST_DEVICE_COOKIE_NAME = "vs_guest_dev";

export type GuestLinkErrorCode =
  | "NOT_FOUND"
  | "REVOKED"
  | "EXPIRED"
  | "DEVICE_MISMATCH"
  | "SHOP_DISABLED";

export interface VirtualShopGuestPassInfo {
  id: number;
  shopId: number;
  durationHours: number;
  label: string | null;
  activatedAt: string;
  expiresAt: string;
  remainingSeconds: number;
}

export interface VirtualShopGuestLinkRecord {
  id: number;
  shopId: number;
  token: string;
  durationHours: number;
  label: string | null;
  createdByUserId: number;
  createdAt: string;
  activatedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: "pending" | "active" | "expired" | "revoked";
  remainingSeconds: number | null;
  estimatedExpiresAtIfOpenedNow: string;
}

function parseCookieHeaderValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) {
      const v = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return null;
}

function isHttpsRequest(req: ExpressRequest): boolean {
  if (req.protocol === "https") return true;
  const xf = req.headers["x-forwarded-proto"];
  if (!xf) return false;
  const list = Array.isArray(xf) ? xf : String(xf).split(",");
  return list.some((p) => p.trim().toLowerCase() === "https");
}

function hashGuestDeviceSecret(secret: string): string {
  return crypto.createHash("sha256").update(`vs-guest-dev-v1:${secret}`).digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

function setGuestDeviceCookie(req: ExpressRequest, res: ExpressResponse, secret: string): void {
  res.cookie(GUEST_DEVICE_COOKIE_NAME, secret, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: 365 * 24 * 60 * 60 * 1000,
  });
}

async function assertCanManageVirtualShop(
  shopId: number,
  user: { id: number; role?: string | null }
): Promise<
  | { ok: true; shop: VirtualShopRecord & { merchantIcon: string | null } }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT merchantUserId FROM virtual_shops WHERE id = ? LIMIT 1`,
    [shopId]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)?.[0];
  if (!r) return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店" };
  const merchantUserId = Number(r.merchantUserId);
  if (!canManageVirtualShopItemOwner(merchantUserId, user)) {
    return { ok: false, code: "FORBIDDEN", message: "只有該商戶店主或超級管理員可以管理訪客通行連結" };
  }
  const shop = await getVirtualShopByMerchant(merchantUserId);
  if (!shop) return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店" };
  return { ok: true, shop };
}

function toIsoFromEpochSec(sec: unknown): string | null {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

function mapGuestLinkRow(r: any, nowEpochSec: number): VirtualShopGuestLinkRecord {
  const durationHours = Number(r.durationHours ?? 24);
  const createdEpoch = Number(r.createdEpoch ?? nowEpochSec);
  const activatedEpoch = r.activatedEpoch != null ? Number(r.activatedEpoch) : null;
  const expiresEpoch = r.expiresEpoch != null ? Number(r.expiresEpoch) : null;
  const revokedEpoch = r.revokedEpoch != null ? Number(r.revokedEpoch) : null;

  let status: VirtualShopGuestLinkRecord["status"] = "pending";
  let remainingSeconds: number | null = null;
  if (revokedEpoch != null && revokedEpoch > 0) {
    status = "revoked";
    remainingSeconds = 0;
  } else if (activatedEpoch != null && activatedEpoch > 0 && expiresEpoch != null && expiresEpoch > 0) {
    const rem = Math.max(0, Math.floor(expiresEpoch - nowEpochSec));
    if (rem <= 0) {
      status = "expired";
      remainingSeconds = 0;
    } else {
      status = "active";
      remainingSeconds = rem;
    }
  } else {
    status = "pending";
    remainingSeconds = Math.round(durationHours * 3600);
  }

  return {
    id: Number(r.id),
    shopId: Number(r.shopId),
    token: status === "revoked" || status === "expired" ? "" : String(r.token),
    durationHours,
    label: r.label ? String(r.label) : null,
    createdByUserId: Number(r.createdByUserId),
    createdAt: toIsoFromEpochSec(createdEpoch) || new Date().toISOString(),
    activatedAt: toIsoFromEpochSec(activatedEpoch),
    expiresAt: toIsoFromEpochSec(expiresEpoch),
    revokedAt: toIsoFromEpochSec(revokedEpoch),
    status,
    remainingSeconds,
    estimatedExpiresAtIfOpenedNow: new Date(
      (nowEpochSec + Math.round(durationHours * 3600)) * 1000
    ).toISOString(),
  };
}

export async function createVirtualShopGuestLink(params: {
  shopId: number;
  durationHours: number;
  label?: string | null;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; link: VirtualShopGuestLinkRecord }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) return auth;

  const hours = Number(params.durationHours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 720) {
    return { ok: false, code: "BAD_REQUEST", message: "有效時數必須介乎 0.1 至 720 小時（最多 30 日）" };
  }
  const roundedHours = Math.round(hours * 100) / 100;
  const cleanLabel = params.label ? String(params.label).trim().slice(0, 120) || null : null;
  const token = crypto.randomBytes(24).toString("base64url");

  const pool = await getRawPool();
  const [insertRes]: any = await pool.execute(
    `INSERT INTO virtual_shop_guest_links (shopId, token, durationHours, label, createdByUserId)
     VALUES (?, ?, ?, ?, ?)`,
    [params.shopId, token, roundedHours, cleanLabel, params.user.id]
  );
  const newId = Number(insertRes?.insertId || 0);

  const [rows]: any = await pool.execute(
    `SELECT id, shopId, token, durationHours, label, createdByUserId,
            UNIX_TIMESTAMP(createdAt) AS createdEpoch,
            UNIX_TIMESTAMP(activatedAt) AS activatedEpoch,
            UNIX_TIMESTAMP(expiresAt) AS expiresEpoch,
            UNIX_TIMESTAMP(revokedAt) AS revokedEpoch,
            UNIX_TIMESTAMP(NOW()) AS nowEpoch
     FROM virtual_shop_guest_links
     WHERE id = ?
     LIMIT 1`,
    [newId]
  );
  const row = (Array.isArray(rows[0]) ? rows[0] : rows)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "建立訪客通行連結失敗" };
  }
  return { ok: true, link: mapGuestLinkRow(row, Number(row.nowEpoch || Math.floor(Date.now() / 1000))) };
}

export async function listVirtualShopGuestLinks(params: {
  shopId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; links: VirtualShopGuestLinkRecord[] }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) return auth;

  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, shopId, token, durationHours, label, createdByUserId,
            UNIX_TIMESTAMP(createdAt) AS createdEpoch,
            UNIX_TIMESTAMP(activatedAt) AS activatedEpoch,
            UNIX_TIMESTAMP(expiresAt) AS expiresEpoch,
            UNIX_TIMESTAMP(revokedAt) AS revokedEpoch,
            UNIX_TIMESTAMP(NOW()) AS nowEpoch
     FROM virtual_shop_guest_links
     WHERE shopId = ?
     ORDER BY id DESC
     LIMIT 100`,
    [params.shopId]
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  const fallbackNow = Math.floor(Date.now() / 1000);
  return {
    ok: true,
    links: rows.map((r: any) => mapGuestLinkRow(r, Number(r.nowEpoch || fallbackNow))),
  };
}

export async function revokeVirtualShopGuestLink(params: {
  linkId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; linkId: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT id, shopId FROM virtual_shop_guest_links WHERE id = ? LIMIT 1`,
    [params.linkId]
  );
  const row = (Array.isArray(rows[0]) ? rows[0] : rows)?.[0];
  if (!row) return { ok: false, code: "NOT_FOUND", message: "找不到該訪客通行連結" };

  const auth = await assertCanManageVirtualShop(Number(row.shopId), params.user);
  if (!auth.ok) return auth;

  await pool.execute(
    `UPDATE virtual_shop_guest_links
     SET revokedAt = COALESCE(revokedAt, NOW())
     WHERE id = ?`,
    [params.linkId]
  );
  return { ok: true, linkId: params.linkId };
}

export async function verifyAndBindGuestLink(params: {
  token: string;
  req: ExpressRequest;
  res: ExpressResponse;
  allowActivate: boolean;
}): Promise<
  | {
      ok: true;
      shopId: number;
      merchantUserId: number;
      guestPass: VirtualShopGuestPassInfo;
    }
  | {
      ok: false;
      errorCode: GuestLinkErrorCode;
      message: string;
    }
> {
  await ensureVirtualShopTables();
  const cleanToken = (params.token || "").trim();
  if (!cleanToken || cleanToken.length < 16 || cleanToken.length > 128) {
    return { ok: false, errorCode: "NOT_FOUND", message: "無效的訪客連結" };
  }

  const pool = await getRawPool();
  const fetchRow = async () => {
    const [rows]: any = await pool.execute(
      `SELECT l.id, l.shopId, l.token, l.durationHours, l.label, l.boundDeviceHash,
              UNIX_TIMESTAMP(l.activatedAt) AS activatedEpoch,
              UNIX_TIMESTAMP(l.expiresAt) AS expiresEpoch,
              UNIX_TIMESTAMP(l.revokedAt) AS revokedEpoch,
              UNIX_TIMESTAMP(NOW()) AS nowEpoch,
              vs.merchantUserId, vs.enabled AS shopEnabled
       FROM virtual_shop_guest_links l
       INNER JOIN virtual_shops vs ON vs.id = l.shopId
       WHERE l.token = ?
       LIMIT 1`,
      [cleanToken]
    );
    return (Array.isArray(rows[0]) ? rows[0] : rows)?.[0] ?? null;
  };

  let row = await fetchRow();
  if (!row) {
    return { ok: false, errorCode: "NOT_FOUND", message: "無效的訪客連結" };
  }
  if (row.revokedEpoch != null && Number(row.revokedEpoch) > 0) {
    return { ok: false, errorCode: "REVOKED", message: "連結已被店主撤銷，請聯絡店主" };
  }
  if (Number(row.shopEnabled ?? 0) !== 1) {
    return { ok: false, errorCode: "SHOP_DISABLED", message: "此商戶的虛擬商店目前暫停開放" };
  }

  const existingCookie = parseCookieHeaderValue(params.req.headers.cookie, GUEST_DEVICE_COOKIE_NAME);

  // First open: atomically bind this browser/device and start countdown from NOW()
  if (row.activatedEpoch == null) {
    if (!params.allowActivate) {
      return { ok: false, errorCode: "DEVICE_MISMATCH", message: "已綁定其他裝置" };
    }
    const deviceSecret =
      existingCookie && existingCookie.length >= 16 && existingCookie.length <= 128
        ? existingCookie
        : crypto.randomBytes(24).toString("base64url");
    const deviceHash = hashGuestDeviceSecret(deviceSecret);
    const durationSec = Math.max(60, Math.round(Number(row.durationHours ?? 24) * 3600));
    const ua = String(params.req.headers["user-agent"] || "").slice(0, 255) || null;

    const [updRes]: any = await pool.execute(
      `UPDATE virtual_shop_guest_links
       SET activatedAt = NOW(),
           expiresAt = DATE_ADD(NOW(), INTERVAL ? SECOND),
           boundDeviceHash = ?,
           boundUserAgent = ?
       WHERE id = ? AND activatedAt IS NULL AND revokedAt IS NULL`,
      [durationSec, deviceHash, ua, Number(row.id)]
    );

    if (Number(updRes?.affectedRows ?? 0) === 1) {
      setGuestDeviceCookie(params.req, params.res, deviceSecret);
      row = await fetchRow();
      if (!row || row.activatedEpoch == null || row.expiresEpoch == null) {
        return { ok: false, errorCode: "NOT_FOUND", message: "訪客通行連結啟動失敗" };
      }
      const nowEpoch = Number(row.nowEpoch || Math.floor(Date.now() / 1000));
      const expiresEpoch = Number(row.expiresEpoch);
      const remainingSeconds = Math.max(0, Math.floor(expiresEpoch - nowEpoch));
      return {
        ok: true,
        shopId: Number(row.shopId),
        merchantUserId: Number(row.merchantUserId),
        guestPass: {
          id: Number(row.id),
          shopId: Number(row.shopId),
          durationHours: Number(row.durationHours ?? 24),
          label: row.label ? String(row.label) : null,
          activatedAt: new Date(Number(row.activatedEpoch) * 1000).toISOString(),
          expiresAt: new Date(expiresEpoch * 1000).toISOString(),
          remainingSeconds,
        },
      };
    }
    // Race condition: another device activated milliseconds earlier — re-fetch and enforce binding
    row = await fetchRow();
    if (!row) {
      return { ok: false, errorCode: "NOT_FOUND", message: "無效的訪客連結" };
    }
    if (row.revokedEpoch != null && Number(row.revokedEpoch) > 0) {
      return { ok: false, errorCode: "REVOKED", message: "連結已被店主撤銷，請聯絡店主" };
    }
  }

  // Already activated: server-side expiry + HttpOnly device cookie hash verification
  const nowEpoch = Number(row.nowEpoch || Math.floor(Date.now() / 1000));
  const expiresEpoch = Number(row.expiresEpoch || 0);
  if (expiresEpoch <= nowEpoch) {
    return { ok: false, errorCode: "EXPIRED", message: "連結已過期請聯絡店主" };
  }

  const boundHash = row.boundDeviceHash ? String(row.boundDeviceHash) : "";
  if (!existingCookie || !boundHash) {
    return { ok: false, errorCode: "DEVICE_MISMATCH", message: "已綁定其他裝置" };
  }
  const incomingHash = hashGuestDeviceSecret(existingCookie);
  if (!timingSafeHexEqual(incomingHash, boundHash)) {
    return { ok: false, errorCode: "DEVICE_MISMATCH", message: "已綁定其他裝置" };
  }

  const remainingSeconds = Math.max(0, Math.floor(expiresEpoch - nowEpoch));
  return {
    ok: true,
    shopId: Number(row.shopId),
    merchantUserId: Number(row.merchantUserId),
    guestPass: {
      id: Number(row.id),
      shopId: Number(row.shopId),
      durationHours: Number(row.durationHours ?? 24),
      label: row.label ? String(row.label) : null,
      activatedAt: new Date(Number(row.activatedEpoch) * 1000).toISOString(),
      expiresAt: new Date(expiresEpoch * 1000).toISOString(),
      remainingSeconds,
    },
  };
}

export async function getVirtualShopFullDataForGuest(params: {
  token: string;
  req: ExpressRequest;
  res: ExpressResponse;
}): Promise<
  | {
      ok: true;
      shop: VirtualShopRecord & { merchantIcon: string | null };
      covers: VirtualShopCoverRecord[];
      cases: VirtualShopCaseRecord[];
      unassignedItems: VirtualShopItemRecord[];
      guestPass: VirtualShopGuestPassInfo;
    }
  | { ok: false; errorCode: GuestLinkErrorCode; message: string }
> {
  const verified = await verifyAndBindGuestLink({
    token: params.token,
    req: params.req,
    res: params.res,
    allowActivate: true,
  });
  if (!verified.ok) return verified;

  const data = await getVirtualShopFullData({
    merchantUserId: verified.merchantUserId,
    // Read-only synthetic member context after server-side guest token verification
    user: { id: -1, role: "guest", memberLevel: "vip" },
    lightweight: true,
  });
  if (!data.ok) {
    return { ok: false, errorCode: "SHOP_DISABLED", message: data.message };
  }
  // 記錄訪客連結使用量及當日訪客瀏覽（匿名聚合，不含個資）
  void recordVirtualShopEvent({
    shopId: data.shop.id,
    eventType: "guest_link_use",
    guestLinkId: verified.guestPass.id,
  });
  void recordVirtualShopEvent({
    shopId: data.shop.id,
    eventType: "shop_view",
    guestLinkId: verified.guestPass.id,
  });
  return {
    ok: true,
    shop: data.shop,
    covers: data.covers,
    cases: data.cases,
    unassignedItems: data.unassignedItems,
    guestPass: verified.guestPass,
  };
}

export async function getVirtualShopCaseDetailsForGuest(params: {
  caseId: number;
  token: string;
  req: ExpressRequest;
  res: ExpressResponse;
}): Promise<
  | {
      ok: true;
      details: Record<number, VirtualShopItemDetailPayload>;
    }
  | { ok: false; errorCode: GuestLinkErrorCode; message: string }
> {
  const verified = await verifyAndBindGuestLink({
    token: params.token,
    req: params.req,
    res: params.res,
    allowActivate: false,
  });
  if (!verified.ok) return verified;

  const pool = await getRawPool();
  const [cRows]: any = await pool.execute(
    `SELECT shopId FROM virtual_shop_cases WHERE id = ? LIMIT 1`,
    [params.caseId]
  );
  const cRow = (Array.isArray(cRows[0]) ? cRows[0] : cRows)?.[0];
  if (!cRow || Number(cRow.shopId) !== verified.shopId) {
    return { ok: false, errorCode: "NOT_FOUND", message: "找不到該展櫃" };
  }

  const res = await getVirtualShopCaseDetails({
    caseId: params.caseId,
    user: { id: -1, role: "guest", memberLevel: "vip" },
  });
  if (!res.ok) {
    return { ok: false, errorCode: "SHOP_DISABLED", message: res.message };
  }
  return { ok: true, details: res.details };
}

export async function getVirtualShopItemDetailForGuest(params: {
  itemId: number;
  token: string;
  req: ExpressRequest;
  res: ExpressResponse;
}): Promise<
  | { ok: true; detail: VirtualShopItemDetailPayload }
  | { ok: false; errorCode: GuestLinkErrorCode; message: string }
> {
  const verified = await verifyAndBindGuestLink({
    token: params.token,
    req: params.req,
    res: params.res,
    allowActivate: false,
  });
  if (!verified.ok) return verified;

  const pool = await getRawPool();
  const [iRows]: any = await pool.execute(
    `SELECT shopId FROM virtual_shop_items WHERE id = ? LIMIT 1`,
    [params.itemId]
  );
  const iRow = (Array.isArray(iRows[0]) ? iRows[0] : iRows)?.[0];
  if (!iRow || Number(iRow.shopId) !== verified.shopId) {
    return { ok: false, errorCode: "NOT_FOUND", message: "找不到該貨品" };
  }

  const res = await getVirtualShopItemDetail({
    itemId: params.itemId,
    user: { id: -1, role: "guest", memberLevel: "vip" },
  });
  if (!res.ok) {
    return { ok: false, errorCode: "SHOP_DISABLED", message: res.message };
  }
  return { ok: true, detail: res.detail };
}

function syncCachedItemViewCount(shopId: number, caseId: number | null, itemId: number, viewCount: number): void {
  const shopCache = _shopCasesCache.get(shopId);
  if (shopCache) {
    for (const c of shopCache.cases) {
      const found = c.items.find((it) => it.id === itemId);
      if (found) {
        found.viewCount = viewCount;
        break;
      }
    }
    const uFound = shopCache.unassignedItems.find((it) => it.id === itemId);
    if (uFound) uFound.viewCount = viewCount;
  }
  if (caseId != null) {
    const caseCache = _caseDetailsCache.get(caseId);
    if (caseCache?.details[itemId]) {
      caseCache.details[itemId].viewCount = viewCount;
    }
  }
  const itemCache = _itemDetailCache.get(itemId);
  if (itemCache) {
    itemCache.detail.viewCount = viewCount;
  }
}

/**
 * 檢查觀看者是否屬「不計入貨品瀏覽次數」角色（該商店擁有商戶或超級管理員）。
 * 此判斷必須在 server 端強制執行，不依賴前端。
 */
export function isExcludedFromVirtualShopItemViewCount(
  merchantUserId: number,
  user?: { id: number; role?: string | null } | null
): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.id > 0 && user.id === merchantUserId) return true;
  return false;
}

/**
 * 原子遞增虛擬商店單件貨品瀏覽次數（+1），並同步更新伺服器記憶體快取。
 * 規則（server 端強制）：
 * - 擁有該虛擬商店的商戶（user.id === shop.merchantUserId）打開詳情：不增加 viewCount，回傳現有次數。
 * - 超級管理員（user.role === "admin"）打開任何商戶貨品詳情：不增加 viewCount，回傳現有次數。
 * - 顧客（已登入非店主用戶，包括其他商戶瀏覽別人的商店）及有效訪客通行證訪客：原子 +1。
 * 絕不讀取或回傳私人備註等敏感資料。
 */
export async function recordVirtualShopItemView(params: {
  itemId: number;
  user: { id: number; role?: string | null; memberLevel?: string | null };
}): Promise<
  | { ok: true; itemId: number; viewCount: number; incremented: boolean }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT i.id, i.shopId, i.caseId, i.viewCount, vs.merchantUserId
     FROM virtual_shop_items i
     INNER JOIN virtual_shops vs ON vs.id = i.shopId
     WHERE i.id = ?
     LIMIT 1`,
    [params.itemId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該虛擬商店貨品" };
  }

  const merchantUserId = Number(row.merchantUserId);
  const shop = await getVirtualShopByMerchant(merchantUserId);
  if (!shop || !canMemberAccessShop(shop, params.user)) {
    return { ok: false, code: "FORBIDDEN", message: "你目前的會員權限暫未能查看此貨品" };
  }

  if (isExcludedFromVirtualShopItemViewCount(merchantUserId, params.user)) {
    const currentViewCount = Number(row.viewCount ?? 0);
    syncCachedItemViewCount(
      Number(row.shopId),
      row.caseId != null ? Number(row.caseId) : null,
      params.itemId,
      currentViewCount
    );
    return { ok: true, itemId: params.itemId, viewCount: currentViewCount, incremented: false };
  }

  await pool.execute(
    `UPDATE virtual_shop_items SET viewCount = COALESCE(viewCount, 0) + 1 WHERE id = ?`,
    [params.itemId]
  );
  const [afterRaw]: any = await pool.execute(
    `SELECT viewCount FROM virtual_shop_items WHERE id = ? LIMIT 1`,
    [params.itemId]
  );
  const afterRow = (Array.isArray(afterRaw[0]) ? afterRaw[0] : afterRaw)?.[0];
  const viewCount = Number(afterRow?.viewCount ?? 1);

  syncCachedItemViewCount(
    Number(row.shopId),
    row.caseId != null ? Number(row.caseId) : null,
    params.itemId,
    viewCount
  );

  return { ok: true, itemId: params.itemId, viewCount, incremented: true };
}

export async function recordVirtualShopItemViewForGuest(params: {
  itemId: number;
  token: string;
  req: ExpressRequest;
  res: ExpressResponse;
  viewerUser?: { id: number; role?: string | null } | null;
}): Promise<
  | { ok: true; itemId: number; viewCount: number; incremented: boolean }
  | { ok: false; errorCode: GuestLinkErrorCode; message: string }
> {
  const verified = await verifyAndBindGuestLink({
    token: params.token,
    req: params.req,
    res: params.res,
    allowActivate: false,
  });
  if (!verified.ok) return verified;

  const pool = await getRawPool();
  const [iRows]: any = await pool.execute(
    `SELECT i.shopId, vs.merchantUserId
     FROM virtual_shop_items i
     INNER JOIN virtual_shops vs ON vs.id = i.shopId
     WHERE i.id = ?
     LIMIT 1`,
    [params.itemId]
  );
  const iRow = (Array.isArray(iRows[0]) ? iRows[0] : iRows)?.[0];
  if (!iRow || Number(iRow.shopId) !== verified.shopId) {
    return { ok: false, errorCode: "NOT_FOUND", message: "找不到該貨品" };
  }

  const merchantUserId = Number(iRow.merchantUserId);
  const effectiveUser =
    params.viewerUser && isExcludedFromVirtualShopItemViewCount(merchantUserId, params.viewerUser)
      ? { id: params.viewerUser.id, role: params.viewerUser.role, memberLevel: "vip" }
      : { id: -1, role: "guest", memberLevel: "vip" };

  const res = await recordVirtualShopItemView({
    itemId: params.itemId,
    user: effectiveUser,
  });
  if (!res.ok) {
    return { ok: false, errorCode: "SHOP_DISABLED", message: res.message };
  }
  return res;
}

/**
 * 超級管理員重置虛擬商店貨品瀏覽次數為 0，並立即清除伺服器快取。
 * 回傳重置前統計以便留存紀錄。
 */
export async function adminResetVirtualShopViewCounts(params?: {
  shopId?: number;
}): Promise<{
  ok: true;
  totalItems: number;
  nonZeroItems: number;
  previousTotalViews: number;
}> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const whereClause = params?.shopId != null ? `WHERE shopId = ?` : ``;
  const queryParams = params?.shopId != null ? [params.shopId] : [];

  const [beforeRaw]: any = await pool.execute(
    `SELECT COUNT(*) AS totalItems,
            SUM(CASE WHEN COALESCE(viewCount, 0) > 0 THEN 1 ELSE 0 END) AS nonZeroItems,
            COALESCE(SUM(COALESCE(viewCount, 0)), 0) AS previousTotalViews
     FROM virtual_shop_items
     ${whereClause}`,
    queryParams
  );
  const beforeRow = (Array.isArray(beforeRaw[0]) ? beforeRaw[0] : beforeRaw)?.[0];

  await pool.execute(
    `UPDATE virtual_shop_items SET viewCount = 0 ${whereClause}`,
    queryParams
  );

  invalidateVirtualShopCache(params?.shopId);

  return {
    ok: true,
    totalItems: Number(beforeRow?.totalItems ?? 0),
    nonZeroItems: Number(beforeRow?.nonZeroItems ?? 0),
    previousTotalViews: Number(beforeRow?.previousTotalViews ?? 0),
  };
}

/**
 * 商戶本人或超級管理員批量更新展櫃名稱與顯示排序。
 * 權限由 server 端透過 assertCanManageVirtualShop 強制執行。
 */
export async function updateVirtualShopCases(params: {
  shopId: number;
  cases: Array<{ id: number; title: string; isOpen?: boolean; displayLayout?: VirtualShopCaseLayout }>;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; cases: Array<{ id: number; title: string; sortOrder: number; manualSortLocked: boolean; isOpen: boolean; displayLayout: VirtualShopCaseLayout }> }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "只有該商戶店主或超級管理員可以編輯展櫃名稱及排序"
          : auth.message,
    };
  }

  if (!Array.isArray(params.cases) || params.cases.length === 0) {
    return { ok: false, code: "BAD_REQUEST", message: "請提供至少一個展櫃資料" };
  }

  const normalized: Array<{
    id: number;
    title: string;
    isOpen?: boolean;
    displayLayout?: VirtualShopCaseLayout;
  }> = [];
  const seenIds = new Set<number>();
  for (const c of params.cases) {
    const id = Number(c.id);
    if (!Number.isInteger(id) || id <= 0) {
      return { ok: false, code: "BAD_REQUEST", message: "展櫃編號無效" };
    }
    if (seenIds.has(id)) {
      return { ok: false, code: "BAD_REQUEST", message: "展櫃清單包含重複編號" };
    }
    seenIds.add(id);

    const trimmed = String(c.title ?? "").trim();
    if (trimmed.length === 0) {
      return { ok: false, code: "BAD_REQUEST", message: "展櫃名稱不可為空白" };
    }
    if (trimmed.length > 120) {
      return { ok: false, code: "BAD_REQUEST", message: "展櫃名稱最多 120 個字元" };
    }
    normalized.push({
      id,
      title: trimmed,
      isOpen: typeof c.isOpen === "boolean" ? c.isOpen : undefined,
      displayLayout: c.displayLayout ? normalizeVirtualShopCaseLayout(c.displayLayout) : undefined,
    });
  }

  const pool = await getRawPool();
  const [existingRaw]: any = await pool.execute(
    `SELECT id, isOpen, displayLayout FROM virtual_shop_cases WHERE shopId = ?`,
    [params.shopId]
  );
  const existingRows = (Array.isArray(existingRaw[0]) ? existingRaw[0] : existingRaw) || [];
  const validCases = new Map<number, any>(existingRows.map((r: any) => [Number(r.id), r]));

  for (const c of normalized) {
    if (!validCases.has(c.id)) {
      return { ok: false, code: "FORBIDDEN", message: "包含不屬於此虛擬商店的展櫃" };
    }
  }

  const updated: Array<{
    id: number;
    title: string;
    sortOrder: number;
    manualSortLocked: boolean;
    isOpen: boolean;
    displayLayout: VirtualShopCaseLayout;
  }> = [];
  for (let idx = 0; idx < normalized.length; idx++) {
    const item = normalized[idx];
    const existing = validCases.get(item.id);
    const sortOrder = idx + 1;
    await pool.execute(
      `UPDATE virtual_shop_cases
       SET title = ?, sortOrder = ?, manualSortLocked = 1,
           isOpen = ?, displayLayout = ?
       WHERE id = ? AND shopId = ?`,
      [
        item.title,
        sortOrder,
        item.isOpen === undefined ? Number(existing.isOpen ?? 1) : (item.isOpen ? 1 : 0),
        item.displayLayout ?? normalizeVirtualShopCaseLayout(existing.displayLayout),
        item.id,
        params.shopId,
      ]
    );
    updated.push({
      id: item.id,
      title: item.title,
      sortOrder,
      manualSortLocked: true,
      isOpen: item.isOpen ?? Number(existing.isOpen ?? 1) === 1,
      displayLayout: item.displayLayout ?? normalizeVirtualShopCaseLayout(existing.displayLayout),
    });
  }

  invalidateVirtualShopCache(params.shopId);

  return { ok: true, cases: updated };
}

function resolveVirtualShopS3Key(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/vs-media/")) {
    return trimmed.slice("/vs-media/".length);
  }
  const fromExtract = extractS3KeyFromUrl(trimmed);
  if (fromExtract) return fromExtract;
  return null;
}

/**
 * 永久刪除展櫃及其全部貨品、媒體（保護共用 S3 物件不誤刪）及收藏／事件殘留引用
 * 僅限擁有商戶或超級管理員；必須 server 端一字不差核對 confirmName。
 */
export async function deleteVirtualShopCase(params: {
  shopId: number;
  caseId: number;
  confirmName: string;
  user: { id: number; role?: string | null };
}): Promise<
  | {
      ok: true;
      deletedCaseId: number;
      deletedItemIds: number[];
      deletedItemCount: number;
      deletedS3Keys: string[];
      skippedSharedS3Keys: string[];
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  await ensureVirtualShopTables();
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "只有該商戶店主或超級管理員可以永久刪除展櫃"
          : auth.message,
    };
  }

  const pool = await getRawPool();
  const [caseRowsRaw]: any = await pool.execute(
    `SELECT id, shopId, title, wideImageUrl FROM virtual_shop_cases WHERE id = ? AND shopId = ? LIMIT 1`,
    [params.caseId, params.shopId]
  );
  const caseRow = (Array.isArray(caseRowsRaw[0]) ? caseRowsRaw[0] : caseRowsRaw)?.[0];
  if (!caseRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到指定的展櫃" };
  }

  const exactTitle = String(caseRow.title);
  if (String(params.confirmName) !== exactTitle) {
    return {
      ok: false,
      code: "BAD_REQUEST",
      message: "輸入的展櫃名稱與實際名稱不一致，請一字不差輸入完整名稱",
    };
  }

  // 1. 收集該展櫃下所有貨品與媒體 URL
  const [itemRowsRaw]: any = await pool.execute(
    `SELECT id, videoUrl, videoPosterUrl FROM virtual_shop_items WHERE caseId = ? AND shopId = ?`,
    [params.caseId, params.shopId]
  );
  const itemRows = (Array.isArray(itemRowsRaw[0]) ? itemRowsRaw[0] : itemRowsRaw) || [];
  const itemIds: number[] = itemRows.map((r: any) => Number(r.id));

  const candidateMediaUrls = new Set<string>();
  if (caseRow.wideImageUrl) candidateMediaUrls.add(String(caseRow.wideImageUrl));
  for (const r of itemRows) {
    if (r.videoUrl) candidateMediaUrls.add(String(r.videoUrl));
    if (r.videoPosterUrl) candidateMediaUrls.add(String(r.videoPosterUrl));
  }

  if (itemIds.length > 0) {
    const ph = itemIds.map(() => "?").join(",");
    const [photoRowsRaw]: any = await pool.execute(
      `SELECT photoUrl FROM virtual_shop_item_photos WHERE itemId IN (${ph})`,
      itemIds
    );
    const photoRows = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw) || [];
    for (const p of photoRows) {
      if (p.photoUrl) candidateMediaUrls.add(String(p.photoUrl));
    }

    // 2. 清除收藏、事件、貨品相片及貨品紀錄
    await pool.execute(`DELETE FROM virtual_shop_favorites WHERE itemId IN (${ph})`, itemIds);
    await pool.execute(
      `DELETE FROM virtual_shop_events WHERE shopId = ? AND (caseId = ? OR itemId IN (${ph}))`,
      [params.shopId, params.caseId, ...itemIds]
    );
    await pool.execute(`DELETE FROM virtual_shop_item_photos WHERE itemId IN (${ph})`, itemIds);
    await pool.execute(`DELETE FROM virtual_shop_items WHERE caseId = ? AND shopId = ?`, [
      params.caseId,
      params.shopId,
    ]);
  } else {
    await pool.execute(`DELETE FROM virtual_shop_events WHERE shopId = ? AND caseId = ?`, [
      params.shopId,
      params.caseId,
    ]);
  }

  // 3. 刪除展櫃本身（不動其餘展櫃的 sortOrder 與 manualSortLocked）
  await pool.execute(`DELETE FROM virtual_shop_cases WHERE id = ? AND shopId = ?`, [
    params.caseId,
    params.shopId,
  ]);

  // 4. 安全清理 S3 媒體：只刪除「不再被任何其他展櫃／貨品／封面共用」的 S3 物件
  const deletedS3Keys: string[] = [];
  const skippedSharedS3Keys: string[] = [];
  const checkedKeys = new Set<string>();

  for (const rawUrl of Array.from(candidateMediaUrls)) {
    const s3Key = resolveVirtualShopS3Key(rawUrl);
    if (!s3Key || checkedKeys.has(s3Key)) continue;
    checkedKeys.add(s3Key);

    const likePattern = `%${s3Key}`;
    const [[cRefRaw], [pRefRaw], [vRefRaw], [covRefRaw]]: any = await Promise.all([
      pool.execute(`SELECT COUNT(*) AS cnt FROM virtual_shop_cases WHERE wideImageUrl = ? OR wideImageUrl LIKE ?`, [rawUrl, likePattern]),
      pool.execute(`SELECT COUNT(*) AS cnt FROM virtual_shop_item_photos WHERE photoUrl = ? OR photoUrl LIKE ?`, [rawUrl, likePattern]),
      pool.execute(
        `SELECT COUNT(*) AS cnt FROM virtual_shop_items WHERE videoUrl = ? OR videoUrl LIKE ? OR videoPosterUrl = ? OR videoPosterUrl LIKE ?`,
        [rawUrl, likePattern, rawUrl, likePattern]
      ),
      pool.execute(`SELECT COUNT(*) AS cnt FROM virtual_shop_covers WHERE imageUrl = ? OR imageUrl LIKE ?`, [rawUrl, likePattern]),
    ]);
    const refCount =
      Number((Array.isArray(cRefRaw[0]) ? cRefRaw[0] : cRefRaw)?.[0]?.cnt ?? 0) +
      Number((Array.isArray(pRefRaw[0]) ? pRefRaw[0] : pRefRaw)?.[0]?.cnt ?? 0) +
      Number((Array.isArray(vRefRaw[0]) ? vRefRaw[0] : vRefRaw)?.[0]?.cnt ?? 0) +
      Number((Array.isArray(covRefRaw[0]) ? covRefRaw[0] : covRefRaw)?.[0]?.cnt ?? 0);

    if (refCount > 0) {
      skippedSharedS3Keys.push(s3Key);
      continue;
    }
    try {
      await storageDelete(s3Key);
      deletedS3Keys.push(s3Key);
    } catch {
      // S3 刪除失敗不阻斷資料庫刪除結果
    }
  }

  invalidateVirtualShopCache(params.shopId);

  return {
    ok: true,
    deletedCaseId: params.caseId,
    deletedItemIds: itemIds,
    deletedItemCount: itemIds.length,
    deletedS3Keys,
    skippedSharedS3Keys,
  };
}

/**
 * 查詢商店所有封面圖（預設封面置前）
 */
export async function listVirtualShopCovers(shopId: number): Promise<VirtualShopCoverRecord[]> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, shopId, imageUrl, isDefault, sortOrder, createdAt
     FROM virtual_shop_covers
     WHERE shopId = ?
     ORDER BY isDefault DESC, sortOrder ASC, id ASC`,
    [shopId]
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  return rows.map((c: any) => ({
    id: Number(c.id),
    shopId: Number(c.shopId),
    imageUrl: toVirtualShopCdnUrl(String(c.imageUrl)),
    isDefault: Boolean(c.isDefault),
    sortOrder: Number(c.sortOrder ?? 0),
    createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
  }));
}

/**
 * 商戶本人或超級管理員上載商店封面圖（自動以 Sharp 壓縮縮放至最闊 1600px JPEG 並存 S3）
 */
export async function uploadVirtualShopCover(params: {
  shopId: number;
  imageBase64: string;
  setAsDefault?: boolean;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; cover: VirtualShopCoverRecord; covers: VirtualShopCoverRecord[] }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  await ensureVirtualShopTables();
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "只有該商戶店主或超級管理員可以管理商店封面圖"
          : auth.message,
    };
  }

  const raw = String(params.imageBase64 || "").trim();
  const b64 = raw.includes(",") ? raw.split(",").pop() || "" : raw;
  if (!b64) {
    return { ok: false, code: "BAD_REQUEST", message: "請提供有效的圖片資料" };
  }
  const inputBuf = Buffer.from(b64, "base64");
  if (inputBuf.length < 16 || inputBuf.length > 15 * 1024 * 1024) {
    return { ok: false, code: "BAD_REQUEST", message: "圖片大小須介乎 16B 至 15MB 之間" };
  }

  let outputBuf: Buffer;
  try {
    outputBuf = await sharp(inputBuf)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer();
  } catch {
    return { ok: false, code: "BAD_REQUEST", message: "無法解析圖片，請上載 JPG、PNG 或 WebP 圖片" };
  }

  const pool = await getRawPool();
  const [shopRowsRaw]: any = await pool.execute(
    `SELECT merchantUserId FROM virtual_shops WHERE id = ? LIMIT 1`,
    [params.shopId]
  );
  const shopRows = (Array.isArray(shopRowsRaw[0]) ? shopRowsRaw[0] : shopRowsRaw) || [];
  const merchantUserId = Number(shopRows?.[0]?.merchantUserId ?? params.user.id);

  const hash = crypto.randomBytes(4).toString("hex");
  const s3Key = `virtual-shop/${merchantUserId}/covers/cover_${Date.now()}_${hash}.jpg`;
  const { url: s3Url } = await storagePut(s3Key, outputBuf, "image/jpeg");

  const [existingRaw]: any = await pool.execute(
    `SELECT COUNT(*) AS cnt, COALESCE(MAX(sortOrder), 0) AS maxSort FROM virtual_shop_covers WHERE shopId = ?`,
    [params.shopId]
  );
  const existingRow = (Array.isArray(existingRaw[0]) ? existingRaw[0] : existingRaw)?.[0];
  const existingCount = Number(existingRow?.cnt ?? 0);
  const nextSort = Number(existingRow?.maxSort ?? 0) + 1;
  const makeDefault = existingCount === 0 || Boolean(params.setAsDefault);

  if (makeDefault) {
    await pool.execute(`UPDATE virtual_shop_covers SET isDefault = 0 WHERE shopId = ?`, [params.shopId]);
  }
  const [ins]: any = await pool.execute(
    `INSERT INTO virtual_shop_covers (shopId, imageUrl, isDefault, sortOrder) VALUES (?, ?, ?, ?)`,
    [params.shopId, s3Url, makeDefault ? 1 : 0, nextSort]
  );
  const insertedId = Number((Array.isArray(ins) ? ins[0] : ins)?.insertId ?? 0);

  if (makeDefault) {
    await pool.execute(`UPDATE virtual_shops SET introPosterUrl = ? WHERE id = ?`, [s3Url, params.shopId]);
  }

  invalidateVirtualShopCache(params.shopId);
  const covers = await listVirtualShopCovers(params.shopId);
  const cover = covers.find((c) => c.id === insertedId) ?? covers[0];
  return { ok: true, cover, covers };
}

/**
 * 商戶本人或超級管理員設定預設封面圖
 */
export async function setDefaultVirtualShopCover(params: {
  shopId: number;
  coverId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; covers: VirtualShopCoverRecord[] }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "只有該商戶店主或超級管理員可以設定預設封面圖"
          : auth.message,
    };
  }

  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, imageUrl FROM virtual_shop_covers WHERE id = ? AND shopId = ? LIMIT 1`,
    [params.coverId, params.shopId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該封面圖" };
  }

  await pool.execute(`UPDATE virtual_shop_covers SET isDefault = 0 WHERE shopId = ?`, [params.shopId]);
  await pool.execute(`UPDATE virtual_shop_covers SET isDefault = 1 WHERE id = ? AND shopId = ?`, [
    params.coverId,
    params.shopId,
  ]);
  await pool.execute(`UPDATE virtual_shops SET introPosterUrl = ? WHERE id = ?`, [
    String(row.imageUrl),
    params.shopId,
  ]);

  invalidateVirtualShopCache(params.shopId);
  const covers = await listVirtualShopCovers(params.shopId);
  return { ok: true, covers };
}

/**
 * 商戶本人或超級管理員刪除封面圖（刪除預設封面時自動改以另一張為預設，並清理 S3 物件）
 */
export async function deleteVirtualShopCover(params: {
  shopId: number;
  coverId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; covers: VirtualShopCoverRecord[]; deletedS3Key: string | null }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "只有該商戶店主或超級管理員可以刪除封面圖"
          : auth.message,
    };
  }

  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, imageUrl, isDefault FROM virtual_shop_covers WHERE id = ? AND shopId = ? LIMIT 1`,
    [params.coverId, params.shopId]
  );
  const target = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!target) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該封面圖" };
  }

  await pool.execute(`DELETE FROM virtual_shop_covers WHERE id = ? AND shopId = ?`, [
    params.coverId,
    params.shopId,
  ]);

  if (Boolean(target.isDefault)) {
    const [nextRaw]: any = await pool.execute(
      `SELECT id, imageUrl FROM virtual_shop_covers WHERE shopId = ? ORDER BY sortOrder ASC, id ASC LIMIT 1`,
      [params.shopId]
    );
    const nextRow = (Array.isArray(nextRaw[0]) ? nextRaw[0] : nextRaw)?.[0];
    if (nextRow) {
      await pool.execute(`UPDATE virtual_shop_covers SET isDefault = 1 WHERE id = ?`, [Number(nextRow.id)]);
      await pool.execute(`UPDATE virtual_shops SET introPosterUrl = ? WHERE id = ?`, [
        String(nextRow.imageUrl),
        params.shopId,
      ]);
    } else {
      await pool.execute(`UPDATE virtual_shops SET introPosterUrl = NULL WHERE id = ?`, [params.shopId]);
    }
  }

  // 安全清理 S3 物件（僅限 covers/ 目錄下的上載檔案，避免誤刪舊版共用入店封面）
  let deletedS3Key: string | null = null;
  const key = extractS3KeyFromUrl(String(target.imageUrl));
  if (key && key.includes("/covers/")) {
    try {
      await storageDelete(key);
      deletedS3Key = key;
    } catch {
      /* ignore best-effort cleanup */
    }
  }

  invalidateVirtualShopCache(params.shopId);
  const covers = await listVirtualShopCovers(params.shopId);
  return { ok: true, covers, deletedS3Key };
}

/**
 * 供 server 端 OG meta 注入使用（不需登入即可讀取公開店名、展櫃／貨品數及指定／預設封面 S3 絕對網址）
 */
function toAbsoluteOgImageUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  if (rawUrl.startsWith("/vs-media/")) {
    const bucket = process.env.S3_BUCKET || "bb-coin-shop-images-2026";
    const region = process.env.S3_REGION || "ap-southeast-1";
    return `https://${bucket}.s3.${region}.amazonaws.com/${rawUrl.slice("/vs-media/".length)}`;
  }
  return rawUrl;
}

function formatOgItemPrice(item: {
  priceType?: string | null;
  price?: number | string | null;
  salePrice?: number | string | null;
  priceDisplay?: string | null;
}): string {
  const sp = item.salePrice != null ? Number(item.salePrice) : null;
  const p = item.price != null ? Number(item.price) : null;
  if (item.priceType === "sale" && sp != null && Number.isFinite(sp) && sp > 0) {
    return `特價 HKD$${sp.toLocaleString("en-US")}`;
  }
  if (item.priceDisplay && String(item.priceDisplay).trim()) {
    return String(item.priceDisplay).trim();
  }
  if (p != null && Number.isFinite(p) && p > 0) {
    return `HKD$${p.toLocaleString("en-US")}`;
  }
  return "價錢請查詢";
}

export async function getVirtualShopOgData(params: {
  merchantUserId: number;
  coverId?: number | null;
  itemId?: number | null;
}): Promise<{
  shopName: string;
  merchantUserId: number;
  caseCount: number;
  itemCount: number;
  coverUrl: string | null;
  matchedCoverId: number | null;
  itemOg: {
    itemId: number;
    name: string;
    priceLabel: string;
    imageUrl: string | null;
  } | null;
} | null> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [shopRowsRaw]: any = await pool.execute(
    `SELECT id, merchantUserId, shopName, introPosterUrl FROM virtual_shops WHERE merchantUserId = ? LIMIT 1`,
    [params.merchantUserId]
  );
  const shopRow = (Array.isArray(shopRowsRaw[0]) ? shopRowsRaw[0] : shopRowsRaw)?.[0];
  if (!shopRow) return null;

  const shopId = Number(shopRow.id);
  const [[cntCaseRaw], [cntItemRaw], [coverRowsRaw]]: any = await Promise.all([
    pool.execute(`SELECT COUNT(*) AS cnt FROM virtual_shop_cases WHERE shopId = ?`, [shopId]),
    pool.execute(`SELECT COUNT(*) AS cnt FROM virtual_shop_items WHERE shopId = ?`, [shopId]),
    pool.execute(
      `SELECT id, imageUrl, isDefault FROM virtual_shop_covers WHERE shopId = ? ORDER BY isDefault DESC, sortOrder ASC, id ASC`,
      [shopId]
    ),
  ]);
  const caseCount = Number((Array.isArray(cntCaseRaw[0]) ? cntCaseRaw[0] : cntCaseRaw)?.[0]?.cnt ?? 0);
  const itemCount = Number((Array.isArray(cntItemRaw[0]) ? cntItemRaw[0] : cntItemRaw)?.[0]?.cnt ?? 0);
  const coverRows = (Array.isArray(coverRowsRaw[0]) ? coverRowsRaw[0] : coverRowsRaw) || [];

  let chosenRow: any = null;
  let matchedCoverId: number | null = null;
  if (params.coverId && Number.isInteger(params.coverId) && params.coverId > 0) {
    chosenRow = coverRows.find((r: any) => Number(r.id) === params.coverId) ?? null;
    if (chosenRow) matchedCoverId = Number(chosenRow.id);
  }
  if (!chosenRow) {
    chosenRow = coverRows.find((r: any) => Boolean(r.isDefault)) ?? coverRows[0] ?? null;
  }

  const rawUrl: string | null = chosenRow?.imageUrl
    ? String(chosenRow.imageUrl)
    : shopRow.introPosterUrl
      ? String(shopRow.introPosterUrl)
      : null;
  const absoluteUrl = toAbsoluteOgImageUrl(rawUrl);

  // 若分享連結帶 ?item={id}，優先以該貨品的第一張相片、品名與價錢作為 OG preview
  let itemOg: { itemId: number; name: string; priceLabel: string; imageUrl: string | null } | null = null;
  if (params.itemId && Number.isInteger(params.itemId) && params.itemId > 0) {
    const [itemRowsRaw]: any = await pool.execute(
      `SELECT i.id, i.name, i.priceType, i.price, i.salePrice, i.priceDisplay, c.wideImageUrl
       FROM virtual_shop_items i
       LEFT JOIN virtual_shop_cases c ON c.id = i.caseId
       WHERE i.id = ? AND i.shopId = ?
       LIMIT 1`,
      [params.itemId, shopId]
    );
    const itemRow = (Array.isArray(itemRowsRaw[0]) ? itemRowsRaw[0] : itemRowsRaw)?.[0];
    if (itemRow) {
      const [photoRowsRaw]: any = await pool.execute(
        `SELECT photoUrl FROM virtual_shop_item_photos WHERE itemId = ? ORDER BY sortOrder ASC, id ASC LIMIT 1`,
        [Number(itemRow.id)]
      );
      const firstPhoto = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw)?.[0];
      const itemImgRaw = firstPhoto?.photoUrl
        ? String(firstPhoto.photoUrl)
        : itemRow.wideImageUrl
          ? String(itemRow.wideImageUrl)
          : null;
      itemOg = {
        itemId: Number(itemRow.id),
        name: String(itemRow.name),
        priceLabel: formatOgItemPrice(itemRow),
        imageUrl: toAbsoluteOgImageUrl(itemImgRaw),
      };
    }
  }

  return {
    shopName: String(shopRow.shopName),
    merchantUserId: Number(shopRow.merchantUserId),
    caseCount,
    itemCount,
    coverUrl: absoluteUrl,
    matchedCoverId,
    itemOg,
  };
}

function makeAnonVisitorKey(prefix: "member" | "guest", rawId: string | number): string {
  const hash = crypto.createHash("sha256").update(`${prefix}:${rawId}`).digest("hex").slice(0, 16);
  return `${prefix}:${hash}`;
}

/**
 * 記錄虛擬商店聚合分析事件（不儲存姓名、電話、IP 等個資；自動排除商戶店主及超級管理員自身瀏覽）
 */
export async function recordVirtualShopEvent(params: {
  shopId: number;
  eventType: "shop_view" | "case_view" | "item_view" | "guest_link_use" | "inquiry_add";
  user?: { id: number; role?: string | null } | null;
  guestToken?: string | null;
  guestLinkId?: number | null;
  caseId?: number | null;
  itemId?: number | null;
}): Promise<{ recorded: boolean }> {
  try {
    await ensureVirtualShopTables();
    const pool = await getRawPool();
    const [shopRowsRaw]: any = await pool.execute(
      `SELECT id, merchantUserId FROM virtual_shops WHERE id = ? LIMIT 1`,
      [params.shopId]
    );
    const shopRow = (Array.isArray(shopRowsRaw[0]) ? shopRowsRaw[0] : shopRowsRaw)?.[0];
    if (!shopRow) return { recorded: false };

    let visitorType: "member" | "guest" | null = null;
    let visitorKey: string | null = null;
    let resolvedGuestLinkId: number | null = params.guestLinkId ?? null;

    if (params.user && params.user.id > 0) {
      // 商戶店主及超級管理員自身瀏覽不計入訪客、展櫃、貨品或查詢統計
      const role = String(params.user.role || "").toLowerCase();
      if (role === "admin" || Number(params.user.id) === Number(shopRow.merchantUserId)) {
        return { recorded: false };
      }
      visitorType = "member";
      visitorKey = makeAnonVisitorKey("member", params.user.id);
    } else if (params.guestToken || resolvedGuestLinkId) {
      if (!resolvedGuestLinkId && params.guestToken) {
        const [glRaw]: any = await pool.execute(
          `SELECT id FROM virtual_shop_guest_links WHERE token = ? AND shopId = ? LIMIT 1`,
          [params.guestToken, params.shopId]
        );
        const glRow = (Array.isArray(glRaw[0]) ? glRaw[0] : glRaw)?.[0];
        if (glRow) resolvedGuestLinkId = Number(glRow.id);
      }
      if (!resolvedGuestLinkId) return { recorded: false };
      visitorType = "guest";
      visitorKey = makeAnonVisitorKey("guest", resolvedGuestLinkId);
    } else {
      return { recorded: false };
    }

    // 每日去重 shop_view，避免前端 re-render 或短時間重載重複累計當日訪客
    if (params.eventType === "shop_view") {
      const [dupRaw]: any = await pool.execute(
        `SELECT id FROM virtual_shop_events
         WHERE shopId = ? AND eventType = 'shop_view' AND visitorKey = ?
           AND DATE(CONVERT_TZ(createdAt, '+00:00', '+08:00')) = DATE(CONVERT_TZ(NOW(), '+00:00', '+08:00'))
         LIMIT 1`,
        [params.shopId, visitorKey]
      );
      const dupRows = (Array.isArray(dupRaw[0]) ? dupRaw[0] : dupRaw) || [];
      if (dupRows.length > 0) return { recorded: false };
    }

    await pool.execute(
      `INSERT INTO virtual_shop_events (shopId, eventType, visitorType, visitorKey, caseId, itemId, guestLinkId)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        params.shopId,
        params.eventType,
        visitorType,
        visitorKey,
        params.caseId ?? null,
        params.itemId ?? null,
        resolvedGuestLinkId,
      ]
    );

    if (params.eventType === "guest_link_use" && resolvedGuestLinkId) {
      await pool.execute(
        `UPDATE virtual_shop_guest_links SET useCount = COALESCE(useCount, 0) + 1 WHERE id = ?`,
        [resolvedGuestLinkId]
      );
    }

    return { recorded: true };
  } catch {
    return { recorded: false };
  }
}

/**
 * 商戶數據報告（僅限擁有商戶或超級管理員；只回傳聚合數據，不含訪客姓名、IP 等個人資料）
 */
export async function getVirtualShopAnalyticsReport(params: {
  shopId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | {
      ok: true;
      dataStartDate: string;
      weeklyVisitors: Array<{ date: string; label: string; memberCount: number; guestCount: number; total: number }>;
      topItems: Array<{ itemId: number; name: string; viewCount: number; caseTitle: string }>;
      topCases: Array<{ caseId: number; title: string; views: number; source: "events" | "items_baseline" }>;
      guestLinks: Array<{ id: number; label: string; durationHours: number; useCount: number; status: string }>;
      inquiryStats: { totalAdds: number; topItems: Array<{ itemId: number; name: string; count: number }> };
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) {
    return {
      ok: false,
      code: auth.code,
      message:
        auth.code === "FORBIDDEN"
          ? "只有該商戶店主或超級管理員可以查看商店數據報告"
          : auth.message,
    };
  }

  const pool = await getRawPool();

  // 1. Data start date (earliest event or today in HK time)
  const [minEventRaw]: any = await pool.execute(
    `SELECT DATE_FORMAT(MIN(CONVERT_TZ(createdAt, '+00:00', '+08:00')), '%Y-%m-%d') AS minDate
     FROM virtual_shop_events WHERE shopId = ?`,
    [params.shopId]
  );
  const hkNow = new Date(Date.now() + 8 * 3600 * 1000);
  const todayStr = hkNow.toISOString().slice(0, 10);
  const minDateRow = (Array.isArray(minEventRaw[0]) ? minEventRaw[0] : minEventRaw)?.[0];
  const dataStartDate = minDateRow?.minDate ? String(minDateRow.minDate) : todayStr;

  // 2. Last 7 days daily visitors (member vs guest, distinct visitorKey per day)
  const [dailyRaw]: any = await pool.execute(
    `SELECT DATE_FORMAT(CONVERT_TZ(createdAt, '+00:00', '+08:00'), '%Y-%m-%d') AS dayStr,
            visitorType,
            COUNT(DISTINCT visitorKey) AS cnt
     FROM virtual_shop_events
     WHERE shopId = ? AND eventType = 'shop_view'
       AND createdAt >= DATE_SUB(NOW(), INTERVAL 8 DAY)
     GROUP BY dayStr, visitorType`,
    [params.shopId]
  );
  const dailyRows = (Array.isArray(dailyRaw[0]) ? dailyRaw[0] : dailyRaw) || [];
  const dayMap = new Map<string, { member: number; guest: number }>();
  for (const r of dailyRows) {
    const k = String(r.dayStr);
    const cur = dayMap.get(k) ?? { member: 0, guest: 0 };
    if (r.visitorType === "member") cur.member = Number(r.cnt ?? 0);
    else if (r.visitorType === "guest") cur.guest = Number(r.cnt ?? 0);
    dayMap.set(k, cur);
  }
  const weeklyVisitors: Array<{ date: string; label: string; memberCount: number; guestCount: number; total: number }> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(hkNow.getTime() - offset * 86400 * 1000);
    const ds = d.toISOString().slice(0, 10);
    const m = dayMap.get(ds) ?? { member: 0, guest: 0 };
    weeklyVisitors.push({
      date: ds,
      label: `${d.getUTCMonth() + 1}/${d.getUTCDate()}`,
      memberCount: m.member,
      guestCount: m.guest,
      total: m.member + m.guest,
    });
  }

  // 3. Top 10 items by viewCount
  const [topItemsRaw]: any = await pool.execute(
    `SELECT i.id, i.name, COALESCE(i.viewCount, 0) AS viewCount, COALESCE(c.title, '未分配展櫃') AS caseTitle
     FROM virtual_shop_items i
     LEFT JOIN virtual_shop_cases c ON c.id = i.caseId
     WHERE i.shopId = ?
     ORDER BY COALESCE(i.viewCount, 0) DESC, i.id ASC
     LIMIT 10`,
    [params.shopId]
  );
  const topItems = ((Array.isArray(topItemsRaw[0]) ? topItemsRaw[0] : topItemsRaw) || []).map((r: any) => ({
    itemId: Number(r.id),
    name: String(r.name),
    viewCount: Number(r.viewCount ?? 0),
    caseTitle: String(r.caseTitle),
  }));

  // 4. Top cabinets by case_view events (fallback baseline = sum of item viewCount per cabinet)
  const [caseEventRaw]: any = await pool.execute(
    `SELECT c.id, c.title,
            COUNT(e.id) AS eventViews,
            COALESCE((SELECT SUM(COALESCE(i.viewCount, 0)) FROM virtual_shop_items i WHERE i.caseId = c.id), 0) AS itemViews
     FROM virtual_shop_cases c
     LEFT JOIN virtual_shop_events e ON e.caseId = c.id AND e.shopId = c.shopId AND e.eventType = 'case_view'
     WHERE c.shopId = ?
     GROUP BY c.id, c.title
     ORDER BY eventViews DESC, itemViews DESC, c.sortOrder ASC
     LIMIT 10`,
    [params.shopId]
  );
  const caseEventRows = (Array.isArray(caseEventRaw[0]) ? caseEventRaw[0] : caseEventRaw) || [];
  const hasAnyCaseEvents = caseEventRows.some((r: any) => Number(r.eventViews ?? 0) > 0);
  const topCases = caseEventRows.map((r: any) => ({
    caseId: Number(r.id),
    title: String(r.title),
    views: hasAnyCaseEvents ? Number(r.eventViews ?? 0) : Number(r.itemViews ?? 0),
    source: (hasAnyCaseEvents ? "events" : "items_baseline") as "events" | "items_baseline",
  }));

  // 5. Guest link usage (per link, NO tokens or personal data)
  const [glRaw]: any = await pool.execute(
    `SELECT gl.id, gl.label, gl.durationHours, gl.revokedAt, gl.expiresAt, gl.activatedAt,
            GREATEST(COALESCE(gl.useCount, 0), COUNT(e.id)) AS totalUses
     FROM virtual_shop_guest_links gl
     LEFT JOIN virtual_shop_events e ON e.guestLinkId = gl.id AND e.eventType = 'guest_link_use'
     WHERE gl.shopId = ?
     GROUP BY gl.id
     ORDER BY totalUses DESC, gl.createdAt DESC
     LIMIT 15`,
    [params.shopId]
  );
  const nowMs = Date.now();
  const guestLinks = ((Array.isArray(glRaw[0]) ? glRaw[0] : glRaw) || []).map((r: any) => {
    const isRevoked = Boolean(r.revokedAt);
    const isExpired = Boolean(r.expiresAt && new Date(r.expiresAt).getTime() <= nowMs);
    const status = isRevoked ? "已撤銷" : isExpired ? "已過期" : r.activatedAt ? "使用中" : "未啟用";
    return {
      id: Number(r.id),
      label: r.label ? String(r.label) : `連結 #${r.id}`,
      durationHours: Number(r.durationHours ?? 24),
      useCount: Number(r.totalUses ?? 0),
      status,
    };
  });

  // 6. Inquiry adds total & top items
  const [[inqTotalRaw], [inqTopRaw]]: any = await Promise.all([
    pool.execute(
      `SELECT COUNT(*) AS cnt FROM virtual_shop_events WHERE shopId = ? AND eventType = 'inquiry_add'`,
      [params.shopId]
    ),
    pool.execute(
      `SELECT e.itemId, COALESCE(i.name, CONCAT('貨品 #', e.itemId)) AS name, COUNT(*) AS cnt
       FROM virtual_shop_events e
       LEFT JOIN virtual_shop_items i ON i.id = e.itemId
       WHERE e.shopId = ? AND e.eventType = 'inquiry_add' AND e.itemId IS NOT NULL
       GROUP BY e.itemId, i.name
       ORDER BY cnt DESC, e.itemId ASC
       LIMIT 10`,
      [params.shopId]
    ),
  ]);
  const totalAdds = Number((Array.isArray(inqTotalRaw[0]) ? inqTotalRaw[0] : inqTotalRaw)?.[0]?.cnt ?? 0);
  const inqTopItems = ((Array.isArray(inqTopRaw[0]) ? inqTopRaw[0] : inqTopRaw) || []).map((r: any) => ({
    itemId: Number(r.itemId),
    name: String(r.name),
    count: Number(r.cnt ?? 0),
  }));

  return {
    ok: true,
    dataStartDate,
    weeklyVisitors,
    topItems,
    topCases,
    guestLinks,
    inquiryStats: { totalAdds, topItems: inqTopItems },
  };
}

/**
 * 查詢登入會員收藏的虛擬商店貨品清單
 */
export async function listVirtualShopFavorites(params: {
  userId: number;
  shopId?: number;
}): Promise<{
  itemIds: number[];
  items: Array<{
    itemId: number;
    shopId: number;
    caseId: number | null;
    caseTitle: string;
    name: string;
    priceType: string;
    price: number | null;
    salePrice: number | null;
    priceDisplay: string | null;
    status: string;
    thumbnailUrl: string | null;
    favoritedAt: string | null;
  }>;
}> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const whereShop = params.shopId ? ` AND f.shopId = ?` : "";
  const queryParams = params.shopId ? [params.userId, params.shopId] : [params.userId];
  const [rowsRaw]: any = await pool.execute(
    `SELECT f.itemId, f.shopId, f.createdAt AS favoritedAt,
            i.caseId, i.name, i.priceType, i.price, i.salePrice, i.priceDisplay, i.status,
            COALESCE(c.title, '未分配展櫃') AS caseTitle,
            (SELECT p.photoUrl FROM virtual_shop_item_photos p WHERE p.itemId = i.id ORDER BY p.sortOrder ASC, p.id ASC LIMIT 1) AS thumbUrl
     FROM virtual_shop_favorites f
     INNER JOIN virtual_shop_items i ON i.id = f.itemId
     LEFT JOIN virtual_shop_cases c ON c.id = i.caseId
     WHERE f.userId = ?${whereShop}
     ORDER BY f.createdAt DESC, f.id DESC`,
    queryParams
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  const items = rows.map((r: any) => ({
    itemId: Number(r.itemId),
    shopId: Number(r.shopId),
    caseId: r.caseId != null ? Number(r.caseId) : null,
    caseTitle: String(r.caseTitle),
    name: String(r.name),
    priceType: String(r.priceType || "fixed"),
    price: r.price != null ? Number(r.price) : null,
    salePrice: r.salePrice != null ? Number(r.salePrice) : null,
    priceDisplay: r.priceDisplay ? String(r.priceDisplay) : null,
    status: String(r.status || "available"),
    thumbnailUrl: r.thumbUrl ? toVirtualShopCdnUrl(String(r.thumbUrl)) : null,
    favoritedAt: r.favoritedAt ? new Date(r.favoritedAt).toISOString() : null,
  }));
  return { itemIds: items.map((x: any) => x.itemId), items };
}

/**
 * 切換登入會員對某貨品的收藏狀態（未登入者於 tRPC protectedProcedure 已強制拒絕）
 */
export async function toggleVirtualShopFavorite(params: {
  userId: number;
  itemId: number;
}): Promise<
  | { ok: true; favorited: boolean; itemIds: number[] }
  | { ok: false; code: "NOT_FOUND"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [itemRaw]: any = await pool.execute(
    `SELECT id, shopId FROM virtual_shop_items WHERE id = ? LIMIT 1`,
    [params.itemId]
  );
  const itemRow = (Array.isArray(itemRaw[0]) ? itemRaw[0] : itemRaw)?.[0];
  if (!itemRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該貨品" };
  }
  const shopId = Number(itemRow.shopId);

  const [existRaw]: any = await pool.execute(
    `SELECT id FROM virtual_shop_favorites WHERE userId = ? AND itemId = ? LIMIT 1`,
    [params.userId, params.itemId]
  );
  const existRow = (Array.isArray(existRaw[0]) ? existRaw[0] : existRaw)?.[0];
  let favorited: boolean;
  if (existRow) {
    await pool.execute(`DELETE FROM virtual_shop_favorites WHERE id = ?`, [Number(existRow.id)]);
    favorited = false;
  } else {
    await pool.execute(
      `INSERT IGNORE INTO virtual_shop_favorites (userId, shopId, itemId) VALUES (?, ?, ?)`,
      [params.userId, shopId, params.itemId]
    );
    favorited = true;
  }

  const list = await listVirtualShopFavorites({ userId: params.userId, shopId });
  return { ok: true, favorited, itemIds: list.itemIds };
}

// ─── Public Single-Item Token Links (/v/:token) ──────────────────────────────

const PUBLIC_ITEM_TOKEN_RE = /^[A-Za-z0-9_-]{24,128}$/;

function hashPublicItemToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function formatPublicItemPriceLabel(row: {
  priceType?: string | null;
  price?: number | string | null;
  salePrice?: number | string | null;
  priceDisplay?: string | null;
  isDualPrice?: number | boolean | null;
}): string {
  const disp = row.priceDisplay ? String(row.priceDisplay).trim() : "";
  if (disp) return disp.replace(/\r?\n/g, " · ");
  if (row.priceType === "inquire") return "查詢";
  const sale = row.salePrice != null ? Number(row.salePrice) : null;
  const price = row.price != null ? Number(row.price) : null;
  if (row.priceType === "sale" && sale != null && sale > 0) {
    return `特價 HKD $${sale.toLocaleString()}`;
  }
  if (row.priceType === "dual" || Boolean(row.isDualPrice)) {
    if (price != null && sale != null) return `$${price.toLocaleString()} / $${sale.toLocaleString()}`;
    return price != null ? `$${price.toLocaleString()}（多價）` : "查詢";
  }
  if (price != null && price > 0) return `HKD $${price.toLocaleString()}`;
  return "查詢";
}

export interface PublicItemLinkRecord {
  id: number;
  itemId: number;
  tokenPrefix: string;
  durationHours: number;
  expiresAt: string;
  revokedAt: string | null;
  status: "active" | "expired" | "revoked";
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
}

function mapPublicItemLinkRow(r: any): PublicItemLinkRecord {
  const nowMs = Date.now();
  const expiresAtIso = new Date(r.expiresAt).toISOString();
  const revokedAtIso = r.revokedAt ? new Date(r.revokedAt).toISOString() : null;
  const status: "active" | "expired" | "revoked" = revokedAtIso
    ? "revoked"
    : new Date(r.expiresAt).getTime() <= nowMs
      ? "expired"
      : "active";
  return {
    id: Number(r.id),
    itemId: Number(r.itemId),
    tokenPrefix: String(r.tokenPrefix || ""),
    durationHours: Number(r.durationHours ?? 24),
    expiresAt: expiresAtIso,
    revokedAt: revokedAtIso,
    status,
    viewCount: Number(r.viewCount ?? 0),
    lastViewedAt: r.lastViewedAt ? new Date(r.lastViewedAt).toISOString() : null,
    createdAt: new Date(r.createdAt).toISOString(),
  };
}

export async function createPublicItemLink(params: {
  itemId: number;
  durationHours: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; token: string; link: PublicItemLinkRecord }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  const hours = Math.round(Number(params.durationHours));
  if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
    return { ok: false, code: "BAD_REQUEST", message: "有效時限須介乎 1 至 720 小時" };
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashPublicItemToken(rawToken);
  const tokenPrefix = rawToken.slice(0, 8);
  const expiresAt = new Date(Date.now() + hours * 3600 * 1000);

  const pool = await getRawPool();
  const [ins]: any = await pool.execute(
    `INSERT INTO virtual_shop_item_links
       (shopId, merchantUserId, itemId, tokenHash, tokenPrefix, durationHours, expiresAt, createdByUserId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [auth.shopId, auth.merchantUserId, auth.itemId, tokenHash, tokenPrefix, hours, expiresAt, params.user.id]
  );
  const insertId = Number(ins?.insertId ?? ins?.[0]?.insertId ?? 0);
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, itemId, tokenPrefix, durationHours, expiresAt, revokedAt, viewCount, lastViewedAt, createdAt
     FROM virtual_shop_item_links WHERE id = ? LIMIT 1`,
    [insertId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  return {
    ok: true,
    token: rawToken,
    link: mapPublicItemLinkRow(row),
  };
}

export async function listPublicItemLinks(params: {
  itemId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; links: PublicItemLinkRecord[] }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, itemId, tokenPrefix, durationHours, expiresAt, revokedAt, viewCount, lastViewedAt, createdAt
     FROM virtual_shop_item_links
     WHERE itemId = ? AND shopId = ?
     ORDER BY createdAt DESC, id DESC
     LIMIT 50`,
    [auth.itemId, auth.shopId]
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  return { ok: true, links: rows.map(mapPublicItemLinkRow) };
}

export async function revokePublicItemLink(params: {
  itemId: number;
  linkId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; link: PublicItemLinkRecord }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  const pool = await getRawPool();
  const [existRaw]: any = await pool.execute(
    `SELECT id FROM virtual_shop_item_links WHERE id = ? AND itemId = ? AND shopId = ? LIMIT 1`,
    [params.linkId, auth.itemId, auth.shopId]
  );
  const exist = (Array.isArray(existRaw[0]) ? existRaw[0] : existRaw)?.[0];
  if (!exist) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該公開連結" };
  }

  await pool.execute(
    `UPDATE virtual_shop_item_links SET revokedAt = COALESCE(revokedAt, NOW()) WHERE id = ? AND itemId = ? AND shopId = ?`,
    [params.linkId, auth.itemId, auth.shopId]
  );
  const [afterRaw]: any = await pool.execute(
    `SELECT id, itemId, tokenPrefix, durationHours, expiresAt, revokedAt, viewCount, lastViewedAt, createdAt
     FROM virtual_shop_item_links WHERE id = ? LIMIT 1`,
    [params.linkId]
  );
  const after = (Array.isArray(afterRaw[0]) ? afterRaw[0] : afterRaw)?.[0];
  return { ok: true, link: mapPublicItemLinkRow(after) };
}

export interface PublicSingleItemPayload {
  item: {
    name: string;
    category: string;
    priceType: VirtualShopPriceType;
    price: number | null;
    salePrice: number | null;
    priceDisplay: string | null;
    isMerged: boolean;
    isDualPrice: boolean;
    status: VirtualShopItemStatus;
    infoText: string | null;
    videoUrl: string | null;
    videoPosterUrl: string | null;
    videoDurationSec: number | null;
    photos: Array<{
      id: number;
      photoUrl: string;
      photoType: VirtualShopPhotoType;
      caption: string | null;
      sortOrder: number;
    }>;
  };
  shop: {
    shopName: string;
    whatsapp: string | null;
    messengerUrl: string | null;
    stockNotice: string;
  };
  expiresAt: string;
  promo?: {
    promoPrice: number;
    originalPrice: number | null;
    originalPriceDisplay: string | null;
    expiresAt: string;
    expiresAtHkt: string;
  } | null;
}

/**
 * 公開單件貨品連結查詢（免登入、不綁定裝置、嚴格單件隔離、絕不回傳 privateNote 或任何其他貨品／展櫃資料）
 */
export async function getPublicItemByToken(params: {
  token: string;
}): Promise<
  | { ok: true; data: PublicSingleItemPayload }
  | { ok: false; reason: "expired" | "unavailable" }
> {
  const raw = String(params.token || "").trim();
  if (!PUBLIC_ITEM_TOKEN_RE.test(raw)) {
    return { ok: false, reason: "unavailable" };
  }

  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const tokenHash = hashPublicItemToken(raw);

  const [rowsRaw]: any = await pool.execute(
    `SELECT l.id AS linkId, l.itemId, l.shopId, l.merchantUserId, l.expiresAt, l.revokedAt,
            i.name, i.category, i.priceType, i.price, i.salePrice, i.priceDisplay,
            i.isMerged, i.isDualPrice, i.status, i.infoText,
            i.videoUrl, i.videoPosterUrl, i.videoDurationSec,
            vs.shopName, vs.whatsapp, vs.messengerUrl, vs.stockNotice
     FROM virtual_shop_item_links l
     INNER JOIN virtual_shop_items i ON i.id = l.itemId AND i.shopId = l.shopId
     INNER JOIN virtual_shops vs ON vs.id = l.shopId AND vs.merchantUserId = l.merchantUserId
     WHERE l.tokenHash = ?
     LIMIT 1`,
    [tokenHash]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row) {
    return { ok: false, reason: "unavailable" };
  }
  if (row.revokedAt) {
    return { ok: false, reason: "unavailable" };
  }
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    return { ok: false, reason: "expired" };
  }

  const [photoRowsRaw]: any = await pool.execute(
    `SELECT id, photoUrl, photoType, caption, sortOrder
     FROM virtual_shop_item_photos
     WHERE itemId = ?
     ORDER BY sortOrder ASC, FIELD(photoType, 'closeup', 'merged') ASC, id ASC`,
    [Number(row.itemId)]
  );
  const photoRows = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw) || [];

  // 若此公開連結關聯限時優惠排程，一併帶出公開優惠價與到期時間（絕不含 privateNote）
  let promoInfo: {
    promoPrice: number;
    originalPrice: number | null;
    originalPriceDisplay: string | null;
    expiresAt: string;
    expiresAtHkt: string;
  } | null = null;
  try {
    const [promoRaw]: any = await pool.execute(
      `SELECT promoPrice, originalPrice, originalPriceDisplay, expiresAt, status
       FROM virtual_shop_promo_queue
       WHERE publicLinkId = ?
       LIMIT 1`,
      [Number(row.linkId)]
    );
    const pRow = (Array.isArray(promoRaw[0]) ? promoRaw[0] : promoRaw)?.[0];
    if (pRow) {
      if (pRow.status === "closed" || new Date(pRow.expiresAt).getTime() <= Date.now()) {
        return { ok: false, reason: "expired" };
      }
      const expIso = new Date(pRow.expiresAt).toISOString();
      promoInfo = {
        promoPrice: Number(pRow.promoPrice),
        originalPrice: pRow.originalPrice != null ? Number(pRow.originalPrice) : null,
        originalPriceDisplay: pRow.originalPriceDisplay ? String(pRow.originalPriceDisplay) : null,
        expiresAt: expIso,
        expiresAtHkt: formatHktDateTime(new Date(pRow.expiresAt)),
      };
    }
  } catch { /* ignore if table not yet populated */ }

  return {
    ok: true,
    data: {
      item: {
        name: String(row.name),
        category: String(row.category || "現代幣"),
        priceType: (row.priceType || "inquire") as VirtualShopPriceType,
        price: row.price != null ? Number(row.price) : null,
        salePrice: row.salePrice != null ? Number(row.salePrice) : null,
        priceDisplay: row.priceDisplay ? String(row.priceDisplay) : null,
        isMerged: Boolean(row.isMerged),
        isDualPrice: Boolean(row.isDualPrice),
        status: (row.status || "available") as VirtualShopItemStatus,
        infoText: row.infoText ? String(row.infoText) : null,
        videoUrl: row.videoUrl ? String(row.videoUrl) : null,
        videoPosterUrl: row.videoPosterUrl ? toVirtualShopCdnUrl(String(row.videoPosterUrl)) : null,
        videoDurationSec: row.videoDurationSec != null ? Number(row.videoDurationSec) : null,
        photos: photoRows.map((p: any) => ({
          id: Number(p.id),
          photoUrl: toVirtualShopCdnUrl(String(p.photoUrl)),
          photoType: p.photoType === "merged" ? "merged" : "closeup",
          caption: p.caption ? String(p.caption) : null,
          sortOrder: Number(p.sortOrder ?? 0),
        })),
      },
      shop: {
        shopName: String(row.shopName || "虛擬商店"),
        whatsapp: row.whatsapp ? String(row.whatsapp) : null,
        messengerUrl: row.messengerUrl ? String(row.messengerUrl) : null,
        stockNotice: row.stockNotice ? String(row.stockNotice) : DEFAULT_STOCK_NOTICE,
      },
      expiresAt: new Date(row.expiresAt).toISOString(),
      promo: promoInfo,
    },
  };
}

/**
 * 公開單件連結瀏覽計數：一般訪客／買家計入 +1；所屬商戶本人或超級管理員預覽不計入。
 */
export async function recordPublicItemLinkView(params: {
  token: string;
  viewerUser?: { id: number; role?: string | null } | null;
}): Promise<{ ok: true; incremented: boolean } | { ok: false }> {
  const raw = String(params.token || "").trim();
  if (!PUBLIC_ITEM_TOKEN_RE.test(raw)) return { ok: false };

  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const tokenHash = hashPublicItemToken(raw);

  const [rowsRaw]: any = await pool.execute(
    `SELECT l.id AS linkId, l.itemId, l.shopId, l.merchantUserId, l.expiresAt, l.revokedAt, i.caseId
     FROM virtual_shop_item_links l
     INNER JOIN virtual_shop_items i ON i.id = l.itemId AND i.shopId = l.shopId
     WHERE l.tokenHash = ?
     LIMIT 1`,
    [tokenHash]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row || row.revokedAt || new Date(row.expiresAt).getTime() <= Date.now()) {
    return { ok: false };
  }

  const merchantUserId = Number(row.merchantUserId);
  if (params.viewerUser && isExcludedFromVirtualShopItemViewCount(merchantUserId, params.viewerUser)) {
    return { ok: true, incremented: false };
  }

  const itemId = Number(row.itemId);
  const linkId = Number(row.linkId);
  await Promise.all([
    pool.execute(`UPDATE virtual_shop_items SET viewCount = COALESCE(viewCount, 0) + 1 WHERE id = ?`, [itemId]),
    pool.execute(
      `UPDATE virtual_shop_item_links SET viewCount = COALESCE(viewCount, 0) + 1, lastViewedAt = NOW() WHERE id = ?`,
      [linkId]
    ),
  ]);
  const [afterRaw]: any = await pool.execute(`SELECT viewCount FROM virtual_shop_items WHERE id = ? LIMIT 1`, [itemId]);
  const afterRow = (Array.isArray(afterRaw[0]) ? afterRaw[0] : afterRaw)?.[0];
  syncCachedItemViewCount(
    Number(row.shopId),
    row.caseId != null ? Number(row.caseId) : null,
    itemId,
    Number(afterRow?.viewCount ?? 1)
  );

  return { ok: true, incremented: true };
}

/**
 * 公開單件連結專屬 OG 預覽資料（僅在有效且未過期未撤銷時回傳；絕不外洩 privateNote 或任何其他貨品）
 */
export async function getPublicItemLinkOgData(token: string): Promise<{
  name: string;
  priceLabel: string;
  statusLabel: string;
  shopName: string;
  imageUrl: string | null;
} | null> {
  const raw = String(token || "").trim();
  if (!PUBLIC_ITEM_TOKEN_RE.test(raw)) return null;

  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const tokenHash = hashPublicItemToken(raw);

  const [rowsRaw]: any = await pool.execute(
    `SELECT l.itemId, l.expiresAt, l.revokedAt,
            i.name, i.status, i.priceType, i.price, i.salePrice, i.priceDisplay, i.isDualPrice,
            vs.shopName
     FROM virtual_shop_item_links l
     INNER JOIN virtual_shop_items i ON i.id = l.itemId AND i.shopId = l.shopId
     INNER JOIN virtual_shops vs ON vs.id = l.shopId AND vs.merchantUserId = l.merchantUserId
     WHERE l.tokenHash = ?
     LIMIT 1`,
    [tokenHash]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row || row.revokedAt || new Date(row.expiresAt).getTime() <= Date.now()) {
    return null;
  }

  const [photoRowsRaw]: any = await pool.execute(
    `SELECT photoUrl
     FROM virtual_shop_item_photos
     WHERE itemId = ?
     ORDER BY sortOrder ASC, FIELD(photoType, 'closeup', 'merged') ASC, id ASC
     LIMIT 1`,
    [Number(row.itemId)]
  );
  const firstPhoto = (Array.isArray(photoRowsRaw[0]) ? photoRowsRaw[0] : photoRowsRaw)?.[0];

  const statusLabel =
    row.status === "sold"
      ? "已售出"
      : row.status === "reserved"
        ? "已預留"
        : "有貨可查詢";

  return {
    name: String(row.name),
    priceLabel: formatPublicItemPriceLabel(row),
    statusLabel,
    shopName: String(row.shopName || "").trim(),
    imageUrl: firstPhoto?.photoUrl ? toVirtualShopCdnUrl(String(firstPhoto.photoUrl)) : null,
  };
}

// ── 限時優惠出帖排程（Queue Only — 絕不由網站直接出 Facebook 帖） ──────────────────

export type PromoQueueStatus = "pending" | "posted" | "closed";
export type PromoExpiryPreset = "1h" | "tonight_23" | "24h" | "custom";

export interface PromoPostTaskRecord {
  id: number;
  shopId: number;
  merchantUserId: number;
  itemId: number;
  itemName: string;
  firstPhotoUrl: string | null;
  originalPrice: number | null;
  originalPriceDisplay: string | null;
  promoPrice: number;
  expiresAt: string;
  expiresAtHkt: string;
  publicLinkId: number;
  publicToken: string;
  publicUrl: string;
  status: PromoQueueStatus;
  facebookPostUrl: string | null;
  postedAt: string | null;
  closedAt: string | null;
  createdAt: string;
}

export function formatHktDateTime(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")} HKT`;
}

function computePromoExpiresAt(
  preset: PromoExpiryPreset,
  customExpiresAt?: string
): { ok: true; expiresAt: Date } | { ok: false; message: string } {
  const nowMs = Date.now();
  if (preset === "1h") {
    return { ok: true, expiresAt: new Date(nowMs + 3600 * 1000) };
  }
  if (preset === "24h") {
    return { ok: true, expiresAt: new Date(nowMs + 24 * 3600 * 1000) };
  }
  if (preset === "tonight_23") {
    // 計算香港時間今日 23:00；若已超過 23:00 HKT 則自動順延至翌日 23:00 HKT
    const hktDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Hong_Kong",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(nowMs));
    let target = new Date(`${hktDateStr}T23:00:00+08:00`);
    if (target.getTime() <= nowMs + 60_000) {
      target = new Date(target.getTime() + 24 * 3600 * 1000);
    }
    return { ok: true, expiresAt: target };
  }

  const raw = String(customExpiresAt ?? "").trim();
  if (!raw) {
    return { ok: false, message: "請選擇自訂到期時間" };
  }
  // datetime-local 無時區時一律視為香港時間 (+08:00)
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(raw)
    ? `${raw.length === 16 ? `${raw}:00` : raw}+08:00`
    : raw;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, message: "自訂到期時間格式不正確" };
  }
  if (parsed.getTime() <= nowMs + 60_000) {
    return { ok: false, message: "到期時間必須晚於現時至少 1 分鐘" };
  }
  if (parsed.getTime() > nowMs + 30 * 24 * 3600 * 1000) {
    return { ok: false, message: "限時優惠到期時間不可超過 30 日" };
  }
  return { ok: true, expiresAt: parsed };
}

function mapPromoQueueRow(r: any): PromoPostTaskRecord {
  const expDate = new Date(r.expiresAt);
  const token = String(r.publicToken);
  return {
    id: Number(r.id),
    shopId: Number(r.shopId),
    merchantUserId: Number(r.merchantUserId),
    itemId: Number(r.itemId),
    itemName: String(r.itemName),
    firstPhotoUrl: r.firstPhotoUrl ? toVirtualShopCdnUrl(String(r.firstPhotoUrl)) : null,
    originalPrice: r.originalPrice != null ? Number(r.originalPrice) : null,
    originalPriceDisplay: r.originalPriceDisplay ? String(r.originalPriceDisplay) : null,
    promoPrice: Number(r.promoPrice),
    expiresAt: expDate.toISOString(),
    expiresAtHkt: formatHktDateTime(expDate),
    publicLinkId: Number(r.publicLinkId),
    publicToken: token,
    publicUrl: `/v/${token}`,
    status: (r.status === "posted" || r.status === "closed" ? r.status : "pending") as PromoQueueStatus,
    facebookPostUrl: r.facebookPostUrl ? String(r.facebookPostUrl) : null,
    postedAt: r.postedAt ? new Date(r.postedAt).toISOString() : null,
    closedAt: r.closedAt ? new Date(r.closedAt).toISOString() : null,
    createdAt: new Date(r.createdAt).toISOString(),
  };
}

export async function createVirtualShopPromoPostTask(params: {
  itemId: number;
  promoPrice: number;
  preset: PromoExpiryPreset;
  customExpiresAt?: string;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; task: PromoPostTaskRecord }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;

  const promoPrice = Number(params.promoPrice);
  if (!Number.isFinite(promoPrice) || promoPrice <= 0) {
    return { ok: false, code: "BAD_REQUEST", message: "請輸入有效的限時優惠價" };
  }

  const exp = computePromoExpiresAt(params.preset, params.customExpiresAt);
  if (!exp.ok) {
    return { ok: false, code: "BAD_REQUEST", message: exp.message };
  }

  const pool = await getRawPool();
  // 嚴格只讀取公開貨品欄位（絕不查、不存、不回傳 privateNote）
  const [itemRaw]: any = await pool.execute(
    `SELECT id, name, price, salePrice, priceDisplay
     FROM virtual_shop_items
     WHERE id = ? AND shopId = ?
     LIMIT 1`,
    [auth.itemId, auth.shopId]
  );
  const itemRow = (Array.isArray(itemRaw[0]) ? itemRaw[0] : itemRaw)?.[0];
  if (!itemRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該貨品" };
  }

  const [photoRaw]: any = await pool.execute(
    `SELECT photoUrl
     FROM virtual_shop_item_photos
     WHERE itemId = ?
     ORDER BY sortOrder ASC, FIELD(photoType, 'closeup', 'merged') ASC, id ASC
     LIMIT 1`,
    [auth.itemId]
  );
  const firstPhotoRow = (Array.isArray(photoRaw[0]) ? photoRaw[0] : photoRaw)?.[0];
  const firstPhotoUrl = firstPhotoRow?.photoUrl
    ? toVirtualShopCdnUrl(String(firstPhotoRow.photoUrl))
    : null;

  // 產生不可猜測 32-byte base64url token，並以完全一致的 expiresAt 建立公開單件連結
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashPublicItemToken(rawToken);
  const tokenPrefix = rawToken.slice(0, 8);
  const durationHours = Math.max(1, Math.ceil((exp.expiresAt.getTime() - Date.now()) / (3600 * 1000)));

  const [linkIns]: any = await pool.execute(
    `INSERT INTO virtual_shop_item_links
       (shopId, merchantUserId, itemId, tokenHash, tokenPrefix, durationHours, expiresAt, createdByUserId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      auth.shopId,
      auth.merchantUserId,
      auth.itemId,
      tokenHash,
      tokenPrefix,
      durationHours,
      exp.expiresAt,
      params.user.id,
    ]
  );
  const publicLinkId = Number(linkIns?.insertId ?? linkIns?.[0]?.insertId ?? 0);

  const originalPrice =
    itemRow.price != null && Number(itemRow.price) > 0
      ? Number(itemRow.price)
      : itemRow.salePrice != null && Number(itemRow.salePrice) > 0
        ? Number(itemRow.salePrice)
        : null;
  const originalPriceDisplay = itemRow.priceDisplay ? String(itemRow.priceDisplay) : null;

  const [qIns]: any = await pool.execute(
    `INSERT INTO virtual_shop_promo_queue
       (shopId, merchantUserId, itemId, itemName, firstPhotoUrl, originalPrice, originalPriceDisplay,
        promoPrice, expiresAt, publicLinkId, publicToken, status, createdByUserId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [
      auth.shopId,
      auth.merchantUserId,
      auth.itemId,
      String(itemRow.name),
      firstPhotoUrl,
      originalPrice,
      originalPriceDisplay,
      promoPrice,
      exp.expiresAt,
      publicLinkId,
      rawToken,
      params.user.id,
    ]
  );
  const queueId = Number(qIns?.insertId ?? qIns?.[0]?.insertId ?? 0);
  const [createdRaw]: any = await pool.execute(
    `SELECT id, shopId, merchantUserId, itemId, itemName, firstPhotoUrl, originalPrice, originalPriceDisplay,
            promoPrice, expiresAt, publicLinkId, publicToken, status, facebookPostUrl, postedAt, closedAt, createdAt
     FROM virtual_shop_promo_queue
     WHERE id = ?
     LIMIT 1`,
    [queueId]
  );
  const createdRow = (Array.isArray(createdRaw[0]) ? createdRaw[0] : createdRaw)?.[0];
  return { ok: true, task: mapPromoQueueRow(createdRow) };
}

export async function listVirtualShopPromoPostTasks(params: {
  status?: PromoQueueStatus | "all";
  shopId?: number;
  limit?: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; tasks: PromoPostTaskRecord[] }
  | { ok: false; code: "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const isAdmin = params.user.role === "admin";
  const limit = Math.min(Math.max(1, Number(params.limit ?? 50)), 200);

  const whereParts: string[] = [];
  const args: any[] = [];

  if (!isAdmin) {
    // 非 super admin 只可查詢自己擁有的虛擬商店排程
    const [ownShopsRaw]: any = await pool.execute(
      `SELECT id FROM virtual_shops WHERE merchantUserId = ?`,
      [params.user.id]
    );
    const ownShops = (Array.isArray(ownShopsRaw[0]) ? ownShopsRaw[0] : ownShopsRaw) || [];
    if (ownShops.length === 0) {
      return { ok: false, code: "FORBIDDEN", message: "只有該商店商戶本人或超級管理員可查閱限時優惠排程" };
    }
    whereParts.push(`merchantUserId = ?`);
    args.push(params.user.id);
  }
  if (params.shopId) {
    whereParts.push(`shopId = ?`);
    args.push(params.shopId);
  }
  if (params.status && params.status !== "all") {
    whereParts.push(`status = ?`);
    args.push(params.status);
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, shopId, merchantUserId, itemId, itemName, firstPhotoUrl, originalPrice, originalPriceDisplay,
            promoPrice, expiresAt, publicLinkId, publicToken, status, facebookPostUrl, postedAt, closedAt, createdAt
     FROM virtual_shop_promo_queue
     ${whereSql}
     ORDER BY createdAt DESC, id DESC
     LIMIT ${limit}`,
    args
  );
  const rows = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw) || [];
  return { ok: true, tasks: rows.map(mapPromoQueueRow) };
}

export async function updateVirtualShopPromoPostTask(params: {
  taskId: number;
  status: "posted" | "closed";
  facebookPostUrl?: string | null;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; task: PromoPostTaskRecord }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, shopId, merchantUserId, publicLinkId, status
     FROM virtual_shop_promo_queue
     WHERE id = ?
     LIMIT 1`,
    [params.taskId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該限時優惠排程" };
  }
  const isAdmin = params.user.role === "admin";
  if (!isAdmin && Number(row.merchantUserId) !== params.user.id) {
    return { ok: false, code: "FORBIDDEN", message: "只有該商店商戶本人或超級管理員可更新限時優惠排程" };
  }

  const fbUrl = params.facebookPostUrl != null ? params.facebookPostUrl.trim() || null : undefined;
  if (fbUrl && !/^https?:\/\//i.test(fbUrl)) {
    return { ok: false, code: "BAD_REQUEST", message: "Facebook 帖文網址必須以 http:// 或 https:// 開頭" };
  }

  if (params.status === "posted") {
    await pool.execute(
      `UPDATE virtual_shop_promo_queue
       SET status = 'posted',
           facebookPostUrl = COALESCE(?, facebookPostUrl),
           postedAt = COALESCE(postedAt, NOW())
       WHERE id = ?`,
      [fbUrl ?? null, params.taskId]
    );
  } else {
    await pool.execute(
      `UPDATE virtual_shop_promo_queue
       SET status = 'closed',
           facebookPostUrl = COALESCE(?, facebookPostUrl),
           closedAt = COALESCE(closedAt, NOW())
       WHERE id = ?`,
      [fbUrl ?? null, params.taskId]
    );
    // 同步結束關聯公開單件連結，確保關閉後不可再用
    await pool.execute(
      `UPDATE virtual_shop_item_links
       SET revokedAt = COALESCE(revokedAt, NOW())
       WHERE id = ?`,
      [Number(row.publicLinkId)]
    );
  }

  const [afterRaw]: any = await pool.execute(
    `SELECT id, shopId, merchantUserId, itemId, itemName, firstPhotoUrl, originalPrice, originalPriceDisplay,
            promoPrice, expiresAt, publicLinkId, publicToken, status, facebookPostUrl, postedAt, closedAt, createdAt
     FROM virtual_shop_promo_queue
     WHERE id = ?
     LIMIT 1`,
    [params.taskId]
  );
  const afterRow = (Array.isArray(afterRaw[0]) ? afterRaw[0] : afterRaw)?.[0];
  return { ok: true, task: mapPromoQueueRow(afterRow) };
}

export async function deleteVirtualShopPromoPostTask(params: {
  taskId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();
  const [rowsRaw]: any = await pool.execute(
    `SELECT id, merchantUserId, publicLinkId
     FROM virtual_shop_promo_queue
     WHERE id = ?
     LIMIT 1`,
    [params.taskId]
  );
  const row = (Array.isArray(rowsRaw[0]) ? rowsRaw[0] : rowsRaw)?.[0];
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "找不到該限時優惠排程" };
  }
  const isAdmin = params.user.role === "admin";
  if (!isAdmin && Number(row.merchantUserId) !== params.user.id) {
    return { ok: false, code: "FORBIDDEN", message: "只有該商店商戶本人或超級管理員可刪除限時優惠排程" };
  }

  await pool.execute(
    `UPDATE virtual_shop_item_links SET revokedAt = COALESCE(revokedAt, NOW()) WHERE id = ?`,
    [Number(row.publicLinkId)]
  );
  await pool.execute(`DELETE FROM virtual_shop_promo_queue WHERE id = ?`, [params.taskId]);
  return { ok: true };
}

// ── 商戶於展櫃相直接加粉紅點新增貨品（保留 HD 原圖，嚴格 owner / super-admin 權限） ──

export async function createVirtualShopCabinetDotItem(params: {
  caseId: number;
  name: string;
  priceType: "fixed" | "inquire";
  price?: number | null;
  dotX: number;
  dotY: number;
  category?: string;
  photo?: { base64Data: string; mimeType: string } | null;
  user: { id: number; role?: string | null };
}): Promise<
  | {
      ok: true;
      item: {
        id: number;
        shopId: number;
        caseId: number;
        itemNumber: number;
        name: string;
        priceType: VirtualShopPriceType;
        price: number | null;
        priceDisplay: string | null;
        tagLabel: string | null;
        dotX: number;
        dotY: number;
        photoUrl: string | null;
        photoBytes: number | null;
        infoText: string | null;
      };
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  await ensureVirtualShopTables();
  const pool = await getRawPool();

  const [caseRowsRaw]: any = await pool.execute(
    `SELECT c.id AS caseId, c.shopId, vs.merchantUserId
     FROM virtual_shop_cases c
     INNER JOIN virtual_shops vs ON vs.id = c.shopId
     WHERE c.id = ?
     LIMIT 1`,
    [params.caseId]
  );
  const caseRow = (Array.isArray(caseRowsRaw[0]) ? caseRowsRaw[0] : caseRowsRaw)?.[0];
  if (!caseRow) {
    return { ok: false, code: "NOT_FOUND", message: "找不到指定展櫃" };
  }
  const shopId = Number(caseRow.shopId);
  const merchantUserId = Number(caseRow.merchantUserId);
  const isAdmin = params.user.role === "admin";
  if (!isAdmin && params.user.id !== merchantUserId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "只有該虛擬商店商戶本人或超級管理員可於展櫃加點新增貨品",
    };
  }

  const cleanName = String(params.name ?? "").replace(/\r?\n/g, " ").trim();
  if (!cleanName) {
    return { ok: false, code: "BAD_REQUEST", message: "請輸入貨品名稱" };
  }
  if (cleanName.length > 200) {
    return { ok: false, code: "BAD_REQUEST", message: "貨品名稱不可超過 200 字" };
  }

  const dotX = Number(params.dotX);
  const dotY = Number(params.dotY);
  if (!Number.isFinite(dotX) || dotX < 0 || dotX > 100 || !Number.isFinite(dotY) || dotY < 0 || dotY > 100) {
    return { ok: false, code: "BAD_REQUEST", message: "粉紅點座標須介乎 0 至 100%" };
  }

  const priceType: VirtualShopPriceType = params.priceType === "fixed" ? "fixed" : "inquire";
  let price: number | null = null;
  if (priceType === "fixed") {
    const p = Number(params.price);
    if (!Number.isFinite(p) || p <= 0) {
      return { ok: false, code: "BAD_REQUEST", message: "請輸入有效的貨品售價（大於 0）" };
    }
    price = p;
  }

  // 先驗證可選近鏡原圖（不縮圖、不壓縮，原檔直上 S3）
  let photoBuf: Buffer | null = null;
  let photoMapped: { mime: string; ext: string } | null = null;
  if (params.photo) {
    const cleanMime = String(params.photo.mimeType || "").split(";")[0].trim().toLowerCase();
    const mapped = ALLOWED_PHOTO_MIME_EXT[cleanMime];
    if (!mapped) {
      return { ok: false, code: "BAD_REQUEST", message: "只支援 JPG、PNG 或 WebP 原圖格式" };
    }
    const stripped = String(params.photo.base64Data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!stripped) {
      return { ok: false, code: "BAD_REQUEST", message: "相片內容不可為空" };
    }
    const buf = Buffer.from(stripped, "base64");
    if (buf.length === 0) {
      return { ok: false, code: "BAD_REQUEST", message: "無效的相片資料" };
    }
    if (buf.length > MAX_UPLOAD_PHOTO_BYTES) {
      return { ok: false, code: "BAD_REQUEST", message: "單張原圖不可超過 20MB" };
    }
    photoBuf = buf;
    photoMapped = mapped;
  }

  // 取得此展櫃下一個不衝突的編號與排序
  const [maxRaw]: any = await pool.execute(
    `SELECT COALESCE(MAX(itemNumber), 0) AS maxNum, COALESCE(MAX(sortOrder), 0) AS maxSort
     FROM virtual_shop_items
     WHERE caseId = ?`,
    [params.caseId]
  );
  const maxRow = (Array.isArray(maxRaw[0]) ? maxRaw[0] : maxRaw)?.[0];
  const nextNumber = Number(maxRow?.maxNum ?? 0) + 1;
  const nextSort = Number(maxRow?.maxSort ?? 0) + 1;

  const itemCode = `dot-${params.caseId}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const priceDisplay = priceType === "fixed" && price != null ? `$${price.toLocaleString()}` : null;
  const tagLabel = buildCompactTagLabel({
    name: cleanName,
    priceType,
    price,
    salePrice: null,
    priceDisplay,
  });
  const category = String(params.category || "現代幣").trim().slice(0, 64) || "現代幣";

  const [ins]: any = await pool.execute(
    `INSERT INTO virtual_shop_items
       (shopId, caseId, itemCode, itemNumber, name, tagLabel, category, priceType, price, salePrice,
        priceDisplay, isMerged, isDualPrice, status, dotX, dotY, sortOrder)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 0, 'available', ?, ?, ?)`,
    [
      shopId,
      params.caseId,
      itemCode,
      nextNumber,
      cleanName,
      tagLabel,
      category,
      priceType,
      price,
      priceDisplay,
      Number(dotX.toFixed(3)),
      Number(dotY.toFixed(3)),
      nextSort,
    ]
  );
  const itemId = Number(ins?.insertId ?? ins?.[0]?.insertId ?? 0);

  let uploadedPhotoUrl: string | null = null;
  let uploadedBytes: number | null = null;
  if (photoBuf && photoMapped && itemId > 0) {
    const rand = crypto.randomBytes(6).toString("hex");
    const key = `virtual-shop/shop-${shopId}/items/item-${itemId}-${Date.now()}-${rand}.${photoMapped.ext}`;
    const { url } = await storagePut(key, photoBuf, photoMapped.mime, VIRTUAL_SHOP_CACHE_CONTROL);
    uploadedPhotoUrl = toVirtualShopCdnUrl(url);
    uploadedBytes = photoBuf.length;
    await pool.execute(
      `INSERT INTO virtual_shop_item_photos (itemId, photoUrl, photoType, caption, sortOrder)
       VALUES (?, ?, 'closeup', NULL, 0)`,
      [itemId, url]
    );
  }

  invalidateVirtualShopCache(shopId);

  // 首次加點建立且附有首張相片時，以現有 Gemini Vision 生成基本背景「資訊」：
  // 先最多等 8 秒（一般 1.5–2.5 秒完成），讓回傳前已寫入 DB，避免前端即時重讀把 infoText: null 快取 5 分鐘；
  // 若超過 8 秒或失敗／逾時，建貨仍正常成功，背景繼續嘗試寫入且嚴格只於 infoText 為空時更新（絕不覆蓋手動修改）。
  let generatedInfoText: string | null = null;
  if (photoBuf && photoMapped && itemId > 0) {
    const bgPhotoBuf = photoBuf;
    const bgMime = photoMapped.mime;
    const aiTask = (async (): Promise<string | null> => {
      try {
        const generated = await generateVirtualShopItemInfoWithAI({
          itemName: cleanName,
          photoBuf: bgPhotoBuf,
          photoMime: bgMime,
        });
        if (!generated) return null;
        const bgPool = await getRawPool();
        await bgPool.execute(
          `UPDATE virtual_shop_items
           SET infoText = ?, editVersion = editVersion + 1
           WHERE id = ? AND (infoText IS NULL OR TRIM(infoText) = '')`,
          [generated, itemId]
        );
        invalidateVirtualShopCache(shopId);
        return generated;
      } catch (err) {
        console.warn("[virtualShop] AI auto info generation failed for item", itemId, String((err as any)?.message || err));
        return null;
      }
    })();

    let raceTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      generatedInfoText = await Promise.race([
        aiTask,
        new Promise<null>((resolve) => {
          raceTimer = setTimeout(() => resolve(null), 8_000);
        }),
      ]);
    } finally {
      if (raceTimer) clearTimeout(raceTimer);
    }
  }

  return {
    ok: true,
    item: {
      id: itemId,
      shopId,
      caseId: params.caseId,
      itemNumber: nextNumber,
      name: cleanName,
      priceType,
      price,
      priceDisplay,
      tagLabel,
      dotX: Number(dotX.toFixed(3)),
      dotY: Number(dotY.toFixed(3)),
      photoUrl: uploadedPhotoUrl,
      photoBytes: uploadedBytes,
      infoText: generatedInfoText,
    },
  };
}

export async function deleteVirtualShopItemByOwner(params: {
  itemId: number;
  user: { id: number; role?: string | null };
}): Promise<
  | { ok: true; shopId: number; caseId: number | null; remainingCount: number }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_SERVER_ERROR"; message: string }
> {
  const auth = await assertCanManageVirtualShopItem(params.itemId, params.user);
  if (!auth.ok) return auth;
  const pool = await getRawPool();
  const conn = await pool.getConnection();
  let deletedCaseId: number | null = null;
  let remainingCount = 0;

  try {
    await conn.beginTransaction();

    const [itemRaw]: any = await conn.execute(
      `SELECT id, shopId, caseId FROM virtual_shop_items WHERE id = ? FOR UPDATE`,
      [auth.itemId]
    );
    const itemRow = (Array.isArray(itemRaw[0]) ? itemRaw[0] : itemRaw)?.[0];
    if (!itemRow) {
      await conn.rollback();
      return { ok: false, code: "NOT_FOUND", message: "找不到此貨品" };
    }
    deletedCaseId = itemRow.caseId != null ? Number(itemRow.caseId) : null;

    // 原子刪除所有關聯資料（相片、收藏、單件連結、優惠排程、事件引用、貨品本體含粉紅點座標與標籤）
    await conn.execute(`DELETE FROM virtual_shop_item_photos WHERE itemId = ?`, [auth.itemId]);
    await conn.execute(`DELETE FROM virtual_shop_favorites WHERE itemId = ?`, [auth.itemId]);
    await conn.execute(`DELETE FROM virtual_shop_item_links WHERE itemId = ?`, [auth.itemId]);
    await conn.execute(`DELETE FROM virtual_shop_promo_queue WHERE itemId = ?`, [auth.itemId]);
    await conn.execute(`DELETE FROM virtual_shop_events WHERE itemId = ?`, [auth.itemId]);
    await conn.execute(`DELETE FROM virtual_shop_items WHERE id = ?`, [auth.itemId]);

    // 同一展櫃餘下貨品／粉紅點自動重新編排為連續編號 1..N
    if (deletedCaseId != null) {
      const [remRaw]: any = await conn.execute(
        `SELECT id FROM virtual_shop_items
         WHERE caseId = ?
         ORDER BY sortOrder ASC, itemNumber ASC, id ASC
         FOR UPDATE`,
        [deletedCaseId]
      );
      const remRows: any[] = Array.isArray(remRaw[0]) ? remRaw[0] : remRaw;
      remainingCount = remRows.length;
      for (let idx = 0; idx < remRows.length; idx++) {
        const nextNum = idx + 1;
        await conn.execute(
          `UPDATE virtual_shop_items SET itemNumber = ?, sortOrder = ? WHERE id = ?`,
          [nextNum, nextNum, Number(remRows[idx].id)]
        );
      }
    }

    await conn.commit();
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // ignore rollback error
    }
    console.error("[virtualShop] deleteVirtualShopItemByOwner failed:", err);
    return { ok: false, code: "INTERNAL_SERVER_ERROR", message: "刪除貨品失敗，已還原變更" };
  } finally {
    conn.release();
  }

  invalidateVirtualShopCache(auth.shopId);
  return { ok: true, shopId: auth.shopId, caseId: deletedCaseId, remainingCount };
}

function readImageDimensions(buf: Buffer, mime: string): { width: number | null; height: number | null } {
  try {
    // PNG: signature 8 bytes + IHDR chunk (width at 16, height at 20, big-endian uint32)
    if (mime === "image/png" && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // JPEG: scan SOF0/SOF1/SOF2 markers
    if (mime === "image/jpeg" && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) break;
        const marker = buf[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5) };
        }
        const len = buf.readUInt16BE(offset + 2);
        if (len < 2) break;
        offset += 2 + len;
      }
    }
  } catch {
    // fallback null dimensions
  }
  return { width: null, height: null };
}

/**
 * 商戶／超級管理員新增屬於自己商店的空展櫃（保留原圖 HD 闊相直傳 S3，絕不壓縮或裁切）
 */
export async function createVirtualShopCaseByOwner(params: {
  shopId: number;
  title: string;
  wideImage: { base64Data: string; mimeType: string };
  user: { id: number; role?: string | null };
}): Promise<
  | {
      ok: true;
      case: {
        id: number;
        shopId: number;
        caseCode: string;
        title: string;
        sortOrder: number;
        wideImageUrl: string;
        wideImageWidth: number | null;
        wideImageHeight: number | null;
        imageBytes: number;
      };
    }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST"; message: string }
> {
  const auth = await assertCanManageVirtualShop(params.shopId, params.user);
  if (!auth.ok) return auth;

  const cleanTitle = String(params.title || "").replace(/\r?\n/g, " ").trim();
  if (!cleanTitle) {
    return { ok: false, code: "BAD_REQUEST", message: "請輸入展櫃名稱" };
  }
  if (cleanTitle.length > 120) {
    return { ok: false, code: "BAD_REQUEST", message: "展櫃名稱最多 120 個字元" };
  }

  const mapped = ALLOWED_PHOTO_MIME_EXT[String(params.wideImage?.mimeType || "").toLowerCase()];
  if (!mapped) {
    return { ok: false, code: "BAD_REQUEST", message: "只支援 JPG、PNG 或 WebP 格式原圖" };
  }
  const stripped = String(params.wideImage.base64Data || "").replace(/^data:[^;]+;base64,/, "");
  const buf = Buffer.from(stripped, "base64");
  if (buf.length === 0) {
    return { ok: false, code: "BAD_REQUEST", message: "無效的展櫃圖片資料" };
  }
  if (buf.length > MAX_UPLOAD_PHOTO_BYTES) {
    return { ok: false, code: "BAD_REQUEST", message: "展櫃原圖不可超過 20MB" };
  }

  const dims = readImageDimensions(buf, mapped.mime);
  const rand = crypto.randomBytes(6).toString("hex");
  const caseCode = `case-${params.shopId}-${Date.now()}-${rand}`;
  const key = `virtual-shop/shop-${params.shopId}/cases/${caseCode}.${mapped.ext}`;
  const { url } = await storagePut(key, buf, mapped.mime, VIRTUAL_SHOP_CACHE_CONTROL);

  const pool = await getRawPool();
  const [maxRaw]: any = await pool.execute(
    `SELECT COALESCE(MAX(sortOrder), 0) AS maxSort FROM virtual_shop_cases WHERE shopId = ?`,
    [params.shopId]
  );
  const maxRow = (Array.isArray(maxRaw[0]) ? maxRaw[0] : maxRaw)?.[0];
  const nextSort = Number(maxRow?.maxSort ?? 0) + 1;

  // manualSortLocked = 1 確保新展櫃排在現有展櫃之後，不會亂跳到最前
  const [ins]: any = await pool.execute(
    `INSERT INTO virtual_shop_cases
       (shopId, caseCode, title, sortOrder, manualSortLocked, wideImageUrl, wideImageWidth, wideImageHeight)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
    [params.shopId, caseCode, cleanTitle, nextSort, url, dims.width, dims.height]
  );
  const caseId = Number(ins?.insertId ?? ins?.[0]?.insertId ?? 0);

  invalidateVirtualShopCache(params.shopId);
  return {
    ok: true,
    case: {
      id: caseId,
      shopId: params.shopId,
      caseCode,
      title: cleanTitle,
      sortOrder: nextSort,
      wideImageUrl: toVirtualShopCdnUrl(url),
      wideImageWidth: dims.width,
      wideImageHeight: dims.height,
      imageBytes: buf.length,
    },
  };
}

/**
 * 重用現有 Google Gemini Vision 整合（GEMINI_API_KEY / GEMINI_API_KEY_2），
 * 以首張相片＋貨品名稱生成簡潔純文字背景資訊（絕不含市場價格／估值／預測，不確定處寫「資料待補」）。
 * 注意：僅於記憶體為 AI 輸入製作輕量縮圖，S3 儲存之貨品原圖保持 100% HD 原檔不變。
 */
async function generateVirtualShopItemInfoWithAI(params: {
  itemName: string;
  photoBuf: Buffer;
  photoMime: string;
}): Promise<string | null> {
  const keys = [ENV.geminiApiKey, ENV.geminiApiKey2].filter((k) => Boolean(k && k.trim()));
  if (keys.length === 0) {
    console.warn("[virtualShop] AI info skipped: no Gemini API key configured");
    return null;
  }

  // 僅用於 AI Vision 輸入的記憶體輕量副本（不影響已寫入 S3 的 HD 原圖）
  let aiImgBuf = params.photoBuf;
  let aiMime = params.photoMime;
  try {
    aiImgBuf = await sharp(params.photoBuf)
      .rotate()
      .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    aiMime = "image/jpeg";
  } catch {
    // 若 sharp 無法處理該格式則直接使用原 buffer
  }
  const imgBase64 = aiImgBuf.toString("base64");

  const prompt = [
    "你係香港錢幣／紙幣／收藏品資料整理助手。",
    "請只根據附圖與貨品名稱，用繁體中文（香港用語）撰寫簡潔實用的基本背景資訊，純文字分段輸出（不要使用 Markdown 星號或 HTML 標籤）。",
    "建議涵蓋：發行年份／時期、國家或地區、面額或系列、材質或印刷特徵、主要圖案／設計簡介、歷史或收藏背景。",
    "嚴格規則：",
    "1. 絕對不可以提及任何市場價格、估價、參考價、升值預測、行情趨勢或買賣投資建議。",
    "2. 無法從圖片及貨品名稱確定的項目，切勿猜測或虛構，該項請直接寫「資料待補」。",
    "3. 字數精簡（約 120–300 字），方便買家在手機快速閱讀。",
    "",
    `貨品名稱：${params.itemName}`,
  ].join("\n");

  const models = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-flash-latest"];

  for (const key of keys) {
    for (const model of models) {
      for (let retry = 0; retry < 2; retry++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 18_000);
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
          const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: prompt },
                    { inline_data: { mime_type: aiMime, data: imgBase64 } },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 700,
                ...(model.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
              },
            }),
          });
          clearTimeout(timer);
          if (resp.status === 503 || resp.status === 429) {
            console.warn(`[virtualShop] AI info transient HTTP ${resp.status} (${model}, retry=${retry})`);
            if (retry === 0) {
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            break;
          }
          if (!resp.ok) {
            console.warn(`[virtualShop] AI info attempt failed (${model}, HTTP ${resp.status})`);
            break;
          }
          const json: any = await resp.json();
          const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
          const rawText = parts.map((p: any) => String(p?.text ?? "")).join("").trim();
          if (!rawText) break;
          const plain = rawText
            .replace(/<[^>]*>/g, "")
            .replace(/\*\*/g, "")
            .trim()
            .slice(0, 4000);
          if (plain.length > 0) return plain;
          break;
        } catch (err) {
          clearTimeout(timer);
          console.warn(`[virtualShop] AI info attempt error (${model}):`, String((err as any)?.message || err));
          break;
        }
      }
    }
  }
  return null;
}
