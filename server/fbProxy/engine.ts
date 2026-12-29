/**
 * Facebook 代理出價（網站委託）— 純競價邏輯。
 *
 * 已定設計（Yee 2026-12-28）：
 * - 多個代理喺系統內部競價，Facebook 只出最後領先者同領先價，唔逐口洗版。
 * - 只加到領先，唔跳到上限；同額早登記者優先；上限跟加價階梯。
 * - 未用過可降低或取消；已執行價有效唔可取消；內部競價已推高領先價都算已用。
 * - 改價用新時間排先後。
 * - 22:00 截標帖：代理登記／改價／取消 21:30 停止（即截標前半小時）。
 * - 留言失敗隔 3 分鐘重試一次，再失敗停；倒數期間失敗唔遲到留言，0 Cut 後結算。
 */

export interface ProxyRegistration {
  id: number;
  userId: number;
  facebookId: string;
  facebookName: string;
  maxAmount: number;
  /** 登記／最後改價時間（ms epoch），同額先後以此為準 */
  priorityAt: number;
  status: "active" | "cancelled";
  /** 系統已經喺 Facebook 出過嘅價（領先價），有值即有效出價，唔可取消 */
  executedPrice: number | null;
  /** 已用下限：內部競價已推高領先價時鎖定，唔可改低過呢個數 */
  floorAmount: number | null;
  used: boolean;
}

export interface ManualBid {
  facebookId: string | null;
  name: string;
  amount: number;
  at: number;
}

export interface ProxyOutcome {
  leader: { kind: "proxy" | "manual"; name: string; facebookId: string | null; userId: number | null } | null;
  price: number | null;
  nextBid: number | null;
  /** 今次計算入面邊啲代理算「已用」（推高咗領先價或已領先） */
  usedProxyIds: number[];
  /** 每個已用代理嘅下限（寫返 DB 用） */
  floors: Record<number, number>;
  /** 除領先者外仲有幾多位生效中代理競投（公開計數，唔洩漏上限） */
  competingProxyCount: number;
  /** 第二高候選種類（時間線升價原因用；代理金額競投期間唔公開） */
  secondKind: "proxy" | "manual" | null;
  /** 第二高金額（內部／結標後計價依據用，競投期間唔公開俾其他用戶） */
  secondAmount: number | null;
}

export const PROXY_BADGE = "🔥 代理競投中";
export const REMINDER_20H_LINE = "代理出價登記及修改將於今晚9時半停止";
// 21:00 提醒時未截止（21:30 先停），文案同 20:00 一樣，唔好寫已停止
export const REMINDER_21H_LINE = "代理出價登記及修改將於今晚9時半停止";
export const MERCHANT_VISIBILITY_NOTICE =
  "代理出價：系統會自動追價，只加到你領先為止，唔會超過你嘅上限。";

export type ProxyEnableState = "enabled" | "disabled" | "paused" | "not_applicable";

/**
 * 全開設計（Yee 2026-12-29）：每帖 FB 展示型拍品預設開代理；
 * 商戶可逐帖關（perPostDisabled），亦可全部關（globalEnabled=false 全域暫停）。
 * 全部開只解除全域暫停，唔覆蓋逐帖關閉。真網站拍賣（非展示型）永遠唔開。
 */
export function proxyEnableState(input: {
  envEnabled: boolean;
  isDisplayOnly: boolean;
  globalEnabled: boolean;
  perPostDisabled: boolean;
}): ProxyEnableState {
  if (!input.isDisplayOnly) return "not_applicable";
  if (!input.envEnabled || !input.globalEnabled) return "paused";
  if (input.perPostDisabled) return "disabled";
  return "enabled";
}

export const PROXY_DISABLED_NOTICE =
  "呢帖代理出價已暫停：唔接受新登記同修改，已執行嘅代理價錢仍然有效。請去 Facebook 原帖出價。";
export const PROXY_PAUSED_NOTICE =
  "代理出價暫時全線暫停：唔接受新登記同修改，已執行嘅代理價錢仍然有效。請去 Facebook 原帖出價。";

