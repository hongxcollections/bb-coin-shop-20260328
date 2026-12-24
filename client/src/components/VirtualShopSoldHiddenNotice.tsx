import React from "react";
import { VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX } from "@/lib/virtualShopPopupVisibility";

export function VirtualShopSoldHiddenNotice({
  onClose,
}: {
  onClose: () => void;
}) {
  return (
    <div
      data-testid="item-sold-hidden"
      className="fixed inset-0 z-[9999] flex items-end justify-center"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="已售出"
        data-testid="sold-hidden-dialog"
        data-bottom-offset-px={VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX}
        className="relative z-10 mb-[50px] w-full max-w-sm rounded-t-2xl bg-white px-8 pt-8 pb-[30px] text-center shadow-2xl sm:rounded-2xl"
        style={{
          marginBottom: `${VIRTUAL_SHOP_POPUP_BOTTOM_OFFSET_PX}px`,
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-xl font-extrabold text-slate-900">已售出</h2>
        <p className="mt-3 text-sm text-slate-500">此貨品已售出。</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-3 rounded-full bg-slate-900 px-5 py-2 text-sm font-bold text-white"
        >
          關閉
        </button>
        <div className="h-6 flex-shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}
