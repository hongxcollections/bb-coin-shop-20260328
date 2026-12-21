import { describe, expect, it } from "vitest";
import { normalizeVirtualShopCaseLayout, projectVirtualShopCasesForViewer } from "./virtualShopCaseVisibility";

describe("virtual shop case visibility", () => {
  const cases = [
    { id: 1, isOpen: true, wideImageUrl: "/open.jpg", items: [{ id: 10, photos: ["/photo.jpg"] }] },
    { id: 2, isOpen: false, wideImageUrl: "/closed.jpg", items: [{ id: 20, photos: ["/private.jpg"] }] },
  ];

  it("keeps closed case content for its owner/admin only", () => {
    expect(projectVirtualShopCasesForViewer(cases, true)[1].items).toHaveLength(1);
    expect(projectVirtualShopCasesForViewer(cases, false)[1]).toMatchObject({
      id: 2,
      wideImageUrl: "",
      items: [],
    });
    expect(JSON.stringify(projectVirtualShopCasesForViewer(cases, false))).not.toContain("private.jpg");
  });

  it("defaults legacy and invalid layouts to the existing wide layout", () => {
    expect(normalizeVirtualShopCaseLayout(undefined)).toBe("wide");
    expect(normalizeVirtualShopCaseLayout("invalid")).toBe("wide");
    expect(normalizeVirtualShopCaseLayout("portrait")).toBe("portrait");
    expect(normalizeVirtualShopCaseLayout("presenter")).toBe("presenter");
  });
});

describe("hidden test items", () => {
  const cases = [{ isOpen: true, wideImageUrl: "a", items: [{ name: "12 Testung" }, { name: "龍銀" }] }];
  it("hides test item from guests, owner still sees", () => {
    expect(projectVirtualShopCasesForViewer(cases, false)[0].items).toEqual([{ name: "龍銀" }]);
    expect(projectVirtualShopCasesForViewer(cases, true)[0].items).toHaveLength(2);
  });
});