/** 由展示帖連結拎 Facebook 帖 ID（permalink story_fbid 或 /permalink/<id>） */
export function parseFbPostId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /[?&]story_fbid=(\d+)/.exec(url) ?? /\/permalink\/(\d+)/.exec(url) ?? /\/posts\/(\d+)/.exec(url);
  return m ? m[1] : null;
}

export function proxyCommentText(name: string, price: number, increment: number, competingProxyCount = 0): string {
  const base = `代理出價：${name} $${price}（網站委託）｜下口 $${price + increment}+`;
  return competingProxyCount > 0 ? `${base}｜另有${competingProxyCount}位代理競投` : base;
}

/** 代理出價／修改／取消截止：截標前半小時（22:00 截標 → 21:30 停） */
export function registrationDeadline(endTime: Date): Date {
  return new Date(endTime.getTime() - 30 * 60 * 1000);
}

export function assertRegistrationOpen(now: Date, endTime: Date): void {
  if (now.getTime() >= registrationDeadline(endTime).getTime()) {
    throw new Error("代理出價登記／修改／取消已於截標前半小時停止");
  }
}

/** 上限必須跟加價階梯：由起拍價起，每口加幅一格 */
export function validateMaxAmount(maxAmount: number, startingPrice: number, increment: number): void {
  if (!Number.isFinite(maxAmount) || maxAmount < startingPrice) {
    throw new Error(`代理上限唔可以低過起拍價 $${startingPrice}`);
  }
  if (increment > 0 && (maxAmount - startingPrice) % increment !== 0) {
    throw new Error(`代理上限要跟加價階梯（起拍 $${startingPrice}，每口 $${increment}）`);
  }
}

interface Candidate {
  kind: "proxy" | "manual";
  amount: number;
  at: number;
  name: string;
  facebookId: string | null;
  userId: number | null;
  proxyId: number | null;
}

function effectiveCandidates(
  proxies: ProxyRegistration[],
  manualBids: ManualBid[],
  startingPrice: number,
): Candidate[] {
  const manualLeader = manualBids.length
    ? [...manualBids].sort((a, b) => b.amount - a.amount || a.at - b.at)[0]
    : null;
  const out: Candidate[] = [];
  if (manualLeader) {
    out.push({
      kind: "manual",
      amount: manualLeader.amount,
      at: manualLeader.at,
      name: manualLeader.name,
      facebookId: manualLeader.facebookId,
      userId: null,
      proxyId: null,
    });
  }
  for (const p of proxies) {
    // 同一個人已經用人手出價領先，佢自己嘅代理唔可以同自己競價推高價錢。
    // 就算代理之前已執行過（used／有 executedPrice）都一樣：只保留已執行下限，
    // 唔可以用上限再追自己個人手出價（2026-12-29 Hong Helen 手動 $650 被自己代理追到 $700 事故）。
    const samePersonAsManualLeader =
      manualLeader != null &&
      ((manualLeader.facebookId && p.facebookId === manualLeader.facebookId) ||
        p.facebookName.trim().toLowerCase() === manualLeader.name.trim().toLowerCase());
    if (p.status === "active" && samePersonAsManualLeader) {
      const bindingFloor = Math.max(p.executedPrice ?? 0, p.floorAmount ?? 0);
      if (bindingFloor > 0) {
        out.push({ kind: "proxy", amount: bindingFloor, at: p.priorityAt, name: p.facebookName, facebookId: p.facebookId, userId: p.userId, proxyId: p.id });
      }
      continue;
    }
    if (p.status === "active") {
      if (p.maxAmount >= startingPrice) {
        out.push({ kind: "proxy", amount: p.maxAmount, at: p.priorityAt, name: p.facebookName, facebookId: p.facebookId, userId: p.userId, proxyId: p.id });
      }
    } else if (p.executedPrice != null) {
      // 已執行價取消後仍然有效，當一個已出價保留
      out.push({ kind: "proxy", amount: p.executedPrice, at: p.priorityAt, name: p.facebookName, facebookId: p.facebookId, userId: p.userId, proxyId: p.id });
    } else if (p.used && p.floorAmount != null) {
      // 內部競價已用：取消唔可以抹走已經推高咗嘅影響
      out.push({ kind: "proxy", amount: p.floorAmount, at: p.priorityAt, name: p.facebookName, facebookId: p.facebookId, userId: p.userId, proxyId: p.id });
    }
  }
  return out;
}

