import { describe, expect, it } from "vitest";
import {
  filterVirtualShopItemDetailsForViewer,
  isSoldHiddenItem,
  normalizeVirtualShopCaseLayout,
  projectVirtualShopItemForViewer,
  projectVirtualShopCasesForViewer,
} from "./virtualShopCaseVisibility";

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

  it("also removes hidden items from direct detail projections for guests", () => {
    const details = {
      10: { itemId: 10, name: "Testung coin", isTestItem: true, photos: [{ photoUrl: "/private.jpg" }] },
      11: { itemId: 11, name: "Visible coin", isTestItem: false, photos: [{ photoUrl: "/public.jpg" }] },
    };
    const guestDetails = filterVirtualShopItemDetailsForViewer(details, false);

    expect(Object.keys(guestDetails)).toEqual(["11"]);
    expect(JSON.stringify(guestDetails)).not.toContain("private.jpg");
    expect(filterVirtualShopItemDetailsForViewer(details, true)).toEqual(details);
  });
});


describe("sold-hidden projection", () => {
  const item = { id: 1, itemCode: "A1", itemNumber: 3, name: "Secret Coin", tagLabel: "rare", category: "coin", price: 123, salePrice: 100, priceDisplay: "$123", infoText: "info", privateNote: "note", status: "sold", soldVisibility: "hidden", viewCount: 99, photos: [{ imageUrl: "https://example.com/a.jpg" }], videoUrl: "https://example.com/v.mp4", thumbnailUrl: "https://example.com/t.jpg" };
  it("blanks all item data for guests", () => { const out = projectVirtualShopItemForViewer(item, false); expect(out.name).toBe("已售出"); expect(out.price).toBeNull(); expect(out.infoText).toBeNull(); expect(out.privateNote).toBeNull(); expect(out.photos).toEqual([]); expect(out.videoUrl).toBeNull(); expect(JSON.stringify(out)).not.toContain("Secret"); expect(JSON.stringify(out)).not.toContain("example.com"); });
  it("keeps full data for managers and public sold items", () => { expect(projectVirtualShopItemForViewer(item, true)).toBe(item); expect(isSoldHiddenItem({ status: "sold", soldVisibility: "public" })).toBe(false); expect(isSoldHiddenItem({ status: "available", soldVisibility: "hidden" })).toBe(false); });
});
