import { describe, expect, it } from "vitest";
import {
  assertProxyConsent,
  checkIdentityMatch,
  computeOutcome,
  deriveManualBaseline,
  filterUnnotified,
  planProxyNotifications,
  parseFbPostId,
  proxyEnableState,
  needsProxyComment,
  planCommentFailure,
  proxyCommentText,
  publicProxyView,
  registrationDeadline,
  reminderProxyLine,
  settleAtClose,
  validateCancel,
  validateMaxAmount,
  validateModify,
  type ProxyRegistration,
} from "./fbProxy/engine";

const reg = (over: Partial<ProxyRegistration>): ProxyRegistration => ({
  id: 1,
  userId: 11,
  facebookId: "fb-a",
  facebookName: "陳大文",
  maxAmount: 500,
  priorityAt: 1000,
  status: "active",
  executedPrice: null,
  floorAmount: null,
  used: false,
  ...over,
});
const END = new Date("2026-12-30T22:00:00+08:00");

describe("fbProxy 競價計算", () => {
  it("冇對手：以起拍價領先，唔跳到上限", () => {
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies: [reg({})], manualBids: [] });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(50);
    expect(o.nextBid).toBe(60);
  });

  it("人手出價後代理只加一口", () => {
    const o = computeOutcome({
      startingPrice: 50, increment: 10, proxies: [reg({})],
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 320, at: 2000 }],
    });
    expect(o.price).toBe(330);
    expect(proxyCommentText("陳大文", 330, 10)).toBe("代理出價：陳大文 $330（網站委託）｜下口 $340+");
  });

  it("多個代理內部競價，只出最後領先價；第二位算已用", () => {
    const o = computeOutcome({
      startingPrice: 50, increment: 10,
      proxies: [reg({ id: 1, maxAmount: 500, priorityAt: 1000 }), reg({ id: 2, userId: 12, facebookId: "fb-b", facebookName: "李小明", maxAmount: 400, priorityAt: 900 })],
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 300, at: 2000 }],
    });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(410);
    expect(o.usedProxyIds.sort()).toEqual([1, 2]);
    expect(o.floors[2]).toBe(400);
  });

  it("同額早登記者優先，價錢唔超過上限", () => {
    const o = computeOutcome({
      startingPrice: 50, increment: 10,
      proxies: [reg({ id: 1, maxAmount: 400, priorityAt: 2000 }), reg({ id: 2, userId: 12, facebookId: "fb-b", facebookName: "早到", maxAmount: 400, priorityAt: 1000 })],
      manualBids: [],
    });
    expect(o.leader?.name).toBe("早到");
    expect(o.price).toBe(400);
  });

  it("人手高過所有代理上限：人手贏，價錢係人手出價", () => {
    const o = computeOutcome({
      startingPrice: 50, increment: 10, proxies: [reg({ maxAmount: 400 })],
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 450, at: 2000 }],
    });
    expect(o.leader?.kind).toBe("manual");
    expect(o.price).toBe(450);
  });

  it("自己人手領先時，自己代理唔同自己競價", () => {
    const o = computeOutcome({
      startingPrice: 50, increment: 10, proxies: [reg({ maxAmount: 500 })],
      manualBids: [{ facebookId: "fb-a", name: "陳大文", amount: 200, at: 2000 }],
    });
    expect(o.leader?.kind).toBe("manual");
    expect(o.price).toBe(200);
  });

  it("已執行代理嘅本人再人手出價：唔追自己，價錢係人手出價（Helen $650 事故）", () => {
    const o = computeOutcome({
      startingPrice: 100, increment: 50,
      proxies: [reg({ facebookName: "Hong Helen", facebookId: null, maxAmount: 700, executedPrice: 600, floorAmount: 600, used: true })],
      manualBids: [{ facebookId: "100054913295867", name: "Hong Helen", amount: 650, at: 2000 }],
    });
    expect(o.leader?.kind).toBe("manual");
    expect(o.leader?.name).toBe("Hong Helen");
    expect(o.price).toBe(650);
    expect(o.nextBid).toBe(700);
  });

  it("本人人手領先時，其他人代理照追", () => {
    const o = computeOutcome({
      startingPrice: 100, increment: 50,
      proxies: [
        reg({ id: 1, userId: 1, facebookName: "Hong Helen", facebookId: null, maxAmount: 700, executedPrice: 600, floorAmount: 600, used: true }),
        reg({ id: 2, userId: 2, facebookName: "李小明", facebookId: "fb-b", maxAmount: 800 }),
      ],
      manualBids: [{ facebookId: "100054913295867", name: "Hong Helen", amount: 650, at: 2000 }],
    });
    expect(o.leader?.kind).toBe("proxy");
    expect(o.leader?.name).toBe("李小明");
    expect(o.price).toBe(700);
  });

  it("三個代理同上限 $1000：最早領先去到上限，留言寫明另有2位競投", () => {
    const o = computeOutcome({
      startingPrice: 100, increment: 50,
      proxies: [
        reg({ id: 1, userId: 1, facebookName: "A", maxAmount: 1000, priorityAt: 1000 }),
        reg({ id: 2, userId: 2, facebookName: "B", facebookId: "fb-b", maxAmount: 1000, priorityAt: 2000 }),
        reg({ id: 3, userId: 3, facebookName: "C", facebookId: "fb-c", maxAmount: 1000, priorityAt: 3000 }),
      ],
      manualBids: [],
    });
    expect(o.leader?.name).toBe("A");
    expect(o.price).toBe(1000);
    expect(o.competingProxyCount).toBe(2);
    expect(o.secondKind).toBe("proxy");
    expect(o.secondAmount).toBe(1000);
    expect(proxyCommentText("A", o.price!, 50, o.competingProxyCount)).toBe("代理出價：A $1000（網站委託）｜下口 $1050+｜另有2位代理競投");
  });

  it("上限任意金額唔使跟階梯", () => {
    expect(() => validateMaxAmount(505, 50, 10)).not.toThrow();
    expect(() => validateMaxAmount(40, 50, 10)).toThrow(/起拍價/);
    expect(() => validateMaxAmount(500, 50, 10)).not.toThrow();
  });
});