/**
 * 內部競價計算：只計最後領先者同領先價。
 * 領先價 = 第二高金額 + 一口加幅（唔超過領先者上限）；冇對手就係起拍價；
 * 人手領先時價錢就係人手出價本身。
 */
export function computeOutcome(input: {
  startingPrice: number;
  increment: number;
  proxies: ProxyRegistration[];
  manualBids: ManualBid[];
}): ProxyOutcome {
  const { startingPrice, increment } = input;
  const candidates = effectiveCandidates(input.proxies, input.manualBids, startingPrice)
    .sort((a, b) => b.amount - a.amount || a.at - b.at);
  if (candidates.length === 0) {
    return { leader: null, price: null, nextBid: startingPrice, usedProxyIds: [], floors: {}, competingProxyCount: 0, secondKind: null, secondAmount: null };
  }
  const winner = candidates[0];
  const second = candidates[1] ?? null;
  let price: number;
  if (winner.kind === "manual") {
    price = winner.amount;
  } else if (!second) {
    price = startingPrice;
  } else {
    price = Math.min(winner.amount, Math.max(startingPrice, second.amount + increment));
  }
  const usedProxyIds: number[] = [];
  const floors: Record<number, number> = {};
  if (winner.kind === "proxy" && winner.proxyId != null) {
    usedProxyIds.push(winner.proxyId);
    floors[winner.proxyId] = price;
  }
  // 第二位係代理而且佢個上限推高咗領先價（或者同額輸時間）→ 算已用，下限鎖到佢上限
  if (second?.kind === "proxy" && second.proxyId != null && winner.kind === "proxy") {
    usedProxyIds.push(second.proxyId);
    floors[second.proxyId] = second.amount;
  }
  const activeProxyCount = input.proxies.filter((p) => p.status === "active").length;
  return {
    leader: { kind: winner.kind, name: winner.name, facebookId: winner.facebookId, userId: winner.userId },
    price,
    nextBid: price + increment,
    usedProxyIds,
    floors,
    competingProxyCount: Math.max(0, activeProxyCount - (winner.kind === "proxy" ? 1 : 0)),
    secondKind: second?.kind ?? null,
    secondAmount: second?.amount ?? null,
  };
}

/** 改價規則檢查；回傳新嘅 priorityAt（改價用新時間排先後） */
export function validateModify(
  reg: ProxyRegistration,
  newMax: number,
  now: Date,
  endTime: Date,
  startingPrice: number,
  increment: number,
): { priorityAt: number } {
  assertRegistrationOpen(now, endTime);
  if (reg.status !== "active") throw new Error("代理出價已取消，唔可以再修改");
  validateMaxAmount(newMax, startingPrice, increment);
  const floor = Math.max(reg.executedPrice ?? 0, reg.floorAmount ?? 0);
  if (floor > 0 && newMax < floor) {
    throw new Error(`已執行／已使用嘅代理價 $${floor} 有效，上限最低只可以改到 $${floor}`);
  }
  return { priorityAt: now.getTime() };
}

/** 取消規則：未用過完全取消；已執行價保留有效，只停之後自動加價 */
export function validateCancel(reg: ProxyRegistration, now: Date, endTime: Date): { bindingPrice: number | null } {
  assertRegistrationOpen(now, endTime);
  if (reg.status !== "active") throw new Error("代理出價已經取消");
  return { bindingPrice: reg.executedPrice };
}

export type CommentFailurePlan =
  | { action: "retry"; retryAt: number }
  | { action: "stop_notify" }
  | { action: "reconcile_at_close" };

/**
 * 留言失敗處理：隔 3 分鐘重試一次，再失敗停並通知。
 * 如果重試時間已經入咗倒數（countdownStartAt 之後），唔遲到留言，
 * 保留紀錄，0 Cut 後結算。
 */
