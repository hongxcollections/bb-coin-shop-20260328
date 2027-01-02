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
  if (RED_BALLS.has(n)) return "#ef4444";
  if (BLUE_BALLS.has(n)) return "#2563eb";
  return "#059669";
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

  const downloadImage = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200; canvas.height = 800;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#5b0a14"; ctx.fillRect(0, 0, 1200, 800);
    ctx.fillStyle = "#fbbf24"; ctx.fillRect(0, 0, 1200, 90);
    ctx.fillStyle = "#7f1d1d"; ctx.textAlign = "center";
    ctx.font = "bold 44px sans-serif";
    ctx.fillText("大BB六合彩夾份團", 600, 60);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(title || drawDate || "", 600, 150);
    ctx.font = "black 46px sans-serif"; ctx.fillStyle = "#fbbf24";
    ctx.fillText("投注總結", 600, 215);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 42px sans-serif";
    ctx.fillText(`總參與金額 $${total} | 參加者名單（${Math.max(0, Math.floor(participantCount ?? 0))}位）`, 600, 285);
    ctx.font = "bold 40px sans-serif";
    if (multipleCount > 0) ctx.fillText(`確認投注的複式號碼 (${multipleCount}個號碼)`, 600, 355);
    const r = 52, gap = 18;
    const totalW = numbers.length * r * 2 + (numbers.length - 1) * gap;
    let x = (1200 - totalW) / 2 + r;
    for (const n of numbers) {
      ctx.beginPath(); ctx.arc(x, 455, r, 0, Math.PI * 2);
      ctx.fillStyle = ballHex(n); ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = "#ffffff"; ctx.stroke();
      ctx.fillStyle = "#ffffff"; ctx.font = "black 44px sans-serif";
      ctx.fillText(String(n), x, 471);
      x += r * 2 + gap;
    }
    ctx.fillStyle = "#ffffff"; ctx.font = "bold 40px sans-serif";
    if (computer > 0) ctx.fillText(`電腦飛投注 ${computer}條`, 600, 590);
    ctx.font = "bold 30px sans-serif"; ctx.fillStyle = "#fde68a";
    ctx.fillText("大BB錢幣店® | hongxcollections.com®", 600, 720);
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `mark-six-multiple-${(drawDate || "").replace(/-/g, "") || "pool"}.png`;
    a.click();
  };

  return (
    <div className="relative overflow-hidden rounded-3xl border-2 border-amber-400 bg-gradient-to-br from-amber-100 via-yellow-50 to-orange-100 p-4 shadow-lg shadow-amber-200/60" aria-label="投注總結">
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