describe("fbProxy 取消／降低", () => {
  const before = new Date("2026-12-30T20:00:00+08:00");
  it("未用過可以降低同取消", () => {
    expect(validateModify(reg({}), 300, before, END, 50, 10).priorityAt).toBe(before.getTime());
    expect(validateCancel(reg({}), before, END).bindingPrice).toBeNull();
  });

  it("已執行價唔可以改低過已出價，取消後已出價仍有效", () => {
    const used = reg({ executedPrice: 330, floorAmount: 330, used: true });
    expect(() => validateModify(used, 320, before, END, 50, 10)).toThrow(/330/);
    expect(validateModify(used, 330, before, END, 50, 10)).toBeTruthy();
    expect(validateCancel(used, before, END).bindingPrice).toBe(330);
    const o = computeOutcome({
      startingPrice: 50, increment: 10,
      proxies: [{ ...used, status: "cancelled" }],
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 320, at: 2000 }],
    });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(330);
  });

  it("內部競價已用（第二位）唔可以降低抹走影響", () => {
    const second = reg({ id: 2, maxAmount: 400, floorAmount: 400, used: true });
    expect(() => validateModify(second, 300, before, END, 50, 10)).toThrow(/400/);
  });
});

describe("fbProxy 21:30 截止同提醒文案（截標前半小時）", () => {
  it("22:00 截標 → 21:30 停止登記／改價／取消，21:00 仍可改", () => {
    expect(registrationDeadline(END).toISOString()).toBe(new Date("2026-12-30T21:30:00+08:00").toISOString());
    const at2130 = new Date("2026-12-30T21:30:00+08:00");
    expect(() => validateModify(reg({}), 300, at2130, END, 50, 10)).toThrow(/半小時停止/);
    expect(() => validateCancel(reg({}), at2130, END)).toThrow(/半小時停止/);
    expect(validateModify(reg({}), 300, new Date("2026-12-30T21:29:59+08:00"), END, 50, 10)).toBeTruthy();
    expect(validateModify(reg({}), 300, new Date("2026-12-30T21:00:00+08:00"), END, 50, 10)).toBeTruthy();
  });

  it("提醒加行只限開代理帖，20:00/21:00 都寫 9時半停止", () => {
    expect(reminderProxyLine("two_hours", true)).toBe("代理出價登記及修改將於今晚9時半停止");
    expect(reminderProxyLine("one_hour", true)).toBe("代理出價登記及修改將於今晚9時半停止");
    expect(reminderProxyLine("two_hours", false)).toBeNull();
    expect(reminderProxyLine("one_hour", false)).toBeNull();
  });
});

