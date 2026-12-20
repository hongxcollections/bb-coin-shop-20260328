import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HelpCircle, Info, Loader2 } from "lucide-react";

const _sharedLoadedImageUrls = new Set<string>();

export function markVirtualShopPhotoLoaded(url: string) {
  if (url) _sharedLoadedImageUrls.add(url);
}

export interface VirtualShopPinchZoomPhotoProps {
  src: string;
  alt: string;
  height?: number;
  infoOpen: boolean;
  infoText: string | null;
  infoTitle?: string;
  infoContent?: React.ReactNode;
  onToggleInfo: () => void;
  onSwipeNext?: () => void | undefined;
  onSwipePrev?: () => void | undefined;
  onZoomChange?: (zoomed: boolean) => void | undefined;
  fallbackNode?: React.ReactNode;
  onImageLoad?: (url: string) => void;
  onImageError?: (url: string) => void;
  imgTestId?: string;
}

/**
 * 虛擬商店貨品詳情與公開單件頁共用的高清相片檢視器：
 * - 雙指 pinch 放大縮小（1x–4x）
 * - 雙擊（double tap / double click）放大 2.2x／還原 1x
 * - 放大後單指拖動平移
 * - 未放大時多張相片支援單指左右滑動切換，切換時自動重置縮放與位移
 * - 右上角「？資訊」按鈕與背景覆蓋層
 */
