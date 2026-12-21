import { describe, expect, it } from "vitest";
import { findVirtualShopItemEditConflicts } from "./virtualShopConflict";

const baseline = {
  name: "澳門生肖鈔",
  infoText: "舊資料",
  privateNote: "店內備註",
  status: "available",
  price: {
    priceType: "fixed",
    price: 100,
    salePrice: null,
    priceDisplay: "$100",
    isDualPrice: false,
  },
  photos: [
    { id: 10, photoUrl: "/vs-media/item-a.jpg", photoType: "closeup", sortOrder: 1 },
  ],
};

describe("virtual shop item field-level conflicts", () => {
  it("automatically merges local information with a remote name change", () => {
    expect(
      findVirtualShopItemEditConflicts({
        baseline,
        latest: { ...baseline, name: "澳門生肖鈔（新版）" },
        desired: { infoText: "補充公開資料" },
      })
    ).toEqual([]);
  });

  it("flags a true same-field information conflict", () => {
    expect(
      findVirtualShopItemEditConflicts({
        baseline,
        latest: { ...baseline, infoText: "另一份公開資料" },
        desired: { infoText: "我的公開資料" },
      })
    ).toEqual(["infoText"]);
  });

  it("treats all price properties as one merge field", () => {
    expect(
      findVirtualShopItemEditConflicts({
        baseline,
        latest: { ...baseline, price: { ...baseline.price, price: 120, priceDisplay: "$120" } },
        desired: {
          price: {
            ...baseline.price,
            price: 130,
            priceDisplay: "$130",
          },
        },
      })
    ).toEqual(["price"]);
  });

  it("compares photo content and order, not temporary IDs or URL query strings", () => {
    expect(
      findVirtualShopItemEditConflicts({
        baseline,
        latest: {
          ...baseline,
          photos: [{ ...baseline.photos[0], id: 22, photoUrl: "https://cdn.example/vs-media/item-a.jpg?sig=2" }],
        },
        desired: {
          photos: [{ ...baseline.photos[0], id: null, photoUrl: "/vs-media/item-a.jpg?cache=1" }],
        },
      })
    ).toEqual([]);

    expect(
      findVirtualShopItemEditConflicts({
        baseline,
        latest: { ...baseline, photos: [{ ...baseline.photos[0], photoUrl: "/vs-media/other.jpg" }] },
        desired: { photos: [{ ...baseline.photos[0], photoUrl: "/vs-media/mine.jpg" }] },
      })
    ).toEqual(["photos"]);
  });

  it("does not conflict when the local patch leaves a field unchanged", () => {
    expect(
      findVirtualShopItemEditConflicts({
        baseline,
        latest: { ...baseline, infoText: "最新公開資料" },
        desired: { name: baseline.name },
      })
    ).toEqual([]);
  });

  it("does not conflict when desired already matches latest", () => {
    expect(
      findVirtualShopItemEditConflicts({
        baseline: { ...baseline, soldVisibility: "hidden" },
        latest: { ...baseline, soldVisibility: "public" },
        desired: { soldVisibility: "public" },
      })
    ).toEqual([]);
  });
});
