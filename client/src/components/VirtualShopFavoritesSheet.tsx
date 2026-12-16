import React, { useEffect } from "react";
import { Heart, X, UserPlus, LogIn, Trash2 } from "lucide-react";

export interface FavoriteItemEntry {
  itemId: number;
  shopId: number;
  caseId: number | null;
  caseTitle: string;
  name: string;
  priceType: string;
  price: number | null;
  salePrice: number | null;
  priceDisplay: string | null;
  status: string;
  thumbnailUrl: string | null;
  favoritedAt: string | null;
}

function formatFavPrice(it: FavoriteItemEntry): string {
  if (it.priceType === "sale" && it.salePrice != null && it.salePrice > 0) {
    return `特價 $${it.salePrice.toLocaleString()}`;
  }
  if (it.priceDisplay && it.priceDisplay.trim()) return it.priceDisplay.trim();
  if (it.price != null && it.price > 0) return `$${it.price.toLocaleString()}`;
  return "價錢請查詢";
}

export function VirtualShopFavoritesSheet({
  items,
  onSelectItem,
  onRemoveFavorite,
  onClose,
}: {
  items: FavoriteItemEntry[];
  onSelectItem: (itemId: number) => void;
  onRemoveFavorite: (itemId: number) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div
      data-testid="virtual-shop-favorites-backdrop"
      className="fixed inset-0 z-[10020] flex items-end overscroll-none"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50 touch-none" />
      <div
        data-testid="virtual-shop-favorites-sheet"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "85vh" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2 pb-1 flex-shrink-0">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Heart className="w-4 h-4 text-[#EC3B83] fill-current shrink-0" />
            <h3 className="text-sm font-extrabold text-slate-900">
              我的收藏（{items.length} 件）
            </h3>
          </div>
          <button
            type="button"
            aria-label="關閉收藏清單"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-2"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {items.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <Heart className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-500">尚未收藏任何貨品</p>
              <p className="text-[11px] text-slate-400">
                點按貨品上的心心圖示即可收藏至你的帳戶清單
              </p>
            </div>
          ) : (
            items.map((it) => (
              <div
                key={it.itemId}
                data-testid={`favorite-list-row-${it.itemId}`}
                className="flex items-center gap-2.5 p-2 rounded-xl border border-slate-200 bg-slate-50/70"
              >
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectItem(it.itemId);
                  }}
                  className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-200 shrink-0 border border-slate-200">
                    {it.thumbnailUrl ? (
                      <img
                        src={it.thumbnailUrl}
                        alt={it.name}
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate">{it.name}</p>
                    <p className="text-[11px] font-extrabold text-[#D81B60] mt-0.5">
                      {formatFavPrice(it)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  data-testid={`favorite-remove-${it.itemId}`}
                  onClick={() => onRemoveFavorite(it.itemId)}
                  aria-label="取消收藏"
                  className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

export function FavoriteAuthPromptSheet({
  returnUrl,
  onNavigate,
  onClose,
}: {
  returnUrl: string;
  onNavigate: (path: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const encodedFrom = encodeURIComponent(returnUrl);

  return (
    <div
      data-testid="favorite-auth-prompt-backdrop"
      className="fixed inset-0 z-[10030] flex items-end overscroll-none"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50 touch-none" />
      <div
        data-testid="favorite-auth-prompt-sheet"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2 pb-1 flex-shrink-0">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        <div className="px-5 pt-3 pb-4 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-pink-50 border border-pink-100 flex items-center justify-center mx-auto">
            <Heart className="w-6 h-6 text-[#EC3B83] fill-current" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-slate-900">
              免費註冊會員即可收藏心水藏品
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              註冊或登入後將自動返回你剛才瀏覽的位置，收藏清單會永久保存於你的會員帳戶。
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              data-testid="fav-prompt-register-btn"
              onClick={() => {
                onClose();
                onNavigate(`/login?mode=register&from=${encodedFrom}`);
              }}
              className="w-full py-2.5 rounded-xl bg-[#D81B60] hover:bg-[#C2185B] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>免費註冊會員</span>
            </button>
            <button
              type="button"
              data-testid="fav-prompt-login-btn"
              onClick={() => {
                onClose();
                onNavigate(`/login?from=${encodedFrom}`);
              }}
              className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>已有帳戶 · 會員登入</span>
            </button>
          </div>
        </div>

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}
