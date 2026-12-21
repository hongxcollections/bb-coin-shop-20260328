import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(process.cwd(), "client/src/pages/VirtualStore.tsx"), "utf8");

describe("virtual shop move-dot toggle", () => {
  it("defaults to off so scrolling cannot drag dots", () => {
    expect(src).toContain("const [moveDotMode, setMoveDotMode] = useState(false);");
    expect(src).toContain("const canMoveDots = canManageShop && moveDotMode && !addDotMode;");
  });

  it("gates pointer and touch dragging behind the toggle", () => {
    expect(src).toContain("if (!canMoveDots || updateDotPositionMut.isPending) return;");
    expect(src).toContain("if (!canMoveDots) return;");
    expect(src).toContain('touchAction: canMoveDots ? "none" : undefined');
    expect(src).not.toContain("canManageShop && !addDotMode");
  });

  it("shows the switch only inside the owner/super-admin bar, next to add-dot mode", () => {
    const bar = src.indexOf('data-testid="virtual-shop-admin-bar"');
    const toggle = src.indexOf('data-testid="virtual-shop-move-dot-toggle"');
    const addDot = src.indexOf('data-testid="virtual-shop-add-dot-toggle"');
    expect(bar).toBeGreaterThan(-1);
    expect(src.slice(Math.max(0, bar - 200), bar)).toContain("canManageShop");
    expect(toggle).toBeGreaterThan(bar);
    expect(addDot).toBeGreaterThan(toggle);
    expect(src).toContain('role="switch"');
    expect(src).toContain("aria-checked={moveDotMode}");
    expect(src).toContain("<span>移動紅點</span>");
  });

  it("keeps tap-to-open-detail and drag auto-save", () => {
    expect(src).toContain("suppressDotClickRef");
    expect(src).toContain("updateDotPositionMut.mutateAsync");
    expect(src).toContain('data-can-move-dot={canMoveDots ? "true" : "false"}');
  });

  it("resets to off when leaving merchant mode or changing shop", () => {
    expect(src).toContain("setMoveDotMode(false);");
    expect(src).toContain("[shop?.id, canManageShop]");
  });
});
