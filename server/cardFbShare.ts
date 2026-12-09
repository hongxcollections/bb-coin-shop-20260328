import crypto from "node:crypto";
import { getRawPool } from "./db";

const DEFAULT_SHARE_ORIGIN = "https://hongxcollections.com";
const FB_GRAPH_API_VERSION = "v20.0";

export function resolveShareOriginFromReq(
  req?: { headers?: Record<string, any>; protocol?: string; get?: (name: string) => string | undefined } | null
): string {
  if (!req) return DEFAULT_SHARE_ORIGIN;
  const host = (typeof req.get === "function" ? req.get("host") : req.headers?.host) || "";
  const cleanHost = String(host).split(",")[0].trim();
  if (!cleanHost || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanHost)) {
    return DEFAULT_SHARE_ORIGIN;
  }
  const forwardedProto = req.headers?.["x-forwarded-proto"];
  const proto =
    typeof forwardedProto === "string"
      ? forwardedProto.split(",")[0].trim()
      : req.protocol || "https";
  const safeProto = proto === "http" || proto === "https" ? proto : "https";
  return `${safeProto}://${cleanHost}`;
}

const GAME_LABELS: Record<string, string> = {
  pokemon: "Pokémon",
  yugioh: "遊戲王",
  mtg: "MTG",
  digimon: "數碼暴龍",
  onepiece: "航海王",
  dragonball: "龍珠",
  other: "其他",
};

export type CardShareItemType = "listing" | "wtb";
export type CardFbPostMode = "link" | "photo";

export interface CardFbShareConfigRaw {
  userId: number;
  pageName: string | null;
  pageId: string | null;
  pageAccessToken: string | null;
  autoShareEnabled: boolean;
  autoShareListing: boolean;
  autoShareWtb: boolean;
  postMode: CardFbPostMode;
  customTemplate: string | null;
}

export interface CardFbShareConfigSafe {
  configured: boolean;
  pageName: string;
  pageId: string;
  hasToken: boolean;
  tokenHint: string | null;
  autoShareEnabled: boolean;
  autoShareListing: boolean;
  autoShareWtb: boolean;
  postMode: CardFbPostMode;
  customTemplate: string;
}

export interface CardFbShareLogRow {
  id: number;
  ownerUserId: number;
  triggeredByUserId: number | null;
  itemType: CardShareItemType;
  itemId: number;
  triggerMode: "auto" | "manual";
  pageId: string;
  pageName: string | null;
  status: "success" | "failed";
  fbPostId: string | null;
  errorMessage: string | null;
  createdAt: string;
}

let _tablesChecked = false;

