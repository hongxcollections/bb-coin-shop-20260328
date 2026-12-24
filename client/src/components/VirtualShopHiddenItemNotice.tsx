import React from "react";
import { isTestItem } from "@shared/virtualShop11";
import { VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX } from "@/lib/virtualShopPopupVisibility";

export const HIDDEN_ITEM_NOTICE_TEXT = "貨品更新中。。。";
export const HIDDEN_ITEM_NOTICE_BOTTOM_OFFSET_PX = VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX;
export const hiddenItemNoticePanelStyle = {
  marginBottom: `${HIDDEN_ITEM_NOTICE_BOTTOM_OFFSET_PX}px`,
} as const;

export function shouldShowHiddenItemNotice(
  item: unknown,
  canManageShop: boolean,
): boolean {
  return Boolean(item && !canManageShop && isTestItem(item as any));
}

export function VirtualShopHiddenItemNotice({ onClose }: { onClose: () => void }) {
  return (
    <div
      data-testid="hidden-item-notice-overlay"
      className="fixed inset-0 z-[9999] flex items-end justify-center"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={HIDDEN_ITEM_NOTICE_TEXT}
        data-testid="hidden-item-notice-dialog"
        data-bottom-offset-px={HIDDEN_ITEM_NOTICE_BOTTOM_OFFSET_PX}
        className="relative z-10 w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-white px-5 pt-5 text-center shadow-2xl"
        style={hiddenItemNoticePanelStyle}
        onClick={(event) => event.stopPropagation()}
      >
        <p className="text-base font-bold text-slate-900">{HIDDEN_ITEM_NOTICE_TEXT}</p>
        <button
          type="button"
          aria-label="關閉提示"
          onClick={onClose}
          className="mt-4 rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white"
        >
          關閉
        </button>
        <div className="h-6 flex-shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}
