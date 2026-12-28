import { useEffect, useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

/**
 * Facebook 代理出價面板 — 拍賣卡 popup 同 /auctions/:id/proxy 頁共用，手機優先。
 */
export function FbProxyPanel({ auctionId }: { auctionId: number }) {
  const { isAuthenticated } = useAuth();
  const utils = trpc.useUtils();
  const publicState = trpc.fbProxy.publicState.useQuery({ auctionId }, { enabled: auctionId > 0 });
  const info = trpc.fbProxy.registrationInfo.useQuery(
    { auctionId },
    { enabled: auctionId > 0 && isAuthenticated },
  );
  const [maxAmount, setMaxAmount] = useState("");
  const [fbName, setFbName] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [editingName, setEditingName] = useState(false);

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
  const reevaluateMut = trpc.fbProxy.reevaluate.useMutation({
    onSuccess: () => { toast.success("領先價已重新計算"); invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const cancelMut = trpc.fbProxy.cancel.useMutation({
    onSuccess: (r) => {
      toast.success(r.bindingPrice ? `已取消之後自動加價；已出價 $${r.bindingPrice} 仍然有效` : "代理出價已取消");
      invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const sendOtpMut = trpc.fbProxy.sendBindOtp.useMutation({
    onSuccess: () => { setOtpSent(true); toast.success("驗證碼已發送到你手機"); },
    onError: (e) => toast.error(e.message),
  });
  const bindMut = trpc.fbProxy.bindWithPhoneOtp.useMutation({
    onSuccess: () => {
      toast.success(editingName ? "用戶名已修改" : "綁定完成");
      setEditingName(false); setOtp(""); setOtpSent(false); invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  // 已用電話註冊預填電話（仍要收碼確認一次）
  useEffect(() => {
    if (!phone && info.data?.prefillPhone) setPhone(info.data.prefillPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info.data?.prefillPhone]);

  const state = publicState.data;
  const auction = state?.auction;
  const mine = info.data?.myRegistration;
  const bound = info.data?.identity.bound;
  const deadlineText = auction
    ? new Date(auction.registrationDeadline).toLocaleString("zh-HK", {
        timeZone: "Asia/Hong_Kong", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
      })
    : "";

  const noticeBox = (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed">
      {info.data?.merchantVisibilityNotice ??
        "代理出價：系統會自動追價，只加到你領先為止，唔會超過你嘅上限。登記／修改截止截標前一小時。"}
    </div>
  );

  if (publicState.isLoading) return <div className="p-6 text-center text-sm">載入中…</div>;
  if (!auction) return <div className="p-6 text-center text-sm">找不到拍賣</div>;
  if (!state?.enabled) {
    return (
      <div className="p-2 text-center">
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
    <div className="w-full">
      <h1 className="text-lg font-bold leading-snug">{auction.title}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">🔥 代理競投中</span>
        <span>已有 {state.registrantCount} 人登記代理</span>
      </div>
      <div className="mt-3 space-y-1 text-sm text-muted-foreground">
        <div>起拍價 ${auction.startingPrice}｜每口 ${auction.bidIncrement}</div>
        <div className="font-semibold text-foreground">
          {auction.leaderName
            ? <>現價 ${auction.currentPrice}｜{auction.leaderName} 領先{(auction as any).leaderKind === "proxy" ? "（代理）" : ""}｜下一口 ${(auction as any).nextBid ?? auction.currentPrice + auction.bidIncrement}+</>
            : <>現價 未有出價｜下一口 ${auction.startingPrice}+</>}
        </div>
        <div>代理登記／改價／取消截止：{deadlineText}（截標前一小時）</div>
      </div>

      {!isAuthenticated ? (
        <Link href={`/login?redirect=${encodeURIComponent(`/auctions/${auctionId}/proxy`)}`}>
          <Button className="mt-5 w-full">登入後登記代理出價</Button>
        </Link>
      ) : null}
      {!isAuthenticated ? <div className="mt-4">{noticeBox}</div> : null}
      {!isAuthenticated ? null : !bound || editingName ? (
        <div className="mt-5 space-y-3">
          <p className="text-sm font-medium">{editingName ? "修改 Facebook 用戶名" : "綁定 Facebook 用戶名（一次性）"}</p>
          <p className="text-sm text-muted-foreground">輸入你喺 Facebook 用緊嘅用戶名，再用手機收驗證碼確認就完成，唔使連結。</p>
          <label className="block text-sm font-medium" htmlFor="fb-proxy-name">Facebook 用戶名</label>
          <Input id="fb-proxy-name" placeholder="例如 Chan Tai Man" value={fbName}
            onChange={(e) => setFbName(e.target.value)} />
          <label className="block text-sm font-medium" htmlFor="fb-proxy-phone">手機號碼</label>
          <Input id="fb-proxy-phone" inputMode="tel" placeholder="例如 61234567 或 +85261234567" value={phone}
            onChange={(e) => setPhone(e.target.value)} />
          <Button variant="outline" className="w-full"
            disabled={!fbName.trim() || !phone.trim() || sendOtpMut.isPending}
            onClick={() => sendOtpMut.mutate({ facebookName: fbName.trim(), phone: phone.trim() })}>
            {otpSent ? "重新發送驗證碼" : "發送驗證碼"}
          </Button>
          <label className="block text-sm font-medium" htmlFor="fb-proxy-otp">驗證碼</label>
          <Input id="fb-proxy-otp" inputMode="numeric" placeholder="6 位驗證碼" value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} />
          <Button className="w-full bg-[#1877F2]"
            disabled={!fbName.trim() || !phone.trim() || otp.length !== 6 || bindMut.isPending}
            onClick={() => bindMut.mutate({ facebookName: fbName.trim(), phone: phone.trim(), code: otp })}>
            {editingName ? "確認修改" : "完成綁定"}
          </Button>
          {editingName && (
            <Button variant="ghost" className="w-full" onClick={() => setEditingName(false)}>取消修改</Button>
          )}
          {noticeBox}
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {mine?.status === "active" && (
            <p className="rounded-lg bg-emerald-50 p-3 text-sm">
              你現有代理出價已設定為 ${mine.maxAmount}
              {mine.executedPrice ? `｜已執行 $${mine.executedPrice}` : ""}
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
              <Button
                variant="ghost"
                className="w-full"
                disabled={reevaluateMut.isPending}
                onClick={() => reevaluateMut.mutate({ auctionId })}
              >
                重新計算領先價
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
          {noticeBox}
          <p className="text-sm">已綁定 Facebook 用戶名：<b>{info.data?.identity.facebookName}</b>
            {info.data?.identity.phone ? `（${info.data.identity.phone}）` : ""}</p>
          <Button variant="outline" className="w-full" onClick={() => {
            setFbName(info.data?.identity.facebookName ?? "");
            if (info.data?.identity.phone) setPhone(info.data.identity.phone);
            setEditingName(true);
          }}>修改用戶名</Button>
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