export default function VirtualShopPinchZoomPhoto({
  src,
  alt,
  height = 280,
  infoOpen,
  infoText,
  infoTitle = "品種背景資訊",
  infoContent,
  onToggleInfo,
  onSwipeNext,
  onSwipePrev,
  onZoomChange,
  fallbackNode,
  onImageLoad,
  onImageError,
  imgTestId,
}: VirtualShopPinchZoomPhotoProps) {
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() =>
    src && _sharedLoadedImageUrls.has(src) ? src : null
  );
  const [erroredSrc, setErroredSrc] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartScale = useRef(1);
  const panStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef(0);

  const isLoaded = loadedSrc === src;
  const isErrored = erroredSrc === src;

  useEffect(() => {
    onZoomChange?.(scale > 1.05);
  }, [scale, onZoomChange]);

  useLayoutEffect(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
    if (!src) return;
    if (_sharedLoadedImageUrls.has(src)) {
      setLoadedSrc(src);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      markVirtualShopPhotoLoaded(src);
      setLoadedSrc(src);
    }
  }, [src, retryTick]);

  const toggleDoubleZoom = () => {
    if (scale > 1.1) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
    } else {
      setScale(2.2);
    }
  };

  const getTouchDist = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      e.stopPropagation();
      pinchStartDist.current = getTouchDist(e.touches);
      pinchStartScale.current = scale;
      panStart.current = null;
      swipeStart.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTap.current < 280) {
        toggleDoubleZoom();
        lastTap.current = 0;
        swipeStart.current = null;
        return;
      }
      lastTap.current = now;
      if (scale > 1.05) {
        e.stopPropagation();
        panStart.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          tx: translate.x,
          ty: translate.y,
        };
        swipeStart.current = null;
      } else if (onSwipeNext || onSwipePrev) {
        swipeStart.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDist.current) {
      e.stopPropagation();
      const dist = getTouchDist(e.touches);
      const next = Math.max(1, Math.min(4, pinchStartScale.current * (dist / pinchStartDist.current)));
      setScale(next);
      if (next <= 1.02) setTranslate({ x: 0, y: 0 });
    } else if (e.touches.length === 1 && panStart.current && scale > 1.05) {
      e.stopPropagation();
      const dx = e.touches[0].clientX - panStart.current.x;
      const dy = e.touches[0].clientY - panStart.current.y;
      setTranslate({ x: panStart.current.tx + dx, y: panStart.current.ty + dy });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (swipeStart.current && scale <= 1.05 && e.changedTouches.length > 0) {
      const dx = e.changedTouches[0].clientX - swipeStart.current.x;
      const dy = e.changedTouches[0].clientY - swipeStart.current.y;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0 && onSwipeNext) onSwipeNext();
        else if (dx > 0 && onSwipePrev) onSwipePrev();
      }
    }
    pinchStartDist.current = null;
    panStart.current = null;
    swipeStart.current = null;
    if (scale <= 1.05) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
    }
  };

  return (
    <div
      data-testid="pinch-zoom-container"
      className="relative w-full bg-slate-950 overflow-hidden select-none"
      style={{ height, touchAction: scale > 1.05 ? "none" : "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onDoubleClick={toggleDoubleZoom}
    >
      {!isLoaded && fallbackNode}

      {!isLoaded && !fallbackNode && !isErrored && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-900">
          <Loader2 className="w-6 h-6 animate-spin text-pink-400" />
          <span className="mt-2 text-[11px] text-slate-300">載入高清近照中...</span>
        </div>
      )}

      {isErrored && !isLoaded && (
        <div className="absolute bottom-2.5 right-3 z-20">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setErroredSrc(null);
              setRetryTick((n) => n + 1);
            }}
            className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-pink-600 text-white shadow cursor-pointer"
          >
            重試高清圖
          </button>
        </div>
      )}

      <img
        ref={imgRef}
        data-testid={imgTestId || "pinch-zoom-img"}
        key={`${src}-${retryTick}`}
        src={src}
        alt={alt}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        onLoad={() => {
          markVirtualShopPhotoLoaded(src);
          setErroredSrc(null);
          setLoadedSrc(src);
          onImageLoad?.(src);
        }}
        onError={() => {
          setErroredSrc(src);
          onImageError?.(src);
        }}
        className={`relative z-10 w-full h-full object-contain photo-fade-in transition-opacity duration-150 ${
          isLoaded ? "opacity-100" : "opacity-0"
        }`}
        style={{
          transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
        }}
        draggable={false}
      />

      {/* 右上角「？資訊」按鈕（位置與樣式與貨品詳情一致） */}
      <button
        type="button"
        data-testid="pinch-zoom-info-btn"
        onClick={(e) => {
          e.stopPropagation();
          onToggleInfo();
        }}
        className="absolute top-3 right-3 z-20 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-black/70 hover:bg-black/85 text-white border border-white/25 backdrop-blur-sm cursor-pointer"
      >
        <HelpCircle className="w-3.5 h-3.5 text-pink-300" />
        資訊
      </button>

      {/* 雙指放大提示 */}
      <div
        data-testid="pinch-zoom-hint"
        className="absolute bottom-2.5 left-3 z-20 px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/55 text-white/90 pointer-events-none"
      >
        {scale > 1.05 ? `${scale.toFixed(1)}x（雙擊還原）` : "支援雙指放大 / 雙擊放大"}
      </div>

      {/* 「？資訊」背景覆蓋層 */}
      {infoOpen && (
        <div
          data-testid="pinch-zoom-info-overlay"
          className="absolute inset-0 z-30 bg-slate-950/92 text-white p-4 flex flex-col justify-between overflow-y-auto overscroll-contain"
          style={{ WebkitOverflowScrolling: "touch" }}
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-pink-300">
                <Info className="w-3.5 h-3.5" />
                {infoTitle}
              </span>
              <button
                type="button"
                data-testid="pinch-zoom-info-close-btn"
                onClick={onToggleInfo}
                className="text-xs font-semibold text-white/85 hover:text-white px-2.5 py-1 rounded bg-white/15 cursor-pointer"
              >
                返回相片
              </button>
            </div>
            {infoContent ? (
              infoContent
            ) : (
              <p className="text-sm leading-relaxed text-slate-100 whitespace-pre-line">
                {infoText && infoText.trim()
                  ? infoText.trim()
                  : "資料待補／請向店主查詢"}
              </p>
            )}
          </div>
          <p className="text-[11px] text-slate-400 pt-3 border-t border-white/10 mt-3">
            僅提供藏品公開資訊，不包含市場估價。
          </p>
        </div>
      )}
    </div>
  );
}
