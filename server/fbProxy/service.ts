import { createHash, randomInt } from "crypto";
import { sql } from "drizzle-orm";
import { getDb, getAuctionById, getNotificationSettings } from "../db";
import { sendPushToUser } from "../push";
import { sendEmailWithDetails } from "../email";
import { sendOtpSms, checkViaTwilioVerify, isMainlandChina } from "../_core/sms";
import { generateOtp, setOtp, verifyOtp, canSendOtp, recordOtpSend } from "../_core/otpStore";
import {
  assertProxyConsent,
  checkPhoneBindConflicts,
  computeOutcome,
  deriveManualBaseline,
  displaySyncDecision,
  leaderKindForDisplay,
  filterUnnotified,
  needsProxyComment,
  planProxyNotifications,
  normalizeFbUsername,
  parseFbPostId,
  proxyEnableState,
  PROXY_DISABLED_NOTICE,
  PROXY_PAUSED_NOTICE,
  type ProxyEnableState,
  normalizePhone,
  validatePhoneE164,
  planCommentFailure,
  proxyCommentText,
  publicProxyView,
  registrationDeadline,
  settleAtClose,
  validateCancel,
  validateMaxAmount,
  validateModify,
  validateUnbind,
  planUnbindCancellations,
  type ManualBid,
  type ProxyNotification,
  type ProxyRegistration,
  type RecordedOutcome,
} from "./engine";

/**
 * Facebook 代理出價服務層（UAT）。
 * - 全開設計（Yee 2026-12-29）：FB_PROXY_ENABLED=true 時每帖 FB 展示型拍品
 *   （isDisplayOnly=1）預設開代理；商戶後台逐帖關（campaign.enabled=0），
 *   全部關＝全域暫停（fbProxySettings），全部開唔覆蓋逐帖關閉。真網站拍賣永遠唔開。
 * - Facebook 留言經 adapter；預設 dry-run，唔會真出留言。
 *   真留言（Davis Yee 身分／權限）未驗證，live mode 未接通前一律停並通知。
 */

export function fbProxyEnvEnabled(): boolean {
  return process.env.FB_PROXY_ENABLED === "true";
}
export function fbProxyCommentMode(): "dry-run" | "live" {
  return process.env.FB_PROXY_COMMENT_MODE === "live" ? "live" : "dry-run";
}

let ensured = false;
export async function ensureFbProxyTables(): Promise<void> {
  if (ensured) return;
  const db: any = await getDb();
  if (!db) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS fbProxyCampaigns (
      auctionId int NOT NULL PRIMARY KEY,
      enabled int NOT NULL DEFAULT 0,
      fbPostId varchar(64) NULL,
      createdBy int NOT NULL,
      createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS fbProxySettings (
      id int NOT NULL PRIMARY KEY,
      globalEnabled int NOT NULL DEFAULT 1,
      updatedBy int NULL,
      updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS fbProxyIdentities (
      userId int NOT NULL PRIMARY KEY,
      facebookId varchar(64) NOT NULL,
      facebookName varchar(255) NULL,
      phone varchar(32) NULL,
      pendingFacebookName varchar(255) NULL,
      pendingPhone varchar(32) NULL,
      method varchar(16) NOT NULL DEFAULT 'oauth',
      commenterFacebookId varchar(64) NULL,
      identityStatus varchar(16) NOT NULL DEFAULT 'unknown',
      verificationCodeHash varchar(128) NULL,
      codeExpiresAt timestamp NULL,
      createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fbproxy_identity_fb (facebookId)
    )`,
    `CREATE TABLE IF NOT EXISTS fbProxyRegistrations (
      id int AUTO_INCREMENT PRIMARY KEY,
      auctionId int NOT NULL,
      userId int NOT NULL,
      facebookId varchar(64) NOT NULL,
      facebookName varchar(255) NOT NULL,
      maxAmount decimal(12,2) NOT NULL,
      status varchar(16) NOT NULL DEFAULT 'active',
      priorityAt timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      executedPrice decimal(12,2) NULL,
      floorAmount decimal(12,2) NULL,
      used int NOT NULL DEFAULT 0,
      consentAt timestamp NULL,
      createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_fbproxy_reg (auctionId, userId),
      INDEX idx_fbproxy_reg_auction (auctionId, status)
    )`,
    `CREATE TABLE IF NOT EXISTS fbProxyEvents (
      id int AUTO_INCREMENT PRIMARY KEY,
      auctionId int NULL,
      userId int NULL,
      type varchar(48) NOT NULL,
      detail text NULL,
      createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fbproxy_events_auction (auctionId, id)
    )`,
    `CREATE TABLE IF NOT EXISTS fbProxyCommentJobs (
      id int AUTO_INCREMENT PRIMARY KEY,
      auctionId int NOT NULL,
      fbPostId varchar(64) NULL,
      commentText varchar(500) NOT NULL,
      attempt int NOT NULL DEFAULT 0,
      status varchar(24) NOT NULL DEFAULT 'pending',
      nextRetryAt timestamp NULL,
      lastError varchar(500) NULL,
      createdAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updatedAt timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_fbproxy_jobs_due (status, nextRetryAt)
    )`,
  ];
  for (const s of stmts) await db.execute(sql.raw(s));
  // 已有表補欄（手機綁定）：重複執行會報錯，逐條吞錯
  for (const s of [
    "ALTER TABLE fbProxyIdentities ADD COLUMN phone varchar(32) NULL",
    "ALTER TABLE fbProxyIdentities ADD COLUMN pendingFacebookName varchar(255) NULL",
    "ALTER TABLE fbProxyIdentities ADD COLUMN pendingPhone varchar(32) NULL",
    "ALTER TABLE fbProxyIdentities ADD UNIQUE KEY uq_fbproxy_identity_phone (phone)",
    "ALTER TABLE fbProxyRegistrations ADD COLUMN consentAt timestamp NULL",
    "ALTER TABLE fbProxyCommentJobs ADD COLUMN leaderName varchar(255) NULL",
    "ALTER TABLE fbProxyCommentJobs ADD COLUMN price decimal(12,2) NULL",
    "ALTER TABLE fbProxyCommentJobs ADD COLUMN nextBid decimal(12,2) NULL",
  ]) {
    try { await db.execute(sql.raw(s)); } catch { /* 已存在 */ }
  }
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

export async function logFbProxyEvent(auctionId: number | null, userId: number | null, type: string, detail?: unknown) {
  try {
    await ensureFbProxyTables();
    await exec(sql`INSERT INTO fbProxyEvents (auctionId, userId, type, detail) VALUES (${auctionId}, ${userId}, ${type}, ${detail == null ? null : JSON.stringify(detail)})`);
  } catch (e) {
    console.warn("[fbProxy] event log failed:", (e as Error)?.message);
  }
}

export async function getCampaign(auctionId: number) {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT * FROM fbProxyCampaigns WHERE auctionId = ${auctionId} LIMIT 1`);
  return r[0] ?? null;
}

/** 全域開關（全部關／全部開）：預設開；全部開唔覆蓋逐帖關閉 */
export async function getGlobalProxyEnabled(): Promise<boolean> {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT globalEnabled FROM fbProxySettings WHERE id = 1 LIMIT 1`);
  return r[0] ? Number(r[0].globalEnabled) === 1 : true;
}

export async function setGlobalProxyEnabled(input: { enabled: boolean; actorId: number }) {
  await ensureFbProxyTables();
  await exec(sql`INSERT INTO fbProxySettings (id, globalEnabled, updatedBy)
    VALUES (1, ${input.enabled ? 1 : 0}, ${input.actorId})
    ON DUPLICATE KEY UPDATE globalEnabled = ${input.enabled ? 1 : 0}, updatedBy = ${input.actorId}`);
  await logFbProxyEvent(null, input.actorId, input.enabled ? "proxy_global_enabled" : "proxy_global_disabled");
  if (!input.enabled) {
    await exec(sql`UPDATE fbProxyCommentJobs SET status = 'superseded' WHERE status IN ('pending','retry_scheduled')`);
  }
  return { globalEnabled: input.enabled };
}

/** 一帖代理狀態：展示型預設開；逐帖關／全域暫停／真網站拍賣唔適用 */
export async function getProxyEnableState(auctionId: number): Promise<ProxyEnableState> {
  const auction: any = await getAuctionById(auctionId);
  if (!auction) return "not_applicable";
  const campaign = await getCampaign(auctionId);
  return proxyEnableState({
    envEnabled: fbProxyEnvEnabled(),
    isDisplayOnly: Number(auction.isDisplayOnly ?? 0) === 1,
    globalEnabled: await getGlobalProxyEnabled(),
    perPostDisabled: !!campaign && Number(campaign.enabled) === 0,
  });
}

export async function isProxyEnabledFor(auctionId: number): Promise<boolean> {
  return (await getProxyEnableState(auctionId)) === "enabled";
}

/** 逐帖開關：關＝停新登記/修改/追價（已執行價保留、待發留言取消）；開返即恢復 */
export async function setCampaign(input: { auctionId: number; enabled: boolean; fbPostId?: string | null; actorId: number }) {
  await ensureFbProxyTables();
  const auction: any = await getAuctionById(input.auctionId);
  if (!auction) throw new Error("找不到拍賣");
  if (Number(auction.isDisplayOnly ?? 0) !== 1) throw new Error("代理出價只適用於 Facebook 展示型拍品");
  const fbPostId = input.fbPostId ?? parseFbPostId(auction.externalUrl ?? auction.fbPostUrl);
  await exec(sql`INSERT INTO fbProxyCampaigns (auctionId, enabled, fbPostId, createdBy)
    VALUES (${input.auctionId}, ${input.enabled ? 1 : 0}, ${fbPostId}, ${input.actorId})
    ON DUPLICATE KEY UPDATE enabled = ${input.enabled ? 1 : 0}, fbPostId = COALESCE(${fbPostId}, fbPostId)`);
  await logFbProxyEvent(input.auctionId, input.actorId, input.enabled ? "campaign_enabled" : "campaign_disabled");
  if (!input.enabled) {
    await exec(sql`UPDATE fbProxyCommentJobs SET status = 'superseded'
      WHERE auctionId = ${input.auctionId} AND status IN ('pending','retry_scheduled')`);
  }
  return { auctionId: input.auctionId, enabled: input.enabled, state: await getProxyEnableState(input.auctionId) };
}

/** 商戶後台拍賣頁：自己所有展示帖狀態 + 全域開關（頂部全部開關＋逐行開關） */
export async function merchantProxyStates(userId: number, isAdmin: boolean) {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT a.id, a.title, a.endTime, a.status, a.displayStatus, c.enabled AS campaignEnabled,
      (SELECT COUNT(*) FROM fbProxyRegistrations r WHERE r.auctionId = a.id AND r.status = 'active') AS registrantCount
    FROM auctions a LEFT JOIN fbProxyCampaigns c ON c.auctionId = a.id
    WHERE a.isDisplayOnly = 1 AND (${isAdmin ? 1 : 0} = 1 OR a.createdBy = ${userId})
      AND a.endTime > NOW()
      AND (a.status IS NULL OR a.status NOT IN ('sold','unsold','ended','closed','cancelled'))
      AND (a.displayStatus IS NULL OR a.displayStatus NOT IN ('sold','unsold','ended','closed','cancelled'))
    ORDER BY a.endTime ASC LIMIT 100`);
  const globalEnabled = await getGlobalProxyEnabled();
  return {
    globalEnabled,
    envEnabled: fbProxyEnvEnabled(),
    posts: r.map((a: any) => ({
      auctionId: Number(a.id),
      title: a.title,
      endTime: new Date(a.endTime).toISOString(),
      status: a.status,
      perPostEnabled: !(a.campaignEnabled != null && Number(a.campaignEnabled) === 0),
      state: proxyEnableState({
        envEnabled: fbProxyEnvEnabled(),
        isDisplayOnly: true,
        globalEnabled,
        perPostDisabled: a.campaignEnabled != null && Number(a.campaignEnabled) === 0,
      }),
      registrantCount: Number(a.registrantCount ?? 0),
    })),
  };
}

