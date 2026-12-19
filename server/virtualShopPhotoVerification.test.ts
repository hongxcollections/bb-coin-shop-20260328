import { describe, expect, it } from "vitest";
import { photoCollectionsMatch } from "../client/src/lib/virtualShopPhotoVerification";

const origin = "https://uat.hongxcollections.com";

describe("photoCollectionsMatch", () => {
  it("accepts server IDs, equivalent URL forms, shuffled transport order, and primary markers", () => {
    const expected = [
      { id: null, photoUrl: "/vs-media/virtual-shop/item-a.jpg?cache=old", photoType: "closeup" },
      { id: null, photoUrl: "/vs-media/virtual-shop/item-b.jpg", photoType: "merged" },
    ];
    const actual = [
      {
        id: 901,
        imageUrl: "https://cdn.example/virtual-shop/item-b.jpg?signature=temporary",
        photoType: "merged",
        sortOrder: 2,
        isPrimary: false,
      },
      {
        id: 902,
        url: "https://uat.hongxcollections.com/vs-media/virtual-shop/item-a.jpg",
        photoType: "closeup",
        sortOrder: 1,
        isPrimary: true,
      },
    ];

    expect(
      photoCollectionsMatch(expected, actual, {
        origin,
        actualPrimaryUrl: "/vs-media/virtual-shop/item-a.jpg",
      })
    ).toBe(true);
  });

  it("accepts legacy string arrays when their ordered photo content is unchanged", () => {
    expect(
      photoCollectionsMatch(
        ["/vs-media/virtual-shop/first.png", "/vs-media/virtual-shop/second.png"],
        [
          { photoUrl: "/vs-media/virtual-shop/first.png", sortOrder: 1 },
          { photoUrl: "/vs-media/virtual-shop/second.png", sortOrder: 2 },
        ],
        { origin }
      )
    ).toBe(true);
  });

  it("rejects missing or extra photos", () => {
    const expected = [{ photoUrl: "/vs-media/virtual-shop/item.jpg" }];
    expect(photoCollectionsMatch(expected, [], { origin })).toBe(false);
    expect(
      photoCollectionsMatch(expected, [...expected, { photoUrl: "/vs-media/virtual-shop/extra.jpg" }], {
        origin,
      })
    ).toBe(false);
  });

  it("rejects changed content, photo type, caption, order, or primary image", () => {
    const expected = [
      { photoUrl: "/vs-media/virtual-shop/first.jpg", photoType: "closeup" },
      { photoUrl: "/vs-media/virtual-shop/second.jpg", photoType: "merged" },
    ];
    expect(
      photoCollectionsMatch(expected, [{ photoUrl: "/vs-media/virtual-shop/other.jpg" }, expected[1]], {
        origin,
      })
    ).toBe(false);
    expect(
      photoCollectionsMatch(expected, [{ ...expected[0], photoType: "merged" }, expected[1]], { origin })
    ).toBe(false);
    expect(
      photoCollectionsMatch(
        expected,
        [{ ...expected[0], sortOrder: 1 }, { ...expected[1], sortOrder: 2, caption: "changed" }],
        { origin }
      )
    ).toBe(false);
    expect(
      photoCollectionsMatch(
        expected,
        [
          { ...expected[1], sortOrder: 1, isPrimary: true },
          { ...expected[0], sortOrder: 2, isPrimary: false },
        ],
        { origin }
      )
    ).toBe(false);
    expect(
      photoCollectionsMatch(
        expected,
        [
          { ...expected[0], sortOrder: 1, isPrimary: false },
          { ...expected[1], sortOrder: 2, isPrimary: true },
        ],
        { origin }
      )
    ).toBe(false);
    expect(
      photoCollectionsMatch(expected, expected, {
        origin,
        actualPrimaryUrl: "/vs-media/virtual-shop/second.jpg",
      })
    ).toBe(false);
  });
});
