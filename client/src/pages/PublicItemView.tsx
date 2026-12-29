import React, { useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  Check,
  Clock,
  Film,
  HelpCircle,
  Loader2,
  Play,
  ShieldAlert,
  Store,
  Tag,
} from "lucide-react";
import VirtualShopPinchZoomPhoto from "@/components/VirtualShopPinchZoomPhoto";
import { usePhotoCarousel } from "@/hooks/usePhotoCarousel";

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

function clampVideoPos(pos: number | null | undefined, photoCount: number): number {
  if (pos == null || !Number.isFinite(pos)) return photoCount;
  return Math.min(Math.max(Math.trunc(pos), 0), photoCount);
}

export default function PublicItemView() {
  const [, params] = useRoute("/v/:token");
  const token = (params?.token || "").trim();

  const [activeMediaKind, setActiveMediaKind] = useState<"photo" | "video">("photo");
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = thumbStripRef.current; if (!strip) return;
    const el = strip.querySelector<HTMLElement>(`[data-testid="public-item-thumb-${activePhotoIdx}"]`);
    if (el) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [activePhotoIdx]);
  const [infoOpen, setInfoOpen] = useState(false);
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
    setInfoOpen(false);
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

  const { setPhotoZoomed, resetCarouselTimer } = usePhotoCarousel({
    count: itemQuery.data?.ok ? itemQuery.data.data.item.photos.length : 0,
    activeIndex: activePhotoIdx,
    onAdvance: setActivePhotoIdx,
    enabled: activeMediaKind === "photo",
  });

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
  if ((item as { soldVisibility?: string }).soldVisibility === "hidden" && item.status === "sold") return (<div data-testid="public-item-sold-hidden" className="min-h-screen bg-[#FAF8F9] flex items-center justify-center px-5 py-10"><div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-sm p-8 text-center space-y-3"><h1 className="text-xl font-extrabold text-slate-900">已售出</h1><p className="text-sm text-slate-500">此貨品已售出。</p></div></div>);
  const photos = item.photos || [];
  const safePhotoIdx = Math.min(activePhotoIdx, Math.max(0, photos.length - 1));
  const currentPhoto = photos[safePhotoIdx] || null;
  const hasVideo = Boolean(item.videoUrl);
  const isSold = item.status === "sold";
  const isReserved = item.status === "reserved";
  const statusLabel = isSold ? "已售出" : isReserved ? "已預留" : "有貨可查詢";
  const priceText = formatPriceText(item);
  const singleLinePrice = priceText.replace(/\r?\n/g, " / ");

  const contactMessage = `你好，我想查詢「${item.name.replace(/\s+/g, " ")}」（價錢：${singleLinePrice}），請問有貨嗎？`;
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

  const handleSwipeNext =
    photos.length > 1
      ? () => {
          resetCarouselTimer();
          setActivePhotoIdx((i) => (i + 1) % photos.length);
          setInfoOpen(false);
        }
      : undefined;

  const handleSwipePrev =
    photos.length > 1
      ? () => {
          resetCarouselTimer();
          setActivePhotoIdx((i) => (i - 1 + photos.length) % photos.length);
          setInfoOpen(false);
        }
      : undefined;

  const publicInfoOverlayContent = (
    <div className="space-y-2 text-xs leading-relaxed text-slate-100">
      <div className="grid grid-cols-[56px_1fr] gap-y-1.5 gap-x-2">
        <span className="text-slate-400">品名</span>
        <span className="whitespace-pre-line font-bold text-white break-words">{item.name}</span>
        <span className="text-slate-400">價錢</span>
        <span className="font-bold text-pink-200 whitespace-pre-line">{priceText}</span>
        <span className="text-slate-400">狀態</span>
        <span>{statusLabel}</span>
        <span className="text-slate-400">類別</span>
        <span>{item.category}</span>
      </div>
      <div className="pt-2 border-t border-white/10">
        <p className="text-slate-400 mb-1">簡介</p>
        <p className="text-sm leading-relaxed text-slate-100 whitespace-pre-line break-words">
          {item.infoText && item.infoText.trim()
            ? item.infoText.trim()
            : "資料待補／請向店主查詢"}
        </p>
      </div>
    </div>
  );

  return (
    <div
      data-testid="public-item-page"
      className="min-h-screen bg-[#FAF8F9] text-slate-900 pb-32"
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
        {/* 高清相片（重用貨品詳情同款雙指縮放／雙擊放大／平移＋右上角「資訊」按鈕，不設分享按鈕）或影片 */}
        <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm overflow-hidden">
          {activeMediaKind === "video" && hasVideo && item.videoUrl ? (
            <div className="relative bg-slate-950 flex items-center justify-center overflow-hidden" style={{ height: 300 }}>
              {videoActivated ? (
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
              )}
            </div>
          ) : currentPhoto ? (
            <VirtualShopPinchZoomPhoto
              src={currentPhoto.photoUrl}
              alt={item.name}
              height={300}
              infoOpen={infoOpen}
              infoText={item.infoText}
              infoTitle="貨品資訊"
              infoContent={publicInfoOverlayContent}
              onToggleInfo={() => setInfoOpen((v) => !v)}
              onZoomChange={setPhotoZoomed}
                onSwipeNext={handleSwipeNext}
              onSwipePrev={handleSwipePrev}
              imgTestId="public-item-main-photo"
            />
          ) : (
            <div className="relative w-full h-56 bg-slate-100 flex flex-col items-center justify-center text-slate-400">
              <Store className="w-10 h-10 mb-1.5 opacity-50" />
              <span className="text-xs">暫無貨品相片</span>
              <button
                type="button"
                data-testid="pinch-zoom-info-btn"
                onClick={() => setInfoOpen((v) => !v)}
                className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-black/70 text-white border border-white/25 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-pink-300" />
                資訊
              </button>
              {infoOpen && (
                <div
                  data-testid="pinch-zoom-info-overlay"
                  className="absolute inset-0 z-30 bg-slate-950/92 text-white p-4 overflow-y-auto overscroll-contain"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-pink-300">貨品資訊</span>
                    <button
                      type="button"
                      onClick={() => setInfoOpen(false)}
                      className="text-xs px-2 py-0.5 rounded bg-white/15 cursor-pointer"
                    >
                      返回
                    </button>
                  </div>
                  {publicInfoOverlayContent}
                </div>
              )}
            </div>
          )}

          {photos.some((p: any) => p.caption) && (
            <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-100 text-xs text-slate-600 min-h-[33px] flex items-center">
              {activeMediaKind === "photo" ? (currentPhoto?.caption || "\u00a0") : "\u00a0"}
            </div>
          )}

          {(photos.length > 1 || hasVideo) && (
            <div
              ref={thumbStripRef} data-testid="public-item-media-strip"
              className="px-3 py-2.5 border-t border-slate-100 flex items-center gap-2 overflow-x-auto"
            >
              {photos.map((p, idx) => {
                const isActive = activeMediaKind === "photo" && safePhotoIdx === idx;
                return (
                  <button
                    key={p.id} data-position={idx < clampVideoPos(item.videoSortOrder, photos.length) ? idx : idx + 1} style={{ order: idx < clampVideoPos(item.videoSortOrder, photos.length) ? idx : idx + 1 }}
                    type="button"
                    data-testid={`public-item-thumb-${idx}`}
                    onClick={() => {
                      setActiveMediaKind("photo");
                      setActivePhotoIdx(idx);
                        resetCarouselTimer();
                      setInfoOpen(false);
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
                  data-testid="public-item-video-thumb" data-position={clampVideoPos(item.videoSortOrder, photos.length)} style={{ order: clampVideoPos(item.videoSortOrder, photos.length) }}
                  onClick={() => {
                    setActiveMediaKind("video");
                    setVideoActivated(false);
                    setInfoOpen(false);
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
          <div className="flex items-center gap-2 flex-wrap w-full">
            <span
              data-testid="public-item-category"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold"
            >
              <Tag className="w-3 h-3 text-[#D81B60] shrink-0" />
              {item.category}
            </span>
            {isSold ? (
              <span
                data-testid="public-item-status"
                className="inline-flex items-center whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full bg-gray-200 text-gray-700 text-xs font-bold"
              >
                已售出
              </span>
            ) : isReserved ? (
              <span
                data-testid="public-item-status"
                className="inline-flex items-center whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-bold"
              >
                已預留
              </span>
            ) : (
              <span
                data-testid="public-item-status"
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold"
              >
                <Check className="w-3 h-3 shrink-0" />
                有貨可查詢
              </span>
            )}
            {item.priceType === "sale" && item.salePrice != null && (
              <span className="inline-flex items-center whitespace-nowrap shrink-0 px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 text-xs font-bold">
                頁面特價
              </span>
            )}
          </div>

          {/* 品名 */}
          <h1
            data-testid="public-item-name"
            className="w-full text-lg font-extrabold text-slate-900 leading-snug break-words"
          >
            {item.name}
          </h1>

          {/* 價錢區（若為限時優惠公開連結，顯示優惠價／原價與 HKT 到期時間） */}
          <div
            data-testid="public-item-price"
            className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5"
          >
            {itemQuery.data.data.promo ? (
              <div className="space-y-1.5" data-testid="public-item-promo-box">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-extrabold">
                    限時優惠
                  </span>
                  <span className="text-xl font-extrabold text-[#D81B60]">
                    HKD ${itemQuery.data.data.promo.promoPrice.toLocaleString()}
                  </span>
                  {itemQuery.data.data.promo.originalPrice != null &&
                    itemQuery.data.data.promo.originalPrice > 0 && (
                      <span className="text-xs text-slate-400 line-through">
                        原價 HKD ${itemQuery.data.data.promo.originalPrice.toLocaleString()}
                      </span>
                    )}
                </div>
                <p className="text-xs font-semibold text-amber-700 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  優惠到期：{itemQuery.data.data.promo.expiresAtHkt}
                </p>
              </div>
            ) : item.priceType === "sale" && item.salePrice != null ? (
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

          {/* 聯繫落單按鈕（WhatsApp + Messenger；公開單件頁絕不設分享按鈕） */}
          <div className="fixed inset-x-0 -bottom-1 z-40 mx-auto grid w-full max-w-md grid-cols-2 gap-2.5 border-t bg-white px-4 pt-3 pb-3 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] after:absolute after:inset-x-0 after:top-full after:h-24 after:bg-white">
            {waUrl ? (
              <a
                data-testid="public-item-whatsapp-btn"
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 px-2 py-3 rounded-xl text-xs font-bold whitespace-nowrap bg-[#25D366] hover:bg-[#1ebe5d] text-white shadow-sm transition-colors"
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
                className="flex items-center justify-center gap-1.5 px-2 py-3 rounded-xl text-xs font-bold whitespace-nowrap bg-slate-100 text-slate-500"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>WhatsApp 查詢</span>
              </button>
            )}

            <button
              type="button"
              data-testid="public-item-messenger-btn"
              onClick={handleMessengerOrder}
              className="flex items-center justify-center gap-1.5 px-2 py-3 rounded-xl text-xs font-bold whitespace-nowrap bg-[#0084FF] hover:bg-[#0073e6] text-white shadow-sm transition-colors cursor-pointer"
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
    </div>
  );
}