function mapReg(r: any): ProxyRegistration {
  return {
    id: Number(r.id),
    userId: Number(r.userId),
    facebookId: String(r.facebookId),
    facebookName: String(r.facebookName),
    maxAmount: Number(r.maxAmount),
    priorityAt: new Date(r.priorityAt).getTime(),
    status: r.status === "cancelled" ? "cancelled" : "active",
    executedPrice: r.executedPrice == null ? null : Number(r.executedPrice),
    floorAmount: r.floorAmount == null ? null : Number(r.floorAmount),
    used: Number(r.used) === 1,
  };
}

export async function listRegistrations(auctionId: number): Promise<ProxyRegistration[]> {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT * FROM fbProxyRegistrations WHERE auctionId = ${auctionId} ORDER BY priorityAt ASC, id ASC`);
  return r.map(mapReg);
}

export async function getPublicState(auctionId: number) {
  const state = await getProxyEnableState(auctionId);
  const enabled = state === "enabled";
  let count = 0;
  if (enabled) {
    const regs = await listRegistrations(auctionId);
    count = regs.filter((r) => r.status === "active").length;
  }
  const auction: any = await getAuctionById(auctionId);
  const regsForLeader = enabled && auction?.leaderName ? await listRegistrations(auctionId) : [];
  return {
    ...publicProxyView({ enabled, activeCount: count }),
    state,
    notice: state === "disabled" ? PROXY_DISABLED_NOTICE : state === "paused" ? PROXY_PAUSED_NOTICE : null,
    auction: auction
      ? {
          id: auction.id,
          title: auction.title,
          startingPrice: Number(auction.startingPrice),
          currentPrice: Number(auction.currentPrice),
          bidIncrement: Number(auction.bidIncrement ?? 30),
          endTime: new Date(auction.endTime).toISOString(),
          registrationDeadline: registrationDeadline(new Date(auction.endTime)).toISOString(),
          leaderName: auction.leaderName ?? null,
          leaderKind: leaderKindForDisplay(auction.leaderName ?? null, Number(auction.currentPrice), regsForLeader),
          nextBid: auction.nextBid != null ? Number(auction.nextBid)
            : auction.leaderName ? Number(auction.currentPrice) + Number(auction.bidIncrement ?? 30)
            : Number(auction.startingPrice),
          externalUrl: auction.externalUrl ?? auction.fbPostUrl ?? null,
          isDisplayOnly: Number(auction.isDisplayOnly ?? 0) === 1,
        }
      : null,
  };
}

// ─── 身分綁定 ────────────────────────────────────────────────────────────────

export async function getIdentity(userId: number) {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT * FROM fbProxyIdentities WHERE userId = ${userId} LIMIT 1`);
  return r[0] ?? null;
}

/** 官方綁定寫入：同一 Facebook 帳戶只綁一個網站帳戶（unique key 把關） */
export async function bindIdentity(input: {
  userId: number;
  facebookId: string;
  facebookName: string;
  method: "oauth" | "code";
}) {
  await ensureFbProxyTables();
  const existing = await rows(sql`SELECT userId FROM fbProxyIdentities WHERE facebookId = ${input.facebookId} LIMIT 1`);
  if (existing[0] && Number(existing[0].userId) !== input.userId) {
    throw new Error("呢個 Facebook 帳戶已經綁定另一個網站帳戶");
  }
  await exec(sql`INSERT INTO fbProxyIdentities (userId, facebookId, facebookName, method)
    VALUES (${input.userId}, ${input.facebookId}, ${input.facebookName}, ${input.method})
    ON DUPLICATE KEY UPDATE facebookId = ${input.facebookId}, facebookName = ${input.facebookName}, method = ${input.method}`);
  await logFbProxyEvent(null, input.userId, "identity_bound", { method: input.method });
  return getIdentity(input.userId);
}

/** 用戶本身用 Facebook 登入網站（openId = facebook_<id>）可直接官方綁定 */
export async function bindFromFacebookLogin(user: { id: number; openId?: string | null; name?: string | null }) {
  const m = /^facebook_(.+)$/.exec(user.openId ?? "");
  if (!m) return null;
  return bindIdentity({ userId: user.id, facebookId: m[1], facebookName: user.name ?? "", method: "oauth" });
}

const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