describe("fbProxy 用戶通知計劃同去重", () => {
  const proxies = [reg({ id: 1, userId: 11 }), reg({ id: 2, userId: 12, facebookId: "fb-b", facebookName: "李小明", maxAmount: 400 })];
  const outcomeA = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: [] });
  const prevA = { leaderName: "陳大文", leaderKind: "proxy" as const, leaderUserId: 11, price: outcomeA.price, manualBids: [] };

  it("代理新領先 → leading 通知；同一領先同價重複計算唔再通知", () => {
    const planned = planProxyNotifications({ auctionId: 187, phase: "live", prev: null, outcome: outcomeA, proxies });
    expect(planned).toEqual([
      { userId: 11, kind: "leading", price: outcomeA.price, dedupeKey: `187:leading:11:${outcomeA.price}`, prevPrice: null, causeKind: "proxy", causeAmount: null, competingProxyCount: 1 },
    ]);
    expect(planProxyNotifications({ auctionId: 187, phase: "live", prev: prevA, outcome: outcomeA, proxies })).toEqual([]);
  });

  it("領先代理被超越 → outbid 通知舊領先者，新領先者 leading", () => {
    const outcomeManual = computeOutcome({
      startingPrice: 50, increment: 10, proxies,
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 600, at: 2000 }],
    });
    const planned = planProxyNotifications({ auctionId: 187, phase: "live", prev: prevA, outcome: outcomeManual, proxies });
    expect(planned.map((n) => [n.userId, n.kind])).toEqual([[11, "outbid"]]);
    expect(planned[0].price).toBe(600);
  });

  it("自己取消唔算被超越，唔通知", () => {
    const cancelled = [reg({ id: 1, userId: 11, status: "cancelled" }), proxies[1]];
    const outcomeB = computeOutcome({ startingPrice: 50, increment: 10, proxies: cancelled, manualBids: [] });
    const planned = planProxyNotifications({ auctionId: 187, phase: "live", prev: prevA, outcome: outcomeB, proxies: cancelled });
    expect(planned.some((n) => n.kind === "outbid")).toBe(false);
  });

  it("結算代理得標 → won 通知；去重過濾已通知事件", () => {
    const planned = planProxyNotifications({ auctionId: 187, phase: "closed", prev: prevA, outcome: outcomeA, proxies });
    expect(planned).toEqual([
      { userId: 11, kind: "won", price: outcomeA.price, dedupeKey: `187:won:11:${outcomeA.price}` },
    ]);
    expect(filterUnnotified(planned, [planned[0].dedupeKey])).toEqual([]);
    expect(filterUnnotified(planned, [])).toEqual(planned);
  });
});