export async function ensureCardFbShareTables(): Promise<void> {
  if (_tablesChecked) return;
  const pool = await getRawPool();
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS card_fb_share_configs (
      userId INT NOT NULL PRIMARY KEY,
      pageName VARCHAR(120) NULL,
      pageId VARCHAR(100) NULL,
      pageAccessToken TEXT NULL,
      autoShareEnabled TINYINT NOT NULL DEFAULT 0,
      autoShareListing TINYINT NOT NULL DEFAULT 1,
      autoShareWtb TINYINT NOT NULL DEFAULT 1,
      postMode VARCHAR(20) NOT NULL DEFAULT 'link',
      customTemplate TEXT NULL,
      updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS card_fb_share_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      ownerUserId INT NOT NULL,
      triggeredByUserId INT NULL,
      itemType VARCHAR(20) NOT NULL,
      itemId INT NOT NULL,
      triggerMode VARCHAR(20) NOT NULL,
      pageId VARCHAR(100) NOT NULL,
      pageName VARCHAR(120) NULL,
      status VARCHAR(20) NOT NULL,
      fbPostId VARCHAR(120) NULL,
      errorMessage TEXT NULL,
      createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_card_fb_logs_owner_created (ownerUserId, createdAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  _tablesChecked = true;
}

function makeTokenHint(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export async function getCardFbShareConfigRaw(ownerUserId: number): Promise<CardFbShareConfigRaw | null> {
  await ensureCardFbShareTables();
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT userId, pageName, pageId, pageAccessToken, autoShareEnabled, autoShareListing, autoShareWtb, postMode, customTemplate
     FROM card_fb_share_configs
     WHERE userId = ? LIMIT 1`,
    [ownerUserId]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)[0];
  if (!r) return null;
  return {
    userId: Number(r.userId),
    pageName: r.pageName ?? null,
    pageId: r.pageId ?? null,
    pageAccessToken: r.pageAccessToken ?? null,
    autoShareEnabled: Number(r.autoShareEnabled ?? 0) === 1,
    autoShareListing: Number(r.autoShareListing ?? 1) === 1,
    autoShareWtb: Number(r.autoShareWtb ?? 1) === 1,
    postMode: r.postMode === "photo" ? "photo" : "link",
    customTemplate: r.customTemplate ?? null,
  };
}

export function toSafeConfig(raw: CardFbShareConfigRaw | null): CardFbShareConfigSafe {
  const pageId = raw?.pageId?.trim() ?? "";
  const hasToken = Boolean(raw?.pageAccessToken?.trim());
  return {
    configured: Boolean(pageId && hasToken),
    pageName: raw?.pageName?.trim() ?? "",
    pageId,
    hasToken,
    tokenHint: makeTokenHint(raw?.pageAccessToken),
    autoShareEnabled: Boolean(raw?.autoShareEnabled),
    autoShareListing: raw ? raw.autoShareListing : true,
    autoShareWtb: raw ? raw.autoShareWtb : true,
    postMode: raw?.postMode === "photo" ? "photo" : "link",
    customTemplate: raw?.customTemplate ?? "",
  };
}

export async function saveCardFbShareConfig(
  ownerUserId: number,
  input: {
    pageName?: string | null;
    pageId?: string | null;
    pageAccessToken?: string | null;
    clearToken?: boolean;
    autoShareEnabled: boolean;
    autoShareListing: boolean;
    autoShareWtb: boolean;
    postMode: CardFbPostMode;
    customTemplate?: string | null;
  }
): Promise<CardFbShareConfigSafe> {
  await ensureCardFbShareTables();
  const existing = await getCardFbShareConfigRaw(ownerUserId);

  const pageName = (input.pageName ?? "").trim() || null;
  const pageId = (input.pageId ?? "").trim() || null;
  let tokenToStore = existing?.pageAccessToken ?? null;
  if (input.clearToken) {
    tokenToStore = null;
  } else if (typeof input.pageAccessToken === "string" && input.pageAccessToken.trim().length > 0) {
    tokenToStore = input.pageAccessToken.trim();
  }

  const customTemplate = (input.customTemplate ?? "").trim() || null;
  const postMode: CardFbPostMode = input.postMode === "photo" ? "photo" : "link";

  const pool = await getRawPool();
  await pool.execute(
    `INSERT INTO card_fb_share_configs
       (userId, pageName, pageId, pageAccessToken, autoShareEnabled, autoShareListing, autoShareWtb, postMode, customTemplate)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       pageName = VALUES(pageName),
       pageId = VALUES(pageId),
       pageAccessToken = VALUES(pageAccessToken),
       autoShareEnabled = VALUES(autoShareEnabled),
       autoShareListing = VALUES(autoShareListing),
       autoShareWtb = VALUES(autoShareWtb),
       postMode = VALUES(postMode),
       customTemplate = VALUES(customTemplate)`,
    [
      ownerUserId,
      pageName,
      pageId,
      tokenToStore,
      input.autoShareEnabled ? 1 : 0,
      input.autoShareListing ? 1 : 0,
      input.autoShareWtb ? 1 : 0,
      postMode,
      customTemplate,
    ]
  );

  const updated = await getCardFbShareConfigRaw(ownerUserId);
  return toSafeConfig(updated);
}

export async function getCardFbShareLogs(ownerUserId: number, limit = 10): Promise<CardFbShareLogRow[]> {
  await ensureCardFbShareTables();
  const pool = await getRawPool();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const [rows]: any = await pool.query(
    `SELECT id, ownerUserId, triggeredByUserId, itemType, itemId, triggerMode, pageId, pageName, status, fbPostId, errorMessage, createdAt
     FROM card_fb_share_logs
     WHERE ownerUserId = ?
     ORDER BY id DESC
     LIMIT ?`,
    [ownerUserId, safeLimit]
  );
  const list = Array.isArray(rows[0]) ? rows[0] : rows;
  return list.map((r: any) => ({
    id: Number(r.id),
    ownerUserId: Number(r.ownerUserId),
    triggeredByUserId: r.triggeredByUserId != null ? Number(r.triggeredByUserId) : null,
    itemType: r.itemType === "wtb" ? "wtb" : "listing",
    itemId: Number(r.itemId),
    triggerMode: r.triggerMode === "auto" ? "auto" : "manual",
    pageId: String(r.pageId ?? ""),
    pageName: r.pageName ?? null,
    status: r.status === "success" ? "success" : "failed",
    fbPostId: r.fbPostId ?? null,
    errorMessage: r.errorMessage ?? null,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
  }));
}

async function writeCardFbShareLog(entry: {
  ownerUserId: number;
  triggeredByUserId: number | null;
  itemType: CardShareItemType;
  itemId: number;
  triggerMode: "auto" | "manual";
  pageId: string;
  pageName: string | null;
  status: "success" | "failed";
  fbPostId?: string | null;
  errorMessage?: string | null;
}): Promise<void> {
  try {
    await ensureCardFbShareTables();
    const pool = await getRawPool();
    await pool.execute(
      `INSERT INTO card_fb_share_logs
         (ownerUserId, triggeredByUserId, itemType, itemId, triggerMode, pageId, pageName, status, fbPostId, errorMessage)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.ownerUserId,
        entry.triggeredByUserId,
        entry.itemType,
        entry.itemId,
        entry.triggerMode,
        entry.pageId,
        entry.pageName,
        entry.status,
        entry.fbPostId ?? null,
        entry.errorMessage ? entry.errorMessage.slice(0, 1000) : null,
      ]
    );
  } catch (err) {
    console.error("[CardFbShare] Failed to write log:", err);
  }
}

