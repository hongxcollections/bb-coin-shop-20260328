import React, { useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useConfirm } from "@/components/ui/confirm-provider";
import { useBodyScrollLock } from "@/pages/VirtualStore";
import { toast } from "sonner";
import {
  Link2,
  Copy,
  Share2,
  Clock,
  ShieldCheck,
  Trash2,
  Check,
  Loader2,
  X,
  Plus,
} from "lucide-react";

const PRESET_DURATIONS = [
  { label: "1小時", hours: 1 },
  { label: "6小時", hours: 6 },
  { label: "24小時", hours: 24 },
  { label: "3日", hours: 72 },
  { label: "7日", hours: 168 },
] as const;

export function formatDurationLabel(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    return `${hours / 24} 日（${hours} 小時）`;
  }
  return `${hours} 小時`;
}

export function formatDateTimeHK(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("zh-HK", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const hh = String(hrs).padStart(2, "0");
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  if (days > 0) return `${days}日 ${hh}:${mm}:${ss}`;
  return `${hh}:${mm}:${ss}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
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

function buildGuestLinkUrl(token: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://hongxcollections.com";
  return `${origin}/virtual-store?pass=${encodeURIComponent(token)}`;
}

interface Props {
  shopId: number;
  shopName: string;
  onClose: () => void;
}

export default function VirtualShopGuestLinksSheet({ shopId, shopName, onClose }: Props) {
  useBodyScrollLock(true);
  const confirm = useConfirm();
  const trpcUtils = trpc.useUtils();

  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const atTop = !scrollRef.current || scrollRef.current.scrollTop <= 2;
    dragStartY.current = atTop ? e.touches[0].clientY : null;
  };
  const handleHandleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    e.stopPropagation();
    dragStartY.current = e.touches[0].clientY;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0) setDragY(dy);
  };
  const handleTouchEnd = () => {
    if (dragY > 85) onClose();
    else setDragY(0);
    dragStartY.current = null;
  };

  // 預設揀 24 小時；數字輸入用 string-backed state
  const [mode, setMode] = useState<"preset" | "custom">("preset");
  const [presetHours, setPresetHours] = useState<number>(24);
  const [customHoursStr, setCustomHoursStr] = useState<string>("12");
  const [label, setLabel] = useState<string>("");
  const [showInactive, setShowInactive] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [justCreated, setJustCreated] = useState<{
    id: number;
    token: string;
    durationHours: number;
    label: string | null;
    estimatedExpiresAtIfOpenedNow: string;
  } | null>(null);

  // 每秒更新剩餘倒數
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const linksQuery = trpc.virtualShop.listGuestLinks.useQuery(
    { shopId },
    { refetchOnWindowFocus: true }
  );

  const createMutation = trpc.virtualShop.createGuestLink.useMutation({
    onSuccess: (link) => {
      setJustCreated({
        id: link.id,
        token: link.token,
        durationHours: link.durationHours,
        label: link.label,
        estimatedExpiresAtIfOpenedNow: link.estimatedExpiresAtIfOpenedNow,
      });
      setLabel("");
      void trpcUtils.virtualShop.listGuestLinks.invalidate({ shopId });
      toast.success("已產生訪客通行連結", {
        className: "bb-toast-success",
        duration: 3500,
      });
    },
    onError: (err) => {
      toast.error(err.message || "產生連結失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    },
  });

  const revokeBatchMutation = trpc.virtualShop.revokeGuestLinksBatch.useMutation(); const [selected11,setSelected11]=useState<number[]>([]); const revokeMutation = trpc.virtualShop.revokeGuestLink.useMutation({
    onSuccess: (_, vars) => {
      if (justCreated?.id === vars.linkId) {
        setJustCreated(null);
      }
      void trpcUtils.virtualShop.listGuestLinks.invalidate({ shopId });
      toast.success("已即時撤銷該訪客連結", {
        className: "bb-toast-success",
        duration: 3500,
      });
    },
    onError: (err) => {
      toast.error(err.message || "撤銷失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    },
  });

  const handleCreate = () => {
    let hours = presetHours;
    if (mode === "custom") {
      const parsed = Number.parseFloat(customHoursStr.trim());
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 720) {
        toast.error("請輸入有效的自訂小時數（0.1 至 720 小時）", {
          className: "bb-toast-err",
          duration: 4000,
        });
        return;
      }
      hours = parsed;
    }
    createMutation.mutate({
      shopId,
      durationHours: hours,
      label: label.trim() || null,
    });
  };

  const handleCopy = async (token: string, linkId: number) => {
    const url = buildGuestLinkUrl(token);
    const ok = await copyText(url);
    if (ok) {
      setCopiedId(linkId);
      window.setTimeout(() => setCopiedId((prev) => (prev === linkId ? null : prev)), 2000);
      toast.success("訪客通行連結已複製", {
        className: "bb-toast-success",
        duration: 3000,
      });
    } else {
      toast.error("複製失敗，請手動選取連結複製", {
        className: "bb-toast-err",
        duration: 3500,
      });
    }
  };

  const handleShare = async (token: string, durationHours: number, linkId: number) => {
    const url = buildGuestLinkUrl(token);
    const text = `邀請你瀏覽「${shopName}」虛擬商店（首次打開起計 ${formatDurationLabel(durationHours)} 有效，只限首次打開的裝置使用）`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${shopName} · 虛擬商店訪客通行`,
          text,
          url,
        });
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return;
      }
    }
    await handleCopy(token, linkId);
  };

  const handleRevoke = async (linkId: number, itemLabel: string | null) => {
    const ok = await confirm({
      title: "即時撤銷訪客通行連結？",
      description: `撤銷${itemLabel ? `「${itemLabel}」` : "此連結"}後，訪客將立即無法繼續瀏覽虛擬商店，此操作不可復原。`,
      confirmText: "確定即時撤銷",
      cancelText: "取消",
      tone: "danger",
    });
    if (!ok) return;
    revokeMutation.mutate({ linkId });
  };

  const { activeLinks, inactiveLinks } = useMemo(() => {
    const all = linksQuery.data ?? [];
    const act: typeof all = [];
    const inact: typeof all = [];
    for (const l of all) {
      if (l.status === "revoked") {
        inact.push(l);
      } else if (l.status === "active" && l.expiresAt) {
        const rem = Math.floor((new Date(l.expiresAt).getTime() - nowMs) / 1000);
        if (rem <= 0) inact.push({ ...l, status: "expired", remainingSeconds: 0 });
        else act.push({ ...l, remainingSeconds: rem });
      } else if (l.status === "pending") {
        act.push(l);
      } else {
        inact.push(l);
      }
    }
    return { activeLinks: act, inactiveLinks: inact };
  }, [linksQuery.data, nowMs]);

  const effectiveHoursPreview = useMemo(() => {
    if (mode === "preset") return presetHours;
    const n = Number.parseFloat(customHoursStr.trim());
    return Number.isFinite(n) && n > 0 && n <= 720 ? n : null;
  }, [mode, presetHours, customHoursStr]);

  return (
    <div className="fixed inset-0 z-[9999] flex items-end overscroll-none" onClick={onClose}>
      {/* 背景遮罩 — 獨立 absolute 層 */}
      <div className="absolute inset-0 bg-black/55 touch-none" />

      {/* Sheet 主體 — relative z-10，無 paddingLeft/Right */}
      <div
        data-testid="virtual-shop-guest-links-sheet"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{
          maxHeight: "86vh",
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragStartY.current ? "none" : "transform 0.2s ease-out",
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Drag handle（支援向下拉關閉） */}
        <div
          className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none"
          onTouchStart={handleHandleTouchStart}
        >
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        {/* Header（統一向下拉關閉，無右上角 X） */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0 touch-none">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-pink-50 border border-pink-100 flex items-center justify-center shrink-0">
              <Link2 className="w-4 h-4 text-[#D81B60]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 truncate">訪客通行連結管理</h2>
              <p className="text-[11px] text-slate-500 truncate">
                免登入瀏覽 · 首次打開綁定裝置並開始倒數
              </p>
            </div>
          </div>
        </div>

        {/* 可滾動主內容（內部捲動隔離，不穿透背景） */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-5"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {/* 區塊 1：產生新訪客連結 */}
          <section className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-[#D81B60]" />
                產生新訪客通行連結
              </h3>
              <span className="text-[10px] font-semibold text-slate-500">預設 24 小時</span>
            </div>

            {/* 有效期選項 */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-600">有效時長（由訪客首次打開起計）</p>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_DURATIONS.map((opt) => {
                  const selected = mode === "preset" && presetHours === opt.hours;
                  return (
                    <button
                      key={opt.hours}
                      type="button"
                      onClick={() => {
                        setMode("preset");
                        setPresetHours(opt.hours);
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        selected
                          ? "bg-[#D81B60] text-white shadow-sm"
                          : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setMode("custom")}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    mode === "custom"
                      ? "bg-[#191D38] text-white shadow-sm"
                      : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  自訂小時數
                </button>
              </div>
            </div>

            {/* 自訂小時數輸入（string-backed state + input 本身圓角邊框） */}
            {mode === "custom" && (
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-600 block">
                  輸入自訂有效小時數（例如 2、12、48，最多 720 小時）
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0.1"
                    max="720"
                    step="any"
                    value={customHoursStr}
                    onChange={(e) => setCustomHoursStr(e.target.value)}
                    placeholder="輸入小時數，例如 12"
                    className="w-36 px-3 py-2 text-sm font-semibold text-slate-900 outline-none"
                    style={{
                      background: "#fff",
                      border: "1px solid #E5E5E5",
                      borderRadius: "12px",
                    }}
                  />
                  <span className="text-xs font-semibold text-slate-600">小時</span>
                </div>
              </div>
            )}

            {/* 備註（選填） */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 block">
                備註（選填，方便辨識發給哪位客人）
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                maxLength={120}
                placeholder="例如：陳生 WhatsApp 問展櫃7"
                className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                style={{
                  background: "#fff",
                  border: "1px solid #E5E5E5",
                  borderRadius: "12px",
                }}
              />
            </div>

            {effectiveHoursPreview != null && (
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Clock className="w-3 h-3 shrink-0 text-slate-400" />
                <span>
                  如客人現時打開，將於{" "}
                  <strong className="text-slate-700">
                    {formatDateTimeHK(new Date(nowMs + effectiveHoursPreview * 3600_000).toISOString())}
                  </strong>{" "}
                  到期
                </span>
              </p>
            )}

            <button
              type="button"
              disabled={createMutation.isPending}
              onClick={handleCreate}
              className="w-full py-2.5 rounded-xl text-sm font-bold bg-[#D81B60] hover:bg-[#C2185B] disabled:opacity-60 text-white shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {createMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  產生中...
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" />
                  產生訪客通行連結
                </>
              )}
            </button>

            {/* 剛產生的連結結果卡 */}
            {justCreated && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-800">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    新訪客通行連結已產生
                  </span>
                  <span className="text-[11px] font-bold text-emerald-700">
                    {formatDurationLabel(justCreated.durationHours)}
                  </span>
                </div>

                <div className="flex items-start gap-2">
                  <div
                    data-testid="guest-link-just-created-url"
                    className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-white border border-emerald-200/80 text-[11px] font-mono text-slate-800 break-all select-all leading-relaxed"
                  >
                    {buildGuestLinkUrl(justCreated.token)}
                  </div>
                  <button
                    type="button"
                    data-testid="guest-link-just-created-copy"
                    onClick={() => void handleCopy(justCreated.token, justCreated.id)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                  >
                    {copiedId === justCreated.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>已複製</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>複製</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[11px] text-emerald-900/90 leading-relaxed">
                  <strong>到期時間：</strong>
                  訪客首次打開起計 {formatDurationLabel(justCreated.durationHours)}（若立即開啟，預計到期：
                  {formatDateTimeHK(justCreated.estimatedExpiresAtIfOpenedNow)}），首次打開即自動綁定該裝置。
                </p>

                <div className="flex gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      void handleShare(justCreated.token, justCreated.durationHours, justCreated.id)
                    }
                    className="w-full py-2 rounded-xl text-xs font-bold bg-[#191D38] hover:bg-slate-800 text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    分享連結
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 區塊 2：現有有效連結列表 */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-900">
                現有有效連結（{activeLinks.length}）
              </h3>
              {inactiveLinks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowInactive((v) => !v)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showInactive ? "隱藏已失效紀錄" : `顯示已過期／已撤銷（${inactiveLinks.length}）`}
                </button>
              )}
            </div>

            {linksQuery.isLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#D81B60]" />
                載入連結列表中...
              </div>
            ) : activeLinks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-6 px-4 text-center text-xs text-slate-400">
                目前未有有效中的訪客通行連結，可於上方即時產生。
              </div>
            ) : (
              <div className="space-y-2">
                {selected11.length>0 && <button type="button" className="mb-2 rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white" onClick={async()=>{await revokeBatchMutation.mutateAsync({shopId,ids:selected11});setSelected11([]);}}>批量撤銷已選訪客連結（{selected11.length}）</button>}
{activeLinks.map((link) => {
                  const isPending = link.status === "pending";
                  const fullUrl = buildGuestLinkUrl(link.token);
                  return (
                    <div
                      key={link.id}
                      data-testid={`guest-link-active-${link.id}`}
                      className="rounded-xl bg-white border border-slate-200 p-3 space-y-2 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                isPending
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {isPending
                                ? "未開啟（待首次綁定）"
                                : `使用中 · 剩餘 ${formatCountdown(link.remainingSeconds ?? 0)}`}
                            </span>
                            <span className="text-[11px] font-bold text-slate-700">
                              {formatDurationLabel(link.durationHours)}
                            </span>
                          </div>
                          {link.label && (
                            <p className="text-xs font-bold text-slate-900 truncate">{link.label}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={revokeMutation.isPending}
                          onClick={() => void handleRevoke(link.id, link.label)}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          撤銷
                        </button>
                      </div>

                      {/* 完整訪客連結文字（可見、可選取、break-all 換行）＋ 複製按鈕 */}
                      <div className="flex items-start gap-2">
                        <div
                          data-testid={`guest-link-url-${link.id}`}
                          className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-800 break-all select-all leading-relaxed"
                        >
                          {fullUrl}
                        </div>
                        <button
                          type="button"
                          data-testid={`guest-link-copy-${link.id}`}
                          onClick={() => void handleCopy(link.token, link.id)}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-[11px] font-bold bg-[#191D38] hover:bg-slate-800 text-white cursor-pointer"
                        >
                          {copiedId === link.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span>已複製</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>複製</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="text-[11px] text-slate-500 space-y-0.5">
                        {isPending ? (
                          <p>
                            到期時間：首次打開後起計 {formatDurationLabel(link.durationHours)}
                          </p>
                        ) : (
                          <>
                            <p>已綁定裝置 · 開啟時間：{formatDateTimeHK(link.activatedAt)}</p>
                            <p className="font-semibold text-slate-700">
                              到期時間：{formatDateTimeHK(link.expiresAt)}
                            </p>
                          </>
                        )}
                        <p className="text-[10px] text-slate-400">
                          建立於 {formatDateTimeHK(link.createdAt)}
                        </p>
                      </div>

                      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={selected11.includes(link.id)} onChange={e=>setSelected11(prev=>e.target.checked?[...prev,link.id]:prev.filter(id=>id!==link.id))}/>批量撤銷選取 · 連結遮罩：{link.token?link.token.slice(0,4)+'••••'+link.token.slice(-4):'••••'} · 絕對到期：{link.expiresAt?formatDateTimeHK(link.expiresAt):'首次開啟後起計'}</label>
<div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleShare(link.token, link.durationHours, link.id)}
                          className="w-full py-1.5 rounded-lg text-[11px] font-bold bg-pink-50 hover:bg-pink-100 text-[#D81B60] flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Share2 className="w-3 h-3" />
                          分享
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 已過期／已撤銷紀錄（收起狀態，按需展開） */}
            {showInactive && inactiveLinks.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {inactiveLinks.map((link) => (
                  <div
                    key={link.id}
                    data-testid={`guest-link-inactive-${link.id}`}
                    data-status={link.status}
                    className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 opacity-85"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                            link.status === "revoked"
                              ? "bg-red-100 text-red-700"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {link.status === "revoked" ? "已撤銷（不可使用）" : "已過期（不可使用）"}
                        </span>
                        <span className="font-semibold text-slate-700">
                          {formatDurationLabel(link.durationHours)}
                        </span>
                        {link.label && <span className="truncate">· {link.label}</span>}
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {link.status === "revoked"
                          ? `撤銷於 ${formatDateTimeHK(link.revokedAt)}`
                          : `到期於 ${formatDateTimeHK(link.expiresAt)}`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* 底部固定空位 — Bottom Sheet 標準必須保留 */}
        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}
