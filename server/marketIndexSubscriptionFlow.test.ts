import { describe, expect, it } from "vitest";
import {
  hasPendingMarketIndexConfirmation,
  marketIndexSubscriptionEntryStep,
  pendingMarketIndexOrderToCancel,
} from "../client/src/lib/marketIndexSubscriptionFlow";
import { canCancelMarketIndexOrder } from "./marketIndexOrderCancellation";

describe("market index subscription popup flow", () => {
  it("starts at login when signed out and at plan selection for every signed-in entry", () => {
    expect(marketIndexSubscriptionEntryStep(false, false)).toBe(1);
    expect(marketIndexSubscriptionEntryStep(true, false)).toBe(2);
    expect(marketIndexSubscriptionEntryStep(true, true)).toBeNull();
  });

  it("never resumes an old payment step when reopening the popup", () => {
    for (const status of ["pending_payment", "pending_confirmation", "cancelled", "rejected"]) {
      expect(marketIndexSubscriptionEntryStep(true, false)).toBe(2);
      expect(pendingMarketIndexOrderToCancel({ orderNo: "MI-TEST", status }))
        .toBe(status === "pending_payment" ? "MI-TEST" : null);
    }
  });

  it("cancels only an unpaid order and leaves submitted or active orders untouched", () => {
    expect(canCancelMarketIndexOrder("pending_payment")).toBe(true);
    expect(canCancelMarketIndexOrder("pending_confirmation")).toBe(false);
    expect(canCancelMarketIndexOrder("active")).toBe(false);
    expect(pendingMarketIndexOrderToCancel({ orderNo: "MI-1", status: "pending_payment" })).toBe("MI-1");
    expect(pendingMarketIndexOrderToCancel({ orderNo: "MI-2", status: "pending_confirmation" })).toBeNull();
    expect(pendingMarketIndexOrderToCancel({ orderNo: "MI-3", status: "active" })).toBeNull();
    expect(pendingMarketIndexOrderToCancel({ orderNo: "MI-4", status: "cancelled" })).toBeNull();
    expect(hasPendingMarketIndexConfirmation({ orderNo: "MI-2", status: "pending_confirmation" })).toBe(true);
    expect(hasPendingMarketIndexConfirmation({ orderNo: "MI-1", status: "pending_payment" })).toBe(false);
  });
});