export async function verifyFacebookPageToken(
  pageId: string,
  accessToken: string
): Promise<{ ok: true; pageId: string; pageName: string } | { ok: false; error: string }> {
  const cleanId = pageId.trim();
  const cleanToken = accessToken.trim();
  if (!cleanId || !cleanToken) {
    return { ok: false, error: "請填寫 Facebook Page ID 及 Page Access Token" };
  }
  try {
    const url = `https://graph.facebook.com/${FB_GRAPH_API_VERSION}/${encodeURIComponent(cleanId)}?fields=id,name&access_token=${encodeURIComponent(cleanToken)}`;
    const res = await fetch(url, { method: "GET" });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      const msg = data?.error?.message || `Facebook API 回應錯誤（HTTP ${res.status}）`;
      return { ok: false, error: msg };
    }
    return {
      ok: true,
      pageId: String(data.id ?? cleanId),
      pageName: String(data.name ?? ""),
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || "無法連線至 Facebook Graph API" };
  }
}

async function getCardWTBByIdRaw(id: number): Promise<any | null> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT w.*, u.name as buyerName
     FROM cardWantToBuy w
     LEFT JOIN users u ON u.id = w.userId
     WHERE w.id = ? LIMIT 1`,
    [id]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)[0];
  if (!r) return null;
  return {
    ...r,
    photoUrls: (() => {
      try {
        return JSON.parse(r.photoUrlsJson || "[]");
      } catch {
        return [];
      }
    })(),
  };
}

async function getCardListingByIdRaw(id: number): Promise<any | null> {
  const pool = await getRawPool();
  const [rows]: any = await pool.execute(
    `SELECT l.*, u.name as sellerName
     FROM cardListings l
     LEFT JOIN users u ON u.id = l.userId
     WHERE l.id = ? LIMIT 1`,
    [id]
  );
  const r = (Array.isArray(rows[0]) ? rows[0] : rows)[0];
  if (!r) return null;
  return {
    ...r,
    photoUrls: (() => {
      try {
        return JSON.parse(r.photoUrlsJson || "[]");
      } catch {
        return [];
      }
    })(),
  };
}

function buildSharePayload(
  itemType: CardShareItemType,
  item: any,
  customTemplate: string | null,
  shareOrigin?: string
): { message: string; linkUrl: string; imageUrl: string | null } {
  const origin = (shareOrigin || DEFAULT_SHARE_ORIGIN).replace(/\/+$/, "");
  const gameLabel = GAME_LABELS[item.game] ?? item.game ?? "";
  const linkUrl =
    itemType === "listing"
      ? `${origin}/cardzx/market?listing=${item.id}`
      : `${origin}/cardzx/market?wtb=${item.id}`;

  const firstPhoto =
    Array.isArray(item.photoUrls) && item.photoUrls.length > 0 && typeof item.photoUrls[0] === "string"
      ? item.photoUrls[0]
      : null;
  const candidateImage = firstPhoto || item.officialImageUrl || null;
  const imageUrl =
    typeof candidateImage === "string" && /^https?:\/\//i.test(candidateImage)
      ? candidateImage
      : null;

  const priceText =
    itemType === "listing"
      ? `HKD $${Number(item.priceHKD || 0).toLocaleString()}`
      : item.maxPriceHKD && Number(item.maxPriceHKD) > 0
        ? `上限 HKD $${Number(item.maxPriceHKD).toLocaleString()}`
        : "HKD 價格面議";

  let message: string;
  if (customTemplate && customTemplate.trim()) {
    message = customTemplate
      .replace(/\{game\}/g, gameLabel)
      .replace(/\{cardName\}/g, item.cardName || "")
      .replace(/\{rarity\}/g, item.rarity || "")
      .replace(/\{setName\}/g, item.setName || "")
      .replace(/\{price\}/g, priceText)
      .replace(/\{url\}/g, linkUrl);
    if (!message.includes(linkUrl)) {
      message = `${message.trim()}\n${linkUrl}`;
    }
  } else if (itemType === "listing") {
    const parts = [gameLabel, item.cardName, item.rarity, item.setName].filter(Boolean);
    message = `${parts.join(" · ")}\n${priceText}\n@每個人 歡迎登入網站齊來選購!\n${linkUrl}`;
  } else {
    const parts = [`[求購] ${gameLabel} · ${item.cardName}`, item.setName, priceText].filter(Boolean);
    message = `${parts.join("\n")}\n@每個人 歡迎登入網站齊來選購!\n${linkUrl}`;
  }

  return { message, linkUrl, imageUrl };
}

async function postToFacebookGraph(params: {
  pageId: string;
  accessToken: string;
  message: string;
  linkUrl: string;
  imageUrl: string | null;
  postMode: CardFbPostMode;
}): Promise<{ ok: true; postId: string } | { ok: false; error: string }> {
  const { pageId, accessToken, message, linkUrl, imageUrl, postMode } = params;

  const postAsLink = async () => {
    const body = new URLSearchParams();
    body.set("message", message);
    body.set("link", linkUrl);
    body.set("access_token", accessToken);
    const res = await fetch(
      `https://graph.facebook.com/${FB_GRAPH_API_VERSION}/${encodeURIComponent(pageId)}/feed`,
      { method: "POST", body }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      return {
        ok: false as const,
        error: data?.error?.message || `Facebook API 發帖失敗（HTTP ${res.status}）`,
      };
    }
    return { ok: true as const, postId: String(data.id ?? "") };
  };

  if (postMode === "photo" && imageUrl) {
    try {
      const body = new URLSearchParams();
      body.set("url", imageUrl);
      body.set("caption", message);
      body.set("access_token", accessToken);
      const res = await fetch(
        `https://graph.facebook.com/${FB_GRAPH_API_VERSION}/${encodeURIComponent(pageId)}/photos`,
        { method: "POST", body }
      );
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && !data?.error) {
        return { ok: true, postId: String(data.post_id ?? data.id ?? "") };
      }
      console.warn("[CardFbShare] Photo post failed, falling back to link post:", data?.error?.message);
    } catch (err: any) {
      console.warn("[CardFbShare] Photo post error, falling back to link post:", err?.message);
    }
  }

  try {
    return await postAsLink();
  } catch (err: any) {
    return { ok: false, error: err?.message || "無法連線至 Facebook Graph API" };
  }
}

