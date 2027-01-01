import { describe, expect, it } from "vitest";
import {
  canEditNomination, canTransitionEntry, checkRegistration, confirmedShares,
  entryPayout, hasActiveEntry, isOperatorUser, maskFbName, parseDrawnNumbers,
  parseFillNumbers, perSharePayout, randomFillNumbers, reservedShares, tallyNominations,
} from "./markSixPool/service";
import { markSixPoolRouter } from "./markSixPool/router";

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
    expect(tally[0]).toEqual({ number: 49, votes: 2, inMultiple: true });
    expect(tally.filter((t) => t.inMultiple)).toHaveLength(8);
    expect(tally.find((t) => t.number === 7)?.votes).toBe(1);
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
      "addTicketImages", "setResult", "setPayoutDone", "generateFillNumbers",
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
    // exactly one visible char per token, length preserved
    for (const n of ["Chan Alex", "陳大文", "Wai Lun Ho"]) {
      const masked = maskFbName(n);
      expect(Array.from(masked).length).toBe(Array.from(n).length);
      for (const tok of masked.split(" "))
        expect(Array.from(tok).filter((c) => c !== "*").length).toBe(1);
    }
  });
});