describe("fbProxy 登記/提高上限同意確認", () => {
  it("登記同提高必須同意，降低/同額唔使", () => {
    expect(() => assertProxyConsent({ action: "register" })).toThrow(/已執行嘅價錢有效/);
    expect(() => assertProxyConsent({ action: "register", consent: false })).toThrow(/唔可以取消/);
    expect(() => assertProxyConsent({ action: "raise" })).toThrow(/取消只停之後自動追價/);
    expect(() => assertProxyConsent({ action: "register", consent: true })).not.toThrow();
    expect(() => assertProxyConsent({ action: "raise", consent: true })).not.toThrow();
    expect(() => assertProxyConsent({ action: "lower" })).not.toThrow();
    expect(() => assertProxyConsent({ action: "same" })).not.toThrow();
  });
});

describe("fbProxy 失敗重試／倒數結算", () => {
  const countdown = END.getTime();
  it("失敗隔3分鐘重試一次，再失敗停", () => {
    const t = countdown - 30 * 60 * 1000;
    expect(planCommentFailure({ attempt: 0, failedAt: t, countdownStartAt: countdown })).toEqual({
      action: "retry",
      retryAt: t + 3 * 60 * 1000,
    });
    expect(planCommentFailure({ attempt: 1, failedAt: t, countdownStartAt: countdown })).toEqual({ action: "stop_notify" });
  });

  it("倒數期間／重試會入倒數：唔遲到留言，結算處理", () => {
    expect(planCommentFailure({ attempt: 0, failedAt: countdown + 5000, countdownStartAt: countdown })).toEqual({
      action: "reconcile_at_close",
    });
    expect(planCommentFailure({ attempt: 0, failedAt: countdown - 60 * 1000, countdownStartAt: countdown })).toEqual({
      action: "reconcile_at_close",
    });
  });

  it("0 Cut 結算：代理登記時間同上限計入，公布寫清", () => {
    const s = settleAtClose({
      startingPrice: 50, increment: 10, proxies: [reg({ maxAmount: 500 })],
      manualBidsBeforeCut: [{ facebookId: "fb-x", name: "人手", amount: 320, at: countdown - 1000 }],
    });
    expect(s.price).toBe(330);
    expect(s.announcement).toContain("陳大文");
    expect(s.announcement).toContain("$330");
    expect(s.announcement).toContain("網站代理出價");
  });
});

describe("fbProxy 權限／公開資料", () => {
  it("公開只出人數同標籤，唔洩名同上限", () => {
    const v = publicProxyView({ enabled: true, activeCount: 3 });
    expect(v).toEqual({ enabled: true, registrantCount: 3, badge: "🔥 代理競投中" });
    expect(JSON.stringify(v)).not.toContain("maxAmount");
    expect(publicProxyView({ enabled: false, activeCount: 3 }).registrantCount).toBe(0);
  });

  it("官方綁定 ID 同留言者 ID 對唔上要用驗證碼後備", () => {
    expect(checkIdentityMatch("123", "123")).toEqual({ status: "matched", fallbackRequired: false });
    expect(checkIdentityMatch("123", "999")).toEqual({ status: "mismatch", fallbackRequired: true });
    expect(checkIdentityMatch(null, "999").status).toBe("unknown");
  });
});

import {
  checkPhoneBindConflicts,
  normalizeFbUsername,
  normalizePhone,
  planUnbindCancellations,
  validatePhoneE164,
  validateUnbind,
} from "./fbProxy/engine";

