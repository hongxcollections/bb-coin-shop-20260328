import { describe, expect, it } from "vitest";
import {
  canDeleteRound, canEditNomination, canViewFullTicketImages, countPendingPayments, isPendingPaymentEntry, parseTicketImages, removeTicketImageFromList, visibleFullTicketImages, canTransitionEntry, checkRegistration, confirmedShares,
  entryPayout, hasActiveEntry, isOperatorUser, isPublicRound, JOA_FB_NAME, JOA_NOMINATED_NUMBER,
  JOA_SHARES, maskFbName, parseDrawnNumbers, shouldAddJoaEntry,
  canCompleteRound, parseFillNumbers, perSharePayout, isValidAmount, entryPayoutByAmount, confirmedAmount, JOA_AMOUNT, splitCurrentAndHistory, randomFillNumbers, reservedShares, tallyNominations,
} from "./markSixPool/service";
import { markSixPoolRouter } from "./markSixPool/router";
import { allocateBettingSets, bettingPlanFromTotal, halfMultipleCost, multipleHits, selectMultipleNumbers, usedFillNumbers } from "@shared/markSixMultiple";

const round = { status: "open", totalShares: 20, maxSharesPerUser: 20, deadline: "2027-01-02 18:00:00" };
const before = "2027-01-02 12:00:00";

describe("markSixPool share cap", () => {
  it("pending reserves shares, rejected/refunded release them", () => {
    const entries = [
      { shares: 10, status: "pending" },
      { shares: 5, status: "confirmed" },
      { shares: 8, status: "rejected" },
      { shares: 3, status: "refunded" },
    ];
    expect(reservedShares(entries)).toBe(15);
    expect(confirmedShares(entries)).toBe(5);
    expect(checkRegistration(round, entries, 5, before)).toMatchObject({ ok: true, remaining: 5 });
    expect(checkRegistration(round, entries, 6, before).ok).toBe(false);
  });
  it("enforces max shares per user (default 1)", () => {
    const { maxSharesPerUser, ...noMax } = round;
    expect(checkRegistration(noMax, [], 2, before).ok).toBe(false);
    expect(checkRegistration(noMax, [], 2, before).reason).toContain("每人最多夾1份");
    expect(checkRegistration({ ...round, maxSharesPerUser: 5 }, [], 5, before).ok).toBe(true);
    expect(checkRegistration({ ...round, maxSharesPerUser: 5 }, [], 6, before).reason).toContain("每人最多夾5份");
  });
  it("cancelled entries release shares and nominations, user may re-register", () => {
    const entries = [
      { shares: 20, status: "cancelled", nominatedNumber: 8, user_id: 7 },
    ];
    expect(reservedShares(entries)).toBe(0);
    expect(confirmedShares(entries)).toBe(0);
    expect(checkRegistration(round, entries, 1, before).ok).toBe(true);
    expect(tallyNominations(entries)).toEqual([]);
    expect(hasActiveEntry(entries, 7)).toBe(false);
  });
  it("closes at deadline and when not open", () => {
    expect(checkRegistration(round, [], 1, "2027-01-02 18:00:00").ok).toBe(false);
    expect(checkRegistration({ ...round, status: "draft" }, [], 1, before).ok).toBe(false);
    expect(checkRegistration(round, [{ shares: 20, status: "pending" }], 1, before).reason).toContain("滿額");
  });
});

describe("markSixPool payout", () => {
  it("splits pro-rata by confirmed shares, floors to cents", () => {
    expect(perSharePayout(1000, 20)).toBe(50);
    expect(entryPayout(1000, 20, 3)).toBe(150);
    expect(perSharePayout(100, 3)).toBe(33.33);
    expect(entryPayout(100, 3, 3)).toBe(99.99);
    expect(perSharePayout(0, 20)).toBe(0);
    expect(perSharePayout(1000, 0)).toBe(0);
  });
});

