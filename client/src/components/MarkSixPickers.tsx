import { useEffect } from "react";
import { selectMultipleNumbers, usedFillNumbers } from "@shared/markSixMultiple";

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

/** 期數標題顯示加星期幾：由 drawDate（YYYY-MM-DD）計，插喺標題日期之後，唔改儲存嘅 title */
export function roundTitleWithWeekday(title: string, drawDate: string): string {
  const t = String(title ?? "");
  if (!t || t.includes("星期")) return t;
  const m = String(drawDate ?? "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return t;
  const weekday = WEEKDAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  const dateRe = /(\d{4}年\d{1,2}月\d{1,2}日|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}月\d{1,2}日)/;
  return dateRe.test(t) ? t.replace(dateRe, `$1（${weekday}）`) : `${t}（${weekday}）`;
}

/** 彈窗開住鎖背景捲動，閂窗／卸載還原（同 OTP 彈窗一致） */
function useScrollLock() {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);
}

function PickerModal({ title, onClose, children }: {
  title: string; onClose: () => void; children: React.ReactNode;
}) {
  useScrollLock();
  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4 overscroll-none touch-none"
      onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain touch-auto p-5 space-y-3 shadow-xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">{title}</h3>
          <button type="button" onClick={onClose} aria-label="關閉"
            className="w-8 h-8 rounded-full bg-orange-500 text-white font-bold">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** 夾幾多份：1..max 數字掣，撳即揀即閂 */
export function SharesPickerModal({ max, value, onPick, onClose, note }: {
  max: number; value: number; onPick: (n: number) => void; onClose: () => void; note?: string;
}) {
  const options = Array.from({ length: Math.max(1, max) }, (_, i) => i + 1);
  return (
    <PickerModal title="夾幾多份" onClose={onClose}>
      <div className="grid grid-cols-5 gap-2">
        {options.map((n) => (
          <button key={n} type="button"
            onClick={() => { onPick(n); onClose(); }}
            className={`rounded-2xl py-3 text-lg font-bold border ${
              n === value
                ? "bg-orange-500 text-white border-orange-500"
                 : "bg-white text-gray-700 border-gray-300"}`}>
            {n}
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-400">{note ?? `每人最多夾${Math.max(1, max)}份。`}</p>
    </PickerModal>
  );
}

/** 六合彩波色（紅／藍／綠，跟馬會號碼球顏色分組） */
const RED_BALLS = new Set([1, 2, 7, 8, 12, 13, 18, 19, 23, 24, 29, 30, 34, 35, 40, 45, 46]);
const BLUE_BALLS = new Set([3, 4, 9, 10, 14, 15, 20, 25, 26, 31, 36, 37, 41, 42, 47, 48]);
export function ballColorClass(n: number): string {
  if (RED_BALLS.has(n)) return "bg-red-500";
  if (BLUE_BALLS.has(n)) return "bg-blue-600";
  return "bg-emerald-600";
}

/** 提名號碼：49 個號碼球 7×7，撳即揀即閂 */
export function NumberPickerModal({ value, onPick, onClose }: {
  value: number | null; onPick: (n: number) => void; onClose: () => void;
}) {
  return (
    <PickerModal title="揀提名號碼" onClose={onClose}>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 49 }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" aria-label={`號碼 ${n}`}
            onClick={() => { onPick(n); onClose(); }}
            className={`aspect-square rounded-full text-white font-bold text-sm flex items-center justify-center shadow-sm ${ballColorClass(n)} ${
              n === value ? "ring-4 ring-orange-400 ring-offset-2 scale-110" : ""}`}>
            {n}
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-400">複式號碼揀最多人提名嘅8個，截止前可以改。</p>
    </PickerModal>
  );
}

const MULTIPLE_COST: Record<number, number> = { 7: 70, 8: 280, 9: 840, 10: 2100 };

/** 總金額決定買法：最大可負擔複式，餘額買電腦飛；不足$70全部電腦飛 */
export function multiplePlanFromTotal(totalAmount: number): { multipleCount: number; computer: number } {
  const total = Math.max(0, Math.floor(totalAmount || 0));
  for (const count of [10, 9, 8, 7]) {
    const cost = MULTIPLE_COST[count];
    if (total >= cost) return { multipleCount: count, computer: Math.floor((total - cost) / 10) };
  }
  return { multipleCount: 0, computer: Math.floor(total / 10) };
}

function ballHex(n: number): string {
  if (RED_BALLS.has(n)) return "#dc2626";
  if (BLUE_BALLS.has(n)) return "#2563eb";
  return "#059669";
}

const CANVAS_FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';

/** 載入小編 Joa 圖（同源）；失敗／逾時回 null，圖片照出冇 Joa 版 */
function loadJoaImage(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 3000);
    img.onload = () => { window.clearTimeout(timer); resolve(img); };
    img.onerror = () => { window.clearTimeout(timer); resolve(null); };
    img.src = "/mark-six-joa-bg-v4.png";
  });
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 總參與金額 + 確認投注的複式號碼 + 電腦飛；圖片掣只限操作員 */
export function ConfirmedMultipleBalls({ nominationNumbers, fillNumbers, totalAmount, participantCount, showImageButton, title, drawDate }: {
  nominationNumbers?: number[] | null;
  fillNumbers?: number[] | null;
  totalAmount?: number;
  participantCount?: number;
  showImageButton?: boolean;
  title?: string;
  drawDate?: string;
}) {
  const total = Math.max(0, Math.floor(totalAmount ?? 0));
  const { multipleCount, computer } = multiplePlanFromTotal(total);
  // 提名全部優先入選，電腦補號只補餘位（唔可以排序後斬走提名號碼）
  const selected = selectMultipleNumbers(nominationNumbers, fillNumbers, multipleCount);
  const complete = multipleCount > 0 && selected.length >= multipleCount;
  const numbers = complete ? selected : [];

  // 管理員下載圖 v7 款：奶油底 + 右邊小編 Joa + 左邊白卡 + 底部 logo，輕微四角圓邊
  const downloadImage = async () => {
    const W = 1200, H = 860;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const joa = await loadJoaImage();
    // 四角圓邊：clip 之外保持透明
    roundedRectPath(ctx, 0, 0, W, H, 48);
    ctx.clip();
    ctx.fillStyle = "#fffbeb"; ctx.fillRect(0, 0, W, H);
    if (joa && joa.naturalWidth > 0) {
      const scale = Math.min(540 / joa.naturalWidth, H / joa.naturalHeight);
      const jw = joa.naturalWidth * scale, jh = joa.naturalHeight * scale;
      ctx.drawImage(joa, W - jw + 40, H - jh, jw, jh);
    }
    // 左邊白卡
    roundedRectPath(ctx, 40, 40, 790, 720, 36);
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.textAlign = "left"; ctx.textBaseline = "top";
    const fitFont = (text: string, size: number, weight = 700, maxW = 710) => {
      let s = size;
      ctx.font = `${weight} ${s}px ${CANVAS_FONT}`;
      while (s > 24 && ctx.measureText(text).width > maxW) {
        s -= 2; ctx.font = `${weight} ${s}px ${CANVAS_FONT}`;
      }
      return s;
    };
    // 頂頭：邊一期日子（星期）+ 期數名・開獎時間
    const rawTitle = String(title ?? "").trim();
    const titleMatch = rawTitle.match(/^(\d{4}年\d{1,2}月\d{1,2}日（星期.）)\s*(.*)$/);
    let dateLine = titleMatch?.[1] ?? "";
    let roundLine = (titleMatch?.[2] ?? rawTitle).trim();
    if (!dateLine) {
      const m = String(drawDate ?? "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) {
        const weekday = WEEKDAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
        dateLine = `${+m[1]}年${+m[2]}月${+m[3]}日（${weekday}）`;
      }
    }
    roundLine = roundLine ? `${roundLine}・晚上9:30開獎` : "晚上9:30開獎";
    ctx.fillStyle = "#b91c1c";
    if (dateLine) { fitFont(dateLine, 46); ctx.fillText(dateLine, 80, 70); }
    ctx.fillStyle = "#4b5563";
    fitFont(roundLine, 40); ctx.fillText(roundLine, 80, 130);
    ctx.fillStyle = "#b91c1c";
    fitFont("投注總結", 72, 900); ctx.fillText("投注總結", 80, 200);
    ctx.fillStyle = "#111827";
    fitFont(`總參與金額 $${total}`, 50); ctx.fillText(`總參與金額 $${total}`, 80, 300);
    ctx.fillStyle = "#4b5563";
    const participantsText = `參加者名單（${Math.max(0, Math.floor(participantCount ?? 0))}位）`;
    fitFont(participantsText, 44); ctx.fillText(participantsText, 80, 365);
    if (multipleCount > 0) {
      ctx.fillStyle = "#111827";
      const multipleText = `確認投注的複式號碼（${multipleCount}個號碼）`;
      fitFont(multipleText, 40); ctx.fillText(multipleText, 80, 440);
    }
    // 號碼波兩行：影 + 白圈 + 高光，馬會顏色
    const perRow = numbers.length > 8 ? 5 : 4;
    const r = numbers.length > 8 ? 42 : 46;
    const step = r * 2 + 14;
    let lastRowEndX = 80, lastRowY = 510;
    numbers.forEach((n, i) => {
      const x = 80 + (i % perRow) * step;
      const y = 510 + Math.floor(i / perRow) * 120;
      lastRowEndX = x + r * 2; lastRowY = y;
      ctx.beginPath(); ctx.ellipse(x + r + 4, y + r + 6, r, r, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#d1d5db"; ctx.fill();
      ctx.beginPath(); ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
      ctx.fillStyle = ballHex(n); ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = "#ffffff"; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + 28, y + 21, 14, 11, -0.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff"; ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = `900 44px ${CANVAS_FONT}`;
      ctx.fillText(String(n), x + r, y + r + 2);
      ctx.textAlign = "left"; ctx.textBaseline = "top";
    });
    if (computer > 0) {
      ctx.fillStyle = "#d97706";
      const computerText = `電腦飛 ${computer}條`;
      fitFont(computerText, 42);
      if (numbers.length > 0) ctx.fillText(computerText, lastRowEndX + 24, lastRowY + 30);
      else ctx.fillText(computerText, 80, 510);
    }
    // 底部置中 logo pill
    const logo = "大BB錢幣店® | hongxcollections.com®";
    ctx.font = `700 36px ${CANVAS_FONT}`;
    const logoW = ctx.measureText(logo).width;
    roundedRectPath(ctx, (W - logoW) / 2 - 20, H - 72, logoW + 40, 54, 16);
    ctx.fillStyle = "#7f1d1d"; ctx.fill();
    ctx.fillStyle = "#ffd700"; ctx.textAlign = "center";
    ctx.fillText(logo, W / 2, H - 66);
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `mark-six-multiple-${(drawDate || "").replace(/-/g, "") || "pool"}.png`;
    a.click();
  };

  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-amber-100 via-yellow-50 to-orange-100 p-4 shadow-lg shadow-amber-200/60" aria-label="投注總結">
      <style>{`@keyframes markSixBadgeShine{0%{transform:translateX(-180%) skewX(-20deg)}55%{transform:translateX(320%) skewX(-20deg)}100%{transform:translateX(320%) skewX(-20deg)}}@media (prefers-reduced-motion: reduce){.mark-six-badge-shine{animation:none!important}}`}</style>
      <span aria-hidden="true" className="mark-six-badge-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent" style={{ animation: "markSixBadgeShine 2.8s ease-in-out infinite" }} />
      <div className="relative z-10 space-y-2">
      <p className="font-black text-lg text-red-700">投注總結</p>
      <p className="font-bold text-base">總參與金額 ${total} | 參加者名單（{Math.max(0, Math.floor(participantCount ?? 0))}位）</p>
      {multipleCount > 0 && <p className="font-bold text-base">確認投注的複式號碼 ({multipleCount}個號碼)</p>}
      {complete ? (
        <div className="flex flex-wrap gap-2">
          {numbers.map((n) => (
            <span key={n} aria-label={`號碼 ${n}`}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full text-white font-black text-lg sm:text-xl flex items-center justify-center shadow-md ring-2 ring-white ${ballColorClass(n)}`}>
              {n}
            </span>
          ))}
        </div>
      ) : multipleCount > 0 ? (
        <p className="text-sm text-gray-500">號碼未齊，待電腦隨機補足{multipleCount}個</p>
      ) : null}
      {computer > 0 && <p className="font-bold text-base">電腦飛投注 {computer}條</p>}
      {showImageButton && (multipleCount === 0 || complete) && (
        <div className="flex justify-end">
          <button type="button" onClick={downloadImage}
            className="bg-orange-500 text-white font-bold rounded-full px-5 py-2 shadow-sm active:scale-95">
            圖片
          </button>
        </div>
      )}
      </div>
    </div>
  );
}

/** 提名前列號碼（入複式）：兩行顯示，標題 badge + 號碼(票數) chips，連電腦隨機補 */
export function NominationBadges({ nominations, fillNumbers, totalAmount, emptyText, rightAction }: {
  nominations?: { number: number; votes: number; inMultiple: boolean }[] | null;
  fillNumbers?: number[] | null;
  totalAmount?: number;
  emptyText?: string;
  rightAction?: React.ReactNode;
}) {
  const { multipleCount } = multiplePlanFromTotal(totalAmount ?? 0);
  const all = nominations ?? [];
  const top = multipleCount > 0 ? all.slice(0, multipleCount) : all;
  // 只顯示實際入選嘅補號，多餘儲存補號唔顯示
  const fills = usedFillNumbers(all.map((n) => n.number), fillNumbers, multipleCount);
  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-block rounded-full bg-teal-600 text-white text-xs font-bold px-2.5 py-1">
          提名前列號碼（入複式）
        </span>
        {rightAction}
      </div>
      {top.length > 0 || fills.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {top.map((n) => (
            <span key={n.number}
              className="rounded-full bg-amber-100 border border-amber-300 text-amber-800 px-2.5 py-1 text-xs font-bold">
              {n.number}<span className="text-[0.67em]">({n.votes}票)</span>
            </span>
          ))}
          {fills.map((n) => (
            <span key={`fill-${n}`}
              className="rounded-full bg-sky-500 text-white px-2.5 py-1 text-xs font-bold">
              {n}（電腦隨機補）
            </span>
          ))}
        </div>
      ) : emptyText ? (
        <p className="text-gray-400">{emptyText}</p>
      ) : null}
    </div>
  );
}
