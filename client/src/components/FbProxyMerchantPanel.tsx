import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

/**
 * 商戶後台：Facebook 代理出價（一帖試驗）。
 * 睇到登記人、Facebook 名、上限、狀態、執行紀錄；查閱會留紀錄；唔可以改用戶上限。
 */
export default function FbProxyMerchantPanel({ auctions }: { auctions: any[] }) {
  const displayItems = (auctions || []).filter((a: any) => a.isDisplayOnly);
  const [auctionId, setAuctionId] = useState<number | null>(null);
  const utils = trpc.useUtils();
  const view = trpc.fbProxy.merchantView.useQuery(
    { auctionId: auctionId ?? 0 },
    { enabled: auctionId != null },
  );
  const setCampaign = trpc.fbProxy.setCampaign.useMutation({
    onSuccess: (r) => {
      toast.success(r.enabled ? "代理出價已開通（只限呢帖）" : "代理出價已停用");
      utils.fbProxy.merchantView.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  if (displayItems.length === 0) return null;
  return (
    <section className="mt-6 rounded-xl border p-4">
      <h2 className="text-base font-bold">Facebook 代理出價（試驗）</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        只可以開指定一帖；公開只顯示登記人數，後台睇到上限，查閱會留紀錄，你唔可以改用戶上限。
      </p>
      <div className="mt-3 space-y-2">
        {displayItems.map((a: any) => (
          <div key={a.id} className="flex items-center gap-2">
            <button
              className="min-w-0 flex-1 truncate text-left text-sm underline-offset-2 hover:underline"
              onClick={() => setAuctionId(a.id)}
            >
              #{a.id} {a.title}
            </button>
            {auctionId === a.id && view.data && (
              <Badge className={view.data.enabled ? "bg-red-600 text-white" : "bg-gray-400 text-white"}>
                {view.data.enabled ? "🔥 代理競投中" : "未開通"}
              </Badge>
            )}
          </div>
        ))}
      </div>

      {auctionId != null && (
        <div className="mt-4 space-y-3">
          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={setCampaign.isPending}
              onClick={() => setCampaign.mutate({ auctionId, enabled: true })}
            >
              開通呢帖代理
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              disabled={setCampaign.isPending}
              onClick={() => setCampaign.mutate({ auctionId, enabled: false })}
            >
              一鍵停用
            </Button>
          </div>
          {view.isLoading ? (
            <p className="text-sm">載入中…</p>
          ) : view.data ? (
            <>
              <div className="space-y-2">
                {view.data.registrations.length === 0 && <p className="text-sm text-muted-foreground">暫時未有人登記代理</p>}
                {view.data.registrations.map((r) => (
                  <div key={r.id} className="rounded-lg bg-muted/60 p-3 text-sm">
                    <div className="font-semibold">{r.facebookName}{r.phone ? <span className="ml-2 text-xs font-normal text-muted-foreground">{r.phone}</span> : null}</div>
                    <div>
                      上限 ${r.maxAmount}｜{r.status === "active" ? "生效中" : "已取消"}
                      {r.executedPrice ? `｜已執行 $${r.executedPrice}` : r.used ? "｜已使用" : "｜未使用"}
                    </div>
                    <div className="text-xs text-muted-foreground">登記／改價：{new Date(r.priorityAt).toLocaleString("zh-HK")}</div>
                  </div>
                ))}
              </div>
              {view.data.identityChanges?.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">綁定／改名／取消綁定紀錄</summary>
                  <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {view.data.identityChanges.map((e) => (
                      <div key={e.id}>
                        {new Date(e.createdAt).toLocaleString("zh-HK")}｜{e.type === "identity_username_changed" ? "修改用戶名" : e.type === "identity_unbound" ? "取消綁定" : "綁定"}｜{e.detail ?? ""}
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <details>
                <summary className="cursor-pointer text-sm font-medium">執行紀錄</summary>
                <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {view.data.events.map((e) => (
                    <div key={e.id}>
                      {new Date(e.createdAt).toLocaleString("zh-HK")}｜{e.type}
                      {e.detail ? `｜${e.detail}` : ""}
                    </div>
                  ))}
                </div>
              </details>
            </>
          ) : (
            <p className="text-sm text-red-600">{view.error?.message}</p>
          )}
        </div>
      )}
    </section>
  );
}