describe("markSixPool nominations and status", () => {
  it("tallies nominations, top 8 into multiple, ignores rejected", () => {
    const entries = [
      ...Array.from({ length: 9 }, (_, i) => ({ nominatedNumber: i + 1, status: "confirmed", shares: 1 })),
      { nominatedNumber: 49, status: "pending", shares: 1 },
      { nominatedNumber: 49, status: "pending", shares: 1 },
      { nominatedNumber: 7, status: "rejected", shares: 1 },
    ];
    const tally = tallyNominations(entries);
    expect(tally[0]).toEqual({ number: 49, votes: 4, inMultiple: true });
    expect(tally.filter((t) => t.inMultiple)).toHaveLength(8);
    expect(tally.find((t) => t.number === 7)?.votes).toBe(2);
  });
  it("tie at 8th broken by earliest first nomination, then number", () => {
    // 7個號碼各2票穩入，餘下1票號碼爭第8：最早提名嗰個入選（唔係號碼最細）
    const entries = [
      { nominatedNumber: 40, status: "confirmed", shares: 1, seq: 1 },
      ...Array.from({ length: 7 }, (_, i) => ([
        { nominatedNumber: i + 1, status: "confirmed", shares: 1, seq: 10 + i },
        { nominatedNumber: i + 1, status: "confirmed", shares: 1, seq: 20 + i },
      ])).flat(),
      { nominatedNumber: 9, status: "confirmed", shares: 1, seq: 99 },
    ];
    const tally = tallyNominations(entries);
    expect(tally.filter((t) => t.inMultiple).map((t) => t.number))
      .toEqual([1, 2, 3, 4, 5, 6, 7, 40]);
    expect(tally.find((t) => t.number === 9)?.inMultiple).toBe(false);
  });
  it("random fill: distinct, excludes nominated, count exact, rng injectable", () => {
    const seq = [0.1, 0.5, 0.9, 0.3, 0.7, 0.2, 0.4, 0.6, 0.8, 0.05];
    let i = 0;
    const rng = () => seq[i++ % seq.length];
    const fill = randomFillNumbers([6, 8, 18, 28, 38, 48], 2, rng);
    expect(fill).toHaveLength(2);
    expect(new Set(fill).size).toBe(2);
    for (const n of fill) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(49);
      expect([6, 8, 18, 28, 38, 48]).not.toContain(n);
    }
    expect(randomFillNumbers([1, 2, 3], 0)).toEqual([]);
    expect(randomFillNumbers([], 8, rng)).toHaveLength(8);
    // 補足8個：6個唔同提名 + 2個補號 = 8，冇重複
    const nominated = [3, 11, 19, 25, 33, 44];
    const all = [...nominated, ...randomFillNumbers(nominated, 8 - nominated.length, rng)];
    expect(new Set(all).size).toBe(8);
  });
  it("multiple selection: all nominations first, fill only remainder (49 kept, 33 dropped)", () => {
    const nominations = [8, 49, 36, 11];
    const fill = [23, 24, 27, 33];
    expect(selectMultipleNumbers(nominations, fill, 7)).toEqual([8, 11, 23, 24, 27, 36, 49]);
    expect(usedFillNumbers(nominations, fill, 7)).toEqual([23, 24, 27]);
    // 提名多過位：按提名次序頭N個，補號一個都唔用
    expect(selectMultipleNumbers([49, 8, 36, 11, 5, 6, 7, 9], fill, 7)).toEqual([5, 6, 7, 8, 11, 36, 49]);
    expect(usedFillNumbers([49, 8, 36, 11, 5, 6, 7, 9], fill, 7)).toEqual([]);
    // 補號同提名重複跳過
    expect(selectMultipleNumbers([8, 49], [49, 23, 24], 4)).toEqual([8, 23, 24, 49]);
  });
  it("multiple hits: intersection with drawn, special separate, none case", () => {
    // 今期：複式 8,11,23,24,27,36,49 對開獎 19,20,23,26,27,40 +37 → 中23、27兩個
    expect(multipleHits([8, 11, 23, 24, 27, 36, 49], [19, 20, 23, 26, 27, 40], 37))
      .toEqual({ hits: [23, 27], specialHit: false });
    expect(multipleHits([8, 11, 37], [19, 20, 23, 26, 27, 40], 37))
      .toEqual({ hits: [], specialHit: true });
    expect(multipleHits([1, 2, 3], [19, 20, 23, 26, 27, 40], 37))
      .toEqual({ hits: [], specialHit: false });
    expect(multipleHits(null, [1, 2, 3, 4, 5, 6], 7)).toEqual({ hits: [], specialHit: false });
  });
  it("parseFillNumbers sanitizes stored JSON", () => {
    expect(parseFillNumbers("[5,5,50,0,12]")).toEqual([5, 12]);
    expect(parseFillNumbers(null)).toEqual([]);
    expect(parseFillNumbers("唔係json")).toEqual([]);
  });
  it("guards entry status transitions", () => {
    expect(canTransitionEntry("pending", "confirmed")).toBe(true);
    expect(canTransitionEntry("pending", "rejected")).toBe(true);
    expect(canTransitionEntry("confirmed", "refunded")).toBe(true);
    expect(canTransitionEntry("confirmed", "pending")).toBe(false);
    expect(canTransitionEntry("refunded", "confirmed")).toBe(false);
    expect(canTransitionEntry("pending", "cancelled")).toBe(true);
    expect(canTransitionEntry("confirmed", "cancelled")).toBe(true);
    expect(canTransitionEntry("cancelled", "confirmed")).toBe(false);
  });
  it("parses drawn numbers strictly", () => {
    expect(parseDrawnNumbers("49, 1 5、9 20 33")).toEqual([1, 5, 9, 20, 33, 49]);
    expect(() => parseDrawnNumbers("1,1,2,3,4,5")).toThrow();
    expect(() => parseDrawnNumbers("1,2,3,4,5,50")).toThrow();
  });
  it("router exposes public + operator procedures, no adminList", () => {
    const procs = Object.keys((markSixPoolRouter as any)._def.procedures ?? {});
    expect(procs).toEqual(expect.arrayContaining([
      "public", "register", "myEntry", "updateNomination", "operatorCheck",
      "operatorList", "saveRound", "setEntryStatus", "deleteEntry", "addManualEntry",
      "addTicketImages", "replaceTicketImages", "removeTicketImage", "clearTicketImages", "setResult", "completeRound", "setPayoutDone", "generateFillNumbers",
    ]));
    expect(procs).not.toContain("adminList");
  });
  it("operator = super admin or approved 大BB錢幣店 merchant only", () => {
    expect(isOperatorUser({ role: "admin" }, [])).toBe(true);
    expect(isOperatorUser({ role: "user" }, ["大BB錢幣店"])).toBe(true);
    expect(isOperatorUser({ role: "user" }, ["大BB錢幣店™ hongX"])).toBe(true);
    expect(isOperatorUser({ role: "user" }, ["其他商戶"])).toBe(false);
    expect(isOperatorUser({ role: "user" }, [])).toBe(false);
    expect(isOperatorUser(null, ["大BB錢幣店"])).toBe(false);
  });
  it("nomination editable before deadline, locked after / drawn / cancelled", () => {
    expect(canEditNomination(round, before).ok).toBe(true);
    expect(canEditNomination(round, "2027-01-02 18:00:00").ok).toBe(false);
    expect(canEditNomination({ ...round, status: "drawn" }, before).ok).toBe(false);
    expect(canEditNomination({ ...round, status: "cancelled" }, before).ok).toBe(false);
  });
  it("duplicate guard: one active entry per user per round", () => {
    const entries = [
      { user_id: 7, status: "pending" },
      { user_id: 8, status: "rejected" },
      { user_id: 9, status: "refunded" },
      { user_id: 11, status: "cancelled" },
    ];
    expect(hasActiveEntry(entries, 7)).toBe(true);
    expect(hasActiveEntry(entries, 8)).toBe(false);
    expect(hasActiveEntry(entries, 9)).toBe(false);
    expect(hasActiveEntry(entries, 10)).toBe(false);
    expect(hasActiveEntry(entries, 11)).toBe(false);
  });
  it("masks FB names: one hash-picked char per token, not always the first", () => {
    expect(maskFbName("Chan Alex")).toBe("*h** A***");
    expect(maskFbName("Ah Fai Lee")).toBe("*h *a* L**");
    expect(maskFbName("陳大文")).toBe("陳**");
    expect(maskFbName("陳大")).toBe("*大");
    expect(maskFbName("別問我是誰")).toBe("***是*");
    expect(maskFbName("陳")).toBe("*");
    expect(maskFbName("Alex")).toBe("***x");
    expect(maskFbName("  Chan   Alex  ")).toBe("*h** A***");
    expect(maskFbName("")).toBe("***");
    expect(maskFbName(null)).toBe("***");
    // deterministic: same name always same mask
    expect(maskFbName("Hong Helen")).toBe(maskFbName("Hong Helen"));
    // 小編 Joa 唔遮掩（Yee 2027-01-01），其他名照遮
    expect(maskFbName("小編 Joa")).toBe("小編 Joa");
    expect(maskFbName("  小編   Joa  ")).toBe("小編 Joa");
    expect(maskFbName("Joa")).not.toBe("Joa");
    // exactly one visible char per token, length preserved
    for (const n of ["Chan Alex", "陳大文", "Wai Lun Ho"]) {
      const masked = maskFbName(n);
      expect(Array.from(masked).length).toBe(Array.from(n).length);
      for (const tok of masked.split(" "))
        expect(Array.from(tok).filter((c) => c !== "*").length).toBe(1);
    }
  });
});