/** 驗證碼後備：產生一次性碼，用戶用 Facebook 帳戶喺帖留言，商戶核對留言者 ID */
export async function issueVerificationCode(userId: number): Promise<{ code: string; expiresAt: string }> {
  await ensureFbProxyTables();
  const code = `FBPROXY-${randomInt(100000, 999999)}`;
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const existing = await getIdentity(userId);
  if (existing) {
    await exec(sql`UPDATE fbProxyIdentities SET verificationCodeHash = ${hashCode(code)}, codeExpiresAt = ${expiresAt} WHERE userId = ${userId}`);
  } else {
    // 未綁定用戶先開一行 pending（facebookId 用暫時 placeholder，驗證成功先填真 ID）
    await exec(sql`INSERT INTO fbProxyIdentities (userId, facebookId, method, identityStatus, verificationCodeHash, codeExpiresAt)
      VALUES (${userId}, ${`pending_${userId}`}, 'code', 'unknown', ${hashCode(code)}, ${expiresAt})
      ON DUPLICATE KEY UPDATE verificationCodeHash = ${hashCode(code)}, codeExpiresAt = ${expiresAt}`);
  }
  await logFbProxyEvent(null, userId, "verification_code_issued");
  return { code, expiresAt: expiresAt.toISOString() };
}

/** 商戶／管理員核對留言：留言者 ID + 驗證碼正確先綁定，並記錄 ID 對照結果 */
export async function verifyCommentCode(input: {
  userId: number;
  code: string;
  commenterFacebookId: string;
  commenterName: string;
  actorId: number;
}) {
  await ensureFbProxyTables();
  const identity = await getIdentity(input.userId);
  if (!identity?.verificationCodeHash || hashCode(input.code.trim()) !== identity.verificationCodeHash) {
    throw new Error("驗證碼唔正確");
  }
  if (identity.codeExpiresAt && new Date(identity.codeExpiresAt).getTime() < Date.now()) {
    throw new Error("驗證碼已過期，請重新產生");
  }
  const oauthId = String(identity.facebookId).startsWith("pending_") ? null : String(identity.facebookId);
  const matched = oauthId != null && oauthId === input.commenterFacebookId;
  await bindIdentity({
    userId: input.userId,
    facebookId: input.commenterFacebookId,
    facebookName: input.commenterName,
    method: "code",
  });
  await exec(sql`UPDATE fbProxyIdentities SET commenterFacebookId = ${input.commenterFacebookId},
    identityStatus = ${oauthId == null ? "matched" : matched ? "matched" : "mismatch"},
    verificationCodeHash = NULL, codeExpiresAt = NULL WHERE userId = ${input.userId}`);
  await logFbProxyEvent(null, input.actorId, "identity_code_verified", {
    userId: input.userId,
    oauthVsCommenter: oauthId == null ? "no_oauth" : matched ? "matched" : "mismatch",
  });
  return { matched: oauthId == null ? true : matched, oauthVsCommenter: oauthId == null ? "no_oauth" : matched ? "matched" : "mismatch" };
}


// ─── Facebook 用戶名 + 手機驗證碼綁定（主方法，一次性；改名重新驗證） ───────

async function assertNoBindConflicts(input: { userId: number; facebookName: string; phone: string }) {
  const all = await rows(sql`SELECT userId, facebookName, phone FROM fbProxyIdentities
    WHERE facebookId NOT LIKE 'pending_%'`);
  const err = checkPhoneBindConflicts(all, input);
  if (err) throw new Error(err);
}

function validateBindInput(facebookName: string, phoneRaw: string) {
  const name = normalizeFbUsername(facebookName ?? "");
  if (name.length < 1 || name.length > 100) throw new Error("請輸入 Facebook 用戶名");
  const phone = normalizePhone(phoneRaw ?? "");
  const fmtErr = validatePhoneE164(phone);
  if (fmtErr) throw new Error(fmtErr);
  return { name, phone };
}

/** 發送綁定驗證碼（跟現有註冊 OTP 同一通道/限流；唔真發俾未授權號碼由 UI 把關） */
export async function sendPhoneBindOtp(input: { userId: number; facebookName: string; phone: string }) {
  await ensureFbProxyTables();
  const { name, phone } = validateBindInput(input.facebookName, input.phone);
  await assertNoBindConflicts({ userId: input.userId, facebookName: name, phone });
  const limit = canSendOtp(phone);
  if (!limit.ok) throw new Error(limit.reason ?? "請稍候再重新發送驗證碼");
  // 記低待綁定意圖，驗證成功先正式寫入（改名期間舊名照常生效）
  const existing = await getIdentity(input.userId);
  if (existing) {
    await exec(sql`UPDATE fbProxyIdentities SET pendingFacebookName = ${name}, pendingPhone = ${phone} WHERE userId = ${input.userId}`);
  } else {
    await exec(sql`INSERT INTO fbProxyIdentities (userId, facebookId, method, identityStatus, pendingFacebookName, pendingPhone)
      VALUES (${input.userId}, ${`pending_${input.userId}`}, 'phone_otp', 'unknown', ${name}, ${phone})
      ON DUPLICATE KEY UPDATE pendingFacebookName = ${name}, pendingPhone = ${phone}`);
  }
  const code = generateOtp();
  if (isMainlandChina(phone)) setOtp(phone, code);
  const smsResult = await sendOtpSms(phone, code);
  if (!smsResult.ok) throw new Error(smsResult.error ?? "驗證碼發送失敗，請稍後再試");
  recordOtpSend(phone);
  await logFbProxyEvent(null, input.userId, "identity_phone_otp_sent", { phone });
  return { success: true, phone };
}

/** 驗證手機碼完成綁定/改名：一個手機一個用戶名、一個網站帳戶一次綁定 */
export async function bindWithPhoneOtp(input: { userId: number; facebookName: string; phone: string; code: string }) {
  await ensureFbProxyTables();
  const { name, phone } = validateBindInput(input.facebookName, input.phone);
  const code = (input.code ?? "").trim();
  if (!/^\d{6}$/.test(code)) throw new Error("請輸入 6 位驗證碼");
  const identity = await getIdentity(input.userId);
  if (!identity || identity.pendingPhone !== phone || normalizeFbUsername(identity.pendingFacebookName ?? "") !== name) {
    throw new Error("請先發送驗證碼，再用同一用戶名同手機號碼完成綁定");
  }
  await assertNoBindConflicts({ userId: input.userId, facebookName: name, phone });
  if (isMainlandChina(phone)) {
    const result = verifyOtp(phone, code);
    if (result === "expired") throw new Error("驗證碼已過期，請重新發送");
    if (result === "too_many_attempts") throw new Error("驗證碼錯誤次數過多，請重新發送");
    if (result === "invalid") throw new Error("驗證碼不正確，請重新輸入");
  } else {
    const verifyResult = await checkViaTwilioVerify(phone, code);
    if (verifyResult === "error") throw new Error("驗證碼確認時出現錯誤，請稍後再試");
    if (verifyResult !== "approved") throw new Error("驗證碼不正確或已過期，請重新發送");
  }
  const wasBound = identity && !String(identity.facebookId).startsWith("pending_");
  const oldName = wasBound ? identity.facebookName : null;
  await exec(sql`INSERT INTO fbProxyIdentities (userId, facebookId, facebookName, phone, method, identityStatus)
    VALUES (${input.userId}, ${`phone:${phone}`}, ${name}, ${phone}, 'phone_otp', 'matched')
    ON DUPLICATE KEY UPDATE facebookId = ${`phone:${phone}`}, facebookName = ${name}, phone = ${phone},
      method = 'phone_otp', identityStatus = 'matched', pendingFacebookName = NULL, pendingPhone = NULL`);
  if (wasBound && oldName !== name) {
    await logFbProxyEvent(null, input.userId, "identity_username_changed", { oldName, newName: name, phone });
  } else {
    await logFbProxyEvent(null, input.userId, "identity_bound", { method: "phone_otp", facebookName: name, phone });
  }
  return getIdentity(input.userId);
}

/** 管理員後台查某用戶代理綁定狀態 */
export async function adminGetBinding(userId: number) {
  await ensureFbProxyTables();
  const identity = await getIdentity(userId);
  const bound = !!identity && !String(identity.facebookId).startsWith("pending_");
  const active = await rows(sql`SELECT COUNT(*) AS c FROM fbProxyRegistrations WHERE userId = ${userId} AND status = 'active'`);
  return {
    bound,
    facebookName: bound ? identity.facebookName ?? null : null,
    phone: bound ? identity.phone ?? null : null,
    method: bound ? identity.method ?? null : null,
    activeRegistrationCount: Number(active[0]?.c ?? 0),
  };
}

