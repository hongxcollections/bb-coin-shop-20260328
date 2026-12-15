import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Smartphone } from "lucide-react";

const WA_INQUIRY_URL =
  "https://wa.me/85297927793?text=" + encodeURIComponent("我想查詢虛擬商店場景應用");
const MESSENGER_INQUIRY_URL = "https://m.me/davis.yee";

// 大BB虛擬店真實展櫃相及貨品近照（經現有同源 /vs-media/ CDN 派送）
const REAL_CABINET_WIDE_IMG =
  "/vs-media/virtual-shop/5907/cases/cabinet-3/cabinet-3_3c0f1d4b_hq.webp";
const REAL_CABINET_DOTS_IMG =
  "/vs-media/virtual-shop/5907/cases/cabinet-1/cabinet-1_608efb0a_hq.webp";
const REAL_ITEM_CLOSEUP_IMG =
  "/vs-media/virtual-shop/5907/cases/cabinet-1/cpx8/item-c1-cpx8-1_6d52de68_hq.webp";
const REAL_ORDER_ITEM_IMG =
  "/vs-media/virtual-shop/5907/cases/cabinet-3/c3rmb5three/item-c3-c3rmb5three-1_415c5caa_hq.webp";

const WhatsAppIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
  </svg>
);

const MessengerIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.652V24l4.088-2.242c1.092.301 2.246.464 3.443.464 6.627 0 12-4.974 12-11.111S18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26L10.732 8l3.13 3.26L19.752 8l-6.561 6.963z" />
  </svg>
);

const MERCHANT_BENEFITS = [
  "唔使影360，手機影展櫃相即啟動。",
  "賣咗、改價、加相，全自行人手更新管理。",
  "店舖24小時開放，客户隨時進店瀏覽購物。",
] as const;

