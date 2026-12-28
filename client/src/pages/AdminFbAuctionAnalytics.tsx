import { useState } from "react";
import { trpc } from "@/lib/trpc";
import AdminHeader from "@/components/AdminHeader";

function currentMonthHkt(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  return `${y}-${m}`;
}

export default function AdminFbAuctionAnalytics() {
  const [month, setMonth] = useState(currentMonthHkt());
  const q = trpc.fbAnalytics.monthlyStats.useQuery({ month });
  const d: any = q.data;

  const downloadCsv = () => {
    if (!d?.csv) return;
    const blob = new Blob([d.csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fb-user-participation-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <AdminHeader />
      <main className="max-w-3xl mx-auto p-4 space-y-4 pb-24">
        <h1 className="text-xl font-bold text-orange-600">FB用户參與度數據</h1>
        <p className="text-sm text-gray-500">
          Facebook 拍賣出價數據，只限管理員後台，唔公開。排名以有效出價總次數計，同一帖多次逐次計；同分先比得標次數，再比參與帖數。每月頭三位安排禮品。
        </p>
        <section className="bg-white rounded-2xl p-4 flex flex-wrap items-center gap-3">
          <label className="text-sm font-bold">月份</label>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)}
            className="border rounded-xl px-3 py-2 text-sm" />
          <button type="button" onClick={downloadCsv} disabled={!d}
            className="bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2 text-sm">
            匯出 CSV
          </button>
          {q.isLoading && <span className="text-sm text-gray-400">載入中…</span>}
          {q.error && <span className="text-sm text-red-600">{q.error.message}</span>}
        </section>

        {d && (
          <>
            <section className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              {[
                ["結標帖", d.totals.posts], ["成交", d.totals.sold], ["流拍", d.totals.unsold],
                ["有效出價", d.totals.validBids], ["出價用戶", d.totals.bidders],
              ].map(([label, v]: any) => (
                <div key={label} className="bg-white rounded-2xl p-3">
                  <div className="text-2xl font-bold text-orange-600">{v}</div>
                  <div className="text-xs text-gray-500">{label}</div>
                </div>
              ))}
            </section>

            <section className="bg-white rounded-2xl p-4 space-y-2">
              <h2 className="font-bold">{month} 出價頭十位（頭三位送禮）</h2>
              {d.ranking.length === 0 && <p className="text-sm text-gray-400">呢個月未有入庫嘅有效出價。</p>}
              {d.ranking.map((r: any, i: number) => (
                <div key={r.bidderKey}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm ${i < 3 ? "bg-orange-50 border border-orange-200" : "bg-gray-50"}`}>
                  <span className="font-bold w-8">{i + 1}{i < 3 ? " 🎁" : ""}</span>
                  <span className="font-bold flex-1 break-all">{r.displayName}</span>
                  <span>{r.validBidCount} 次</span>
                  <span className="text-gray-500">{r.postsParticipated} 帖</span>
                  <span className="text-gray-500">得標 {r.wins}</span>
                </div>
              ))}
            </section>

            <section className="bg-white rounded-2xl p-4 space-y-2">
              <h2 className="font-bold">最近入庫拍賣帖</h2>
              {d.recentPosts.length === 0 && <p className="text-sm text-gray-400">未有入庫紀錄。</p>}
              {d.recentPosts.map((p: any) => (
                <div key={p.postId} className="rounded-xl bg-gray-50 px-3 py-2 text-sm">
                  <div className="font-bold break-all">{p.item}</div>
                  <div className="text-gray-500">
                    {p.status === "sold" ? `成交 ${p.winner ?? ""} $${p.finalPrice ?? ""}` : p.status === "unsold" ? "流拍" : p.status}
                    {" · "}有效出價 {p.validBids} 次
                    {p.endsAt ? ` · 結標 ${String(p.endsAt).slice(0, 16)}` : ""}
                  </div>
                  {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="text-orange-600 break-all">{p.url}</a>}
                </div>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