/**
 * 管理員後台代登記代理出價綁定（Yee 2026-12-30）：超級管理員喺會員管理
 * 只輸入 Facebook 用戶名就幫該用戶綁定，唔使手機驗證碼；用戶有註冊電話
 * 就一併用嗰個電話（衝突就報錯唔綁），冇電話就用 admin:<userId> 佔位。
 * 用戶名全站唯一（唔分大小寫），已綁俾其他用戶就報錯。已綁定嘅用戶
 * 再登記新名即係管理員改名。
 */
export async function adminBindIdentity(input: { userId: number; facebookName: string; actorId: number; userPhone?: string | null }) {
  await ensureFbProxyTables();
  const name = normalizeFbUsername(input.facebookName ?? "");
  if (name.length < 1 || name.length > 100) throw new Error("請輸入 Facebook 用戶名");
  let phone: string | null = null;
  if (input.userPhone) {
    const normalized = normalizePhone(input.userPhone);
    if (!validatePhoneE164(normalized)) phone = normalized;
  }
  const all = await rows(sql`SELECT userId, facebookName, phone FROM fbProxyIdentities
    WHERE facebookId NOT LIKE 'pending_%'`);
  for (const r of all) {
    if (Number(r.userId) === input.userId) continue;
    if (r.facebookName && normalizeFbUsername(r.facebookName).toLowerCase() === name.toLowerCase()) {
      throw new Error("呢個 Facebook 用戶名已經綁定另一個網站帳戶");
    }
    if (phone && r.phone && normalizePhone(r.phone) === phone) {
      throw new Error("呢個用戶嘅電話已經綁定另一個網站帳戶，唔可以代登記");
    }
  }
  const existing = await getIdentity(input.userId);
  const wasBound = !!existing && !String(existing.facebookId).startsWith("pending_");
  const oldName = wasBound ? existing.facebookName : null;
  const facebookId = phone ? `phone:${phone}` : `admin:${input.userId}`;
  await exec(sql`INSERT INTO fbProxyIdentities (userId, facebookId, facebookName, phone, method, identityStatus)
    VALUES (${input.userId}, ${facebookId}, ${name}, ${phone}, 'admin', 'matched')
    ON DUPLICATE KEY UPDATE facebookId = ${facebookId}, facebookName = ${name}, phone = ${phone},
      method = 'admin', identityStatus = 'matched', pendingFacebookName = NULL, pendingPhone = NULL`);
  await logFbProxyEvent(null, input.userId, wasBound && oldName !== name ? "identity_username_changed" : "identity_bound", {
    method: "admin", facebookName: name, oldName, phone, actorId: input.actorId,
  });
  return adminGetBinding(input.userId);
}

/**
 * 取消綁定 Facebook 用戶：有生效中代理登記唔再擋住，一併取消已登記
 * 嘅代理出價（跟現有取消規則：已執行價保留有效、只停未來追價，
 * 寫取消事件並重新評估領先顯示），再清除用戶名/電話綁定
 * （facebookId 退回 pending placeholder，釋放 unique 名/電話），
 * 之後可以再用用戶名+手機碼重新綁定（包括綁返同一名/電話）。
 * 已執行出價同登記紀錄保留喺 fbProxyRegistrations，唔刪。
 */
export async function unbindIdentity(input: { userId: number; now?: Date }) {
  const now = input.now ?? new Date();
  await ensureFbProxyTables();
  const identity = await getIdentity(input.userId);
  const bound = !!identity && !String(identity.facebookId).startsWith("pending_");
  const err = validateUnbind({ bound });
  if (err) throw new Error(err);
  const oldName = identity.facebookName ?? null;
  const oldPhone = identity.phone ?? null;
  // 先取消所有生效中代理登記（逐帖寫取消事件，之後重新評估領先顯示）
  const activeRows = await rows(sql`SELECT * FROM fbProxyRegistrations
    WHERE userId = ${input.userId} AND status = 'active' ORDER BY auctionId ASC, id ASC`);
  const activeRegs = activeRows.map((r: any) => ({ ...mapReg(r), auctionId: Number(r.auctionId) }));
  const cancellations = planUnbindCancellations(activeRegs);
  for (const c of cancellations) {
    await exec(sql`UPDATE fbProxyRegistrations SET status = 'cancelled' WHERE id = ${c.registrationId} AND status = 'active'`);
    await logFbProxyEvent(c.auctionId, input.userId, "proxy_cancelled", { bindingPrice: c.bindingPrice, reason: "unbind" });
  }
  for (const auctionId of [...new Set(cancellations.map((c) => c.auctionId))]) {
    await executeProxyNow(auctionId, now, "reconcile");
  }
  await exec(sql`UPDATE fbProxyIdentities
    SET facebookId = ${`pending_${input.userId}`}, facebookName = NULL, phone = NULL,
      pendingFacebookName = NULL, pendingPhone = NULL, commenterFacebookId = NULL,
      identityStatus = 'unknown', verificationCodeHash = NULL, codeExpiresAt = NULL
    WHERE userId = ${input.userId}`);
  await logFbProxyEvent(null, input.userId, "identity_unbound", {
    facebookName: oldName,
    phone: oldPhone,
    cancelledRegistrationCount: cancellations.length,
  });
  return {
    success: true,
    bound: false,
    cancelledRegistrationCount: cancellations.length,
    cancelledRegistrations: cancellations.map((c) => ({ auctionId: c.auctionId, bindingPrice: c.bindingPrice })),
  };
}

// ─── 登記／改價／取消 ────────────────────────────────────────────────────────

async function requireEnabledDisplayAuction(auctionId: number) {
  const auction: any = await getAuctionById(auctionId);
  if (!auction) throw new Error("找不到拍賣");
  if (Number(auction.isDisplayOnly ?? 0) !== 1) throw new Error("代理出價只適用於 Facebook 展示型拍品");
  const state = await getProxyEnableState(auctionId);
  if (state === "disabled") throw new Error(PROXY_DISABLED_NOTICE);
  if (state !== "enabled") throw new Error(PROXY_PAUSED_NOTICE);
  return auction;
}

export async function registerProxy(input: { auctionId: number; user: { id: number; openId?: string | null; name?: string | null; isBanned?: number }; maxAmount: number; consent?: boolean; now?: Date }) {
  const now = input.now ?? new Date();
  const auction = await requireEnabledDisplayAuction(input.auctionId);
  if (auction.createdBy === input.user.id) throw new Error("商戶唔可以登記代理買自己嘅貨");
  if (input.user.isBanned === 1) throw new Error("帳號已被停權，無法登記代理出價");
  const endTime = new Date(auction.endTime);
  if (now.getTime() >= registrationDeadline(endTime).getTime()) {
    throw new Error("代理出價登記／修改／取消已於截標前半小時停止");
  }
  validateMaxAmount(input.maxAmount, Number(auction.startingPrice), Number(auction.bidIncrement ?? 30));
  const identity = await getIdentity(input.user.id);
  if (!identity || String(identity.facebookId).startsWith("pending_")) {
    throw new Error("請先用 Facebook 用戶名加手機驗證碼綁定，先可以登記代理出價");
  }
  const existing = (await listRegistrations(input.auctionId)).find((r) => r.userId === input.user.id);
  if (existing && existing.status === "cancelled") {
    const floor = Math.max(existing.executedPrice ?? 0, existing.floorAmount ?? 0);
    if (floor > 0 && input.maxAmount < floor) {
      throw new Error(`已執行／已使用嘅代理價 $${floor} 有效，重新登記上限最低只可以係 $${floor}`);
    }
  }
  if (existing && existing.status === "active") {
    return modifyProxy({ auctionId: input.auctionId, userId: input.user.id, maxAmount: input.maxAmount, consent: input.consent, now });
  }
  assertProxyConsent({ action: "register", consent: input.consent });
  await exec(sql`INSERT INTO fbProxyRegistrations (auctionId, userId, facebookId, facebookName, maxAmount, status, priorityAt, consentAt)
    VALUES (${input.auctionId}, ${input.user.id}, ${identity.facebookId}, ${identity.facebookName ?? input.user.name ?? ""}, ${input.maxAmount}, 'active', ${now}, ${now})
    ON DUPLICATE KEY UPDATE maxAmount = ${input.maxAmount}, status = 'active', priorityAt = ${now}, consentAt = ${now},
      facebookId = ${identity.facebookId}, facebookName = ${identity.facebookName ?? input.user.name ?? ""}`);
  await logFbProxyEvent(input.auctionId, input.user.id, "proxy_registered", { maxAmount: input.maxAmount, consentAt: now.toISOString() });
  const execution = await executeProxyNow(input.auctionId, now);
  return { success: true, ...execution };
}

