import React, { useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  Check,
  Clock,
  Film,
  Loader2,
  Play,
  ShieldAlert,
  Store,
  Tag,
  X,
  ZoomIn,
} from "lucide-react";

const WhatsAppIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.49 0 .14 5.35.14 11.92c0 2.1.55 4.15 1.59 5.96L0 24l6.29-1.65a11.87 11.87 0 0 0 5.77 1.47h.01c6.57 0 11.92-5.35 11.92-11.92 0-3.18-1.24-6.17-3.47-8.42zM12.07 21.8h-.01a9.89 9.89 0 0 1-5.04-1.38l-.36-.21-3.73.98.99-3.64-.24-.37a9.87 9.87 0 0 1-1.51-5.26c0-5.46 4.44-9.9 9.91-9.9 2.64 0 5.13 1.03 7 2.9a9.84 9.84 0 0 1 2.9 7.01c0 5.46-4.45 9.87-9.91 9.87zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.08-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.21 5.09 4.5.71.31 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35z" />
  </svg>
);

const MessengerIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.652V24l4.088-2.242c1.092.301 2.246.464 3.443.464 6.627 0 12-4.974 12-11.111S18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26L10.732 8l3.13 3.26L19.752 8l-6.561 6.963z" />
  </svg>
);

function buildWhatsAppUrl(phoneRaw: string, message: string): string | null {
  const digits = phoneRaw.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const normalized = digits.length === 8 ? `852${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

function formatPriceText(item: {
  priceType: "fixed" | "sale" | "inquire" | "dual";
  price: number | null;
  salePrice: number | null;
  priceDisplay: string | null;
  isDualPrice: boolean;
}): string {
  if (item.priceDisplay) return item.priceDisplay;
  if (item.priceType === "inquire") return "查詢";
  if (item.priceType === "sale" && item.salePrice != null && item.salePrice > 0) {
    return `HKD $${item.salePrice.toLocaleString()}`;
  }
  if (item.priceType === "dual" || item.isDualPrice) {
    if (item.price != null && item.salePrice != null) {
      return `$${item.price.toLocaleString()} / $${item.salePrice.toLocaleString()}`;
    }
    return item.price != null ? `$${item.price.toLocaleString()}（多價）` : "查詢";
  }
  if (item.price != null && item.price > 0) {
    return `HKD $${item.price.toLocaleString()}`;
  }
  return "查詢";
}

export default function PublicItemView() {
  const [, params] = useRoute("/v/:token");
  const token = (params?.token || "").trim();

  const [activeMediaKind, setActiveMediaKind] = useState<"photo" | "video">("photo");
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [videoActivated, setVideoActivated] = useState(false);
  const viewRecordedForToken = useRef<string | null>(null);

  const itemQuery = trpc.virtualShop.getPublicItemByToken.useQuery(
    { token },
    {
      enabled: token.length > 0,
      retry: false,
      refetchOnWindowFocus: false,
    }
  );

  const recordViewMut = trpc.virtualShop.recordPublicItemLinkView.useMutation();

  useEffect(() => {
    setActiveMediaKind("photo");
    setActivePhotoIdx(0);
    setLightboxUrl(null);
    setVideoActivated(false);
  }, [token]);

  useEffect(() => {
    if (
      token &&
      itemQuery.data?.ok === true &&
      viewRecordedForToken.current !== token
    ) {
      viewRecordedForToken.current = token;
      recordViewMut.mutate({ token });
    }
  }, [token, itemQuery.data?.ok]);

  if (itemQuery.isLoading) {
    return (
      <div className="min-h-screen bg-[#FAF8F9] flex flex-col items-center justify-center px-6">
        <Loader2 className="w-8 h-8 text-[#D81B60] animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-600">載入貨品資料中...</p>
      </div>
    );
  }

  if (!token || !itemQuery.data || !itemQuery.data.ok) {
    const isExpired = itemQuery.data && !itemQuery.data.ok && itemQuery.data.reason === "expired";
    return (
      <div
        data-testid="public-item-unavailable"
        className="min-h-screen bg-[#FAF8F9] flex items-center justify-center px-5 py-10"
      >
        <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-sm p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-[#D81B60] flex items-center justify-center mx-auto">
            {isExpired ? <Clock className="w-6 h-6" /> : <ShieldAlert className="w-6 h-6" />}
          </div>
          <h1 className="text-base font-extrabold text-slate-900">
            {isExpired ? "此貨品連結已過期" : "此貨品連結已失效"}
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {isExpired
              ? "這條公開貨品連結已超過有效期限，暫時無法查看。如需查詢，請向商戶索取新連結。"
              : "這條公開貨品連結無效、已被撤銷或暫不可用。請向商戶確認連結是否正確。"}
          </p>
        </div>
      </div>
    );
  }

  const { item, shop } = itemQuery.data.data;
  const photos = item.photos || [];
  const safePhotoIdx = Math.min(activePhotoIdx, Math.max(0, photos.length - 1));
  const currentPhoto = photos[safePhotoIdx] || null;
  const hasVideo = Boolean(item.videoUrl);
  const isSold = item.status === "sold";
  const isReserved = item.status === "reserved";
  const priceText = formatPriceText(item);
  const singleLinePrice = priceText.replace(/\r?\n/g, " / ");

  const contactMessage = `你好，我想查詢「${item.name}」（價錢：${singleLinePrice}），請問有貨嗎？`;
  const waUrl = shop.whatsapp ? buildWhatsAppUrl(shop.whatsapp, contactMessage) : null;

  const handleMessengerOrder = async () => {
    await copyTextSafe(contactMessage);
    if (shop.messengerUrl) {
      toast.success("已複製貨品查詢內容，正開啟 Messenger", {
        className: "bb-toast-success",
        duration: 3500,
      });
      window.open(shop.messengerUrl, "_blank", "noopener,noreferrer");
    } else {
      toast.info("此商戶尚未設定 Messenger 連結，已為你複製查詢內容", {
        className: "bb-toast-info",
        duration: 3500,
      });
    }
  };

  return (
    <div
      data-testid="public-item-page"
      className="min-h-screen bg-[#FAF8F9] text-slate-900 pb-10"
    >
      {/* 簡潔頂部店名列（純文字，不設跳轉全店／其他貨品導覽） */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-full bg-[#FCE4EC] text-[#D81B60] flex items-center justify-center shrink-0">
              <Store className="w-3.5 h-3.5" />
            </span>
            <span
              data-testid="public-item-shop-name"
              className="text-sm font-extrabold text-slate-900 truncate"
            >
              {shop.shopName}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold shrink-0">
            單件貨品專頁
          </span>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {/* 高清相片／影片展示區 */}
        <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="relative bg-slate-950 aspect-[4/3] flex items-center justify-center overflow-hidden">
            {activeMediaKind === "video" && hasVideo && item.videoUrl ? (
              videoActivated ? (
                <video
                  data-testid="public-item-video"
                  src={item.videoUrl}
                  poster={item.videoPosterUrl || undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <button
                  type="button"
                  data-testid="public-item-video-trigger"
                  onClick={() => setVideoActivated(true)}
                  className="relative w-full h-full flex items-center justify-center cursor-pointer group"
                >
                  {item.videoPosterUrl ? (
                    <img
                      src={item.videoPosterUrl}
                      alt={`${item.name} 影片封面`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900" />
                  )}
                  <div className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center gap-2">
                    <span className="w-14 h-14 rounded-full bg-white/95 text-[#D81B60] shadow-lg flex items-center justify-center group-active:scale-95 transition-transform">
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-black/70 text-white text-xs font-bold">
                      點擊播放貨品影片
                    </span>
                  </div>
                </button>
              )
            ) : currentPhoto ? (
              <button
                type="button"
                data-testid="public-item-main-photo-btn"
                onClick={() => setLightboxUrl(currentPhoto.photoUrl)}
                className="relative w-full h-full flex items-center justify-center cursor-zoom-in"
              >
                <img
                  data-testid="public-item-main-photo"
                  src={currentPhoto.photoUrl}
                  alt={item.name}
                  className="w-full h-full object-contain"
                />
                <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/65 text-white text-[11px] font-semibold">
                  <ZoomIn className="w-3.5 h-3.5" />
                  點擊放大
                </span>
              </button>
            ) : (
              <div className="text-xs text-slate-400">暫無貨品相片</div>
            )}
          </div>

          {currentPhoto?.caption && activeMediaKind === "photo" && (
            <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-100 text-xs text-slate-600">
              {currentPhoto.caption}
            </div>
          )}

          {(photos.length > 1 || hasVideo) && (
            <div
              data-testid="public-item-media-strip"
              className="px-3 py-2.5 border-t border-slate-100 flex items-center gap-2 overflow-x-auto"
            >
              {photos.map((p, idx) => {
                const isActive = activeMediaKind === "photo" && safePhotoIdx === idx;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setActiveMediaKind("photo");
                      setActivePhotoIdx(idx);
                    }}
                    className={`relative w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                      isActive ? "border-[#D81B60] ring-1 ring-[#D81B60]/30" : "border-slate-200 opacity-75"
                    }`}
                  >
                    <img src={p.photoUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                );
              })}
              {hasVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveMediaKind("video");
                    setVideoActivated(false);
                  }}
                  className={`relative w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 bg-slate-900 flex flex-col items-center justify-center text-white gap-0.5 cursor-pointer ${
                    activeMediaKind === "video" ? "border-[#D81B60]" : "border-slate-200 opacity-80"
                  }`}
                >
                  <Film className="w-4 h-4" />
                  <span className="text-[10px] font-bold">影片</span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* 貨品資訊卡 */}
        <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5">
          {/* 狀態與類別 */}
          <div className="flex items-center gap-2 flex-wrap">
            <span
              data-testid="public-item-category"
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold"
            >
              <Tag className="w-3 h-3 text-[#D81B60]" />
              {item.category}
            </span>
            {isSold ? (
              <span
                data-testid="public-item-status"
                className="px-2.5 py-0.5 rounded-full bg-gray-200 text-gray-700 text-xs font-bold"
              >
                已售出
              </span>
            ) : isReserved ? (
              <span
                data-testid="public-item-status"
                className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-bold"
              >
                已預留
              </span>
            ) : (
              <span
                data-testid="public-item-status"
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold"
              >
                <Check className="w-3 h-3" />
                有貨可查詢
              </span>
            )}
            {item.priceType === "sale" && item.salePrice != null && (
              <span className="px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 text-xs font-bold">
                頁面特價
              </span>
            )}
          </div>

          {/* 品名 */}
          <h1
            data-testid="public-item-name"
            className="text-lg font-extrabold text-slate-900 leading-snug break-words"
          >
            {item.name}
          </h1>

          {/* 價錢區 */}
          <div
            data-testid="public-item-price"
            className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5"
          >
            {item.priceType === "sale" && item.salePrice != null ? (
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-xl font-extrabold text-[#D81B60]">
                  HKD ${item.salePrice.toLocaleString()}
                </span>
                {item.price != null && item.price > 0 && (
                  <span className="text-xs text-slate-400 line-through">
                    牌價 HKD ${item.price.toLocaleString()}
                  </span>
                )}
              </div>
            ) : item.priceType === "inquire" ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-lg font-extrabold text-amber-700">查詢</span>
                <span className="text-xs text-slate-500">請向店主查詢最新報價</span>
              </div>
            ) : item.isDualPrice || item.priceType === "dual" ? (
              <div className="text-base font-extrabold text-slate-900 whitespace-pre-line leading-relaxed">
                {priceText}
              </div>
            ) : (
              <span className="text-xl font-extrabold text-slate-900">
                {item.price != null ? `HKD $${item.price.toLocaleString()}` : priceText}
              </span>
            )}
          </div>

          {/* 貨品簡介 */}
          {item.infoText && (
            <div
              data-testid="public-item-info"
              className="rounded-xl bg-[#FFFDF8] border border-amber-100 px-3.5 py-3 space-y-1"
            >
              <p className="text-xs font-bold text-slate-500">貨品資料</p>
              <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed break-words">
                {item.infoText}
              </p>
            </div>
          )}

          {/* 聯繫落單按鈕（WhatsApp + Messenger） */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {waUrl ? (
              <a
                data-testid="public-item-whatsapp-btn"
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 py-3 rounded-xl text-xs font-bold bg-[#25D366] hover:bg-[#1ebe5d] text-white shadow-sm transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>WhatsApp 查詢</span>
              </a>
            ) : (
              <button
                type="button"
                data-testid="public-item-whatsapp-btn"
                onClick={() =>
                  toast.info("此商戶尚未設定 WhatsApp 號碼", {
                    className: "bb-toast-info",
                    duration: 3500,
                  })
                }
                className="flex items-center justify-center gap-1.5 py-3 rounded-xl text-xs font-bold bg-slate-100 text-slate-500"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>WhatsApp 查詢</span>
              </button>
            )}

            <button
              type="button"
              data-testid="public-item-messenger-btn"
              onClick={handleMessengerOrder}
              className="flex items-center justify-center gap-1.5 py-3 rounded-xl text-xs font-bold bg-[#0084FF] hover:bg-[#0073e6] text-white shadow-sm transition-colors cursor-pointer"
            >
              <MessengerIcon className="w-4 h-4 shrink-0" />
              <span>Messenger 查詢</span>
            </button>
          </div>

          {shop.stockNotice && (
            <p className="text-[11px] text-slate-400 leading-relaxed text-center pt-1">
              {shop.stockNotice}
            </p>
          )}
        </section>
      </main>

      {/* 點擊大圖檢視燈箱 */}
      {lightboxUrl && (
        <div
          data-testid="public-item-lightbox"
          className="fixed inset-0 z-[9999] bg-black/95 flex items-center justify-center p-3"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            aria-label="關閉大圖"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt={item.name}
            className="max-w-full max-h-[90vh] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