export async function publishCardItemWithConfig(params: {
  config: CardFbShareConfigRaw;
  triggeredByUserId: number | null;
  itemType: CardShareItemType;
  itemId: number;
  triggerMode: "auto" | "manual";
  shareOrigin?: string;
}): Promise<{ ok: true; postId: string; pageName: string } | { ok: false; error: string }> {
  const { config, triggeredByUserId, itemType, itemId, triggerMode, shareOrigin } = params;
  const pageId = config.pageId?.trim() ?? "";
  const accessToken = config.pageAccessToken?.trim() ?? "";
  if (!pageId || !accessToken) {
    return { ok: false, error: "尚未完成 Facebook 專頁 ID 與 Access Token 設定" };
  }

  const item =
    itemType === "listing"
      ? await getCardListingByIdRaw(itemId)
      : await getCardWTBByIdRaw(itemId);
  if (!item) {
    return { ok: false, error: itemType === "listing" ? "找不到此上架卡牌" : "找不到此徵收記錄" };
  }

  const { message, linkUrl, imageUrl } = buildSharePayload(itemType, item, config.customTemplate, shareOrigin);
  const result = await postToFacebookGraph({
    pageId,
    accessToken,
    message,
    linkUrl,
    imageUrl,
    postMode: config.postMode,
  });

  if (result.ok) {
    await writeCardFbShareLog({
      ownerUserId: config.userId,
      triggeredByUserId,
      itemType,
      itemId,
      triggerMode,
      pageId,
      pageName: config.pageName,
      status: "success",
      fbPostId: result.postId,
    });
    return { ok: true, postId: result.postId, pageName: config.pageName || "Facebook 專頁" };
  } else {
    await writeCardFbShareLog({
      ownerUserId: config.userId,
      triggeredByUserId,
      itemType,
      itemId,
      triggerMode,
      pageId,
      pageName: config.pageName,
      status: "failed",
      errorMessage: result.error,
    });
    return { ok: false, error: result.error };
  }
}