export async function modifyProxy(input: { auctionId: number; userId: number; maxAmount: number; consent?: boolean; now?: Date }) {
  const now = input.now ?? new Date();
  const auction = await requireEnabledDisplayAuction(input.auctionId);
  const reg = (await listRegistrations(input.auctionId)).find((r) => r.userId === input.userId);
  if (!reg) throw new Error("未有代理登記");
  const { priorityAt } = validateModify(reg, input.maxAmount, now, new Date(auction.endTime), Number(auction.startingPrice), Number(auction.bidIncrement ?? 30));
  const action = input.maxAmount > reg.maxAmount ? "raise" : input.maxAmount < reg.maxAmount ? "lower" : "same";
  assertProxyConsent({ action, consent: input.consent });
  if (action === "raise") {
    await exec(sql`UPDATE fbProxyRegistrations SET maxAmount = ${input.maxAmount}, priorityAt = ${new Date(priorityAt)}, consentAt = ${now} WHERE id = ${reg.id}`);
  } else {
    await exec(sql`UPDATE fbProxyRegistrations SET maxAmount = ${input.maxAmount}, priorityAt = ${new Date(priorityAt)} WHERE id = ${reg.id}`);
  }
  await logFbProxyEvent(input.auctionId, input.userId, "proxy_modified", {
    maxAmount: input.maxAmount,
    ...(action === "raise" ? { consentAt: now.toISOString() } : {}),
  });
  // 提高、降低、同額修改都即時重新評估：未使用降低（例 200→100→50）
  // 要即時以新上限計領先並顯示領先名；已執行降低受地板限制，重新評估唔會倒退已出價。
  const execution = await executeProxyNow(input.auctionId, now, input.maxAmount > reg.maxAmount ? "forward" : "reconcile");
  return { success: true, ...execution };
}

export async function cancelProxy(input: { auctionId: number; userId: number; now?: Date }) {
  const now = input.now ?? new Date();
  const auction = await requireEnabledDisplayAuction(input.auctionId);
  const reg = (await listRegistrations(input.auctionId)).find((r) => r.userId === input.userId);
  if (!reg) throw new Error("未有代理登記");
  const { bindingPrice } = validateCancel(reg, now, new Date(auction.endTime));
  await exec(sql`UPDATE fbProxyRegistrations SET status = 'cancelled' WHERE id = ${reg.id}`);
  await logFbProxyEvent(input.auctionId, input.userId, "proxy_cancelled", { bindingPrice });
  // 取消後即時重新評估顯示：未使用完全取消→回復人手/未有出價；
  // 已執行取消→已執行價同領先名保留（outcome 仍計已執行候選）。
  const execution = await executeProxyNow(input.auctionId, now, "reconcile");
  return { success: true, bindingPrice, ...execution };
}

// ─── Facebook 留言 adapter（dry-run 預設） ───────────────────────────────────

export interface FbCommentAdapter {
  findExisting(fbPostId: string | null, text: string): Promise<boolean>;
  post(fbPostId: string | null, text: string): Promise<{ commentId: string; dryRun: boolean }>;
}

export const dryRunAdapter: FbCommentAdapter = {
  async findExisting() {
    return false;
  },
  async post(fbPostId, text) {
    console.log(`[fbProxy][dry-run] would comment as Davis Yee on post ${fbPostId ?? "(unknown)"}: ${text}`);
    return { commentId: `dry-run-${Date.now()}`, dryRun: true };
  },
};

export const liveAdapterNotConfigured: FbCommentAdapter = {
  async findExisting() {
    throw new Error("Facebook 真留言未接通（Davis Yee 身分／權限未驗證）");
  },
  async post() {
    throw new Error("Facebook 真留言未接通（Davis Yee 身分／權限未驗證）");
  },
};

export function getCommentAdapter(): FbCommentAdapter {
  return fbProxyCommentMode() === "live" ? liveAdapterNotConfigured : dryRunAdapter;
}


// ─── 用戶通知（Web Push 免費 + 電郵後備，唔用收費 SMS）──────────────────────

const NOTIFY_COPY: Record<ProxyNotification["kind"], { title: (t: string) => string; body: (price: number) => string; eventType: string }> = {
  leading: {
    title: (t) => `代理出價領先 — ${t}`,
    body: (price) => `你嘅代理出價已執行，現價 $${price}，你領先緊。`,
    eventType: "proxy_leading",
  },
  outbid: {
    title: (t) => `⚡ 代理出價被超越 — ${t}`,
    body: (price) => `現價已升到 $${price}，你嘅代理上限已被超越。`,
    eventType: "proxy_outbid",
  },
  won: {
    title: (t) => `🎉 恭喜得標 — ${t}`,
    body: (price) => `你以代理出價 $${price} 得標，請留意商戶聯絡安排付款交收。`,
    eventType: "proxy_won",
  },
};

/**
 * 發通知俾一個用戶：Web Push（現有機制、免費，用戶有訂閱先收到）
 * + 電郵後備（現有 Resend、受通知設定同用戶 opt-in 把關）。
 * 唔用 SMS（收費）。失敗唔好阻住競價流程。
 */
async function sendProxyUserNotification(auction: any, n: ProxyNotification): Promise<{ push: number; email: boolean }> {
  const copy = NOTIFY_COPY[n.kind];
  const title = copy.title(auction.title ?? "拍賣");
  const body = copy.body(n.price);
  let push = 0;
  let email = false;
  try {
    push = await sendPushToUser(n.userId, {
      title,
      body,
      url: `/auctions/${auction.id}/proxy`,
      tag: `fbproxy-${n.dedupeKey}`,
    });
  } catch (e) {
    console.warn("[fbProxy] push notify failed:", (e as Error)?.message);
  }
  try {
    const settings: any = await getNotificationSettings();
    const enabled = n.kind === "won" ? settings?.enableWon : settings?.enableOutbid;
    if (settings && enabled && settings.senderEmail) {
      const userRows = await rows(sql`SELECT email, name, notifyOutbid, notifyWon FROM users WHERE id = ${n.userId} LIMIT 1`);
      const u = userRows[0];
      const optedIn = n.kind === "won" ? Number(u?.notifyWon ?? 1) === 1 : Number(u?.notifyOutbid ?? 1) === 1;
      if (u?.email && optedIn) {
        const origin = process.env.FB_PROXY_PUBLIC_ORIGIN ?? "https://hongxcollections.com";
        const res = await sendEmailWithDetails({
          to: u.email,
          senderName: settings.senderName ?? "大BB錢幣店",
          senderEmail: settings.senderEmail,
          subject: title,
          html: `<p>${body}</p><p><a href="${origin}/auctions/${auction.id}/proxy">查看代理出價狀態</a></p>`,
        });
        email = !!res.ok;
      }
    }
  } catch (e) {
    console.warn("[fbProxy] email notify failed:", (e as Error)?.message);
  }
  return { push, email };
}

/**
 * 按計劃發通知並記錄：proxy_notified 事件做去重憑證，
 * 同時寫 proxy_leading/outbid/won 事件入用戶自己嘅狀態時間線。
 */
async function dispatchProxyNotifications(
  auction: any,
  phase: "live" | "countdown" | "closed",
  prev: RecordedOutcome | null,
  outcome: any,
  regs: ProxyRegistration[],
) {
  try {
    const planned = planProxyNotifications({ auctionId: Number(auction.id), phase, prev, outcome, proxies: regs });
    if (planned.length === 0) return;
    const doneRows = await rows(sql`SELECT detail FROM fbProxyEvents
      WHERE auctionId = ${auction.id} AND type = 'proxy_notified' ORDER BY id DESC LIMIT 200`);
    const doneKeys = doneRows
      .map((r: any) => {
        try { return (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail)?.dedupeKey; } catch { return null; }
      })
      .filter(Boolean);
    for (const n of filterUnnotified(planned, doneKeys)) {
      const sent = await sendProxyUserNotification(auction, n);
      await logFbProxyEvent(Number(auction.id), n.userId, NOTIFY_COPY[n.kind].eventType, {
        price: n.price,
        prevPrice: n.prevPrice ?? null,
        causeKind: n.causeKind ?? null,
        causeAmount: n.causeAmount ?? null,
        competingProxyCount: n.competingProxyCount ?? null,
      });
      await logFbProxyEvent(Number(auction.id), n.userId, "proxy_notified", {
        kind: n.kind, price: n.price, dedupeKey: n.dedupeKey, push: sent.push, email: sent.email,
      });
    }
  } catch (e) {
    console.warn("[fbProxy] notification dispatch failed:", (e as Error)?.message);
  }
}

