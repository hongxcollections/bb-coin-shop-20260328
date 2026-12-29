import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";

/**
 * 商戶後台拍賣頁：Facebook 代理出價開關（Yee 2026-12-29 全開設計）。
 * 頂部一掣全部開／全部關；每帖一行有自己嘅開關。
 * 全部關＝全域暫停（停新登記同追價，已執行價保留）；
 * 全部開只解除全域暫停，逐帖關閉嘅帖維持關閉，唔會自動開返。
 */
export default function FbProxyMerchantPanel({ auctions }: { auctions: any[] }) {
  const displayItems = (auctions || []).filter((a: any) => a.isDisplayOnly);
  const [auctionId, setAuctionId] = useState<number | null>(null);
  const [confirmGlobal, setConfirmGlobal] = useState<boolean | null>(null);
  const utils = trpc.useUtils();
  const states = trpc.fbProxy.merchantProxyStates.useQuery(undefined, {
    refetchInterval: 15000,
    refetchIntervalInBackground: true,
  });
  const view = trpc.fbProxy.merchantView.useQuery(
    { auctionId: auctionId ?? 0 },
    { enabled: auctionId != null },
  );
  const invalidate = () => {
    utils.fbProxy.merchantProxyStates.invalidate();
    utils.fbProxy.merchantView.invalidate();
    utils.fbProxy.publicState.invalidate();
  };
  const setCampaign = trpc.fbProxy.setCampaign.useMutation({
    onSuccess: (r) => {
      toast.success(r.enabled ? "呢帖代理出價已開" : "呢帖代理出價已關（已執行價保留）");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const setGlobal = trpc.fbProxy.setGlobal.useMutation({
    onSuccess: (r) => {
      toast.success(r.globalEnabled ? "代理出價已全部開（逐帖關閉嘅帖維持關閉）" : "代理出價已全部關（全域暫停）");
      setConfirmGlobal(null);
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  if (displayItems.length === 0 && !states.data) return null;
  const globalEnabled = states.data?.globalEnabled ?? true;
  const stateById = new Map((states.data?.posts ?? []).map((p: any) => [p.auctionId, p]));
  const rows = displayItems.length
    ? displayItems.map((a: any) => ({ id: a.id, title: a.title, ...(stateById.get(a.id) ?? {}) }))
    : (states.data?.posts ?? []).map((p: any) => ({ id: p.auctionId, title: p.title, ...p }));

  return (
    <section className="mt-6 rounded-xl border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-base font-bold">Facebook 代理出價</h2>
        <Badge className={globalEnabled ? "bg-red-600 text-white" : "bg-gray-500 text-white"}>
          {globalEnabled ? "全部開緊" : "全部關閉（暫停）"}
        </Badge>
        <Button
          size="sm"
          variant={globalEnabled ? "outline" : "default"}
          disabled={setGlobal.isPending || states.isLoading}
          onClick={() => setConfirmGlobal(!globalEnabled)}
        >
          {globalEnabled ? "全部關" : "全部開"}
        </Button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        每帖 Facebook 拍賣預設開代理出價；下面每帖可以自己開關。全部關會即刻暫停所有帖嘅新登記同自動追價，已執行嘅價錢仍然有效；全部開只解除全域暫停，你逐帖關閉嘅帖會維持關閉。
      </p>

      <div className="mt-3 divide-y">
        {rows.map((a: any) => {
          const perPostEnabled = a.perPostEnabled ?? true;
          const state = a.state ?? (globalEnabled && perPostEnabled ? "enabled" : "disabled");
          return (
            <div key={a.id} className="flex items-center gap-2 py-2">
              <button
                className="min-w-0 flex-1 truncate text-left text-sm underline-offset-2 hover:underline"
                onClick={() => setAuctionId(auctionId === a.id ? null : a.id)}
              >
                #{a.id} {a.title}
                {(a.registrantCount ?? 0) > 0 && (
                  <span className="ml-1 text-xs text-red-600">🔥 {a.registrantCount}人登記</span>
                )}
              </button>
              <span className="shrink-0 text-xs text-muted-foreground">
                {!globalEnabled ? "全域暫停" : perPostEnabled ? "開" : "已關"}
              </span>
              <Switch
                checked={perPostEnabled}
                disabled={setCampaign.isPending}
                aria-label={`代理出價開關 ${a.title}`}
                onCheckedChange={(checked) => setCampaign.mutate({ auctionId: a.id, enabled: checked })}
              />
            </div>
          );
        })}
        {rows.length === 0 && <p className="py-2 text-sm text-muted-foreground">暫時未有 Facebook 展示帖</p>}
      </div>

      {auctionId != null && (
        <div className="mt-4 space-y-3">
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
                    {view.data.identityChanges.map((e: any) => (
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
                  {view.data.events.map((e: any) => (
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

      <AlertDialog open={confirmGlobal != null} onOpenChange={(open) => !open && setConfirmGlobal(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmGlobal ? "全部開代理出價？" : "全部關代理出價？"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmGlobal
                ? "解除全域暫停，所有帖恢復代理登記同自動追價；你逐帖關閉嘅帖會維持關閉，唔會自動開返。"
                : "即刻暫停所有帖嘅代理新登記、修改同自動追價；已執行嘅代理價錢仍然有效，Facebook 帖照常人手出價。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={setGlobal.isPending}
              onClick={() => confirmGlobal != null && setGlobal.mutate({ enabled: confirmGlobal })}
            >
              {confirmGlobal ? "全部開" : "全部關"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
