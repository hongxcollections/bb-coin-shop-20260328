import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VirtualShopHiddenItemNotice } from "../client/src/components/VirtualShopHiddenItemNotice";
import { VirtualShopSoldHiddenNotice } from "../client/src/components/VirtualShopSoldHiddenNotice";
import {
  shouldHideBottomNavForVirtualShopPopups,
  shouldRenderBottomNav,
  VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX,
} from "../client/src/lib/virtualShopPopupVisibility";

describe("virtual shop popup bottom navigation visibility", () => {
  it("hides the bottom menu while the hidden-item popup is open and restores it on close", () => {
    const open = shouldHideBottomNavForVirtualShopPopups(true, false);
    expect(shouldRenderBottomNav(false, open)).toBe(false);

    const closed = shouldHideBottomNavForVirtualShopPopups(false, false);
    expect(shouldRenderBottomNav(false, closed)).toBe(true);
  });

  it("hides the bottom menu while the sold popup is open and restores it on close", () => {
    const open = shouldHideBottomNavForVirtualShopPopups(false, true);
    expect(shouldRenderBottomNav(false, open)).toBe(false);

    const closed = shouldHideBottomNavForVirtualShopPopups(false, false);
    expect(shouldRenderBottomNav(false, closed)).toBe(true);
  });

  it("gives both popups the same 50px bottom reservation", () => {
    const hiddenMarkup = renderToStaticMarkup(
      React.createElement(VirtualShopHiddenItemNotice, { onClose: () => undefined }),
    );
    const soldMarkup = renderToStaticMarkup(
      React.createElement(VirtualShopSoldHiddenNotice, { onClose: () => undefined }),
    );

    expect(VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX).toBe(50);
    for (const markup of [hiddenMarkup, soldMarkup]) {
      expect(markup).toContain('data-bottom-offset-px="50"');
      expect(markup).toContain('style="margin-bottom:50px"');
    }
  });
});