/** 用戶自己嘅代理狀態時間線（只回自己事件，唔洩漏其他人上限） */
export async function myProxyTimeline(auctionId: number, userId: number) {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT id, type, detail, createdAt FROM fbProxyEvents
    WHERE auctionId = ${auctionId} AND userId = ${userId}
      AND type IN ('proxy_registered', 'proxy_modified', 'proxy_cancelled', 'proxy_leading', 'proxy_outbid', 'proxy_won')
    ORDER BY id DESC LIMIT 50`);
  return r.map((e: any) => {
    let detail: any = null;
    try { detail = typeof e.detail === "string" ? JSON.parse(e.detail) : e.detail; } catch { detail = null; }
    return {
      id: Number(e.id),
      type: e.type,
      maxAmount: detail?.maxAmount ?? null,
      price: detail?.price ?? null,
      bindingPrice: detail?.bindingPrice ?? null,
      prevPrice: detail?.prevPrice ?? null,
      causeKind: detail?.causeKind ?? null,
      causeAmount: detail?.causeAmount ?? null,
      competingProxyCount: detail?.competingProxyCount ?? null,
      createdAt: new Date(e.createdAt).toISOString(),
    };
  });
}

/**
 * 執行一次代理計算：領先者係代理而且價錢變咗，先出（或 dry-run）一則留言。
 * 失敗按 planCommentFailure 處理：3 分鐘重試一次／停並通知／倒數結算。
 */
export async function executeProxyOutcome(input: {
  auctionId: number;
  manualBids: ManualBid[];
  phase: "live" | "countdown" | "closed";
  now?: Date;
  adapter?: FbCommentAdapter;
  displaySyncMode?: "forward" | "reconcile";
}) {
  const now = input.now ?? new Date();
  const auction: any = await getAuctionById(input.auctionId);
  if (!auction) throw new Error("找不到拍賣");
  const enableState = await getProxyEnableState(input.auctionId);
  const regs = await listRegistrations(input.auctionId);
  const outcome =
    input.phase === "closed"
      ? settleAtClose({
          startingPrice: Number(auction.startingPrice),
          increment: Number(auction.bidIncrement ?? 30),
          proxies: regs,
          manualBidsBeforeCut: input.manualBids,
        })
      : computeOutcome({
          startingPrice: Number(auction.startingPrice),
          increment: Number(auction.bidIncrement ?? 30),
          proxies: regs,
          manualBids: input.manualBids,
        });
  // 逐帖關／全域暫停／真網站拍賣：唔追價、唔出留言、唔改已執行價；
  // 只記錄人手基準，同步高過已執行價嘅人手領先顯示
  if (enableState !== "enabled" && input.phase === "live") {
    await exec(sql`UPDATE fbProxyCommentJobs SET status = 'superseded'
      WHERE auctionId = ${input.auctionId} AND status IN ('pending','retry_scheduled')`);
    const topManual = [...input.manualBids].sort((a, b) => b.amount - a.amount)[0];
    const executedLeader = regs
      .filter((r) => r.status === "active" && r.executedPrice != null)
      .sort((a, b) => (b.executedPrice ?? 0) - (a.executedPrice ?? 0))[0];
    if (topManual && topManual.amount > (executedLeader?.executedPrice ?? 0)) {
      try {
        await exec(sql`UPDATE auctions SET currentPrice = ${topManual.amount}, leaderName = ${topManual.name},
          nextBid = ${topManual.amount + Number(auction.bidIncrement ?? 30)}
          WHERE id = ${input.auctionId} AND isDisplayOnly = 1`);
      } catch (e) { console.warn("[fbProxy] display sync failed:", (e as Error)?.message); }
    }
    await logFbProxyEvent(input.auctionId, null, "outcome_executed", {
      phase: input.phase, leader: outcome.leader, price: outcome.price,
      manualBids: input.manualBids, comment: null, proxyState: enableState,
    });
    return { outcome, comment: null };
  }
  // 寫返已用／下限
  for (const id of outcome.usedProxyIds) {
    await exec(sql`UPDATE fbProxyRegistrations SET used = 1, floorAmount = GREATEST(COALESCE(floorAmount, 0), ${outcome.floors[id] ?? 0}) WHERE id = ${id}`);
  }
  const leaderReg =
    outcome.leader?.kind === "proxy" ? regs.find((r) => r.userId === outcome.leader?.userId) : undefined;
  let comment: { text: string; status: string } | null = null;
  if (leaderReg && needsProxyComment(leaderReg, outcome.price) && outcome.price != null) {
    const text = proxyCommentText(leaderReg.facebookName, outcome.price, Number(auction.bidIncrement ?? 30), outcome.competingProxyCount);
    if (input.phase !== "live") {
      // 倒數／截標後唔遲到留言，保留紀錄結算
      await logFbProxyEvent(input.auctionId, leaderReg.userId, "comment_reconcile_at_close", { text, price: outcome.price });
      comment = { text, status: "reconcile_at_close" };
    } else {
      const campaign = await getCampaign(input.auctionId);
      const job = await createCommentJob(
        input.auctionId,
        campaign?.fbPostId ?? parseFbPostId(auction.externalUrl ?? auction.fbPostUrl),
        text, {
        leaderName: leaderReg.facebookName,
        price: outcome.price,
        nextBid: outcome.price + Number(auction.bidIncrement ?? 30),
      });
      // 即時 trigger：預設只產生待發 job，Muse watcher（hook 每15秒）即刻去 FB 出留言；
      // 明確傳入 adapter（測試）先即場執行。已執行價即刻綁定，唔等留言成功。
      comment = {
        text,
        status: input.adapter
          ? await attemptCommentJob(job, input.adapter, new Date(auction.endTime), now)
          : "pending",
      };
      await exec(sql`UPDATE fbProxyRegistrations SET executedPrice = ${outcome.price} WHERE id = ${leaderReg.id}`);
    }
  }
  // 競態：重算後領先者唔係代理（manual bid 高過代理上限）→ 取消待發代理留言，
  // 唔好用舊價出留言；被超越通知由 dispatchProxyNotifications 處理。
  if (input.phase === "live" && outcome.leader?.kind !== "proxy") {
    await ensureFbProxyTables();
    await exec(sql`UPDATE fbProxyCommentJobs SET status = 'superseded'
      WHERE auctionId = ${input.auctionId} AND status IN ('pending','retry_scheduled')`);
  }
  const prevOutcome = await getLastRecordedOutcome(input.auctionId);
  await logFbProxyEvent(input.auctionId, null, "outcome_executed", {
    phase: input.phase,
    leader: outcome.leader,
    price: outcome.price,
    manualBids: input.manualBids,
    comment,
  });
  await dispatchProxyNotifications(auction, input.phase, prevOutcome, outcome, regs);
  // 同步 display 現價／領先者／下一口：forward 唔倒退；
  // reconcile（降低/取消）以重新計算為準，可回復人手領先或未有出價。
  if (input.phase === "live") {
    const sync = displaySyncDecision({
      mode: input.displaySyncMode ?? "forward",
      outcome,
      currentPrice: Number(auction.currentPrice ?? 0),
      startingPrice: Number(auction.startingPrice),
      increment: Number(auction.bidIncrement ?? 30),
    });
    if (sync) {
      try {
        await exec(sql`UPDATE auctions SET currentPrice = ${sync.currentPrice}, leaderName = ${sync.leaderName},
          nextBid = ${sync.nextBid} WHERE id = ${input.auctionId} AND isDisplayOnly = 1`);
      } catch (e) {
        console.warn("[fbProxy] display sync failed:", (e as Error)?.message);
      }
    }
  }
  return { outcome, comment };
}

/**
 * 更正「自己代理追自己人手出價」事故（watcher 密鑰授權，商戶指示先用）：
 * 將該登記嘅 executedPrice／floorAmount 改返事故前數值，再以 reconcile
 * 模式重算，令 display 現價／領先者回復人手領先。唔改上限、唔取消登記。
 */
export async function correctSelfChase(input: {
  auctionId: number;
  facebookName: string;
  executedPrice: number;
  floorAmount: number;
  manualBids: ManualBid[];
}) {
  await ensureFbProxyTables();
  const regs = await listRegistrations(input.auctionId);
  const reg = regs.find(
    (r) => r.status === "active" && r.facebookName.trim().toLowerCase() === input.facebookName.trim().toLowerCase(),
  );
  if (!reg) throw new Error("找不到該用戶嘅代理登記");
  await exec(sql`UPDATE fbProxyRegistrations SET executedPrice = ${input.executedPrice}, floorAmount = ${input.floorAmount}
    WHERE id = ${reg.id}`);
  await logFbProxyEvent(input.auctionId, reg.userId, "self_chase_corrected", {
    facebookName: input.facebookName,
    executedPrice: input.executedPrice,
    floorAmount: input.floorAmount,
  });
  const { outcome, comment } = await executeProxyOutcome({
    auctionId: input.auctionId,
    manualBids: input.manualBids,
    phase: "live",
    displaySyncMode: "reconcile",
  });
  return { correctedRegistrationId: reg.id, outcome, comment };
}

/** 上次已記錄 outcome（推導人手基準、防重複留言用） */
export async function getLastRecordedOutcome(auctionId: number): Promise<RecordedOutcome | null> {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT detail FROM fbProxyEvents
    WHERE auctionId = ${auctionId} AND type = 'outcome_executed' ORDER BY id DESC LIMIT 1`);
  if (!r[0]?.detail) return null;
  try {
    const d = typeof r[0].detail === "string" ? JSON.parse(r[0].detail) : r[0].detail;
    return {
      leaderName: d?.leader?.name ?? null,
      leaderKind: d?.leader?.kind ?? null,
      leaderUserId: d?.leader?.userId ?? null,
      price: d?.price ?? null,
      manualBids: Array.isArray(d?.manualBids) ? d.manualBids : [],
    };
  } catch {
    return null;
  }
}