describe("fbProxy 用戶名+手機綁定", () => {
  it("電話正規化：香港8位加+852，去空格橫線", () => {
    expect(normalizePhone("6123 4567")).toBe("+85261234567");
    expect(normalizePhone("852-6123-4567")).toBe("+85261234567");
    expect(normalizePhone("+86 13800138000")).toBe("+8613800138000");
  });
  it("電話格式跟註冊OTP一致", () => {
    expect(validatePhoneE164("+85261234567")).toBeNull();
    expect(validatePhoneE164("+85211234567")).toContain("香港");
    expect(validatePhoneE164("61234567")).toContain("格式");
    expect(validatePhoneE164("+8613800138000")).toBeNull();
    expect(validatePhoneE164("+861380013800")).toContain("中國大陸");
  });
  it("用戶名正規化", () => {
    expect(normalizeFbUsername("  Chan   Tai Man ")).toBe("Chan Tai Man");
  });
  const rows = [{ userId: 11, facebookName: "Chan Tai Man", phone: "+85261234567" }];
  it("重複手機衝突", () => {
    expect(checkPhoneBindConflicts(rows, { userId: 12, facebookName: "Other", phone: "+85261234567" })).toContain("手機");
  });
  it("重複用戶名衝突（大小寫不分）", () => {
    expect(checkPhoneBindConflicts(rows, { userId: 12, facebookName: "chan tai man", phone: "+85299999999" })).toContain("用戶名");
  });
  it("同一帳戶改名/改電話重新驗證唔算衝突", () => {
    expect(checkPhoneBindConflicts(rows, { userId: 11, facebookName: "New Name", phone: "+85261234567" })).toBeNull();
    expect(checkPhoneBindConflicts(rows, { userId: 11, facebookName: "Chan Tai Man", phone: "+85299999999" })).toBeNull();
  });
  it("取消綁定：冇生效登記可以取消", () => {
    expect(validateUnbind({ bound: true, activeRegistrationCount: 0 })).toBeNull();
  });
  it("取消綁定：有生效中代理登記唔擋，一併取消已登記代理", () => {
    expect(validateUnbind({ bound: true, activeRegistrationCount: 1 })).toBeNull();
    expect(validateUnbind({ bound: true, activeRegistrationCount: 2 })).toBeNull();
    const plan = planUnbindCancellations([
      { ...reg({ id: 1, executedPrice: 220, used: true }), auctionId: 187 },
      { ...reg({ id: 2, maxAmount: 300 }), auctionId: 188 },
      { ...reg({ id: 3, status: "cancelled", executedPrice: 100 }), auctionId: 189 },
    ]);
    // 只取消生效中登記；已執行價做 bindingPrice 保留，未執行完全取消
    expect(plan).toEqual([
      { registrationId: 1, auctionId: 187, bindingPrice: 220 },
      { registrationId: 2, auctionId: 188, bindingPrice: null },
    ]);
  });
  it("取消綁定一併取消後：已執行價仍然有效領先，只停未來追價", () => {
    const cancelled = reg({ maxAmount: 300, status: "cancelled", executedPrice: 220, used: true });
    const o = computeOutcome({
      startingPrice: 50, increment: 10, proxies: [cancelled],
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 210, at: 2000 }],
    });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(220);
    // 人手再出高過已執行價，取消咗嘅代理唔會再追
    const o2 = computeOutcome({
      startingPrice: 50, increment: 10, proxies: [cancelled],
      manualBids: [{ facebookId: "fb-x", name: "人手", amount: 230, at: 3000 }],
    });
    expect(o2.leader?.name).toBe("人手");
    expect(o2.price).toBe(230);
  });
  it("取消綁定：未綁定唔使取消", () => {
    expect(validateUnbind({ bound: false, activeRegistrationCount: 0 })).toContain("未綁定");
  });
  it("取消綁定後重新綁定：清走名/電話後綁返同一名/電話唔俾舊紀錄擋", () => {
    // unbind 後 identity 行 facebookName/phone 清 NULL（facebookId 退回 pending_）
    const cleared = [{ userId: 11, facebookName: null, phone: null }];
    expect(checkPhoneBindConflicts(cleared, { userId: 11, facebookName: "Chan Tai Man", phone: "+85261234567" })).toBeNull();
    // 其他帳戶亦可以綁返嗰個名/電話，唔會俾已取消嘅舊綁定擋住
    expect(checkPhoneBindConflicts(cleared, { userId: 12, facebookName: "Chan Tai Man", phone: "+85261234567" })).toBeNull();
  });
});

