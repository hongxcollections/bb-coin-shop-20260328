import { describe, expect, it } from "vitest";
import {
  canEditNomination, canTransitionEntry, checkRegistration, confirmedShares,
  entryPayout, hasActiveEntry, isOperatorUser, parseDrawnNumbers,
  perSharePayout, reservedShares, tallyNominations,
} from "./markSixPool/service";
import { markSixPoolRouter } from "./markSixPool/router";

const round = { status: "open", totalShares: 20, deadline: "2027-01-02 18:00:00" };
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
  it("guards entry status transitions", () => {
    expect(canTransitionEntry("pending", "confirmed")).toBe(true);
    expect(canTransitionEntry("pending", "rejected")).toBe(true);
    expect(canTransitionEntry("confirmed", "refunded")).toBe(true);
    expect(canTransitionEntry("confirmed", "pending")).toBe(false);
    expect(canTransitionEntry("refunded", "confirmed")).toBe(false);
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
      "operatorList", "saveRound", "setEntryStatus", "deleteEntry",
      "addTicketImages", "setResult", "setPayoutDone",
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
    ];
    expect(hasActiveEntry(entries, 7)).toBe(true);
    expect(hasActiveEntry(entries, 8)).toBe(false);
    expect(hasActiveEntry(entries, 9)).toBe(false);
    expect(hasActiveEntry(entries, 10)).toBe(false);
  });
});