/**
 * 登記／提高上限後即時執行：用 display 現價／領先者 + 已記錄 outcome
 * 推導人手基準，唔使等下一次人手出價。執行失敗唔好令登記失敗，
 * 記錄事件等監察／倒數結算跟進。
 */
export async function executeProxyNow(auctionId: number, now: Date = new Date(), displaySyncMode: "forward" | "reconcile" = "forward") {
  try {
    const auction: any = await getAuctionById(auctionId);
    if (!auction) return { outcome: null, comment: null };
    const regs = await listRegistrations(auctionId);
    const manualBids = deriveManualBaseline({
      currentPrice: Number(auction.currentPrice ?? 0),
      leaderName: auction.leaderName ?? null,
      proxies: regs,
      lastRecorded: await getLastRecordedOutcome(auctionId),
      startingPrice: Number(auction.startingPrice),
    });
    const { outcome, comment } = await executeProxyOutcome({ auctionId, manualBids, phase: "live", now, displaySyncMode });
    return { outcome, comment };
  } catch (e: any) {
    await logFbProxyEvent(auctionId, null, "immediate_execution_failed", { error: String(e?.message ?? e).slice(0, 500) });
    return { outcome: null, comment: null, executionError: String(e?.message ?? e) };
  }
}

/**
 * 結標後計價依據（只俾登記過代理嘅參加者）：匿名第二高金額＋競投人數，
 * 令得標者可以自己驗算領先價點計出嚟；競投期間唔公開第二高。
 */
export async function settlementBasis(auctionId: number, userId: number, now = new Date()) {
  const auction: any = await getAuctionById(auctionId);
  if (!auction || now.getTime() < new Date(auction.endTime).getTime()) return null;
  const regs = await listRegistrations(auctionId);
  if (!regs.some((r) => r.userId === userId)) return null;
  const last = await getLastRecordedOutcome(auctionId);
  const outcome = computeOutcome({
    startingPrice: Number(auction.startingPrice),
    increment: Number(auction.bidIncrement ?? 30),
    proxies: regs,
    manualBids: last?.manualBids ?? [],
  });
  return {
    proxyCount: regs.filter((r) => r.status === "active").length,
    leaderName: outcome.leader?.name ?? auction.leaderName ?? null,
    leaderKind: outcome.leader?.kind ?? null,
    price: outcome.price ?? Number(auction.currentPrice ?? 0),
    secondKind: outcome.secondKind,
    secondAmount: outcome.secondAmount,
    increment: Number(auction.bidIncrement ?? 30),
  };
}

async function createCommentJob(
  auctionId: number,
  fbPostId: string | null,
  text: string,
  meta?: { leaderName: string; price: number; nextBid: number },
) {
  await ensureFbProxyTables();
  // 同一帖同一文字已有待發或已出 job：唔重複建（2026-12-31 #698 同價代理留言重複事故）
  const dup = await rows(sql`SELECT id FROM fbProxyCommentJobs
    WHERE auctionId = ${auctionId} AND commentText = ${text} AND status IN ('pending','retry_scheduled','posted','already_exists') ORDER BY id DESC LIMIT 1`);
  if (dup[0]) return { id: Number(dup[0].id), auctionId, fbPostId, commentText: text, attempt: 0 };
  // 舊待發 job 被最新領先價取代，只留最新一則要出
  await exec(sql`UPDATE fbProxyCommentJobs SET status = 'superseded'
    WHERE auctionId = ${auctionId} AND status IN ('pending','retry_scheduled')`);
  const res: any = await exec(sql`INSERT INTO fbProxyCommentJobs (auctionId, fbPostId, commentText, leaderName, price, nextBid)
    VALUES (${auctionId}, ${fbPostId}, ${text}, ${meta?.leaderName ?? null}, ${meta?.price ?? null}, ${meta?.nextBid ?? null})`);
  const id = Number(res?.[0]?.insertId ?? res?.insertId ?? 0);
  await logFbProxyEvent(auctionId, null, "comment_job_pending", { jobId: id, text, price: meta?.price ?? null });
  return { id, auctionId, fbPostId, commentText: text, attempt: 0 };
}

/** Muse watcher 查待發留言（只回留言所需資料，唔回用戶上限） */
export async function listPendingCommentJobs(now = new Date()) {
  await ensureFbProxyTables();
  const due = await rows(sql`SELECT j.id, j.auctionId, j.fbPostId, j.commentText, j.leaderName, j.price, j.nextBid,
      j.attempt, j.status, j.createdAt, a.title, a.endTime, a.bidIncrement
    FROM fbProxyCommentJobs j JOIN auctions a ON a.id = j.auctionId
    WHERE j.status = 'pending' OR (j.status = 'retry_scheduled' AND j.nextRetryAt <= ${now})
    ORDER BY j.id ASC LIMIT 20`);
  const out: any[] = [];
  for (const j of due) {
    if (new Date(j.endTime).getTime() <= now.getTime()) {
      // 倒數開始後唔出遲到留言，留待結算
      await exec(sql`UPDATE fbProxyCommentJobs SET status = 'reconcile_at_close' WHERE id = ${j.id}`);
      await logFbProxyEvent(Number(j.auctionId), null, "comment_reconcile_at_close", { jobId: Number(j.id), text: j.commentText });
      continue;
    }
    out.push({
      jobId: Number(j.id),
      auctionId: Number(j.auctionId),
      fbPostId: j.fbPostId,
      commentText: j.commentText,
      leaderName: j.leaderName,
      price: j.price == null ? null : Number(j.price),
      nextBid: j.nextBid == null ? null : Number(j.nextBid),
      attempt: Number(j.attempt),
      title: j.title,
      endTime: new Date(j.endTime).toISOString(),
      createdAt: new Date(j.createdAt).toISOString(),
    });
  }
  return out;
}