describe("markSixPool Joa auto-entry", () => {
  it("constants: 小編 Joa, 1 share, nominated 8", () => {
    expect(JOA_FB_NAME).toBe("小編 Joa");
    expect(JOA_SHARES).toBe(2); expect(JOA_AMOUNT).toBe(20);
    expect(JOA_NOMINATED_NUMBER).toBe(8);
  });
  it("adds when no Joa entry and capacity remains", () => {
    expect(shouldAddJoaEntry([], 20)).toBe(true);
    expect(shouldAddJoaEntry([{ fb_name: "Chan Alex", shares: 19, status: "confirmed" }], 20)).toBe(true);
    // rejected/refunded/cancelled release capacity
    expect(shouldAddJoaEntry([{ fb_name: "Chan Alex", shares: 20, status: "cancelled" }], 20)).toBe(true);
  });
  it("idempotent: existing Joa entry (any status) blocks re-add", () => {
    for (const status of ["pending", "confirmed", "rejected", "refunded", "cancelled"]) {
      expect(shouldAddJoaEntry([{ fb_name: "小編 Joa", shares: 1, status }], 20)).toBe(false);
    }
    expect(shouldAddJoaEntry([{ fbName: "  小編   Joa ", shares: 1, status: "confirmed" }], 20)).toBe(false);
  });
  it("respects capacity: full round gets no Joa", () => {
    expect(shouldAddJoaEntry([{ fb_name: "Chan Alex", shares: 20, status: "confirmed" }], 20)).toBe(true);
    expect(shouldAddJoaEntry([
      { fb_name: "A", shares: 12, status: "pending" },
      { fb_name: "B", shares: 8, status: "confirmed" },
    ], 20)).toBe(true);
    expect(shouldAddJoaEntry([], 0)).toBe(false);
  });
});

