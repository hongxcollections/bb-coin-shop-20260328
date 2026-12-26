import { describe, expect, it } from "vitest";
import {
  claimMarketIndexTrial,
  getMarketIndexTrialStatus,
  MARKET_INDEX_TRIAL_DAYS,
  resolveMarketIndexAccess,
  type MarketIndexTrialRecord,
} from "./marketIndexTrial";

const fixedNow = new Date("2026-12-26T00:00:00.000Z");

function memoryRepository() {
  let trial: MarketIndexTrialRecord | null = null;
  let paidAccess: { tier: "basic" | "pro"; expiresAt: Date } | null = null;
  let inserts = 0;
  return {
    repository: {
      getActivePaidAccess: async () => paidAccess,
      getTrial: async () => trial,
      createTrial: async (record: MarketIndexTrialRecord) => {
        if (trial) {
          const duplicate = Object.assign(new Error("duplicate trial"), { code: "ER_DUP_ENTRY" });
          throw duplicate;
        }
        inserts += 1;
        trial = record;
      },
    },
    setPaidAccess(value: typeof paidAccess) { paidAccess = value; },
    getTrial() { return trial; },
    getInserts() { return inserts; },
  };
}

describe("market index basic trial policy", () => {
  it("grants a 30-day trial once and never extends it on a second claim", async () => {
    const store = memoryRepository();
    const first = await claimMarketIndexTrial(store.repository, fixedNow);
    expect(first.status).toBe("claimed");
    if (first.status === "paid-active") throw new Error("unexpected paid access");
    expect(first.trial.startedAt).toEqual(fixedNow);
    expect(first.trial.expiresAt.getTime() - fixedNow.getTime()).toBe(
      MARKET_INDEX_TRIAL_DAYS * 24 * 60 * 60 * 1000,
    );
    expect(resolveMarketIndexAccess(null, first.trial, fixedNow)).toEqual({
      active: true,
      isTrial: true,
      tier: "basic",
      expiresAt: first.trial.expiresAt,
      trialStatus: "active",
    });

    const second = await claimMarketIndexTrial(store.repository, new Date("2026-12-27T00:00:00.000Z"));
    expect(second.status).toBe("already-active");
    if (second.status === "paid-active") throw new Error("unexpected paid access");
    expect(second.trial.expiresAt).toEqual(first.trial.expiresAt);
    expect(store.getInserts()).toBe(1);
  });

  it("refuses a second claim after expiry and falls back to free access", async () => {
    const store = memoryRepository();
    await claimMarketIndexTrial(store.repository, fixedNow);
    const afterExpiry = new Date("2027-01-26T00:00:01.000Z");
    const retry = await claimMarketIndexTrial(store.repository, afterExpiry);
    expect(retry.status).toBe("already-used");
    if (retry.status === "paid-active") throw new Error("unexpected paid access");
    expect(retry.trial.expiresAt).toEqual(store.getTrial()?.expiresAt);
    expect(getMarketIndexTrialStatus(store.getTrial(), afterExpiry)).toBe("used");
    expect(resolveMarketIndexAccess(null, store.getTrial(), afterExpiry)).toEqual({
      active: false,
      isTrial: false,
      tier: "basic",
      expiresAt: null,
      trialStatus: "used",
    });
    expect(store.getInserts()).toBe(1);
  });

  it("does not consume a trial for an active paid subscriber", async () => {
    const store = memoryRepository();
    const paidExpiresAt = new Date("2027-02-01T00:00:00.000Z");
    store.setPaidAccess({ tier: "basic", expiresAt: paidExpiresAt });

    const result = await claimMarketIndexTrial(store.repository, fixedNow);

    expect(result).toEqual({ status: "paid-active", expiresAt: paidExpiresAt });
    expect(store.getTrial()).toBeNull();
    expect(store.getInserts()).toBe(0);
    expect(resolveMarketIndexAccess({ tier: "basic", expiresAt: paidExpiresAt }, null, fixedNow)).toEqual({
      active: true,
      isTrial: false,
      tier: "basic",
      expiresAt: paidExpiresAt,
      trialStatus: "available",
    });
  });

  it("handles a concurrent first-claim insert through the unique user key", async () => {
    let stored: MarketIndexTrialRecord | null = null;
    const repo = {
      getActivePaidAccess: async () => null,
      getTrial: async () => stored,
      createTrial: async (trial: MarketIndexTrialRecord) => {
        stored = {
          startedAt: new Date("2026-12-26T00:00:00.000Z"),
          expiresAt: new Date("2027-01-25T00:00:00.000Z"),
        };
        throw Object.assign(new Error("duplicate"), { errno: 1062 });
      },
    };
    const result = await claimMarketIndexTrial(repo, fixedNow);

    expect(result.status).toBe("already-active");
    if (result.status === "paid-active") throw new Error("unexpected paid access");
    expect(result.trial.expiresAt).toEqual(new Date("2027-01-25T00:00:00.000Z"));
  });
});