export async function completeCommentJob(jobId: number, fbCommentId?: string | null) {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT auctionId, commentText, status FROM fbProxyCommentJobs WHERE id = ${jobId} LIMIT 1`);
  if (!r[0]) throw new Error("找不到留言 job");
  if (r[0].status === "posted") return { jobId, status: "posted", already: true };
  await exec(sql`UPDATE fbProxyCommentJobs SET status = 'posted' WHERE id = ${jobId}`);
  await logFbProxyEvent(Number(r[0].auctionId), null, "comment_posted", { jobId, text: r[0].commentText, fbCommentId: fbCommentId ?? null, via: "watcher" });
  return { jobId, status: "posted" };
}

export async function failCommentJob(jobId: number, error: string, now = new Date()) {
  await ensureFbProxyTables();
  const r = await rows(sql`SELECT j.auctionId, j.commentText, j.attempt, a.endTime
    FROM fbProxyCommentJobs j JOIN auctions a ON a.id = j.auctionId WHERE j.id = ${jobId} LIMIT 1`);
  if (!r[0]) throw new Error("找不到留言 job");
  const plan = planCommentFailure({ attempt: Number(r[0].attempt), failedAt: now.getTime(), countdownStartAt: new Date(r[0].endTime).getTime() });
  if (plan.action === "retry") {
    await exec(sql`UPDATE fbProxyCommentJobs SET status = 'retry_scheduled', attempt = ${Number(r[0].attempt) + 1},
      nextRetryAt = ${new Date(plan.retryAt)}, lastError = ${String(error).slice(0, 500)} WHERE id = ${jobId}`);
    await logFbProxyEvent(Number(r[0].auctionId), null, "comment_retry_scheduled", { jobId, retryAt: new Date(plan.retryAt).toISOString(), error });
    return { jobId, status: "retry_scheduled", retryAt: new Date(plan.retryAt).toISOString() };
  }
  const status = plan.action === "reconcile_at_close" ? "reconcile_at_close" : "stopped_notify";
  await exec(sql`UPDATE fbProxyCommentJobs SET status = ${status}, lastError = ${String(error).slice(0, 500)} WHERE id = ${jobId}`);
  await logFbProxyEvent(Number(r[0].auctionId), null, status === "stopped_notify" ? "comment_stopped_notify" : "comment_reconcile_at_close", { jobId, text: r[0].commentText, error });
  return { jobId, status };
}

async function attemptCommentJob(
  job: { id: number; auctionId: number; fbPostId: string | null; commentText: string; attempt: number },
  adapter: FbCommentAdapter,
  endTime: Date,
  now: Date,
): Promise<string> {
  try {
    // 重試前先查留言防重複
    if (job.attempt > 0 && (await adapter.findExisting(job.fbPostId, job.commentText))) {
      await exec(sql`UPDATE fbProxyCommentJobs SET status = 'already_exists' WHERE id = ${job.id}`);
      return "already_exists";
    }
    const res = await adapter.post(job.fbPostId, job.commentText);
    await exec(sql`UPDATE fbProxyCommentJobs SET status = ${res.dryRun ? "dry_run" : "posted"} WHERE id = ${job.id}`);
    await logFbProxyEvent(job.auctionId, null, res.dryRun ? "comment_dry_run" : "comment_posted", { text: job.commentText });
    return res.dryRun ? "dry_run" : "posted";
  } catch (e: any) {
    const plan = planCommentFailure({ attempt: job.attempt, failedAt: now.getTime(), countdownStartAt: endTime.getTime() });
    if (plan.action === "retry") {
      await exec(sql`UPDATE fbProxyCommentJobs SET status = 'retry_scheduled', attempt = ${job.attempt + 1},
        nextRetryAt = ${new Date(plan.retryAt)}, lastError = ${String(e?.message ?? e).slice(0, 500)} WHERE id = ${job.id}`);
      await logFbProxyEvent(job.auctionId, null, "comment_retry_scheduled", { retryAt: new Date(plan.retryAt).toISOString(), error: String(e?.message ?? e) });
      return "retry_scheduled";
    }
    const status = plan.action === "reconcile_at_close" ? "reconcile_at_close" : "stopped_notify";
    await exec(sql`UPDATE fbProxyCommentJobs SET status = ${status}, lastError = ${String(e?.message ?? e).slice(0, 500)} WHERE id = ${job.id}`);
    await logFbProxyEvent(job.auctionId, null, status === "stopped_notify" ? "comment_stopped_notify" : "comment_reconcile_at_close", {
      text: job.commentText,
      error: String(e?.message ?? e),
    });
    return status;
  }
}

/** node-cron 每分鐘呼叫：處理到期重試 */
export async function processDueCommentRetries(now = new Date(), adapter: FbCommentAdapter = getCommentAdapter()) {
  await ensureFbProxyTables();
  const due = await rows(sql`SELECT * FROM fbProxyCommentJobs WHERE status = 'retry_scheduled' AND nextRetryAt <= ${now} ORDER BY id ASC LIMIT 20`);
  const results: Array<{ id: number; status: string }> = [];
  for (const job of due) {
    const auction: any = await getAuctionById(Number(job.auctionId));
    if (!auction) continue;
    const status = await attemptCommentJob(
      { id: Number(job.id), auctionId: Number(job.auctionId), fbPostId: job.fbPostId, commentText: job.commentText, attempt: Number(job.attempt) },
      adapter,
      new Date(auction.endTime),
      now,
    );
    results.push({ id: Number(job.id), status });
  }
  return results;
}

export function startFbProxyRetryCron() {
  if (!fbProxyEnvEnabled()) return;
  import("node-cron")
    .then(({ default: cron }) => {
      cron.schedule("* * * * *", async () => {
        try {
          await processDueCommentRetries();
        } catch (e) {
          console.warn("[fbProxy] retry cron failed:", (e as Error)?.message);
        }
      });
      console.log("[fbProxy] comment retry cron started (1 min)");
    })
    .catch((e) => console.warn("[fbProxy] node-cron load failed:", e?.message));
}

// ─── 商戶後台 ────────────────────────────────────────────────────────────────

export async function merchantView(auctionId: number, actorId: number) {
  const regs = await listRegistrations(auctionId);
  const identityRows = regs.length
    ? await rows(sql`SELECT userId, facebookName, phone, method FROM fbProxyIdentities WHERE userId IN (${sql.join(regs.map((r) => sql`${r.userId}`), sql`, `)})`)
    : [];
  const identityByUser = new Map(identityRows.map((r: any) => [Number(r.userId), r]));
  const identityChanges = regs.length
    ? await rows(sql`SELECT id, userId, type, detail, createdAt FROM fbProxyEvents
        WHERE type IN ('identity_bound', 'identity_username_changed', 'identity_unbound')
          AND userId IN (${sql.join(regs.map((r) => sql`${r.userId}`), sql`, `)})
        ORDER BY id DESC LIMIT 100`)
    : [];
  const events = await rows(sql`SELECT id, userId, type, detail, createdAt FROM fbProxyEvents WHERE auctionId = ${auctionId} ORDER BY id DESC LIMIT 100`);
  // 查閱紀錄：邊個商戶幾時睇過上限
  await logFbProxyEvent(auctionId, actorId, "merchant_viewed");
  return {
    registrations: regs.map((r) => ({
      id: r.id,
      userId: r.userId,
      facebookName: identityByUser.get(r.userId)?.facebookName ?? r.facebookName,
      facebookId: r.facebookId,
      phone: identityByUser.get(r.userId)?.phone ?? null,
      maxAmount: r.maxAmount,
      status: r.status,
      used: r.used,
      executedPrice: r.executedPrice,
      priorityAt: new Date(r.priorityAt).toISOString(),
    })),
    identityChanges: identityChanges.map((e: any) => ({
      id: Number(e.id),
      userId: e.userId == null ? null : Number(e.userId),
      type: e.type,
      detail: e.detail,
      createdAt: new Date(e.createdAt).toISOString(),
    })),
    events: events.map((e: any) => ({
      id: Number(e.id),
      userId: e.userId == null ? null : Number(e.userId),
      type: e.type,
      detail: e.detail,
      createdAt: new Date(e.createdAt).toISOString(),
    })),
  };
}

/**
 * 安全重新評估觸發：用戶撳「重新計算領先價」先執行，頁面載入唔自動改狀態。
 * 唔改任何登記資料/先後次序，只按現有登記+顯示基準重新計算並同步領先顯示。
 * 用途：即時執行邏輯上線前已登記（未使用、顯示未有領先名）嘅個案。
 */
export async function reevaluateProxy(input: { auctionId: number; userId: number; now?: Date }) {
  const now = input.now ?? new Date();
  const auction = await requireEnabledDisplayAuction(input.auctionId);
  const reg = (await listRegistrations(input.auctionId)).find((r) => r.userId === input.userId);
  if (!reg || reg.status !== "active") throw new Error("未有生效中嘅代理登記");
  await logFbProxyEvent(input.auctionId, input.userId, "proxy_reevaluate_requested");
  const execution = await executeProxyNow(input.auctionId, now, "reconcile");
  return { success: true, ...execution };
}