export async function resolveAutoShareTargets(params: {
  itemType: CardShareItemType;
  creatorUserId: number;
}): Promise<CardFbShareConfigRaw[]> {
  const { itemType, creatorUserId } = params;
  const targets: CardFbShareConfigRaw[] = [];
  const seenPageIds = new Set<string>();

  const shouldTrigger = (cfg: CardFbShareConfigRaw | null): cfg is CardFbShareConfigRaw => {
    if (!cfg) return false;
    if (!cfg.autoShareEnabled) return false;
    if (!cfg.pageId?.trim() || !cfg.pageAccessToken?.trim()) return false;
    if (itemType === "listing" && !cfg.autoShareListing) return false;
    if (itemType === "wtb" && !cfg.autoShareWtb) return false;
    return true;
  };

  const merchantCfg = await getCardFbShareConfigRaw(creatorUserId);
  if (shouldTrigger(merchantCfg)) {
    const pid = merchantCfg.pageId!.trim();
    seenPageIds.add(pid);
    targets.push(merchantCfg);
  }

  const siteDefaultCfg = await getCardFbShareConfigRaw(0);
  if (shouldTrigger(siteDefaultCfg)) {
    const pid = siteDefaultCfg.pageId!.trim();
    if (!seenPageIds.has(pid)) {
      seenPageIds.add(pid);
      targets.push(siteDefaultCfg);
    }
  }

  return targets;
}

/**
 * Triggered asynchronously after a card listing or WTB is created.
 * - Posts to the creator's own merchant Facebook Fan Page if configured & enabled.
 * - Posts to the site-wide Admin default Facebook Fan Page (userId = 0) if configured & enabled.
 * - Deduplicates by pageId so the same Fan Page never receives duplicate posts.
 */
export async function triggerAutoShareForCardItem(params: {
  itemType: CardShareItemType;
  itemId: number;
  creatorUserId: number;
  shareOrigin?: string;
  targets?: CardFbShareConfigRaw[];
}): Promise<void> {
  const { itemType, itemId, creatorUserId, shareOrigin } = params;
  try {
    const targets = params.targets ?? (await resolveAutoShareTargets({ itemType, creatorUserId }));

    for (const cfg of targets) {
      await publishCardItemWithConfig({
        config: cfg,
        triggeredByUserId: creatorUserId,
        itemType,
        itemId,
        triggerMode: "auto",
        shareOrigin,
      });
    }
  } catch (err) {
    console.error("[CardFbShare] Auto-share background error:", err);
  }
}

