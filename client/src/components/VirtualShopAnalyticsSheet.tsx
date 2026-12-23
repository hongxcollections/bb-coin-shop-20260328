import React, { useRef } from "react";
import { trpc } from "@/lib/trpc";
import { BarChart3, Loader2, Users, Eye, Layers, Link2, ShoppingBag } from "lucide-react";
import { useBottomSheetPullDismiss, useBottomSheetScrollLock } from "@/components/BottomSheet";

interface Props {
  shopId: number;
  shopName: string;
  onClose: () => void;
}

export default function VirtualShopAnalyticsSheet({ shopId, shopName, onClose }: Props) {
  const reportQuery = trpc.virtualShop.getAnalyticsReport.useQuery(
    { shopId },
    { staleTime: 10_000, refetchOnWindowFocus: false }
  );

  const data = reportQuery.data;
  const maxDaily = data
    ? Math.max(1, ...data.weeklyVisitors.map((d) => d.total))
    : 1;
  const total7dMember = data
    ? data.weeklyVisitors.reduce((s, d) => s + d.memberCount, 0)
    : 0;
  const total7dGuest = data
    ? data.weeklyVisitors.reduce((s, d) => s + d.guestCount, 0)
    : 0;
  const maxTopItem = data && data.topItems.length > 0
    ? Math.max(1, ...data.topItems.map((i) => i.viewCount))
    : 1;
  const maxTopCase = data && data.topCases.length > 0
    ? Math.max(1, ...data.topCases.map((c) => c.views))
    : 1;
  const maxGuestLink = data && data.guestLinks.length > 0
    ? Math.max(1, ...data.guestLinks.map((g) => g.useCount))
    : 1;
  const maxInqItem = data && data.inquiryStats.topItems.length > 0
    ? Math.max(1, ...data.inquiryStats.topItems.map((x) => x.count))
    : 1;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  useBottomSheetScrollLock(true);
  const { sheetTouchProps, sheetTransformStyle } = useBottomSheetPullDismiss({
    onClose,
    scrollRef,
  });

  return (
    <div
      data-testid="virtual-shop-analytics-backdrop"
      className="fixed inset-0 z-[10020] flex items-end overscroll-none"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50 touch-none" />
      <div
        data-testid="virtual-shop-analytics-sheet"
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "88vh", ...sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        {/* Header（統一向下拉關閉，無右上角 X） */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 truncate">
                {shopName} · 商戶數據報告
              </h3>
              <p className="text-[11px] text-slate-500">
                只顯示匿名聚合統計（不含訪客個人資料；店主／管理員瀏覽不計入）
              </p>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-3.5 space-y-4"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {reportQuery.isLoading ? (
            <div className="flex flex-col items-center justify-center py-14 gap-2 text-xs text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
              載入數據報告中...
            </div>
          ) : reportQuery.error || !data ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-xs text-red-700 text-center">
              {reportQuery.error?.message || "無法讀取數據報告"}
            </div>
          ) : (
            <>
              {/* 1. 每週訪客（近 7 日：訪客通行證 vs 已登入會員） */}
              <section
                data-testid="analytics-weekly-visitors"
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-600" />
                    每週訪客（近 7 日）
                  </h4>
                  <div className="flex items-center gap-2.5 text-[10px] font-bold">
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#4F46E5] inline-block" />
                      已登入會員 ({total7dMember})
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-700">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#EC3B83] inline-block" />
                      訪客通行證 ({total7dGuest})
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1.5 items-end h-32 pt-4 pb-1 px-1 bg-white rounded-xl border border-slate-200/80">
                  {data.weeklyVisitors.map((day) => {
                    const memberPct = Math.round((day.memberCount / maxDaily) * 100);
                    const guestPct = Math.round((day.guestCount / maxDaily) * 100);
                    return (
                      <div
                        key={day.date}
                        data-testid={`analytics-day-${day.date}`}
                        className="flex flex-col items-center justify-end h-full gap-1 min-w-0"
                      >
                        <span className="text-[10px] font-extrabold text-slate-700 tabular-nums leading-none">
                          {day.total}
                        </span>
                        <div className="w-full max-w-[26px] flex-1 flex flex-col justify-end rounded-t-md overflow-hidden bg-slate-100">
                          {day.guestCount > 0 && (
                            <div
                              style={{ height: `${Math.max(8, guestPct)}%` }}
                              className="w-full bg-[#EC3B83]"
                              title={`訪客通行證：${day.guestCount}`}
                            />
                          )}
                          {day.memberCount > 0 && (
                            <div
                              style={{ height: `${Math.max(8, memberPct)}%` }}
                              className="w-full bg-[#4F46E5]"
                              title={`已登入會員：${day.memberCount}`}
                            />
                          )}
                        </div>
                        <span className="text-[10px] font-semibold text-slate-500 tabular-nums leading-none">
                          {day.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 2. 熱門貨品 Top 10（瀏覽次數） */}
              <section
                data-testid="analytics-top-items"
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
              >
                <h4 className="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#D81B60]" />
                  熱門貨品 Top 10（按瀏覽次數）
                </h4>
                {(data as any)?.funnel && <div className="rounded-xl border p-3"><div className="mb-2 font-bold">數據漏斗（瀏覽 → 收藏 → 查詢 → WhatsApp）</div>{(data as any).funnel.map((f:any)=><div key={f.key} className="flex justify-between py-1 text-sm"><span>{f.label}</span><span>{f.count}（{f.rateFromBrowse}%）</span></div>)}</div>}
{data.topItems.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">暫無貨品瀏覽數據</p>
                ) : (
                  <div className="space-y-2">
                    {data.topItems.map((it, idx) => {
                      const pct = Math.max(4, Math.round((it.viewCount / maxTopItem) * 100));
                      return (
                        <div key={it.itemId} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-800 truncate">
                              #{idx + 1} {it.name}
                            </span>
                            <span className="font-extrabold text-[#D81B60] tabular-nums shrink-0">
                              {it.viewCount}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200/80 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-gradient-to-r from-[#D81B60] to-[#EC3B83]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 3. 熱門展櫃 Top（瀏覽／進入次數） */}
              <section
                data-testid="analytics-top-cases"
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
              >
                <h4 className="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-600" />
                  熱門展櫃 Top（瀏覽／進入次數）
                </h4>
                {data.topCases.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">暫無展櫃數據</p>
                ) : (
                  <div className="space-y-2">
                    {data.topCases.map((c, idx) => {
                      const pct = Math.max(4, Math.round((c.views / maxTopCase) * 100));
                      const shortTitle = c.title.split(/[：:]/)[0] || c.title;
                      return (
                        <div key={c.caseId} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-800 truncate">
                              #{idx + 1} {shortTitle}
                            </span>
                            <span className="font-extrabold text-amber-700 tabular-nums shrink-0">
                              {c.views}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200/80 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-500"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 4. 訪客連結使用量 */}
              <section
                data-testid="analytics-guest-links"
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
              >
                <h4 className="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                  訪客連結使用量（每條連結使用次數）
                </h4>
                {data.guestLinks.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">尚未建立訪客通行連結</p>
                ) : (
                  <div className="space-y-2">
                    {data.guestLinks.map((gl) => {
                      const pct = Math.max(4, Math.round((gl.useCount / maxGuestLink) * 100));
                      return (
                        <div key={gl.id} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-800 truncate inline-flex items-center gap-1.5">
                              <span className="truncate">{gl.label}</span>
                              <span className="px-1.5 py-px rounded bg-slate-200 text-slate-600 text-[9px] font-bold shrink-0">
                                {gl.status}
                              </span>
                            </span>
                            <span className="font-extrabold text-emerald-700 tabular-nums shrink-0">
                              {gl.useCount} 次
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200/80 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-emerald-500"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 5. 查詢清單加入次數（總數及熱門貨品） */}
              <section
                data-testid="analytics-inquiry-stats"
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5 text-sky-600" />
                    查詢清單加入次數
                  </h4>
                  <span
                    data-testid="analytics-inquiry-total"
                    className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[11px] font-extrabold tabular-nums"
                  >
                    累計 {data.inquiryStats.totalAdds} 次
                  </span>
                </div>
                {data.inquiryStats.topItems.length === 0 ? (
                  <p className="text-xs text-slate-400 py-2">暫無查詢清單加入記錄</p>
                ) : (
                  <div className="space-y-2">
                    {data.inquiryStats.topItems.map((it, idx) => {
                      const pct = Math.max(4, Math.round((it.count / maxInqItem) * 100));
                      return (
                        <div key={it.itemId} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-800 truncate">
                              #{idx + 1} {it.name}
                            </span>
                            <span className="font-extrabold text-sky-700 tabular-nums shrink-0">
                              {it.count} 次
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-200/80 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-sky-500"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <p
                data-testid="analytics-data-start-date"
                className="text-[11px] text-slate-400 text-center pb-1"
              >
                事件數據起始日期：{data.dataStartDate}（熱門貨品同時保留既有瀏覽次數作初始基準）
              </p>
            </>
          )}
        </div>

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}