describe("fbProxy 登記即時執行基準", () => {
  it("未有出價、單一代理：即時以起拍價領先並出留言", () => {
    const proxies = [reg({ maxAmount: 200 })];
    const manual = deriveManualBaseline({ currentPrice: 50, leaderName: null, proxies });
    expect(manual).toEqual([]);
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(50);
    expect(o.usedProxyIds).toEqual([1]);
    expect(o.floors[1]).toBe(50);
    expect(proxyCommentText("陳大文", o.price!, 10)).toBe("代理出價：陳大文 $50（網站委託）｜下口 $60+");
    expect(needsProxyComment(proxies[0], o.price)).toBe(true);
    // 取消時已執行 $50 仍有效
    expect(validateCancel(reg({ executedPrice: 50, floorAmount: 50, used: true }), new Date("2026-12-30T20:00:00+08:00"), END).bindingPrice).toBe(50);
  });

  it("未有人手出價、多個代理：內部競價只出最後領先價", () => {
    const proxies = [
      reg({ id: 1, maxAmount: 300, priorityAt: 1000 }),
      reg({ id: 2, userId: 12, facebookId: "fb-b", facebookName: "李小明", maxAmount: 200, priorityAt: 2000 }),
    ];
    const manual = deriveManualBaseline({ currentPrice: 50, leaderName: null, proxies });
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(210);
    expect(o.usedProxyIds.sort()).toEqual([1, 2]);
  });

  it("已有人手領先、代理上限高過領先價：登記即時執行領先價+一口", () => {
    const proxies = [reg({ maxAmount: 200 })];
    const manual = deriveManualBaseline({ currentPrice: 100, leaderName: "王小強", proxies });
    expect(manual).toEqual([{ facebookId: null, name: "王小強", amount: 100, at: 0 }]);
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
    expect(o.leader?.kind).toBe("proxy");
    expect(o.price).toBe(110);
  });

  it("代理上限低過或等於現領先價：唔執行、唔出留言", () => {
    for (const maxAmount of [90, 100]) {
      const proxies = [reg({ maxAmount })];
      const manual = deriveManualBaseline({ currentPrice: 100, leaderName: "王小強", proxies });
      const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
      expect(o.leader?.kind).toBe("manual");
      expect(o.price).toBe(100);
      expect(o.usedProxyIds).toEqual([]);
    }
  });

  it("領先者係已執行代理：唔當人手同自己競價，用返記錄基準", () => {
    const proxies = [
      reg({ id: 1, maxAmount: 300, executedPrice: 110, floorAmount: 110, used: true, priorityAt: 1000 }),
      reg({ id: 2, userId: 12, facebookId: "fb-b", facebookName: "李小明", maxAmount: 200, priorityAt: 2000 }),
    ];
    const recorded = { leaderName: "陳大文", price: 110, manualBids: [{ facebookId: null, name: "王小強", amount: 100, at: 0 }] };
    const manual = deriveManualBaseline({ currentPrice: 110, leaderName: "陳大文", proxies, lastRecorded: recorded });
    expect(manual).toEqual(recorded.manualBids);
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
    expect(o.leader?.name).toBe("陳大文");
    expect(o.price).toBe(210);
    // display 同記錄唔吻合（新狀況）就唔用舊基準
    expect(deriveManualBaseline({ currentPrice: 110, leaderName: "陳大文", proxies, lastRecorded: { leaderName: "其他人", price: 90, manualBids: recorded.manualBids } })).toEqual([]);
  });

  it("同領先者同價唔重複出留言；價錢變先出", () => {
    expect(needsProxyComment(reg({ executedPrice: 210 }), 210)).toBe(false);
    expect(needsProxyComment(reg({ executedPrice: 210 }), 220)).toBe(true);
    expect(needsProxyComment(reg({ executedPrice: null }), 50)).toBe(true);
    expect(needsProxyComment(null, 50)).toBe(false);
    expect(needsProxyComment(reg({}), null)).toBe(false);
  });

  it("本人人手領先時登記代理：唔同自己競價推高", () => {
    const proxies = [reg({ maxAmount: 500 })];
    const manual = deriveManualBaseline({ currentPrice: 200, leaderName: "陳大文", proxies });
    expect(manual[0].facebookId).toBe("fb-a");
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
    expect(o.leader?.kind).toBe("manual");
    expect(o.price).toBe(200);
  });
});