export function planCommentFailure(input: {
  attempt: number; // 0 = 第一次失敗，1 = 重試再失敗
  failedAt: number;
  countdownStartAt: number;
}): CommentFailurePlan {
  if (input.failedAt >= input.countdownStartAt) return { action: "reconcile_at_close" };
  if (input.attempt >= 1) return { action: "stop_notify" };
  const retryAt = input.failedAt + 3 * 60 * 1000;
  if (retryAt >= input.countdownStartAt) return { action: "reconcile_at_close" };
  return { action: "retry", retryAt };
}

/** 0 Cut 後結算：用登記／改價時間 + 上限，同倒數前人手出價一齊計 */
export function settleAtClose(input: {
  startingPrice: number;
  increment: number;
  proxies: ProxyRegistration[];
  manualBidsBeforeCut: ManualBid[];
}): ProxyOutcome & { announcement: string } {
  const outcome = computeOutcome({
    startingPrice: input.startingPrice,
    increment: input.increment,
    proxies: input.proxies,
    manualBids: input.manualBidsBeforeCut,
  });
  let announcement: string;
  if (!outcome.leader || outcome.price == null) {
    announcement = "未有出價, 貨品流拍 有興趣的可以pm聯繫 🤝";
  } else if (outcome.leader.kind === "proxy") {
    announcement = `恭喜得標者 @${outcome.leader.name}，$${outcome.price}（網站代理出價，登記時間及上限經系統核對）`;
  } else {
    announcement = `恭喜得標者 @${outcome.leader.name}，$${outcome.price}`;
  }
  return { ...outcome, announcement };
}

/** 提醒文案加行（只限開咗代理功能嗰帖） */
export function reminderProxyLine(kind: "two_hours" | "one_hour", proxyEnabled: boolean): string | null {
  if (!proxyEnabled) return null;
  return kind === "two_hours" ? REMINDER_20H_LINE : REMINDER_21H_LINE;
}

/** 公開資料白名單：只顯示人數同標籤，唔公開名同上限 */
export function publicProxyView(input: { enabled: boolean; activeCount: number }) {
  return {
    enabled: input.enabled,
    registrantCount: input.enabled ? input.activeCount : 0,
    badge: input.enabled && input.activeCount > 0 ? PROXY_BADGE : null,
  };
}

export type IdentityMatch = "matched" | "mismatch" | "unknown";

/** 驗證官方綁定 ID 同 Facebook 留言者 ID 對唔對得上；對唔上要用驗證碼後備 */
export function checkIdentityMatch(oauthFacebookId: string | null, commenterFacebookId: string | null): {
  status: IdentityMatch;
  fallbackRequired: boolean;
} {
  if (!oauthFacebookId || !commenterFacebookId) return { status: "unknown", fallbackRequired: false };
  const matched = oauthFacebookId === commenterFacebookId;
  return { status: matched ? "matched" : "mismatch", fallbackRequired: !matched };
}


// ─── Facebook 用戶名 + 手機驗證碼綁定（一次性，改名重新驗證） ──────────────

