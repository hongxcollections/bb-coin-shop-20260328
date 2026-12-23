import React, { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Check, Clock, Copy, Eye, Link2, Loader2, ShieldOff } from "lucide-react";
import { formatDateTimeHK } from "@/components/VirtualShopGuestLinksSheet";
import { useBottomSheetPullDismiss, useBottomSheetScrollLock } from "@/components/BottomSheet";

const EXPIRY_OPTIONS = [
  { hours: 1, label: "1 小時" },
  { hours: 24, label: "24 小時" },
  { hours: 168, label: "7 日" },
  { hours: 720, label: "30 日" },
] as const;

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

export default function PublicItemLinksSheet({
  itemId,
  itemName,
  onClose,
}: {
  itemId: number;
  itemName: string;
  onClose: () => void;
}) {
  const [durationHours, setDurationHours] = useState<number>(24);
  const [createdUrlsById, setCreatedUrlsById] = useState<Record<number, string>>({});
  const [latestUrl, setLatestUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const linksQuery = trpc.virtualShop.listPublicItemLinks.useQuery(
    { itemId },
    { staleTime: 0 }
  );
  const createMut = trpc.virtualShop.createPublicItemLink.useMutation();
  const revokeMut = trpc.virtualShop.revokePublicItemLink.useMutation();

  const handleCreate = async () => {
    try {
      const res = await createMut.mutateAsync({ itemId, durationHours });
      const fullUrl = `${window.location.origin}/v/${res.token}`;
      setLatestUrl(fullUrl);
      setCreatedUrlsById((prev) => ({ ...prev, [res.link.id]: fullUrl }));
      await copyTextSafe(fullUrl);
      setCopiedId("latest");
      setTimeout(() => setCopiedId((prev) => (prev === "latest" ? null : prev)), 2500);
      toast.success("已產生公開單件連結並複製到剪貼簿", {
        className: "bb-toast-success",
        duration: 3500,
      });
      await linksQuery.refetch();
    } catch (err: any) {
      toast.error(err?.message || "產生連結失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const handleRevoke = async (linkId: number) => {
    try {
      await revokeMut.mutateAsync({ itemId, linkId });
      toast.success("已即時撤銷該公開連結", {
        className: "bb-toast-success",
        duration: 3000,
      });
      await linksQuery.refetch();
    } catch (err: any) {
      toast.error(err?.message || "撤銷連結失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const handleCopy = async (url: string, key: string) => {
    await copyTextSafe(url);
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    toast.success("已複製公開連結", {
      className: "bb-toast-success",
      duration: 2500,
    });
  };

  const links = linksQuery.data || [];

  const scrollRef = useRef<HTMLDivElement | null>(null);
  useBottomSheetScrollLock(true);
  const { sheetTouchProps, sheetTransformStyle } = useBottomSheetPullDismiss({
    onClose,
    scrollRef,
  });

  return (
    <div
      data-testid="public-item-links-sheet"
      className="fixed inset-0 z-[10000] flex items-end overscroll-none"
      onClick={onClose}
    >
      {/* 背景遮罩 — 獨立 absolute 層 */}
      <div className="absolute inset-0 bg-black/55 touch-none" />

      {/* Sheet 主體 — relative z-10，嚴格依循 bottom-sheet-modal-pattern.md，向下拉關閉、無右上角 X */}
      <div
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "82vh", ...sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-[#D81B60] shrink-0" />
              公開單件連結
            </h3>
            <p className="whitespace-pre-line text-[11px] text-slate-500 mt-0.5">{itemName}</p>
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3.5 space-y-4">
          {/* 說明 + 期限揀選 */}
          <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-3 space-y-2.5">
            <p className="text-xs text-slate-700 leading-relaxed">
              持連結者免登入即可單獨瀏覽此件貨品（絕不顯示展櫃、其他貨品及私人備註），並可直接透過 WhatsApp / Messenger 聯繫查詢。
            </p>
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 block">選擇有效期限</span>
              <div className="grid grid-cols-4 gap-1.5">
                {EXPIRY_OPTIONS.map((opt) => {
                  const selected = durationHours === opt.hours;
                  return (
                    <button
                      key={opt.hours}
                      type="button"
                      data-testid={`public-link-expiry-${opt.hours}`}
                      onClick={() => setDurationHours(opt.hours)}
                      className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        selected
                          ? "bg-[#D81B60] border-[#D81B60] text-white shadow-sm"
                          : "bg-white border-slate-200 text-slate-700 hover:border-[#D81B60]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              data-testid="public-link-create-btn"
              disabled={createMut.isPending}
              onClick={handleCreate}
              className="w-full py-2.5 rounded-xl bg-[#D81B60] hover:bg-[#C2185B] text-white text-xs font-extrabold shadow-sm disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.99] transition-transform"
            >
              {createMut.isPending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  產生中...
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5" />
                  產生公開單件連結
                </>
              )}
            </button>
          </div>

          {/* 剛產生的完整連結（立即可複製） */}
          {latestUrl && (
            <div
              data-testid="public-link-latest-box"
              className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-900">新連結已就緒（請立即複製分享）</span>
                <button
                  type="button"
                  data-testid="public-link-copy-latest-btn"
                  onClick={() => handleCopy(latestUrl, "latest")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  {copiedId === "latest" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedId === "latest" ? "已複製" : "複製連結"}
                </button>
              </div>
              <p
                data-testid="public-link-latest-url"
                className="text-[11px] font-mono text-emerald-950 bg-white/90 rounded-lg px-2.5 py-2 border border-emerald-200/80 break-all select-all"
              >
                {latestUrl}
              </p>
            </div>
          )}

          {/* 既有連結清單 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-slate-800">
                此貨品公開連結紀錄（{links.length}）
              </h4>
              {linksQuery.isFetching && <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin" />}
            </div>

            {linksQuery.isLoading ? (
              <div className="py-6 text-center text-xs text-slate-400">載入紀錄中...</div>
            ) : links.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">
                尚未為此貨品建立任何公開連結
              </div>
            ) : (
              <div className="space-y-2">
                {links.map((lk) => {
                  const cachedUrl = createdUrlsById[lk.id];
                  const isActive = lk.status === "active";
                  return (
                    <div
                      key={lk.id}
                      data-testid={`public-link-row-${lk.id}`}
                      className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                              isActive
                                ? "bg-emerald-100 text-emerald-800"
                                : lk.status === "revoked"
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {isActive ? "有效" : lk.status === "revoked" ? "已撤銷" : "已過期"}
                          </span>
                          <span className="text-[11px] font-mono text-slate-600 truncate">
                            /v/{lk.tokenPrefix}...
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                          <Eye className="w-3 h-3" />
                          {lk.viewCount} 次
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          到期：{formatDateTimeHK(lk.expiresAt)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {cachedUrl && isActive && (
                            <button
                              type="button"
                              onClick={() => handleCopy(cachedUrl, String(lk.id))}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:border-[#D81B60] text-[11px] font-bold cursor-pointer"
                            >
                              {copiedId === String(lk.id) ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              複製
                            </button>
                          )}
                          {isActive && (
                            <button
                              type="button"
                              data-testid={`public-link-revoke-${lk.id}`}
                              disabled={revokeMut.isPending}
                              onClick={() => handleRevoke(lk.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                            >
                              <ShieldOff className="w-3 h-3" />
                              撤銷
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 底部固定空位 — 嚴格依循 bottom-sheet-modal-pattern.md */}
        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}
