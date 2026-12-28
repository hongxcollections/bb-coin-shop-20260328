import { describe, expect, it } from "vitest";
import { buildLoginUrl, getReturnTo, sanitizeReturnPath } from "@shared/returnTo";

describe("returnTo redirect", () => {
  it("保留站內拍賣貨品頁", () => {
    expect(sanitizeReturnPath("/auctions/685/proxy")).toBe("/auctions/685/proxy");
    expect(getReturnTo("?returnTo=%2Fauctions%2F685%2Fproxy")).toBe("/auctions/685/proxy");
  });

  it("兼容舊參數 from / redirect", () => {
    expect(getReturnTo("?from=%2Fauctions%2F685")).toBe("/auctions/685");
    expect(getReturnTo("?redirect=%2Fauctions%2F685%2Fproxy")).toBe("/auctions/685/proxy");
  });

  it("擋 open redirect", () => {
    expect(sanitizeReturnPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeReturnPath("//evil.example/phish")).toBe("/");
    expect(sanitizeReturnPath("/\\evil.example")).toBe("/");
    expect(sanitizeReturnPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeReturnPath(null)).toBe("/");
    expect(sanitizeReturnPath("/login?returnTo=/auctions/1")).toBe("/");
  });

  it("砌登入/註冊連結帶 returnTo", () => {
    expect(buildLoginUrl("/auctions/685/proxy")).toBe(
      "/login?returnTo=%2Fauctions%2F685%2Fproxy",
    );
    expect(buildLoginUrl("/auctions/685/proxy", "register")).toBe(
      "/login?mode=register&returnTo=%2Fauctions%2F685%2Fproxy",
    );
    expect(buildLoginUrl("https://evil.example")).toBe("/login");
  });
});
