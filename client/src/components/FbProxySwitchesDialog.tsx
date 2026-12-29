import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
 * 拍賣列表頁（所有拍賣）篩選行旁嘅商戶專用「FB代理出價開關」掣
 * （Yee 2026-12-29 14:44 HKT）：撳開彈出畫面，可以全部開／全部關，
 * 亦可以逐帖開關。只俾登入商戶（擁有 FB 展示帖）或管理員見到，
 * 一般用戶／訪客永遠唔會見到。後端 merchantProxyStates/setGlobal/
 * setCampaign 再驗證商戶身分同帖主。
 */
export default function FbProxySwitchesDialog({
  auctions,
  currentUserId,
  isAdmin,
}: {
  auctions: any[];
  currentUserId?: number | null;
  isAdmin?: boolean;
}) {
  const ownsDisplayPost = !!currentUserId && (auctions || []).some(
    (a: any) => a.isDisplayOnly && a.createdBy === currentUserId,
  );
  const visible = !!isAdmin || ownsDisplayPost;
  const [open, setOpen] = useState(false);
  const [confirmGlobal, setConfirmGlobal] = useState<boolean | null>(null);
  const utils = trpc.useUtils();
  const states = trpc.fbProxy.merchantProxyStates.useQuery(undefined, {
    enabled: visible && open,
    refetchInterval: open ? 15000 : false,
    refetchIntervalInBackground: true,
  });
  const invalidate = () => {
    utils.fbProxy.merchantProxyStates.invalidate();
    utils.fbProxy.merchantView.invalidate();
    utils.fbProxy.publicState.invalidate();
    utils.auctions.list.invalidate();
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

  if (!visible) return null;
  const globalEnabled = states.data?.globalEnabled ?? true;
  const posts = states.data?.posts ?? [];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 flex items-center gap-1.5 rounded-full px-3 h-8 shadow-sm transition-all active:scale-95 text-xs font-bold"
        aria-label="FB代理出價開關（商戶）"
      >
        🔥 FB代理出價開關
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>FB代理出價開關</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={globalEnabled ? "bg-red-600 text-white" : "bg-gray-500 text-white"}>
              {globalEnabled ? "全部開緊" : "全部關閉（暫停）"}
            </Badge>
            <span className="flex-1" />
            <Button
              size="sm"
              variant={globalEnabled ? "outline" : "default"}
              disabled={setGlobal.isPending || states.isLoading}
              onClick={() => setConfirmGlobal(!globalEnabled)}
            >
              {globalEnabled ? "全部關" : "全部開"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            每帖 Facebook 拍賣預設開代理出價；下面每帖可以自己開關。全部關會即刻暫停所有帖嘅新登記同自動追價，已執行嘅價錢仍然有效；全部開只解除全域暫停，你逐帖關閉嘅帖會維持關閉。
          </p>
          <div className="divide-y">
            {states.isLoading && <p className="py-2 text-sm">載入中…</p>}
            {states.error && <p className="py-2 text-sm text-red-600">{states.error.message}</p>}
            {posts.map((p: any) => {
              const perPostEnabled = p.perPostEnabled ?? true;
              return (
                <div key={p.auctionId} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">#{p.auctionId} {p.title}</div>
                    {(p.registrantCount ?? 0) > 0 && (
                      <div className="text-xs text-red-600">🔥 {p.registrantCount}人登記</div>
                    )}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {!globalEnabled ? "全域暫停" : perPostEnabled ? "開" : "已關"}
                  </span>
                  <Switch
                    checked={perPostEnabled}
                    disabled={setCampaign.isPending}
                    aria-label={`代理出價開關 ${p.title}`}
                    onCheckedChange={(checked) => setCampaign.mutate({ auctionId: p.auctionId, enabled: checked })}
                  />
                </div>
              );
            })}
            {!states.isLoading && !states.error && posts.length === 0 && (
              <p className="py-2 text-sm text-muted-foreground">暫時未有 Facebook 展示帖</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmGlobal != null} onOpenChange={(o) => !o && setConfirmGlobal(null)}>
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
    </>
  );
}
