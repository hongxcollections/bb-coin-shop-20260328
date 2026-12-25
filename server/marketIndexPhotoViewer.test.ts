import { describe, expect, it } from "vitest";
import {
  photoViewerDistance,
  photoViewerImageSource,
  photoViewerNextIndex,
  photoViewerScale,
  photoViewerSwipeDirection,
} from "../client/src/lib/marketIndexPhotoViewer";

describe("market index photo viewer interactions", () => {
  it("handles absent or incomplete touch lists without throwing or switching photos", () => {
    const swipe = { kind: "swipe" as const, x: 120, y: 40 };
    expect(photoViewerSwipeDirection(swipe, [], 1, 3)).toBeNull();
    expect(photoViewerSwipeDirection(swipe, [{ clientX: 200, clientY: 40 }], 1, 1)).toBeNull();
    expect(photoViewerSwipeDirection({ kind: "pinch", distance: 80 }, [{ clientX: 20, clientY: 20 }], 1, 3)).toBeNull();
    expect(photoViewerDistance([])).toBeNull();
    expect(photoViewerDistance([{ clientX: 1, clientY: 1 }])).toBeNull();
  });

  it("switches only after a valid one-finger horizontal swipe", () => {
    const swipe = { kind: "swipe" as const, x: 100, y: 30 };
    expect(photoViewerSwipeDirection(swipe, [{ clientX: 30, clientY: 32 }], 1, 3)).toBe(1);
    expect(photoViewerSwipeDirection(swipe, [{ clientX: 170, clientY: 32 }], 1, 3)).toBe(-1);
    expect(photoViewerSwipeDirection(swipe, [{ clientX: 145, clientY: 30 }], 1, 3)).toBeNull();
    expect(photoViewerSwipeDirection(swipe, [{ clientX: 20, clientY: 30 }], 2, 3)).toBeNull();
  });

  it("calculates pinch distance and clamps zoom while supporting empty galleries", () => {
    expect(photoViewerDistance([{ clientX: 0, clientY: 0 }, { clientX: 3, clientY: 4 }])).toBe(5);
    expect(photoViewerScale(2, 1.5)).toBe(3);
    expect(photoViewerScale(4, 2)).toBe(5);
    expect(photoViewerScale(1.2, 0.1)).toBe(1);
    expect(photoViewerScale(2, Number.NaN)).toBe(2);
    expect(photoViewerNextIndex(0, -1, 0)).toBe(0);
    expect(photoViewerNextIndex(0, -1, 3)).toBe(2);
    expect(photoViewerNextIndex(2, 1, 3)).toBe(0);
  });

  it("resolves the selected image and safely falls back when a gallery item is missing", () => {
    expect(photoViewerImageSource(["first.jpg", "second.jpg"], 1, "fallback.jpg")).toBe("second.jpg");
    expect(photoViewerImageSource([], 0, "fallback.jpg")).toBe("fallback.jpg");
    expect(photoViewerImageSource([], 0)).toBeNull();
  });
});
