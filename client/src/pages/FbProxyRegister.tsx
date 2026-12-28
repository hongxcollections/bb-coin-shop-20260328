import { useState } from "react";
import { Link, useParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

/**
 * Facebook 代理出價登記頁（/auctions/:id/proxy）— 手機優先，一欄到底。
 * 公開只顯示登記人數；登記頁寫明商戶後台可以睇上限。
 */
export default function FbProxyRegister() {
  const params = useParams<{ id: string }>();
  const auctionId = Number(params.id);
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const publicState = trpc.fbProxy.publicState.useQuery({ auctionId }, { enabled: auctionId > 0 });
  const info = trpc.fbProxy.registrationInfo.useQuery(
    { auctionId },
    { enabled: auctionId > 0 && isAuthenticated },
  );
  const [maxAmount, setMaxAmount] = useState("");
  const [code, setCode] = useState<string | null>(null);

  const invalidate = () => {
    utils.fbProxy.publicState.invalidate({ auctionId });
    utils.fbProxy.registrationInfo.invalidate({ auctionId });
  };
  const registerMut = trpc.fbProxy.register.useMutation({
    onSuccess: () => { toast.success("代理出價已登記"); invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const modifyMut = trpc.fbProxy.modify.useMutation({
    onSuccess: () => { toast.success("代理上限已修改"); invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const cancelMut = trpc.fbProxy.cancel.useMutation({
    onSuccess: (r) => {
      toast.success(r.bindingPrice ? `已取消之後自動加價；已出價 $${r.bindingPrice} 仍然有效` : "代理出價已取消");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const codeMut = trpc.fbProxy.issueVerificationCode.useMutation({
    onSuccess: (r) => setCode(r.code),
    onError: (e) => toast.error(e.message),
  });

  const state = publicState.data;
  const auction = state?.auction;
  const mine = info.data?.myRegistration;
  const bound = info.data?.identity.bound;
  const deadlineText = auction
    ? new Date(auction.registrationDeadline).toLocaleString("zh-HK", {
        timeZone: "Asia/Hong_Kong", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
      })
    : "";

  if (publicState.isLoading) return <div className="p-6 text-center text-sm">載入中…</div>;
  if (!auction) return <div className="p-6 text-center text-sm">找不到拍賣</div>;
  if (!state?.enabled) {
    return (
      <div className="mx-auto max-w-md p-6 text-center">
        <h1 className="text-lg font-bold">{auction.title}</h1>
        <p className="mt-3 text-sm text-muted-foreground">呢帖未開啟代理出價，請去 Facebook 原帖出價。</p>
        {auction.externalUrl && (
          <a href={auction.externalUrl} target="_blank" rel="noopener noreferrer">
            <Button className="mt-4 w-full bg-[#1877F2]">去 Facebook 出價 ↗</Button>
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6">
      <h1 className="text-lg font-bold leading-snug">{auction.title}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">🔥 代理競投中</span>
        <span>已有 {state.registrantCount} 人登記代理</span>
      </div>
      <div className="mt-3 space-y-1 text-sm text-muted-foreground">
        <div>起拍價 ${auction.startingPrice}｜每口 ${auction.bidIncrement}｜現價 ${auction.currentPrice}{auction.leaderName ? `（${auction.leaderName} 領先）` : ""}</div>
        <div>代理登記／改價／取消截止：{deadlineText}（截標前一小時）</div>
      </div>

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed">
        {info.data?.merchantVisibilityNotice ??
          "登記代理出價即代表你同意：商戶後台可以睇到你嘅登記資料同代理上限，用作營運同核對；公開頁面只顯示登記人數，唔會公開你個名同上限。商戶唔可以更改你嘅上限。"}
      </div>

      {!isAuthenticated ? (
        <Link href={`/login?redirect=${encodeURIComponent(`/auctions/${auctionId}/proxy`)}`}>
          <Button className="mt-5 w-full">登入後登記代理出價</Button>
        </Link>
      ) : !bound ? (
        <div className="mt-5 space-y-3">
          <p className="text-sm">登記前要先綁定你嘅 Facebook 帳戶（官方綁定，密碼唔會俾我哋）。</p>
          <a href={`/api/fb-proxy/bind/facebook?auctionId=${auctionId}`}>
            <Button className="w-full bg-[#1877F2]">綁定 Facebook 帳戶</Button>
          </a>
          <Button variant="outline" className="w-full" onClick={() => codeMut.mutate()} disabled={codeMut.isPending}>
            官方綁定唔得？用留言驗證碼
          </Button>
          {code && (
            <p className="rounded-lg bg-muted p-3 text-sm">
              請用你嘅 Facebook 帳戶喺拍賣帖留言：<b>{code}</b>（30 分鐘內有效），商戶核對留言者身分後幫你綁定。
            </p>
          )}
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <p className="text-sm">已綁定 Facebook：<b>{info.data?.identity.facebookName}</b></p>
          {mine?.status === "active" && (
            <p className="rounded-lg bg-emerald-50 p-3 text-sm">
              你嘅代理上限 ${mine.maxAmount}
              {mine.executedPrice ? `｜已執行出價 $${mine.executedPrice}（有效，唔可取消）` : mine.used ? "｜代理已使用" : "｜未使用，可以降低或取消"}
            </p>
          )}
          <label className="block text-sm font-medium" htmlFor="fb-proxy-max">
            代理上限（跟加價階梯：起拍 ${auction.startingPrice}，每口 ${auction.bidIncrement}）
          </label>
          <Input
            id="fb-proxy-max"
            inputMode="numeric"
            placeholder={`例如 ${auction.startingPrice + auction.bidIncrement * 5}`}
            value={maxAmount}
            onChange={(e) => setMaxAmount(e.target.value.replace(/[^0-9]/g, ""))}
          />
          {mine?.status === "active" ? (
            <>
              <Button
                className="w-full"
                disabled={!maxAmount || modifyMut.isPending}
                onClick={() => modifyMut.mutate({ auctionId, maxAmount: Number(maxAmount) })}
              >
                修改代理上限
              </Button>
              <Button
                variant="outline"
                className="w-full"
                disabled={cancelMut.isPending}
                onClick={() => cancelMut.mutate({ auctionId })}
              >
                取消代理出價
              </Button>
            </>
          ) : (
            <Button
              className="w-full"
              disabled={!maxAmount || registerMut.isPending}
              onClick={() => registerMut.mutate({ auctionId, maxAmount: Number(maxAmount) })}
            >
              登記代理出價
            </Button>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            系統只會加到你領先為止，唔會跳到上限；幾個代理同時登記會喺系統內部競價，Facebook 只出最後領先價。
            未用過可以降低或取消；已執行嘅價錢有效，唔可以取消。
          </p>
        </div>
      )}

      {auction.externalUrl && (
        <a href={auction.externalUrl} target="_blank" rel="noopener noreferrer" className="mt-6 block">
          <Button variant="outline" className="w-full">查看 Facebook 原帖 ↗</Button>
        </a>
      )}
    </div>
  );
}
