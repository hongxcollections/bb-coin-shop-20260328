import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Store, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ShareMenu } from "@/components/ShareMenu";
import { QuickBidPopover } from "@/components/QuickBidPopover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { FbProxyPanel } from "@/components/FbProxyPanel";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

function getCurrencySymbol(currency?: string | null): string {
  const map: Record<string, string> = {
    HKD: "HK$", USD: "US$", CNY: "¥", EUR: "€", GBP: "£",
    JPY: "¥", TWD: "NT$", SGD: "S$", MYR: "RM", THB: "฿",
  };
  return map[currency ?? "HKD"] ?? "HK$";
}

function AuctionImageOverlay({ endTime }: { endTime: Date | string }) {
  const [txt, setTxt] = useState("");
  const [urgent, setUrgent] = useState(false);
  useEffect(() => {
    function update() {
      const end = new Date(endTime).getTime();
      const diff = end - Date.now();
      if (diff <= 0) { setTxt("已結束"); setUrgent(false); return; }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      if (h > 0) { setTxt(`${h}時${m}分`); setUrgent(false); }
      else if (m > 0) { setTxt(`${m}分${s}秒`); setUrgent(m < 10); }
      else { setTxt(`${s}秒`); setUrgent(true); }
    }
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [endTime]);

  if (!txt) return null;
  return (
    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1.5 py-1 pointer-events-none">
      {urgent ? (
        <div className="flex items-center gap-0.5 text-[10px] font-black leading-none animate-pulse bg-red-600 text-white px-1 py-0.5 rounded self-start inline-flex">
          <Clock className="w-2.5 h-2.5 shrink-0" />{txt}
        </div>
      ) : (
        <div className="flex items-center gap-0.5 text-[10px] font-bold leading-none text-white">
          <Clock className="w-2.5 h-2.5 shrink-0" />{txt}
        </div>
      )}
    </div>
  );
}

export interface AuctionCardProps {
  auctionId: number;
  title: string;
  imageUrl?: string | null;
  endTime: string | Date;
  currentPrice: number;
  startingPrice?: number;
  currency?: string | null;

  isEnded: boolean;
  isEndingSoon?: boolean;
  endingSoonText?: string;

  currentUserId?: number | null;
  highestBidderId?: number | null;
  highestBidderName?: string | null;
  bidCount?: number;

  sessionMode?: boolean;
  isSessionFullyEnded?: boolean;
  isPrivileged?: boolean;

  sellerName?: string | null;

  bidIncrement?: number;
  shareTemplate?: string | null;
  antiSnipeEnabled?: number;
  antiSnipeMinutes?: number;
  extendMinutes?: number;
  createdBy?: number;

  timeProgress?: number | null;
  hasMyBid?: boolean;
  reservePrice?: string | number | null;
  isDisplayOnly?: number | boolean | null;
  displayStatus?: string | null;
  leaderName?: string | null;
  finalPrice?: string | null;
  externalUrl?: string | null;
  fbProxyEnabled?: number | boolean | null;
  fbProxyCount?: number | null;

  onLinkClick?: () => void;
}

export function AuctionCard({
  auctionId,
  title,
  imageUrl,
  endTime,
  currentPrice,
  startingPrice = 0,
  currency,
  isEnded,
  isEndingSoon = false,
  endingSoonText = "即將結束",
  currentUserId,
  highestBidderId,
  highestBidderName,
  bidCount,
  sessionMode = false,
  isSessionFullyEnded = false,
  isPrivileged = false,
  sellerName,
  bidIncrement = 30,
  shareTemplate,
  antiSnipeEnabled,
  antiSnipeMinutes,
  extendMinutes,
  createdBy,
  timeProgress,
  hasMyBid = false,
  reservePrice,
  isDisplayOnly,
  displayStatus,
  leaderName,
  finalPrice,
  externalUrl,
  fbProxyEnabled,
  fbProxyCount,
  onLinkClick,
}: AuctionCardProps) {
  const curr = getCurrencySymbol(currency);
  const [proxyOpen, setProxyOpen] = useState(false);
  const [merchantProxyOpen, setMerchantProxyOpen] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<boolean | null>(null);
  // 貨品所屬商戶先見到「睇代理名單」同逐帖開關掣（Yee 2026-12-29 14:44 HKT）；
  // 用擁有權判斷，唔用 fbProxyEnabled——逐帖關閉後 fbProxyEnabled 會變 false，
  // 商戶仍然要見到開關掣先開得返。後端再驗證 owner/admin。
  const isItemMerchant = !!isDisplayOnly && !!currentUserId && !!createdBy && currentUserId === createdBy;
  const utils = trpc.useUtils();
  const merchantStates = trpc.fbProxy.merchantProxyStates.useQuery(undefined, {
    enabled: isItemMerchant,
    refetchInterval: 15000,
    refetchIntervalInBackground: true,
  });
  const myPostState = merchantStates.data?.posts?.find((p: any) => p.auctionId === auctionId);
  const perPostEnabled = myPostState?.perPostEnabled ?? true;
  const globalEnabled = merchantStates.data?.globalEnabled ?? true;
  const setCampaign = trpc.fbProxy.setCampaign.useMutation({
    onSuccess: (r) => {
      toast.success(r.enabled ? "呢帖代理出價已開" : "呢帖代理出價已關（已執行價保留）");
      setConfirmToggle(null);
      utils.fbProxy.merchantProxyStates.invalidate();
      utils.fbProxy.merchantView.invalidate();
      utils.fbProxy.publicState.invalidate();
      utils.auctions.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const merchantProxyView = trpc.fbProxy.merchantView.useQuery(
    { auctionId },
    { enabled: isItemMerchant && merchantProxyOpen, refetchInterval: merchantProxyOpen ? 5000 : false, refetchIntervalInBackground: true, staleTime: 0 },
  );
  // 本人代理上限（只俾本人，經 protected registrationInfo 攞；公開資料唔帶上限）
  const myProxy = trpc.fbProxy.registrationInfo.useQuery(
    { auctionId },
    { enabled: !!fbProxyEnabled && !!currentUserId && !isEnded, refetchInterval: 5000, refetchIntervalInBackground: true, refetchOnWindowFocus: true, staleTime: 0 },
  );
  const myProxyReg = myProxy.data?.myRegistration;
  // 代理帖以 publicState 為準顯示現價/領先者/下一口，popup 改價後即時更新，唔等列表刷新
  const proxyState = trpc.fbProxy.publicState.useQuery(
    { auctionId },
    { enabled: !!fbProxyEnabled && !isEnded, refetchInterval: 5000, refetchIntervalInBackground: true, refetchOnWindowFocus: true, staleTime: 0 },
  );
  const proxyAuction: any = proxyState.data?.auction;
  const effLeaderName = proxyAuction ? proxyAuction.leaderName : leaderName;
  const effLeaderKind = proxyAuction?.leaderKind ?? null;
  const effCurrentPrice = proxyAuction ? Number(proxyAuction.currentPrice) : currentPrice;
  const effNextBid = proxyAuction?.nextBid != null ? Number(proxyAuction.nextBid) : null;
  const effBidIncrement = Number(proxyAuction?.bidIncrement ?? bidIncrement);
  const myProxyMax = myProxyReg?.status === "active" ? myProxyReg.maxAmount : null;
  const priceLabel = isDisplayOnly ? (displayStatus === 'sold' ? '成交價' : displayStatus === 'unsold' ? '流拍' : '現價') : (sessionMode && isEnded ? '成交價' : '目前出價');
  const isFbDisplay = !!isDisplayOnly && !!externalUrl;
  const displayAmount = isDisplayOnly && displayStatus === "sold" && finalPrice != null ? Number(finalPrice) : effCurrentPrice;
  const endDateText = new Date(endTime).toLocaleString("zh-HK", { timeZone: "Asia/Hong_Kong", month: "long", day: "numeric", weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false });

  function renderBidderTag() {
    if (isDisplayOnly) return effLeaderName ? <span className="min-w-0 max-w-full truncate text-xs bg-blue-50 border border-blue-100 text-blue-700 rounded-full px-2 py-0.5 font-bold">{displayStatus === "sold" ? "得標" : "領先"}：{effLeaderName}{effLeaderKind === "proxy" ? "（代理）" : ""}</span> : (!isEnded ? <span className="text-xs text-gray-500">未有出價</span> : null);
    if (highestBidderId && currentUserId && highestBidderId === currentUserId) {
      return (
        <span className="text-[9px] bg-emerald-500 text-white rounded px-1 font-semibold">
          {sessionMode && isEnded ? "我得標了✓" : "我本人✓"}
        </span>
      );
    }
    if (highestBidderName && sessionMode && isEnded && isSessionFullyEnded && !isPrivileged) {
      return <span className="text-[9px] text-gray-500">(得標者 ***)</span>;
    }
    if (highestBidderName) {
      return <span className="text-[9px] bg-white text-red-800 rounded px-1 font-semibold">{highestBidderName}</span>;
    }
    if (!highestBidderId) {
      // Bids exist but no leader → reserve price hasn't been met yet — show nothing while active
      if ((bidCount ?? 0) > 0 && !isEnded) return null;
      return (
        <span className="text-[9px] text-gray-400">
          {sessionMode && isEnded ? "(流拍)" : "(未有出價)"}
        </span>
      );
    }
    return null;
  }

  const hasBids = (bidCount ?? 0) > 0;
  const belowReserve = !!(reservePrice && Number(reservePrice) > 0 && !highestBidderId && hasBids);
  const cardBg = isEndingSoon
    ? (hasBids ? "border-orange-300 bg-gradient-to-b from-orange-100 via-amber-50 to-white hover:border-orange-400" : "border-orange-200 bg-gradient-to-b from-orange-50 via-amber-50/60 to-white hover:border-orange-300")
    : (hasBids ? "border-amber-300 bg-gradient-to-b from-amber-100/90 via-amber-50 to-white hover:border-amber-400" : "border-amber-200/90 bg-gradient-to-b from-amber-50/80 to-white hover:border-amber-300");

  const badgeCls = "rounded-full border-transparent text-[10px] leading-none px-2 py-1 font-bold shadow-sm shrink-0 whitespace-nowrap";
  const hasMeta = (!!fbProxyEnabled && !isEnded && effNextBid != null) || Boolean(isDisplayOnly);
  const hasActions = isFbDisplay || (!!fbProxyEnabled && !isEnded) || isItemMerchant;

  const card = (
      <div className={`mb-[3px] flex flex-col gap-3 p-3 rounded-2xl cursor-pointer transition-all border relative overflow-hidden shadow-[0_2px_12px_rgba(217,119,6,0.10)] ${cardBg}`}>
        {hasBids && <div className="scanner-shimmer" />}

        {/* 狀態列：badges 靠左排齊，分享掣固定右上角 */}
        <div className="relative z-[2] flex flex-wrap items-center gap-1.5 min-w-0">
          {!!isDisplayOnly && (<Badge className={`${badgeCls} bg-blue-600 text-white`}>FB競投</Badge>)}
          {!!fbProxyEnabled && ((proxyState.data?.registrantCount ?? fbProxyCount) ?? 0) > 0 && (<Badge className={`${badgeCls} bg-red-600 text-white`}>🔥 代理競投中 · {proxyState.data?.registrantCount ?? fbProxyCount}人登記</Badge>)}
          {!isDisplayOnly && reservePrice && Number(reservePrice) > 0 && !highestBidderId && (
            <Badge className={`${badgeCls} bg-sky-500 text-white`}>
              設有底價{currentUserId && createdBy && currentUserId === createdBy && (
                <span className="ml-1 font-bold">{curr}{Number(reservePrice).toLocaleString()}</span>
              )}
            </Badge>
          )}
          {isEndingSoon && (
            <Badge className={`${badgeCls} bg-orange-500 text-white animate-pulse`}>
              {endingSoonText}
            </Badge>
          )}
          <Badge className={`${badgeCls} ${!isEnded ? "bg-emerald-500 text-white" : "bg-gray-400 text-white"}`}>
            {isDisplayOnly ? (displayStatus === "sold" ? "已成交" : displayStatus === "unsold" ? "流拍" : displayStatus === "ended" || isEnded ? "已結束" : "競投中") : (!isEnded ? "競拍中" : "已結束")}
          </Badge>
          <div
            className="ml-auto shrink-0 rounded-full bg-white/90 shadow-sm ring-1 ring-amber-200/80 p-0.5"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
          >
            <ShareMenu
              auctionId={auctionId}
              title={title}
              latestBid={currentPrice}
              currency={currency}
              endTime={endTime}
              shareTemplate={shareTemplate}
              iconOnly
            />
          </div>
        </div>

        {/* 主區：左大圖（倒數疊圖底）＋右資料，同一高度連成一體 */}
        <div className="relative z-[2] flex items-stretch gap-3 min-w-0">
          <div className="relative w-[104px] min-h-[104px] self-stretch rounded-xl overflow-hidden bg-amber-100 flex items-center justify-center shrink-0 shadow-sm ring-1 ring-amber-200/70">
            {imageUrl ? (
              <img src={imageUrl} alt={title} className="absolute inset-0 w-full h-full object-cover" loading="lazy" decoding="async" width={104} height={104} />
            ) : (
              <span className="text-4xl">🪙</span>
            )}
            <AuctionImageOverlay endTime={endTime} />
          </div>

          <div className="flex-1 flex flex-col gap-1.5 min-w-0">
            <h3 className="font-bold text-[15px] leading-snug line-clamp-2 text-amber-950 min-w-0">{title}</h3>
            {(sellerName?.trim() || isDisplayOnly) && (
              <div className="flex items-center gap-1 min-w-0">
                <Store className="w-3 h-3 text-amber-500 shrink-0" />
                <span className="text-[11px] font-medium text-amber-700 truncate">{sellerName?.trim() || "大BB錢幣店"}</span>
              </div>
            )}

            {/* 領先者行 */}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-medium text-muted-foreground shrink-0">{priceLabel}</span>
              {belowReserve && !isDisplayOnly && <span className="text-[9px] bg-sky-500 text-white rounded px-1 font-semibold shrink-0">底價未達</span>}
              {renderBidderTag()}
            </div>

            {/* 現價大字＋閃出價 */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[26px] leading-none font-extrabold tracking-tight text-amber-600 flex-1 min-w-0 truncate">{curr}{displayAmount.toLocaleString()}</span>
              {!isDisplayOnly && (
                <div className="shrink-0" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
                  <QuickBidPopover
                    auctionId={auctionId}
                    title={title}
                    currentPrice={currentPrice}
                    startingPrice={startingPrice}
                    bidIncrement={bidIncrement}
                    currency={currency}
                    hasExistingBid={!!highestBidderId || (bidCount ?? 0) > 0}
                    isEnded={isEnded}
                    createdBy={createdBy}
                    endTime={endTime}
                    antiSnipeEnabled={antiSnipeEnabled}
                    antiSnipeMinutes={antiSnipeMinutes}
                    extendMinutes={extendMinutes}
                  />
                </div>
              )}
            </div>

            {/* 下一口／每口／結標：收埋喺同一塊軟底資料格，唔再散落卡外 */}
            {hasMeta && (
              <div className="mt-auto rounded-lg bg-white/75 ring-1 ring-amber-200/60 px-2 py-1.5 text-xs leading-snug text-gray-700">
                <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                  <span className="shrink-0">
                    <span className="text-gray-500">每口 </span>
                    <span className="font-bold text-gray-800">${effBidIncrement.toLocaleString()}+</span>
                  </span>
                  {!!fbProxyEnabled && !isEnded && effNextBid != null && (
                    <span className="min-w-0">
                      <span className="text-gray-400">| </span>
                      <span className="text-gray-500">下一口 </span>
                      <span className="font-bold text-gray-800">${effNextBid.toLocaleString()}+</span>
                    </span>
                  )}
                </div>
                {Boolean(isDisplayOnly) && (
                  <div className="mt-1 flex items-center gap-1 min-w-0 border-t border-amber-100 pt-1">
                    <Clock className="w-3 h-3 shrink-0 text-amber-500" />
                    <span className="min-w-0 whitespace-nowrap font-medium tracking-[-0.02em]">{endDateText}{" 結標"}</span>
                  </div>
                )}
              </div>
            )}

            {/* 倒計時進度條 */}
            {timeProgress != null && !isEnded && !isDisplayOnly && (
              <div className="mt-auto pt-0.5">
                <div className="h-1 rounded-full bg-amber-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${timeProgress > 0.8 ? "bg-red-400" : timeProgress > 0.5 ? "bg-orange-400" : "bg-amber-400"}`}
                    style={{ width: `${timeProgress * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 按鈕區：同卡身同一闊度、同一間距 */}
        {hasActions && (
          <div className="relative z-[2] flex flex-col gap-2">
            {isFbDisplay && (
              <div className="flex w-full items-center justify-center gap-1 rounded-xl bg-[#1877F2] px-3 py-3 text-sm font-bold leading-none text-white shadow-sm">
                <span>{isEnded ? "查看 Facebook 原帖" : "去 Facebook 出價"}</span>
                <span aria-hidden="true">↗</span>
              </div>
            )}
            {!!fbProxyEnabled && !isEnded && myProxyMax != null && (
              <div className="w-full rounded-xl bg-emerald-200 border border-emerald-400 px-3 py-3 text-center text-sm font-bold leading-snug text-emerald-800 shadow-sm">
                代理出價你已設定為 ${Number(myProxyMax).toLocaleString()}
                {myProxyReg?.executedPrice ? `｜已執行 $${Number(myProxyReg.executedPrice).toLocaleString()}` : ""}
              </div>
            )}
            {!!fbProxyEnabled && !isEnded && (
              <div
                className="flex w-full items-center justify-center rounded-xl bg-red-600 px-3 py-3 text-sm font-bold leading-none text-white shadow-sm"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setProxyOpen(true); }}
                role="button"
                aria-label="代理出價／修改"
              >
                代理 出價／修改
              </div>
            )}
            {isItemMerchant && (
              <div className="flex w-full gap-2">
                <div
                  className="flex min-w-0 flex-1 items-center justify-center rounded-xl bg-amber-950 px-2 py-3 text-sm font-bold leading-none text-amber-50 shadow-sm whitespace-nowrap"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMerchantProxyOpen(true); }}
                  role="button"
                  aria-label="商戶睇代理名單"
                >
                  商戶睇代理名單（{myPostState?.registrantCount ?? proxyState.data?.registrantCount ?? fbProxyCount ?? 0}人）
                </div>
                <div
                  className={`flex w-[104px] shrink-0 items-center justify-center gap-1 rounded-xl px-2 py-3 text-sm font-bold leading-none shadow-sm whitespace-nowrap ${
                    perPostEnabled && globalEnabled
                      ? "bg-red-600 text-white"
                      : "bg-gray-200 text-gray-600"
                  }`}
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (!setCampaign.isPending) setConfirmToggle(!perPostEnabled); }}
                  role="button"
                  aria-label={`呢帖代理出價開關，而家${perPostEnabled ? "開" : "關"}`}
                >
                  代理：{!globalEnabled ? "全域暫停" : perPostEnabled ? "開 ●" : "關 ○"}
                </div>
              </div>
            )}
          </div>
        )}
        {!!fbProxyEnabled && (
          <Dialog open={proxyOpen} onOpenChange={setProxyOpen}>
            <DialogContent
              className="w-[calc(100vw-2rem)] max-w-md max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <DialogHeader>
                <DialogTitle>代理出價／修改</DialogTitle>
              </DialogHeader>
              {proxyOpen && <FbProxyPanel auctionId={auctionId} />}
            </DialogContent>
          </Dialog>
        )}
        {isItemMerchant && (
          <Dialog open={merchantProxyOpen} onOpenChange={setMerchantProxyOpen}>
            <DialogContent
              className="w-[calc(100vw-2rem)] max-w-md max-h-[90dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <DialogHeader>
                <DialogTitle>代理出價名單（商戶）</DialogTitle>
              </DialogHeader>
              <div className="text-sm">
                <div className="font-semibold">{title}</div>
                <div className="mt-1 text-xs text-muted-foreground">現價 ${effCurrentPrice.toLocaleString()}{effLeaderName ? `｜領先 ${effLeaderName}${effLeaderKind === "proxy" ? "（代理）" : ""}` : ""}｜下一口 ${effNextBid?.toLocaleString() ?? "-"}+</div>
                {merchantProxyView.isLoading ? (
                  <p className="mt-3">載入中…</p>
                ) : merchantProxyView.data ? (
                  <div className="mt-3 space-y-2">
                    {merchantProxyView.data.registrations.length === 0 && <p className="text-muted-foreground">暫時未有人登記代理</p>}
                    {[...merchantProxyView.data.registrations]
                      .sort((a, b) => (a.status === b.status ? b.maxAmount - a.maxAmount : a.status === "active" ? -1 : 1))
                      .map((r) => (
                        <div key={r.id} className="rounded-lg bg-amber-50 ring-1 ring-amber-200/70 p-3">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-bold min-w-0 truncate">{r.facebookName}</span>
                            <span className="shrink-0 font-extrabold text-red-700">上限 ${Number(r.maxAmount).toLocaleString()}</span>
                          </div>
                          <div className="mt-1 text-xs text-gray-600">
                            {r.status === "active" ? "生效中" : "已取消"}
                            {r.executedPrice ? `｜已執行 $${Number(r.executedPrice).toLocaleString()}` : r.used ? "｜已使用" : "｜未使用"}
                            {r.phone ? `｜${r.phone}` : ""}
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground">登記／改價：{(() => { const d = new Date(r.priorityAt); return `${d.toLocaleDateString("zh-HK")} (星期${"日一二三四五六"[d.getDay()]})${d.toLocaleTimeString("zh-HK")}`; })()}</div>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="mt-3 text-red-600">{merchantProxyView.error?.message}</p>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}
        {isItemMerchant && (
          <AlertDialog open={confirmToggle != null} onOpenChange={(o) => !o && setConfirmToggle(null)}>
            <AlertDialogContent onClick={(e) => e.stopPropagation()}>
              <AlertDialogHeader>
                <AlertDialogTitle>{confirmToggle ? "開呢帖代理出價？" : "關呢帖代理出價？"}</AlertDialogTitle>
                <AlertDialogDescription>
                  {title}
                  {confirmToggle
                    ? " — 開返之後，用戶可以登記代理上限，系統會自動追價。"
                    : " — 關咗之後，呢帖唔再收新代理登記同自動追價；已執行嘅代理價錢仍然有效，Facebook 帖照常人手出價。"}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel onClick={(e) => e.stopPropagation()}>取消</AlertDialogCancel>
                <AlertDialogAction
                  disabled={setCampaign.isPending}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (confirmToggle != null) setCampaign.mutate({ auctionId, enabled: confirmToggle });
                  }}
                >
                  {confirmToggle ? "開代理" : "關代理"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
    </div>
  );
  if (isFbDisplay) {
    return (
      <a href={externalUrl ?? undefined} target="_blank" rel="noopener noreferrer" onClick={onLinkClick} className="block" aria-label={`${title}（喺 Facebook 開啟）`}>
        {card}
      </a>
    );
  }
  return (
    <Link href={`/auctions/${auctionId}`} onClick={onLinkClick}>
      {card}
    </Link>
  );
}
