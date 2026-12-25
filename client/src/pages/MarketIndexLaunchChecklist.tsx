import Header from "@/components/Header";
import { trpc } from "@/lib/trpc";
import { Link } from "wouter";
import { ArrowLeft, CheckCircle2, CircleDashed, ExternalLink } from "lucide-react";

const featureReadiness = [
  {
    title: "成交價格走勢圖",
    detail: "本地邊界測試涵蓋零單、單筆、同日及缺日期；UAT 頁面與 bundle 驗證後，圓點 hover／手機點按仍待真人確認。",
  },
  {
    title: "登入用戶收藏及新成交",
    detail: "收藏以登入用戶 ID 分開存於本機瀏覽器；自動邏輯有測試。跨裝置同步未提供，登入真人驗收待做。",
  },
  {
    title: "行情關鍵字搜尋",
    detail: "已加入查詢解析及「大頭63」等單元測試；真人按鈕操作待 UAT 核對。",
  },
  {
    title: "行情分享 PNG",
    detail: "已加入 Canvas PNG、檔案分享及下載後備；真人分享／下載流程待 UAT 瀏覽器核對。",
  },
  {
    title: "本上線準備清單",
    detail: "條款與客服連結沿用現有網站入口；FPS 狀態由現有行情付款設定唯讀判斷。",
  },
];

export default function MarketIndexLaunchChecklist() {
  const payment = trpc.marketIndex.paymentReadiness.useQuery(undefined, {
    staleTime: 30_000,
    retry: 1,
  });
  const fpsStatus = payment.isLoading
    ? "讀取中"
    : payment.isError
      ? "FPS 收款未填／待填（目前無法讀取現有設定）"
      : payment.data?.fpsConfigured
        ? "已讀到 FPS 收款設定（不顯示收款資料）"
        : "FPS 收款未填／待填";

  return (
    <div className="min-h-screen bg-[#fff8f1]">
      <Header />
      <main className="max-w-3xl mx-auto px-4 pt-5 pb-28 space-y-4">
        <Link href="/market-index" className="inline-flex items-center gap-2 text-sm text-orange-700 hover:underline" data-testid="link-back-market-index">
          <ArrowLeft className="w-4 h-4" />返回市場行情指數
        </Link>
        <section className="rounded-2xl border border-orange-100 bg-white p-5 sm:p-7 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-orange-600">hongxcollections</p>
          <h1 className="mt-1 text-2xl font-extrabold text-gray-900">正式上線準備清單</h1>
          <p className="mt-2 text-sm text-gray-600">
            只列出現有資料可以核對的項目；未完成真人驗收的功能不會標記為通過。
          </p>
        </section>

        <section className="rounded-2xl border border-orange-100 bg-white p-5 space-y-3">
          <h2 className="text-lg font-bold text-gray-900">收款、條款及客服</h2>
          <div className={`rounded-xl border px-4 py-3 text-sm ${payment.data?.fpsConfigured ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-900"}`} data-testid="status-fps-readiness">
            <span className="font-bold">FPS 收款：</span>{fpsStatus}
          </div>
          <a href="/terms" className="flex items-center justify-between rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-800 hover:border-orange-300" data-testid="link-existing-terms">
            <span>服務條款</span><ExternalLink className="w-4 h-4" />
          </a>
          <a href="https://wa.me/85297927793" target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-green-800 hover:bg-green-100" data-testid="link-existing-whatsapp">
            <span>WhatsApp 客服 · +852 9792 7793</span><ExternalLink className="w-4 h-4" />
          </a>
        </section>

        <section className="rounded-2xl border border-orange-100 bg-white p-5 space-y-3">
          <h2 className="text-lg font-bold text-gray-900">今次五項功能驗證狀態</h2>
          <ul className="space-y-3">
            {featureReadiness.map((item, index) => (
              <li key={item.title} className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3" data-testid={`readiness-item-${index + 1}`}>
                {index === 0 || index === 2 ? <CheckCircle2 className="mt-0.5 w-5 h-5 shrink-0 text-green-600" /> : <CircleDashed className="mt-0.5 w-5 h-5 shrink-0 text-amber-600" />}
                <div>
                  <p className="font-semibold text-gray-900">{item.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-gray-600">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-relaxed text-gray-500">
            綠色只代表已完成本地自動測試；它不代表已完成登入真人 UAT 或 Production 驗收。
          </p>
        </section>
      </main>
    </div>
  );
}