export default function VirtualShopIntroSheet({ onClose }: { onClose: () => void }) {
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 背景頁面捲動鎖定（相容 iOS Safari & Android Chrome，關閉時無跳位還原）
  useEffect(() => {
    const savedScrollY =
      window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    const html = document.documentElement;
    const body = document.body;
    const prev = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
    };
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    body.style.position = "fixed";
    body.style.top = `-${savedScrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";

    return () => {
      html.style.overflow = prev.htmlOverflow;
      html.style.overscrollBehavior = prev.htmlOverscroll;
      body.style.overflow = prev.bodyOverflow;
      body.style.overscrollBehavior = prev.bodyOverscroll;
      body.style.position = prev.bodyPosition;
      body.style.top = prev.bodyTop;
      body.style.left = prev.bodyLeft;
      body.style.right = prev.bodyRight;
      body.style.width = prev.bodyWidth;
      window.scrollTo({ top: savedScrollY, left: 0, behavior: "instant" as ScrollBehavior });
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const atTop = !scrollRef.current || scrollRef.current.scrollTop <= 2;
    dragStartY.current = atTop ? e.touches[0].clientY : null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0) setDragY(dy);
  };

  const handleTouchEnd = () => {
    if (dragY > 85) {
      onClose();
    } else {
      setDragY(0);
    }
    dragStartY.current = null;
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-end overscroll-none" onClick={onClose}>
      {/* 背景遮罩 — 獨立 absolute 層，禁止捲動穿透 */}
      <div className="absolute inset-0 bg-black/55 touch-none" />

      {/* Bottom Sheet 主體 — relative z-10，嚴格依循 bottom-sheet-modal-pattern.md，無右上角 X */}
      <div
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{
          maxHeight: "90vh",
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragStartY.current ? "none" : "transform 0.2s ease-out",
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Drag handle（向下拉關閉，無右上角 X） */}
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none bg-[#191D38]">
          <div className="w-11 h-1.5 bg-white/35 rounded-full" />
          <span className="text-[10px] text-white/65 mt-1">向下拉即可關閉</span>
        </div>

        {/* 可滾動介紹內容 */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-contain"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {/* 頂部深藍標題區 */}
          <div className="bg-[#191D38] text-white px-5 pt-2 pb-5 border-b-[3px] border-[#D81B60]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <h2 className="text-xl font-extrabold tracking-tight leading-snug">
                虛擬商店場景應用
              </h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 text-pink-200 text-[11px] font-bold whitespace-nowrap shrink-0">
                <Smartphone className="w-3.5 h-3.5" />
                大BB錢幣店實景示範
              </span>
            </div>
            <p className="text-sm text-slate-200 mt-1.5 font-medium">
              將你整間實體店、以網絡形式展現在客戶眼前。
            </p>
          </div>

          <div className="px-4 py-4 space-y-4">
            {/* 三段真實圖文 */}
            {/* 第 1 段 */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <div className="px-3.5 pt-3 pb-2.5 flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#D81B60] text-white text-xs font-extrabold inline-flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <p className="text-sm font-bold text-slate-900 leading-snug">
                  客户唔使walk in舖頭、手機按入逐個展櫃/區間慢慢睇、睇啱可以即時聯繫落單或來實店選擇購買。
                </p>
              </div>
              <div className="relative bg-slate-900 aspect-[16/10] overflow-hidden">
                <img
                  src={REAL_CABINET_WIDE_IMG}
                  alt="大BB虛擬店真實展櫃闊相"
                  className="w-full h-full object-cover"
                  loading="eager"
                />
                <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-[#191D38]/85 text-white text-[10px] font-bold">
                  真實展櫃實景・左右切換展櫃
                </span>
              </div>
            </div>

            {/* 第 2 段 */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <div className="px-3.5 pt-3 pb-2.5 flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#D81B60] text-white text-xs font-extrabold inline-flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <p className="text-sm font-bold text-slate-900 leading-snug">
                  按下貨品圓點，讓所有客戶近鏡大圖/價錢及其他產品詳細資料 一目了然。
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5 px-3 pb-3">
                <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-[4/3] border border-slate-200">
                  <img
                    src={REAL_CABINET_DOTS_IMG}
                    alt="展櫃貨品圓點示意"
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  {/* 真實細粉紅圓點示意 */}
                  <span
                    className="absolute w-5 h-5 rounded-full bg-[#D81B60] text-white text-[10px] font-extrabold flex items-center justify-center border border-white shadow"
                    style={{ left: "26%", top: "48%" }}
                  >
                    1
                  </span>
                  <span
                    className="absolute w-5 h-5 rounded-full bg-[#D81B60] text-white text-[10px] font-extrabold flex items-center justify-center border border-white shadow"
                    style={{ left: "54%", top: "46%" }}
                  >
                    2
                  </span>
                  <span
                    className="absolute w-5 h-5 rounded-full bg-[#D81B60] text-white text-[10px] font-extrabold flex items-center justify-center border border-white shadow"
                    style={{ left: "78%", top: "52%" }}
                  >
                    3
                  </span>
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-semibold">
                    撳圓點唔遮貨
                  </span>
                </div>
                <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-[4/3] border border-slate-200">
                  <img
                    src={REAL_ITEM_CLOSEUP_IMG}
                    alt="貨品近鏡高清大圖與價錢"
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  <span className="absolute bottom-1.5 left-1.5 right-1.5 px-2 py-0.5 rounded bg-white/95 text-slate-900 text-[10px] font-extrabold truncate shadow">
                    龍珠 CP 卡 ×8 · HKD $350
                  </span>
                </div>
              </div>
            </div>

            {/* 第 3 段 */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm">
              <div className="px-3.5 pt-3 pb-2.5 flex items-start gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#D81B60] text-white text-xs font-extrabold inline-flex items-center justify-center shrink-0 mt-0.5">
                  3
                </span>
                <p className="text-sm font-bold text-slate-900 leading-snug">
                  睇啱任何貨品一按 WhatsApp／Messenger，直接查詢落單、方便直接。
                </p>
              </div>
              <div className="px-3 pb-3 space-y-2">
                <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-[16/9] border border-slate-200">
                  <img
                    src={REAL_ORDER_ITEM_IMG}
                    alt="貨品詳情直接查詢落單"
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-white/95 text-slate-900 text-[10px] font-extrabold shadow">
                    四版五角紙幣三刀 · $180 / 每刀
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 pointer-events-none select-none">
                  <div className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#25D366]/15 text-[#128C7E] text-[11px] font-bold">
                    <WhatsAppIcon className="w-3.5 h-3.5" />
                    WhatsApp 聯繫落單
                  </div>
                  <div className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[#0084FF]/15 text-[#0068CC] text-[11px] font-bold">
                    <MessengerIcon className="w-3.5 h-3.5" />
                    Messenger 聯繫落單
                  </div>
                </div>
              </div>
            </div>

            {/* 俾商戶三點 */}
            <div className="rounded-2xl bg-[#FFF8FA] border border-[#F4A7C3] p-4 space-y-2.5">
              <h3 className="text-sm font-extrabold text-[#191D38]">點解商戶會考慮使用？</h3>
              <ul className="space-y-2">
                {MERCHANT_BENEFITS.map((point) => (
                  <li key={point} className="flex items-start gap-2 text-sm font-semibold text-slate-800">
                    <CheckCircle2 className="w-4 h-4 text-[#D81B60] shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* 最底查詢 CTA 區 */}
            <div className="rounded-2xl bg-[#191D38] text-white p-4 space-y-3">
              <p className="text-center text-base font-extrabold">
                想幫你間店起一個虛擬場景？
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={WA_INQUIRY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold shadow-sm transition-colors"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                  WhatsApp 查詢
                </a>
                <a
                  href={MESSENGER_INQUIRY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#0084FF] hover:bg-[#0073e6] text-white text-xs font-extrabold shadow-sm transition-colors"
                >
                  <MessengerIcon className="w-4 h-4" />
                  Messenger 查詢
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* 底部固定空位 — 嚴格依循 bottom-sheet-modal-pattern.md */}
        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}