import { displaySyncDecision, leaderKindForDisplay } from "./fbProxy/engine";

describe("fbProxy 情況矩陣（Yee 實測修正）", () => {
  const before = new Date("2026-12-30T20:00:00+08:00");
  it("上限啱啱等於領先價+一口：以嗰個價領先", () => {
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies: [reg({ maxAmount: 110 })],
      manualBids: [{ facebookId: "fb-x", name: "王小強", amount: 100, at: 0 }] });
    expect(o.leader?.kind).toBe("proxy"); expect(o.price).toBe(110); expect(o.nextBid).toBe(120);
  });
  it("未使用降低 200→100→50：每步重新評估，改到50即以起拍領先", () => {
    for (const maxAmount of [200, 100, 50]) {
      const proxies = [reg({ maxAmount })];
      const manual = deriveManualBaseline({ currentPrice: 50, leaderName: null, proxies, startingPrice: 50 });
      const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
      expect(o.leader?.name).toBe("陳大文"); expect(o.price).toBe(50); expect(o.nextBid).toBe(60);
    }
    expect(() => validateModify(reg({ maxAmount: 50 }), 40, before, END, 50, 10)).toThrow(/起拍價/);
  });
  it("降低錯誤訊息講明最低可改幾多（已執行/內部地板）", () => {
    expect(() => validateModify(reg({ executedPrice: 210, floorAmount: 210, used: true }), 200, before, END, 50, 10)).toThrow(/最低只可以改到 \$210/);
    expect(() => validateModify(reg({ floorAmount: 200, used: true, maxAmount: 200 }), 190, before, END, 50, 10)).toThrow(/最低只可以改到 \$200/);
  });
  it("取消未使用：outcome 回復未有出價，reconcile 同步清領先名", () => {
    const proxies = [reg({ status: "cancelled", maxAmount: 50 })];
    const manual = deriveManualBaseline({ currentPrice: 50, leaderName: "陳大文", proxies, startingPrice: 50 });
    expect(manual).toEqual([]);
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: manual });
    expect(o.leader).toBeNull();
    expect(displaySyncDecision({ mode: "reconcile", outcome: o, currentPrice: 50, startingPrice: 50, increment: 10 }))
      .toEqual({ currentPrice: 50, leaderName: null, nextBid: 50 });
    expect(displaySyncDecision({ mode: "forward", outcome: o, currentPrice: 50, startingPrice: 50, increment: 10 })).toBeNull();
  });
  it("取消已執行：已執行價同領先名保留", () => {
    const proxies = [reg({ status: "cancelled", maxAmount: 200, executedPrice: 50, floorAmount: 50, used: true })];
    const o = computeOutcome({ startingPrice: 50, increment: 10, proxies, manualBids: [] });
    expect(o.leader?.name).toBe("陳大文"); expect(o.price).toBe(50);
    expect(leaderKindForDisplay("陳大文", 50, proxies)).toBe("proxy");
    expect(leaderKindForDisplay("王小強", 100, proxies)).toBe("manual");
    expect(leaderKindForDisplay(null, 50, proxies)).toBeNull();
  });
  it("本人人手領先（名吻合、ID唔同）唔推高自己；其他人出價後先追", () => {
    const proxies = [reg({ facebookId: "phone:+85200000000", maxAmount: 500 })];
    const own = computeOutcome({ startingPrice: 50, increment: 10, proxies,
      manualBids: [{ facebookId: "fb-real", name: "陳大文", amount: 200, at: 0 }] });
    expect(own.leader?.kind).toBe("manual"); expect(own.price).toBe(200);
    const other = computeOutcome({ startingPrice: 50, increment: 10, proxies,
      manualBids: [{ facebookId: "fb-x", name: "王小強", amount: 210, at: 0 }] });
    expect(other.leader?.kind).toBe("proxy"); expect(other.price).toBe(220);
  });
  it("同上限後登記者唔推高過上限，先登記者領先", () => {
    const o = computeOutcome({ startingPrice: 50, increment: 10, manualBids: [], proxies: [
      reg({ id: 1, maxAmount: 200, priorityAt: 1000 }),
      reg({ id: 2, userId: 12, facebookId: "fb-b", facebookName: "李小明", maxAmount: 200, priorityAt: 2000 }),
    ]});
    expect(o.leader?.name).toBe("陳大文"); expect(o.price).toBe(200); expect(o.nextBid).toBe(210);
  });
  it("display forward 唔倒退，reconcile 以重新計算為準", () => {
    const manualWin = computeOutcome({ startingPrice: 50, increment: 10, proxies: [reg({ maxAmount: 90 })],
      manualBids: [{ facebookId: "fb-x", name: "王小強", amount: 100, at: 0 }] });
    expect(displaySyncDecision({ mode: "forward", outcome: manualWin, currentPrice: 210, startingPrice: 50, increment: 10 })).toBeNull();
    expect(displaySyncDecision({ mode: "reconcile", outcome: manualWin, currentPrice: 210, startingPrice: 50, increment: 10 }))
      .toEqual({ currentPrice: 100, leaderName: "王小強", nextBid: 110 });
  });
  it("舊顯示領先名係未使用代理、現價=起拍：基準係未有人手出價", () => {
    const proxies = [reg({ maxAmount: 50 })];
    expect(deriveManualBaseline({ currentPrice: 50, leaderName: "陳大文", proxies, startingPrice: 50 })).toEqual([]);
    // 現價高過起拍就當本人人手領先，唔同自己競價
    const manual = deriveManualBaseline({ currentPrice: 200, leaderName: "陳大文", proxies: [reg({ maxAmount: 500 })], startingPrice: 50 });
    expect(manual[0].amount).toBe(200);
  });
});