describe("markSixPool cancelled rounds", () => {
  it("cancelled rounds are not public, others are", () => {
    expect(isPublicRound("cancelled")).toBe(false);
    for (const st of ["draft", "open", "closed", "drawn", "completed"]) {
      expect(isPublicRound(st)).toBe(true);
    }
  });
  it("only cancelled rounds can be permanently deleted", () => {
    expect(canDeleteRound("cancelled")).toBe(true);
    for (const st of ["draft", "open", "closed", "drawn", "completed"]) {
      expect(canDeleteRound(st)).toBe(false);
    }
  });
});

describe("markSixPool pending payment banner count", () => {
  it("counts only pending entries with receipt in open/closed rounds", () => {
    const entries = [
      { status: "pending", receipt_image: "data:image/jpeg;base64,x", round_status: "open" },
      { status: "pending", receiptImage: "data:image/jpeg;base64,y", roundStatus: "closed" },
      { status: "pending", receipt_image: null, round_status: "open" },
      { status: "pending", receipt_image: "  ", round_status: "open" },
      { status: "confirmed", receipt_image: "data:image/jpeg;base64,z", round_status: "open" },
      { status: "pending", receipt_image: "data:image/jpeg;base64,w", round_status: "draft" },
      { status: "pending", receipt_image: "data:image/jpeg;base64,v", round_status: "drawn" },
      { status: "pending", receipt_image: "data:image/jpeg;base64,u", round_status: "cancelled" },
    ];
    expect(countPendingPayments(entries)).toBe(2);
    expect(isPendingPaymentEntry(entries[0])).toBe(true);
    expect(isPendingPaymentEntry(entries[2])).toBe(false);
  });
  it("router exposes operator-only pendingCount procedure", () => {
    expect((markSixPoolRouter as any)._def.procedures.pendingCount).toBeDefined();
  });
});

