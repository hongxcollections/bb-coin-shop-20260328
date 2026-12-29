import { useEffect, useState } from "react";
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
  // 彈窗開住時鎖死背景頁（Yee 2026-12-29：手指上下拉只郁彈窗入面清單，
  // 後面背景唔准轉動）。同 VirtualShopIntroSheet 同一套鎖法：body fixed
  // 定住原本捲動位置，關閉時無跳位還原；清單本身 overscroll contain，
  // 拉到頂／底都唔會傳去背景。
  useEffect(() => {
    if (!open) return;
    const savedScrollY =
      window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    const html = document.documentElement;
    const body = document.body;
    const prev = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
    };
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    body.style.position = "fixed";
    body.style.top = `-${savedScrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    return () => {
      html.style.overflow = prev.htmlOverflow;
      html.style.overscrollBehavior = prev.htmlOverscroll;
      body.style.overflow = prev.bodyOverflow;
      body.style.overscrollBehavior = prev.bodyOverscroll;
      body.style.position = prev.bodyPosition;
      body.style.top = prev.bodyTop;
      body.style.left = prev.bodyLeft;
      body.style.right = prev.bodyRight;
      body.style.width = prev.bodyWidth;
      window.scrollTo({ top: savedScrollY, left: 0, behavior: "instant" as ScrollBehavior });
    };
  }, [open]);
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
  // 只顯示現有（未結標）拍賣：已結束/成交/流拍唔展示（後端已過濾，呢度再防一層）
  const posts = (states.data?.posts ?? []).filter((p: any) => {
    const ended = ["sold", "unsold", "ended", "closed", "cancelled"].includes(p.status);
    const past = p.endTime && new Date(p.endTime).getTime() <= Date.now();
    return !ended && !past;
  });
  const onCount = posts.filter((p: any) => (p.perPostEnabled ?? true)).length;
  const offCount = posts.length - onCount;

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
        <DialogContent
          style={{
            width: "min(420px, calc(100vw - 24px))",
            maxWidth: "min(420px, calc(100vw - 24px))",
            boxSizing: "border-box",
            overflow: "hidden",
            overscrollBehavior: "contain",
            maxHeight: "90dvh",
            padding: 16,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <DialogHeader style={{ minWidth: 0, width: "100%", flexShrink: 0 }}>
            <DialogTitle style={{ fontSize: 16, textAlign: "left" }}>FB代理出價開關</DialogTitle>
          </DialogHeader>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, minWidth: 0, width: "100%", marginTop: 12, flexShrink: 0 }}>
            <Badge className={globalEnabled ? "bg-red-600 text-white" : "bg-gray-500 text-white"}>
              {globalEnabled ? "全部開緊" : "全部關閉（暫停）"}
            </Badge>
            <span style={{ fontSize: 10, fontWeight: 700 }}>開：{onCount}｜關：{offCount}</span>
            <span style={{ flex: 1 }} />
            <Button
              size="sm"
              variant={globalEnabled ? "outline" : "default"}
              disabled={setGlobal.isPending || states.isLoading}
              onClick={() => setConfirmGlobal(!globalEnabled)}
            >
              {globalEnabled ? "全部關" : "全部開"}
            </Button>
          </div>
          <p style={{ fontSize: 10, lineHeight: "20px", wordBreak: "break-word", minWidth: 0, width: "100%", marginTop: 12, flexShrink: 0 }} className="text-muted-foreground">
            每帖 Facebook 拍賣預設開代理出價；下面每帖可以自己開關。全部關會即刻暫停所有帖嘅新登記同自動追價，已執行嘅價錢仍然有效；全部開只解除全域暫停，你逐帖關閉嘅帖會維持關閉。
          </p>
          <div className="divide-y" style={{ minWidth: 0, width: "100%", marginTop: 8, flex: "1 1 auto", minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", touchAction: "pan-y" }}>
            {states.isLoading && <p style={{ fontSize: 10, padding: "8px 0" }}>載入中…</p>}
            {states.error && <p style={{ fontSize: 10, padding: "8px 0" }} className="text-red-600">{states.error.message}</p>}
            {posts.map((p: any) => {
              const perPostEnabled = p.perPostEnabled ?? true;
              return (
                <div
                  key={p.auctionId}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "minmax(0,1fr) auto auto",
                    alignItems: "center",
                    gap: 8,
                    width: "100%",
                    minWidth: 0,
                    boxSizing: "border-box",
                    padding: "8px 0",
                  }}
                >
                  <div style={{ minWidth: 0, overflow: "hidden" }}>
                    <div style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 10, lineHeight: "16px" }}>#{p.auctionId} {p.title}</div>
                    {(p.registrantCount ?? 0) > 0 && (
                      <div style={{ fontSize: 10, lineHeight: "16px" }} className="text-red-600">🔥 {p.registrantCount}人登記</div>
                    )}
                  </div>
                  <span style={{ fontSize: 10, whiteSpace: "nowrap" }} className="text-muted-foreground">
                    {!globalEnabled ? "全域暫停" : perPostEnabled ? "開" : "已關"}
                  </span>
                  <Switch
                    style={{ flexShrink: 0 }}
                    checked={perPostEnabled}
                    disabled={setCampaign.isPending}
                    aria-label={`代理出價開關 ${p.title}`}
                    onCheckedChange={(checked) => setCampaign.mutate({ auctionId: p.auctionId, enabled: checked })}
                  />
                </div>
              );
            })}
            {!states.isLoading && !states.error && posts.length === 0 && (
              <p style={{ fontSize: 10, padding: "8px 0" }} className="text-muted-foreground">暫時未有未結標 Facebook 展示帖</p>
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