// ─── One-Click Facebook OAuth Page Picker (in-memory, 10 min TTL) ────────────

export interface PendingFbPageItem {
  id: string;
  name: string;
  accessToken: string;
  pictureUrl: string | null;
}

interface PendingFbPageSession {
  userId: number;
  mode: "merchant" | "admin";
  pages: PendingFbPageItem[];
  expiresAt: number;
}

const PENDING_FB_PAGES = new Map<string, PendingFbPageSession>();
const PENDING_TTL_MS = 10 * 60 * 1000;

function cleanupExpiredPendingPages() {
  const now = Date.now();
  for (const [k, v] of PENDING_FB_PAGES.entries()) {
    if (v.expiresAt <= now) PENDING_FB_PAGES.delete(k);
  }
}

export function storePendingFbPageChoices(
  userId: number,
  mode: "merchant" | "admin",
  pages: PendingFbPageItem[]
): string {
  cleanupExpiredPendingPages();
  const token = crypto.randomBytes(24).toString("base64url");
  PENDING_FB_PAGES.set(token, {
    userId,
    mode,
    pages,
    expiresAt: Date.now() + PENDING_TTL_MS,
  });
  return token;
}

export function getPendingFbPageChoices(
  pickToken: string,
  userId: number,
  mode: "merchant" | "admin"
): Array<{ id: string; name: string; pictureUrl: string | null }> | null {
  cleanupExpiredPendingPages();
  const entry = PENDING_FB_PAGES.get(pickToken);
  if (!entry) return null;
  if (entry.userId !== userId || entry.mode !== mode) return null;
  return entry.pages.map((p) => ({
    id: p.id,
    name: p.name,
    pictureUrl: p.pictureUrl,
  }));
}

export async function selectPendingFbPageChoice(params: {
  pickToken: string;
  userId: number;
  mode: "merchant" | "admin";
  pageId: string;
}): Promise<{ ok: true; pageName: string; config: CardFbShareConfigSafe } | { ok: false; error: string }> {
  cleanupExpiredPendingPages();
  const entry = PENDING_FB_PAGES.get(params.pickToken);
  if (!entry || entry.userId !== params.userId || entry.mode !== params.mode) {
    return { ok: false, error: "專頁選擇已過期，請重新點選「一鍵連結 Facebook 專頁」" };
  }
  const chosen = entry.pages.find((p) => p.id === params.pageId);
  if (!chosen) {
    return { ok: false, error: "找不到所選的 Facebook 專頁" };
  }

  const ownerUserId = params.mode === "admin" ? 0 : params.userId;
  const existing = await getCardFbShareConfigRaw(ownerUserId);
  const saved = await saveCardFbShareConfig(ownerUserId, {
    pageName: chosen.name,
    pageId: chosen.id,
    pageAccessToken: chosen.accessToken,
    clearToken: false,
    autoShareEnabled: existing ? existing.autoShareEnabled : true,
    autoShareListing: existing ? existing.autoShareListing : true,
    autoShareWtb: existing ? existing.autoShareWtb : true,
    postMode: existing ? existing.postMode : "link",
    customTemplate: existing?.customTemplate ?? null,
  });

  PENDING_FB_PAGES.delete(params.pickToken);
  return { ok: true, pageName: chosen.name, config: saved };
}

export async function disconnectCardFbPage(ownerUserId: number): Promise<CardFbShareConfigSafe> {
  const existing = await getCardFbShareConfigRaw(ownerUserId);
  return saveCardFbShareConfig(ownerUserId, {
    pageName: null,
    pageId: null,
    pageAccessToken: null,
    clearToken: true,
    autoShareEnabled: false,
    autoShareListing: existing ? existing.autoShareListing : true,
    autoShareWtb: existing ? existing.autoShareWtb : true,
    postMode: existing ? existing.postMode : "link",
    customTemplate: existing?.customTemplate ?? null,
  });
}