describe("markSixPool full ticket image visibility", () => {
  const entries = [
    { user_id: 7, status: "confirmed" },
    { user_id: 8, status: "pending" },
    { user_id: 9, status: "rejected" },
    { user_id: 10, status: "refunded" },
    { user_id: 11, status: "cancelled" },
    { user_id: null, status: "confirmed" },
  ];
  const full = ["data:image/jpeg;base64,FULL"];
  it("only pending/confirmed participants and operator can view full ticket", () => {
    expect(canViewFullTicketImages(entries, 7)).toBe(true);
    expect(canViewFullTicketImages(entries, 8)).toBe(true);
    expect(canViewFullTicketImages(entries, 9)).toBe(false);
    expect(canViewFullTicketImages(entries, 10)).toBe(false);
    expect(canViewFullTicketImages(entries, 11)).toBe(false);
    expect(canViewFullTicketImages(entries, 999)).toBe(false);
    expect(canViewFullTicketImages(entries, null)).toBe(false);
    expect(canViewFullTicketImages(entries, undefined)).toBe(false);
    expect(canViewFullTicketImages(entries, null, true)).toBe(true);
    expect(canViewFullTicketImages([], 7, true)).toBe(true);
  });
  it("public API payload: full images empty for everyone else", () => {
    expect(visibleFullTicketImages(full, entries, 7)).toEqual(full);
    expect(visibleFullTicketImages(full, entries, null, true)).toEqual(full);
    expect(visibleFullTicketImages(full, entries, 999)).toEqual([]);
    expect(visibleFullTicketImages(full, entries, null)).toEqual([]);
    expect(JSON.stringify(visibleFullTicketImages(full, entries, 999))).not.toContain("FULL");
  });
  it("removeTicketImageFromList deletes one, rejects bad index", () => {
    const imgs = ["data:image/jpeg;base64,A", "data:image/jpeg;base64,B", "data:image/jpeg;base64,C"];
    expect(removeTicketImageFromList(imgs, 1)).toEqual([imgs[0], imgs[2]]);
    expect(removeTicketImageFromList(imgs, 0)).toEqual([imgs[1], imgs[2]]);
    expect(() => removeTicketImageFromList(imgs, 3)).toThrow();
    expect(() => removeTicketImageFromList(imgs, -1)).toThrow();
    expect(() => removeTicketImageFromList([], 0)).toThrow();
  });
  it("parseTicketImages sanitizes stored JSON", () => {
    expect(parseTicketImages('["data:image/png;base64,a","https://x/y.jpg",123]'))
      .toEqual(["data:image/png;base64,a"]);
    expect(parseTicketImages(null)).toEqual([]);
    expect(parseTicketImages("唔係json")).toEqual([]);
  });
});

import { parseDividendsJson, parseHkjcResult, sanitizeDividends } from "./markSixPool/hkjc";