describe("fbProxy 全開設計（逐帖關／全部關）", () => {
  const base = { envEnabled: true, isDisplayOnly: true, globalEnabled: true, perPostDisabled: false };
  it("新展示帖預設開（唔使逐帖開通）", () => {
    expect(proxyEnableState(base)).toBe("enabled");
  });
  it("真網站拍賣（流拍重上）永遠唔開", () => {
    expect(proxyEnableState({ ...base, isDisplayOnly: false })).toBe("not_applicable");
  });
  it("逐帖關：嗰帖停，其他帖唔受影響", () => {
    expect(proxyEnableState({ ...base, perPostDisabled: true })).toBe("disabled");
    expect(proxyEnableState(base)).toBe("enabled");
  });
  it("全部關＝全域暫停；全部開只解除暫停，逐帖關維持關", () => {
    expect(proxyEnableState({ ...base, globalEnabled: false })).toBe("paused");
    expect(proxyEnableState({ ...base, globalEnabled: true, perPostDisabled: true })).toBe("disabled");
  });
  it("env 總掣關閉都係暫停", () => {
    expect(proxyEnableState({ ...base, envEnabled: false })).toBe("paused");
  });
  it("由展示帖連結拎 FB 帖 ID（watcher job 用）", () => {
    expect(parseFbPostId("https://www.facebook.com/permalink.php?story_fbid=28618897424452615&id=4540021792766848")).toBe("28618897424452615");
    expect(parseFbPostId("https://facebook.com/groups/4540021792766848/permalink/28619599361049088/")).toBe("28619599361049088");
    expect(parseFbPostId(null)).toBeNull();
    expect(parseFbPostId("https://hongxcollections.com/auctions/680")).toBeNull();
  });
});
