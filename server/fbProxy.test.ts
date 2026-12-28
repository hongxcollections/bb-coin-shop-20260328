import { describe, expect, it } from "vitest";
import {
  checkIdentityMatch,
  computeOutcome,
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

  it("上限要跟加價階梯", () => {
    expect(() => validateMaxAmount(505, 50, 10)).toThrow(/階梯/);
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

describe("fbProxy 21:00 截止同提醒文案", () => {
  it("22:00 截標 → 21:00 停止登記／改價／取消", () => {
    expect(registrationDeadline(END).toISOString()).toBe(new Date("2026-12-30T21:00:00+08:00").toISOString());
    const at2100 = new Date("2026-12-30T21:00:00+08:00");
    expect(() => validateModify(reg({}), 300, at2100, END, 50, 10)).toThrow(/停止/);
    expect(() => validateCancel(reg({}), at2100, END)).toThrow(/停止/);
    expect(validateModify(reg({}), 300, new Date("2026-12-30T20:59:59+08:00"), END, 50, 10)).toBeTruthy();
  });

  it("提醒加行只限開代理帖，文案正確", () => {
    expect(reminderProxyLine("two_hours", true)).toBe("代理出價登記及修改將於今晚9時停止");
    expect(reminderProxyLine("one_hour", true)).toBe("一切代理出價／修改已停止");
    expect(reminderProxyLine("two_hours", false)).toBeNull();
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
  validatePhoneE164,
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
});