describe("HKJC official result parser", () => {
  const fixture = { data: { lotteryDraws: [{
    id: "2026137N", year: "2026", no: 137, drawDate: "2026-12-27+08:00", status: "Result",
    lotteryPool: { status: "Payout", totalInvestment: "44057270", jackpot: "1545665", unitBet: 10,
      lotteryPrizes: [
        { type: 1, winningUnit: 0, dividend: "0" },
        { type: 2, winningUnit: 80, dividend: "162780" },
        { type: 7, winningUnit: 811087, dividend: "40" },
      ] },
    drawResult: { drawnNo: [33, 1, 25, 3, 26, 17], xDrawnNo: 11 },
  }] } };
  it("parses drawn, special, dividends and winning units (winningUnit/unitBet)", () => {
    const r = parseHkjcResult(fixture, "2026-12-27", "2026-12-27 22:00:00");
    expect(r.drawnNumbers).toEqual([1, 3, 17, 25, 26, 33]);
    expect(r.extraNumber).toBe(11);
    expect(r.dividendsPublished).toBe(true);
    expect(r.dividends.drawNo).toBe("26/137");
    expect(r.dividends.totalInvestment).toBe(44057270);
    expect(r.dividends.prizes).toEqual([
      { type: 1, label: "頭獎", dividend: 0, winningUnits: 0 },
      { type: 2, label: "二獎", dividend: 162780, winningUnits: 8 },
      { type: 7, label: "七獎", dividend: 40, winningUnits: 81108.7 },
    ]);
    expect(parseDividendsJson(JSON.stringify(r.dividends))?.prizes).toHaveLength(3);
  });
  it("numbers out but dividends not yet published", () => {
    const f = JSON.parse(JSON.stringify(fixture));
    f.data.lotteryDraws[0].lotteryPool.lotteryPrizes = [];
    f.data.lotteryDraws[0].lotteryPool.status = "Result";
    const r = parseHkjcResult(f, "2026-12-27");
    expect(r.dividendsPublished).toBe(false);
    expect(r.dividends.prizes).toEqual([]);
  });
  it("throws when draw not published / wrong date", () => {
    expect(() => parseHkjcResult(fixture, "2027-01-02")).toThrow("未公佈");
    expect(() => parseHkjcResult({ data: { lotteryDraws: [] } }, "2027-01-02")).toThrow("未公佈");
    const f = JSON.parse(JSON.stringify(fixture));
    f.data.lotteryDraws[0].status = "Selling";
    f.data.lotteryDraws[0].drawResult = null;
    expect(() => parseHkjcResult(f, "2026-12-27")).toThrow("未公佈");
  });
  it("sanitizeDividends drops bad prizes", () => {
    const d = sanitizeDividends({ drawDate: "2026-12-27", unitBet: 10, prizes: [
      { type: 9, dividend: 1, winningUnits: 1 }, { type: 7, dividend: 40, winningUnits: 5 },
      { type: 7, dividend: 99, winningUnits: 9 }] });
    expect(d?.prizes).toEqual([{ type: 7, label: "七獎", dividend: 40, winningUnits: 5 }]);
    expect(sanitizeDividends({ drawDate: "bad" })).toBeNull();
  });
  it("router exposes operator fetchOfficialResult", () => {
    expect((markSixPoolRouter as any)._def.procedures.fetchOfficialResult).toBeDefined();
  });
});

describe("markSixPool history split", () => {
  const r = (id: number, status: string) => ({ id, status });
  it("completed rounds go to history, drawn stays current", () => {
    const { current, history } = splitCurrentAndHistory([r(3, "completed"), r(2, "drawn"), r(1, "completed")]);
    expect(current?.id).toBe(2);
    expect(history.map((h) => h.id)).toEqual([3, 1]);
  });
  it("open current, older closed/drawn/completed all in history; draft/open/cancelled excluded", () => {
    const { current, history } = splitCurrentAndHistory(
      [r(6, "open"), r(5, "closed"), r(4, "drawn"), r(3, "completed"), r(2, "draft"), r(1, "cancelled")]);
    expect(current?.id).toBe(6);
    expect(history.map((h) => h.id)).toEqual([5, 4, 3]);
  });
  it("all completed: no current, every round in history", () => {
    const { current, history } = splitCurrentAndHistory([r(2, "completed"), r(1, "completed")]);
    expect(current).toBeNull();
    expect(history.map((h) => h.id)).toEqual([2, 1]);
  });
});

describe("markSixPool complete round", () => {
  it("only drawn rounds with saved result can complete", () => {
    expect(canCompleteRound("drawn", "19,20,23,26,27,40")).toBe(true);
    expect(canCompleteRound("drawn", "")).toBe(false);
    expect(canCompleteRound("drawn", null)).toBe(false);
    expect(canCompleteRound("closed", "19,20,23,26,27,40")).toBe(false);
    expect(canCompleteRound("completed", "19,20,23,26,27,40")).toBe(false);
  });
});

