import { describe, expect, it } from "vitest";
import { canSendToday, categoriesForText, isMatch, isQuietHours, normalizeInterests, scheduledFor } from "./newListingPush";
describe("newListingPush", () => {
  it("normalizes interests", () => { expect(normalizeInterests(["coin","coin","x","stamp"])).toEqual(["coin","stamp"]); expect(normalizeInterests(null)).toEqual([]); });
  it("maps category and title keywords", () => { expect(categoriesForText("coin","普通")).toContain("coin"); expect(categoriesForText(null,"袁大頭三年")).toContain("coin"); expect(categoriesForText(null,"龍珠卡悟空")).toContain("dragonball"); expect(categoriesForText("banknote","舊鈔")).toContain("banknote"); });
  it("matches by interest", () => { expect(isMatch(["stamp"], [], { title: "紀念郵票小型張" })).toBe(true); expect(isMatch(["stamp"], [], { title: "袁大頭" })).toBe(false); });
  it("matches by bid history keyword/category", () => { expect(isMatch([], [{ title: "袁大頭三年壹圓", category: "coin" }], { title: "袁大頭八年", category: null })).toBe(true); expect(isMatch([], [{ title: "龍珠卡", category: null }], { title: "郵票", category: "stamp" })).toBe(false); });
  it("quiet hours 23-09 HK and digest 20:00 HK", () => {
    expect(isQuietHours(new Date("2026-12-26T15:30:00Z"))).toBe(true); // 23:30 HK
    expect(isQuietHours(new Date("2026-12-26T04:00:00Z"))).toBe(false); // 12:00 HK
    expect(scheduledFor("immediate", new Date("2026-12-26T15:30:00Z")).toISOString()).toBe("2026-12-27T01:00:00.000Z"); // next 09 HK
    expect(scheduledFor("digest", new Date("2026-12-26T04:00:00Z")).toISOString()).toBe("2026-12-26T12:00:00.000Z"); // 20 HK
    expect(scheduledFor("digest", new Date("2026-12-26T13:00:00Z")).toISOString()).toBe("2026-12-27T12:00:00.000Z");
  });
  it("daily limit 2", () => { expect(canSendToday(0)).toBe(true); expect(canSendToday(1)).toBe(true); expect(canSendToday(2)).toBe(false); });
});
