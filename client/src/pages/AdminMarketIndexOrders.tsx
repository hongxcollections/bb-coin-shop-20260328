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
  useEffect(() => { if (q.data) { setFpsInfo(q.data.fpsInfo); setFpsQrUrl(q.data.fpsQrUrl); } }, [q.data?.fpsInfo, q.data?.fpsQrUrl]);
  return (
    <div className="min-h-screen bg-gray-50">
      <AdminHeader />
      <main className="max-w-3xl mx-auto p-4 space-y-4">
        <h1 className="text-xl font-bold text-orange-600">市場行情指數訂閱訂單</h1>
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
            <div className="flex justify-between font-bold"><span>{o.orderNo}</span><span className="text-orange-600">{statusLabel[o.status] || o.status}</span></div>
            <p>用戶：{o.userName || ""} {o.userEmail ? `(${o.userEmail})` : ""} · ID {o.userId}</p>
            <p>計劃：基本版{o.plan === "yearly" ? "年費" : "月費（首月）"} · 金額 HK${o.amount}</p>
            <p>建立：{o.createdAt ? o.createdAt.slice(0, 10) : ""}{o.expiresAt ? ` · 到期日 ${o.expiresAt.slice(0, 10)}` : ""}</p>
            {o.proofImageUrl && <a href={o.proofImageUrl} target="_blank" rel="noreferrer"><img src={o.proofImageUrl} alt="付款截圖" className="max-h-56 rounded-xl border" /></a>}
            {(o.status === "pending_confirmation" || o.status === "pending_payment") && (
              <div className="flex gap-2 pt-2">
                <button type="button" disabled={confirm.isPending} onClick={() => confirm.mutate({ id: o.id })} className="bg-green-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2">批准開通</button>
                <button type="button" disabled={reject.isPending} onClick={() => reject.mutate({ id: o.id })} className="bg-gray-100 disabled:opacity-50 text-gray-600 font-bold rounded-full px-5 py-2">拒絕</button>
              </div>
            )}
            {o.status === "active" && (
              <div className="flex gap-2 pt-2">
                <button type="button" disabled={disable.isPending} onClick={() => { if (window.confirm("停用此用戶訂閱？停用後即降返免費版。")) disable.mutate({ id: o.id }); }} className="bg-red-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2">停用訂閱</button>
              </div>
            )}
            {(o.status === "disabled" || o.status === "rejected") && (
              <div className="flex gap-2 pt-2">
                <button type="button" disabled={confirm.isPending} onClick={() => confirm.mutate({ id: o.id })} className="bg-green-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2">批准開通</button>
              </div>
            )}
          </section>
        ))}
      </main>
    </div>
  );
}