export function normalizeFbUsername(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** 電話正規化：香港 8 位自動加 +852；去空格/括號/橫線 */
export function normalizePhone(raw: string): string {
  let s = (raw ?? "").replace(/[\s()-]/g, "");
  if (/^[25689]\d{7}$/.test(s)) s = "+852" + s;
  else if (/^852[25689]\d{7}$/.test(s)) s = "+" + s;
  else if (/^86[1]\d{10}$/.test(s)) s = "+" + s;
  return s;
}

/** 同現有註冊 OTP 一致嘅電話格式驗證（E.164） */
export function validatePhoneE164(phone: string): string | null {
  if (!phone || !phone.startsWith("+")) return "電話號碼格式不正確";
  const rest = phone.slice(1);
  if (!/^\d+$/.test(rest)) return "電話號碼格式不正確";
  if (phone.startsWith("+852")) {
    if (!/^[25689]\d{7}$/.test(rest.slice(3))) return "香港號碼須為 8 位數字，首位為 2、5、6 或 9";
  } else if (phone.startsWith("+86")) {
    if (!/^1\d{10}$/.test(rest.slice(2))) return "中國大陸號碼須為 11 位數字，首位為 1";
  } else if (phone.startsWith("+853")) {
    if (!/^6\d{7}$/.test(rest.slice(3))) return "澳門號碼須為 8 位數字，首位為 6";
  } else if (phone.startsWith("+886")) {
    if (!/^9\d{8}$/.test(rest.slice(3))) return "台灣號碼須為 9 位數字，首位為 9";
  } else if (phone.startsWith("+65")) {
    if (!/^[89]\d{7}$/.test(rest.slice(2))) return "新加坡號碼須為 8 位數字，首位為 8 或 9";
  } else if (phone.startsWith("+60")) {
    if (!/^1\d{8,9}$/.test(rest.slice(2))) return "馬來西亞號碼須為 9–10 位數字，首位為 1";
  } else if (rest.length < 7 || rest.length > 15) {
    return "電話號碼位數不正確";
  }
  return null;
}

export interface PhoneBindIdentityRow {
  userId: number;
  facebookName: string | null;
  phone: string | null;
}

/**
 * 綁定衝突檢查：一個手機只綁一個用戶名、一個用戶名只綁一個網站帳戶。
 * 同一網站帳戶改名/改電話（重新驗證）唔算衝突。
 */
export function checkPhoneBindConflicts(
  rows: PhoneBindIdentityRow[],
  input: { userId: number; facebookName: string; phone: string },
): string | null {
  const name = normalizeFbUsername(input.facebookName).toLowerCase();
  for (const r of rows) {
    if (Number(r.userId) === input.userId) continue;
    if (r.phone && r.phone === input.phone) return "呢個手機號碼已經綁定另一個 Facebook 用戶名";
    if (r.facebookName && normalizeFbUsername(r.facebookName).toLowerCase() === name) {
      return "呢個 Facebook 用戶名已經綁定另一個帳戶";
    }
  }
  return null;
}

/**
 * 取消綁定把關：未綁定唔使取消。有生效中代理登記唔再擋住——
 * 取消綁定時一併取消已登記嘅代理出價（畫面訊息提醒用戶），
 * 已執行嘅價錢仍然有效，只停未來追價。
 */
export function validateUnbind(input: { bound: boolean; activeRegistrationCount?: number }): string | null {
  if (!input.bound) return "你未綁定 Facebook 用戶名";
  return null;
}

/**
 * 取消綁定時一併取消嘅代理登記計劃：所有生效中登記逐個取消，
 * bindingPrice = 已執行價（保留有效）；未執行就係 null（完全取消）。
 */
export function planUnbindCancellations(
  regs: Array<ProxyRegistration & { auctionId: number }>,
): Array<{ registrationId: number; auctionId: number; bindingPrice: number | null }> {
  return regs
    .filter((r) => r.status === "active")
    .map((r) => ({ registrationId: r.id, auctionId: r.auctionId, bindingPrice: r.executedPrice }));
}

// ─── 登記／改價即時執行：由現況推導人手出價基準 ─────────────────────────────

export interface RecordedOutcome {
  leaderName: string | null;
  leaderKind?: "proxy" | "manual" | null;
  leaderUserId?: number | null;
  price: number | null;
  manualBids: ManualBid[];
}

/**
 * 登記／提高上限後即時評估時，用 display auction 現價／領先者 +
 * 上次已記錄 outcome 推導人手出價基準，唔使等人手再出價先反應：
 * - 未有領先者 → 未有人手出價，代理以起拍價領先（多代理內部競價）。
 * - 領先者係已執行代理（名+執行價同 display 吻合）→ 唔好當人手出價
 *   同自己競價；display 同上次 outcome 吻合就用返記錄嘅人手基準。
 * - 領先者同某代理同名但執行價唔吻合 → 當佢本人人手出價（唔同自己競價）。
 * - 其他領先者 → 人手領先價做基準；代理上限高過佢先執行領先價+一口，
 *   低過或等於就唔執行（人手仍然領先）。
 * 人手基準 at=0：人手出價早過今次登記，同額人手優先。
 */
export function deriveManualBaseline(input: {
  currentPrice: number;
  leaderName: string | null;
  proxies: ProxyRegistration[];
  lastRecorded?: RecordedOutcome | null;
  startingPrice?: number;
}): ManualBid[] {
  const leaderName = input.leaderName?.trim() ? input.leaderName : null;
  if (!leaderName || !(input.currentPrice > 0)) return [];
  const executedLeader = input.proxies.find(
    (r) => r.facebookName === leaderName && r.executedPrice != null && r.executedPrice === input.currentPrice,
  );
  if (executedLeader) {
    const rec = input.lastRecorded;
    if (rec && rec.leaderName === leaderName && rec.price === input.currentPrice) {
      return rec.manualBids ?? [];
    }
    return [];
  }
  // 顯示領先者係已取消但未執行嘅代理（舊顯示未回復）→ 唔係人手出價，回復未有出價/其他代理
  const cancelledUnusedLeader = input.proxies.find(
    (r) => r.status === "cancelled" && r.facebookName === leaderName && r.executedPrice == null,
  );
  if (cancelledUnusedLeader) return [];
  // 顯示領先者係未使用代理而現價只係起拍價（即時執行前登記、顯示先寫名）→ 未有人手出價
  const unusedLeader = input.proxies.find(
    (r) => r.status === "active" && r.facebookName === leaderName && !r.used && r.executedPrice == null,
  );
  if (unusedLeader && input.startingPrice != null && input.currentPrice <= input.startingPrice) return [];
  const samePerson = input.proxies.find((r) => r.status === "active" && r.facebookName === leaderName);
  return [{
    facebookId: samePerson?.facebookId ?? null,
    name: leaderName,
    amount: input.currentPrice,
    at: 0,
  }];
}

/** 同一領先代理同一執行價唔好重複出留言 */
export function needsProxyComment(
  leaderReg: Pick<ProxyRegistration, "executedPrice"> | null | undefined,
  price: number | null,
): boolean {
  return !!leaderReg && price != null && leaderReg.executedPrice !== price;
}

/**
 * Display 同步決定：
 * - forward（登記/提高/人手 ingest）：只向前，唔倒退現價，防監察餵入舊資料拉低顯示。
 * - reconcile（降低/取消後重新評估）：以重新計算結果為準，可回復人手領先或未有出價。
 * 回傳 null = 唔好改 display。
 */
export function displaySyncDecision(input: {
  mode: "forward" | "reconcile";
  outcome: ProxyOutcome;
  currentPrice: number;
  startingPrice: number;
  increment: number;
}): { currentPrice: number; leaderName: string | null; nextBid: number } | null {
  const { outcome } = input;
  if (!outcome.leader || outcome.price == null) {
    if (input.mode !== "reconcile") return null;
    return { currentPrice: input.startingPrice, leaderName: null, nextBid: input.startingPrice };
  }
  if (input.mode === "forward" && outcome.price < input.currentPrice) return null;
  return {
    currentPrice: outcome.price,
    leaderName: outcome.leader.name,
    nextBid: outcome.nextBid ?? outcome.price + input.increment,
  };
}

/** 顯示領先者係咪代理領先（執行價同現價吻合先算，唔洩漏上限） */
export function leaderKindForDisplay(
  leaderName: string | null,
  currentPrice: number,
  proxies: ProxyRegistration[],
): "proxy" | "manual" | null {
  if (!leaderName) return null;
  const isProxy = proxies.some(
    (r) => r.facebookName === leaderName && r.executedPrice != null && r.executedPrice === currentPrice,
  );
  return isProxy ? "proxy" : "manual";
}

// ─── 用戶通知計劃（被超越／執行領先／結算得標）──────────────────────────────

export type ProxyNotifyKind = "leading" | "outbid" | "won";

export interface ProxyNotification {
  userId: number;
  kind: ProxyNotifyKind;
  price: number;
  /** 去重鍵：同一事件（同用戶+同種類+同領先價）只通知一次 */
  dedupeKey: string;
  /** 時間線升價原因（leading 用）：之前領先價、推高原因種類、人手原因金額、競投代理人數 */
  prevPrice?: number | null;
  causeKind?: "proxy" | "manual" | "start" | null;
  causeAmount?: number | null;
  competingProxyCount?: number;
}

/**
 * 對比上次已記錄 outcome 同今次 outcome，計劃要通知邊個：
 * - 代理執行領先（新領先或領先價上升）→ 通知領先代理用戶。
 * - 之前領先嘅代理被其他人（人手或另一代理）超越 → 通知被超越用戶
 *   （自己取消嘅唔通知）。
 * - 結算（closed）代理得標 → 通知得標用戶；人手得標超越代理 → 被超越通知。
 * 同一領先者同一價錢重複計算 → 唔再通知（去重）。
 */
export function planProxyNotifications(input: {
  auctionId: number;
  phase: "live" | "countdown" | "closed";
  prev: RecordedOutcome | null;
  outcome: ProxyOutcome;
  proxies: ProxyRegistration[];
}): ProxyNotification[] {
  const { outcome, prev } = input;
  const out: ProxyNotification[] = [];
  const prevLeaderUserId = prev?.leaderKind === "proxy" ? prev.leaderUserId ?? null : null;
  const newLeaderUserId = outcome.leader?.kind === "proxy" ? outcome.leader.userId : null;
  const sameLeaderSamePrice =
    prev != null && prevLeaderUserId != null && prevLeaderUserId === newLeaderUserId && prev.price === outcome.price;

  if (input.phase === "closed") {
    if (newLeaderUserId != null && outcome.price != null) {
      out.push({
        userId: newLeaderUserId,
        kind: "won",
        price: outcome.price,
        dedupeKey: `${input.auctionId}:won:${newLeaderUserId}:${outcome.price}`,
      });
    }
  } else if (newLeaderUserId != null && outcome.price != null && !sameLeaderSamePrice) {
    out.push({
      userId: newLeaderUserId,
      kind: "leading",
      price: outcome.price,
      dedupeKey: `${input.auctionId}:leading:${newLeaderUserId}:${outcome.price}`,
      prevPrice: prevLeaderUserId === newLeaderUserId ? prev?.price ?? null : null,
      causeKind: outcome.secondKind ?? "start",
      // 人手出價本身公開，可以寫金額；其他代理上限競投期間唔公開
      causeAmount: outcome.secondKind === "manual" ? outcome.secondAmount : null,
      competingProxyCount: outcome.competingProxyCount,
    });
  }

  if (
    prevLeaderUserId != null &&
    prevLeaderUserId !== newLeaderUserId &&
    outcome.leader != null &&
    outcome.price != null
  ) {
    const prevReg = input.proxies.find((r) => r.userId === prevLeaderUserId);
    // 自己取消代理唔算被超越，唔好通知
    if (prevReg && prevReg.status === "active") {
      out.push({
        userId: prevLeaderUserId,
        kind: "outbid",
        price: outcome.price,
        dedupeKey: `${input.auctionId}:outbid:${prevLeaderUserId}:${outcome.price}:${outcome.leader.name}`,
      });
    }
  }
  return out;
}

/** 已通知去重：dedupeKey 已記錄過就唔好再通知同一事件 */
export function filterUnnotified(
  planned: ProxyNotification[],
  alreadyNotifiedKeys: Iterable<string>,
): ProxyNotification[] {
  const seen = new Set(alreadyNotifiedKeys);
  return planned.filter((n) => !seen.has(n.dedupeKey));
}

/**
 * 登記／提高上限前必須確認同意：已執行價有效唔可取消。
 * 降低上限唔需要重新同意（冇新增承擔）。
 */
export function assertProxyConsent(input: {
  action: "register" | "raise" | "lower" | "same";
  consent?: boolean;
}): void {
  if ((input.action === "register" || input.action === "raise") && input.consent !== true) {
    throw new Error("請先確認同意：已執行嘅價錢有效，唔可以取消；取消只停之後自動追價。");
  }
}
