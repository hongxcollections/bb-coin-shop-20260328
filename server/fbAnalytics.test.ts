import { describe, expect, it } from "vitest";
import { normalizeStatus, planImport, rankBidders, rankingCsv, toHktWallTime, type FbBidInput } from "./fbAnalytics/service";
import { fbAnalyticsRouter } from "./fbAnalytics/router";

const bid = (comment_id: string, over: Partial<FbBidInput> = {}): FbBidInput => ({
  comment_id, bidder_id: "fb-1", bidder_name: "陳大文", amount: 100, valid: true,
  comment_time: "2026-12-28T20:00:00+08:00", ...over,
});

describe("fbAnalytics import dedupe", () => {
  it("re-importing the same post adds only new bids, no duplicates", () => {
    const first = planImport(new Set(), [bid("c1"), bid("c2"), bid("c2")]);
    expect(first.newBids.map((b) => b.comment_id)).toEqual(["c1", "c2"]);
    expect(first.duplicates).toBe(1);
    // 第二次匯入同一帖（狀態更新 + 一口新價）：舊留言全部當重複
    const second = planImport(new Set(["c1", "c2"]), [bid("c1"), bid("c2"), bid("c3")]);
    expect(second.newBids.map((b) => b.comment_id)).toEqual(["c3"]);
    expect(second.duplicates).toBe(2);
  });
  it("normalizes sold/unsold status", () => {
    expect(normalizeStatus("closed", "陳大文")).toBe("sold");
    expect(normalizeStatus("closed", null)).toBe("unsold");
    expect(normalizeStatus("流拍", null)).toBe("unsold");
    expect(normalizeStatus("active", null)).toBe("active");
  });
  it("stores Hong Kong wall time for month attribution", () => {
    expect(toHktWallTime("2026-12-31T16:30:00Z")).toBe("2027-01-01 00:30:00");
    expect(toHktWallTime("bad")).toBeNull();
  });
});

describe("fbAnalytics monthly ranking", () => {
  it("counts same-post multiple valid bids per bid; ties by wins then posts", () => {
    const bids = [
      // A：同一帖 3 次 + 另一帖 1 次 = 4 次，2 帖
      { bidderKey: "A", displayName: "A", postId: "p1" },
      { bidderKey: "A", displayName: "A", postId: "p1" },
      { bidderKey: "A", displayName: "A", postId: "p1" },
      { bidderKey: "A", displayName: "A", postId: "p2" },
      // B：4 次，4 帖，得標 1
      { bidderKey: "B", displayName: "B", postId: "p1" },
      { bidderKey: "B", displayName: "B", postId: "p2" },
      { bidderKey: "B", displayName: "B", postId: "p3" },
      { bidderKey: "B", displayName: "B", postId: "p4" },
      // C：4 次，4 帖，得標 0 → 同 B 同分但得標少，排 B 之後
      { bidderKey: "C", displayName: "C", postId: "p1" },
      { bidderKey: "C", displayName: "C", postId: "p2" },
      { bidderKey: "C", displayName: "C", postId: "p3" },
      { bidderKey: "C", displayName: "C", postId: "p5" },
      // D：5 次排第一
      ...Array.from({ length: 5 }, () => ({ bidderKey: "D", displayName: "D", postId: "p9" })),
    ];
    const wins = new Map([["B", 1], ["A", 2]]);
    const r = rankBidders(bids, wins, 10);
    expect(r.map((x) => x.bidderKey)).toEqual(["D", "A", "B", "C"]);
    // A 同 B/C 同為 4 次，A 得標 2 排前；B 得標 1 排 C 前
    expect(r[1]).toMatchObject({ validBidCount: 4, postsParticipated: 2, wins: 2 });
    expect(rankingCsv("2026-12", r)).toContain('"D"');
  });
});

describe("fbAnalytics auth", () => {
  it("rejects unauthenticated and non-admin callers", async () => {
    const anon = fbAnalyticsRouter.createCaller({ user: null } as any);
    await expect(anon.monthlyStats({ month: "2026-12" })).rejects.toThrow();
    const member = fbAnalyticsRouter.createCaller({ user: { id: 1, role: "user" } } as any);
    await expect(member.monthlyStats({ month: "2026-12" })).rejects.toThrow();
    await expect(member.importPost({ payload: {} })).rejects.toThrow();
  });
});
