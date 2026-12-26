import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import AdminHeader from "@/components/AdminHeader";

const statusLabel: Record<string, string> = { pending_payment: "待付款", pending_confirmation: "待確認", active: "已開通", rejected: "已拒絕", disabled: "已停用" };

export default function AdminMarketIndexOrders() {
  const q = trpc.marketIndex.adminList.useQuery();
  const confirm = trpc.marketIndex.adminConfirm.useMutation({ onSuccess: () => q.refetch() });
  const reject = trpc.marketIndex.adminReject.useMutation({ onSuccess: () => q.refetch() });
  const disable = trpc.marketIndex.adminDisable.useMutation({ onSuccess: () => q.refetch() });
  const setFps = trpc.marketIndex.adminSetFps.useMutation({ onSuccess: () => q.refetch() });
  const [fpsInfo, setFpsInfo] = useState("");
  const [fpsQrUrl, setFpsQrUrl] = useState("");
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [grantTier, setGrantTier] = useState<"basic" | "pro">("basic");
  const [grantMonths, setGrantMonths] = useState(1);
  const [notice, setNotice] = useState("");
  const [extendDays, setExtendDays] = useState<0 | 7 | 14 | 21 | 30>(7);
  const [extendTarget, setExtendTarget] = useState<"all" | "user" | null>(null);
  const extendPreview = trpc.marketIndex.adminExtendPreview.useQuery({ days: extendDays, userId: extendTarget === "user" ? selectedUser?.id : undefined }, { enabled: extendTarget !== null && (extendTarget === "all" || !!selectedUser) });
  const extendExpiry = trpc.marketIndex.adminExtendExpiry.useMutation({ onSuccess: (r: any) => { setNotice(`已延續 ${r.users} 位用戶${r.days === 0 ? "永久使用" : `到期日 ${r.days} 日`}，新到期日 ${String(r.minNewExpiry || "").slice(0, 10)} 至 ${String(r.maxNewExpiry || "").slice(0, 10)}`); setExtendTarget(null); q.refetch(); usersQ.refetch(); } });
  const [confirmDisable, setConfirmDisable] = useState<{ label: string; action: () => void } | null>(null);
  const usersQ = trpc.marketIndex.adminSearchUsers.useQuery({ q: search }, { enabled: true });
  const grant = trpc.marketIndex.adminGrant.useMutation({ onSuccess: (r: any) => { setNotice(`已開通，到期日 ${String(r.expiresAt).slice(0, 10)}`); q.refetch(); usersQ.refetch(); } });
  const disableUser = trpc.marketIndex.adminDisableUser.useMutation({ onSuccess: () => { setNotice("已暫停訂閱，該用戶已降返免費版"); q.refetch(); usersQ.refetch(); } });
  useEffect(() => { if (q.data) { setFpsInfo(q.data.fpsInfo); setFpsQrUrl(q.data.fpsQrUrl); } }, [q.data?.fpsInfo, q.data?.fpsQrUrl]);
  return (
    <div className="min-h-screen bg-gray-50">
      <AdminHeader />
      <main className="max-w-3xl mx-auto p-4 space-y-4 pb-24">
        <h1 className="text-xl font-bold text-orange-600">市場行情指數訂閱訂單</h1>
        {notice && <div className="bg-green-50 border border-green-200 text-green-700 rounded-2xl px-4 py-3 text-sm font-bold">{notice}</div>}
        <section className="bg-white rounded-2xl p-4 space-y-3">
          <h2 className="font-bold">用戶管理（搜尋用戶開通／暫停訂閱）</h2>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="搜尋用戶名稱／電郵／電話／ID" className="w-full border rounded-xl p-2.5 text-sm" />
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {usersQ.data?.map((u: any) => (
              <button key={u.id} type="button" onClick={() => setSelectedUser(u)} className={`w-full text-left rounded-xl px-3 py-2 text-sm ${selectedUser?.id === u.id ? "bg-orange-50 border-2 border-orange-500" : "bg-gray-50 border border-gray-100"}`}>
                <span className="font-bold">{u.name || "（無名稱）"}</span> <span className="text-gray-500">ID {u.id}{u.email ? ` · ${u.email}` : ""}{u.phone ? ` · ${u.phone}` : ""}</span>
                {u.subTier ? <span className="ml-2 text-green-600 font-bold">{u.subTier === "pro" ? "進階版" : "基本版"}至 {String(u.subExpiresAt).slice(0, 10)}</span> : <span className="ml-2 text-gray-400">免費版</span>}
              </button>
            ))}
            {usersQ.data?.length === 0 && <p className="text-gray-400 text-sm">搵唔到用戶</p>}
          </div>
          {selectedUser && (
            <div className="border border-orange-200 bg-orange-50/50 rounded-2xl p-3 space-y-3 text-sm">
              <p>已選用戶：<b>{selectedUser.name || ""}（ID {selectedUser.id}）</b></p>
              <div className="flex flex-wrap gap-2 items-center">
                <button type="button" onClick={() => setGrantTier("basic")} className={`rounded-full px-4 py-2 font-bold ${grantTier === "basic" ? "bg-orange-500 text-white" : "bg-white text-orange-600 border border-orange-300"}`}>基本版{grantTier === "basic" ? " ✓" : ""}</button>
                <button type="button" onClick={() => setGrantTier("pro")} className={`rounded-full px-4 py-2 font-bold ${grantTier === "pro" ? "bg-orange-500 text-white" : "bg-white text-orange-600 border border-orange-300"}`}>進階版{grantTier === "pro" ? " ✓" : ""}</button>
                <select value={grantMonths} onChange={e => setGrantMonths(Number(e.target.value))} className="border rounded-full px-3 py-2 bg-white">
                  <option value={1}>1 個月</option><option value={3}>3 個月</option><option value={6}>6 個月</option><option value={12}>12 個月</option><option value={14}>14 個月</option>
                </select>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={grant.isPending} onClick={() => grant.mutate({ userId: selectedUser.id, tier: grantTier, months: grantMonths })} className="bg-green-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2.5">開通訂閱</button>
                <button type="button" disabled={disableUser.isPending} onClick={() => setConfirmDisable({ label: `${selectedUser.name || ""}（ID ${selectedUser.id}）`, action: () => disableUser.mutate({ userId: selectedUser.id }) })} className="bg-red-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2.5">暫停訂閱</button>
              </div>
            </div>
          )}
        </section>
      <section className="bg-white rounded-2xl border p-4 space-y-3">
        <h2 className="font-bold">延續到期日</h2>
        <div className="flex flex-wrap gap-2 items-center text-sm">
          {([7, 14, 21, 30, 0] as const).map((d) => (<button key={d} type="button" onClick={() => setExtendDays(d)} className={`rounded-full px-4 py-2 font-bold ${extendDays === d ? "bg-orange-500 text-white" : "bg-white text-orange-600 border border-orange-300"}`}>{d === 0 ? "永久使用" : d === 30 ? "一個月" : `${d / 7} 個星期`}</button>))}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => setExtendTarget("all")} className="bg-orange-500 text-white rounded-full px-4 py-2 font-bold">一鍵延續所有訂閱用戶</button>
          <button type="button" disabled={!selectedUser} onClick={() => setExtendTarget("user")} className="bg-white text-orange-600 border border-orange-300 rounded-full px-4 py-2 font-bold disabled:opacity-40">延續已選用戶{selectedUser ? `（${selectedUser.name || ""} ID ${selectedUser.id}）` : "（先搜尋揀用戶）"}</button>
        </div>
      </section>

        <section className="bg-white rounded-2xl p-4 space-y-2">
          <h2 className="font-bold">FPS 收款資料（顯示俾付款用戶）</h2>
          <textarea value={fpsInfo} onChange={e => setFpsInfo(e.target.value)} rows={3} placeholder="例如：轉數快識別碼 / 電話 / 電郵，收款人名稱" className="w-full border rounded-xl p-2 text-sm" />
          <input value={fpsQrUrl} onChange={e => setFpsQrUrl(e.target.value)} placeholder="FPS 收款碼圖片網址（可留空）" className="w-full border rounded-xl p-2 text-sm" />
          <button type="button" disabled={setFps.isPending} onClick={async () => { await setFps.mutateAsync({ fpsInfo, fpsQrUrl }); setSaved(true); }} className="bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2 text-sm">儲存收款資料</button>
          {saved && <span className="ml-2 text-green-600 text-sm">已儲存</span>}
        </section>
        {q.isLoading && <p>載入中…</p>}
        {q.error && <p className="text-red-600">無法載入訂單：{q.error.message}</p>}
        {q.data?.orders.length === 0 && <p className="text-gray-500">暫時未有訂閱訂單。</p>}
        {q.data?.orders.map((o: any) => (
          <section key={o.id} className="bg-white rounded-2xl p-4 space-y-1 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">{o.orderNo}</span>
              <span className="flex items-center gap-2">
                <span className="font-bold text-orange-600">{statusLabel[o.status] || o.status}{o.status === "active" ? `（${o.tier === "pro" ? "進階版" : "基本版"}）` : ""}</span>
                {o.status === "active" && <button type="button" disabled={disable.isPending} onClick={() => setConfirmDisable({ label: `${o.userName || ""}（訂單 ${o.orderNo}）`, action: () => disable.mutate({ id: o.id }) })} className="bg-red-600 disabled:opacity-50 text-white font-bold rounded-full px-4 py-1.5 text-xs">停用訂閱</button>}
              </span>
            </div>
            <p>用戶：{o.userName || ""} {o.userEmail ? `(${o.userEmail})` : ""} · ID {o.userId}</p>
            <p>計劃：{o.tier === "pro" ? "進階版" : "基本版"}{o.plan === "yearly" ? "年費" : "月費"} · 金額 HK${o.amount}</p>
            <p>建立：{o.createdAt ? o.createdAt.slice(0, 10) : ""}{o.expiresAt ? ` · 到期日 ${o.expiresAt.slice(0, 10)}` : ""}</p>
            {o.proofImageUrl && <a href={o.proofImageUrl} target="_blank" rel="noreferrer"><img src={o.proofImageUrl} alt="付款截圖" className="max-h-56 rounded-xl border" /></a>}
            {(o.status === "pending_confirmation" || o.status === "pending_payment" || o.status === "disabled" || o.status === "rejected") && (
              <div className="flex gap-2 pt-2">
                <button type="button" disabled={confirm.isPending} onClick={() => confirm.mutate({ id: o.id })} className="bg-green-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2">批准開通</button>
                {(o.status === "pending_confirmation" || o.status === "pending_payment") && <button type="button" disabled={reject.isPending} onClick={() => reject.mutate({ id: o.id })} className="bg-gray-100 disabled:opacity-50 text-gray-600 font-bold rounded-full px-5 py-2">拒絕</button>}
              </div>
            )}
          </section>
        ))}
      </main>
            {extendTarget && (
        <div className="fixed inset-0 z-[90] bg-black/50 flex items-center justify-center p-4" role="dialog" aria-label="確認延續到期日">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-3 text-sm">
            <h3 className="font-bold text-base">確認延續到期日</h3>
            {extendPreview.isLoading ? <p>載入中...</p> : extendPreview.data ? (<>
              <p>影響用戶數：<b>{extendPreview.data.users}</b> 位（{extendPreview.data.orders} 張有效訂閱）</p>
              <p>延續日數：<b>{extendDays === 0 ? "永久使用" : extendDays === 30 ? "一個月（30 日）" : `${extendDays / 7} 個星期（${extendDays} 日）`}</b></p>
              <p>新到期日：<b>{String(extendPreview.data.minNewExpiry || "").slice(0, 10)}{extendPreview.data.minNewExpiry !== extendPreview.data.maxNewExpiry ? ` 至 ${String(extendPreview.data.maxNewExpiry || "").slice(0, 10)}` : ""}</b></p>
            </>) : <p className="text-red-600">未能載入預覽，請取消再試。</p>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setExtendTarget(null)} className="rounded-full px-4 py-2 border font-bold">取消</button>
              <button type="button" disabled={!extendPreview.data?.users || extendExpiry.isPending} onClick={() => extendExpiry.mutate({ days: extendDays, userId: extendTarget === "user" ? selectedUser?.id : undefined })} className="bg-orange-500 text-white rounded-full px-4 py-2 font-bold disabled:opacity-40">確認延續</button>
            </div>
          </div>
        </div>
      )}
      {confirmDisable && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 px-6" onClick={() => setConfirmDisable(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 text-center shadow-xl" onClick={e => e.stopPropagation()}>
            <p className="text-3xl mb-2">⚠️</p>
            <p className="font-bold text-lg">停用訂閱？</p>
            <p className="text-sm text-gray-600 mt-2">停用 {confirmDisable.label} 嘅訂閱後，該用戶即降返免費版。</p>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => setConfirmDisable(null)} className="flex-1 bg-gray-100 text-gray-600 font-bold rounded-full py-2.5">取消</button>
              <button type="button" onClick={() => { confirmDisable.action(); setConfirmDisable(null); }} className="flex-1 bg-red-600 text-white font-bold rounded-full py-2.5">確認停用</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
