export const VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX = 50;

export function shouldHideBottomNavForVirtualShopPopups(
  hiddenItemNoticeOpen: boolean,
  soldHiddenPopupOpen: boolean,
): boolean {
  return hiddenItemNoticeOpen || soldHiddenPopupOpen;
}

export function shouldRenderBottomNav(
  isIsolatedPublicItem: boolean,
  popupOpen: boolean,
): boolean {
  return !isIsolatedPublicItem && !popupOpen;
}
