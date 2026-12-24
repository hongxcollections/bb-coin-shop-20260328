import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  HIDDEN_ITEM_NOTICE_BOTTOM_OFFSET_PX,
  HIDDEN_ITEM_NOTICE_TEXT,
  shouldShowHiddenItemNotice,
  VirtualShopHiddenItemNotice,
} from "../client/src/components/VirtualShopHiddenItemNotice";

describe("virtual shop hidden item notice", () => {
  it("shows a notice only to non-managers for hidden items", () => {
    const hidden = { id: 1, name: "Private name", isTestItem: true };
    expect(shouldShowHiddenItemNotice(hidden, false)).toBe(true);
    expect(shouldShowHiddenItemNotice(hidden, true)).toBe(false);
    expect(shouldShowHiddenItemNotice({ id: 2, name: "Visible", isTestItem: false }, false)).toBe(false);
  });

  it("renders only the requested message and positions the panel 50px above viewport bottom", () => {
    const markup = renderToStaticMarkup(
      React.createElement(VirtualShopHiddenItemNotice, { onClose: vi.fn() }),
    );
    expect(HIDDEN_ITEM_NOTICE_BOTTOM_OFFSET_PX).toBe(50);
    expect(markup).toContain(HIDDEN_ITEM_NOTICE_TEXT);
    expect(markup).toContain('data-bottom-offset-px="50"');
    expect(markup).toContain('style="margin-bottom:50px"');
    expect(markup).toContain('aria-label="關閉提示"');
    expect(markup).not.toContain("Private name");
  });
});