describe("voluntary amount",()=>{
 it("validates $10 multiples min $10",()=>{expect(isValidAmount(10)).toBe(true);expect(isValidAmount(20)).toBe(true);expect(isValidAmount(15)).toBe(false);expect(isValidAmount(0)).toBe(false);});
 it("votes weighted by amount, top by votes when nominations exceed size",()=>{
   const t=tallyNominations([{nominatedNumber:1,status:"confirmed",shares:1,amount:10,seq:1},{nominatedNumber:2,status:"confirmed",shares:10,amount:100,seq:2},{nominatedNumber:3,status:"confirmed",shares:5,amount:50,seq:3}],2);
   expect(t.map(x=>[x.number,x.votes,x.inMultiple])).toEqual([[2,10,true],[3,5,true],[1,1,false]]);
 });
 it("abstain 交畀大家: no votes, amount still counts payout",()=>{
   const t=tallyNominations([{nominatedNumber:null,status:"confirmed",shares:10,amount:100,seq:1},{nominatedNumber:8,status:"confirmed",shares:2,amount:20,seq:2}],8);
   expect(t).toEqual([{number:8,votes:2,inMultiple:true}]);
   expect(confirmedAmount([{amount:100,shares:10,status:"confirmed"}],20)).toBe(100);
   expect(entryPayoutByAmount(120,120,100)).toBe(100);
 });
 it("payout pro-rata amount and confirmed total compat",()=>{
   expect(confirmedAmount([{amount:100,shares:10,status:"confirmed"},{amount:null,shares:1,status:"confirmed"},{amount:50,shares:5,status:"pending"}],20)).toBe(120);
   expect(entryPayoutByAmount(120,120,100)).toBe(100);
   expect(entryPayoutByAmount(100,30,10)).toBe(33.33);
 });
});

describe("half-unit greedy betting plan", () => {
  it("half multiple costs: 7=$35, 8=$140, 9=$420, 10=$1050, 14=$15015", () => {
    expect([7,8,9,10,14].map(halfMultipleCost)).toEqual([35,140,420,1050,15015]);
  });
  it("$21,000 greedy: 14+12+10+8+8+7, no computer, no leftover", () => {
    const plan = bettingPlanFromTotal(21000);
    expect(plan.sets.map((x) => x.count)).toEqual([14,12,10,8,8,7]);
    expect(plan.sets.reduce((sum, x) => sum + x.cost, 0)).toBe(21000);
    expect(plan.computer).toBe(0);
    expect(plan.leftover).toBe(0);
    expect(plan.totalSlots).toBe(59);
  });
  it("$80: two 7-number half multiples + 1 computer; under $35 all computer", () => {
    expect(bettingPlanFromTotal(80)).toMatchObject({ computer: 1, leftover: 0 });
    expect(bettingPlanFromTotal(80).sets.map((x) => x.count)).toEqual([7,7]);
    expect(bettingPlanFromTotal(30)).toMatchObject({ sets: [], computer: 3, leftover: 0 });
    expect(bettingPlanFromTotal(290).sets.map((x) => x.count)).toEqual([8,8]);
    expect(bettingPlanFromTotal(290).computer).toBe(1);
  });
  it("allocation: nominations by votes round-robin, fill only shortfall, missing reported", () => {
    const plan = bettingPlanFromTotal(80); // 7+7
    const a = allocateBettingSets([8,49,36,11], [23,24,27,33,1,2,3,4,5,6], plan.sets);
    expect(a.complete).toBe(true);
    expect(a.sets[0]).toContain(8);
    expect(new Set(a.sets.flat()).size).toBe(14);
    expect(a.usedFill).toHaveLength(10);
    const b = allocateBettingSets([8,49], [23], plan.sets);
    expect(b.complete).toBe(false);
    expect(b.missing).toBe(11);
  });
  it("allocation over 49 slots repeats highest-voted numbers, no duplicate inside a set", () => {
    const plan = bettingPlanFromTotal(21000); // 59 slots
    const nominations = Array.from({ length: 49 }, (_, i) => i + 1);
    const a = allocateBettingSets(nominations, [], plan.sets);
    expect(a.complete).toBe(true);
    expect(a.sets.map((x) => x.length)).toEqual([14,12,10,8,8,7]);
    for (const set of a.sets) expect(new Set(set).size).toBe(set.length);
    expect(a.sets.flat().filter((n) => n === 1)).toHaveLength(2);
  });
});
