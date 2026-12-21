import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Users, Store, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ShareMenu } from "@/components/ShareMenu";
import { QuickBidPopover } from "@/components/QuickBidPopover";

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
  onLinkClick,
}: AuctionCardProps) {
  const curr = getCurrencySymbol(currency);
  const priceLabel = isDisplayOnly ? (displayStatus === 'sold' ? '成交價' : displayStatus === 'unsold' ? '流拍' : '現價') : (sessionMode && isEnded ? '成交價' : '目前出價');
  const isFbDisplay = !!isDisplayOnly && !!externalUrl;
  const displayAmount = isDisplayOnly && displayStatus === "sold" && finalPrice != null ? Number(finalPrice) : currentPrice;
  const displayNextBid = leaderName || (bidCount ?? 0) > 0 ? currentPrice + (bidIncrement ?? 10) : (startingPrice ?? currentPrice);
  const endDateText = new Date(endTime).toLocaleString("zh-HK", { timeZone: "Asia/Hong_Kong", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

  function renderBidderTag() {
    if (isDisplayOnly) return leaderName ? <span className="text-[9px] bg-white text-blue-700 rounded px-1 font-semibold">領先：{leaderName}</span> : null;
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
    ? (hasBids ? "border-orange-300 bg-orange-200/60 hover:border-orange-400" : "border-orange-200 bg-orange-50/40 hover:border-orange-300")
    : (hasBids ? "border-amber-300 bg-amber-100 hover:border-amber-400 hover:bg-amber-100" : "border-amber-100 hover:border-amber-300 hover:bg-amber-50/50");

  const card = (
      <div className={`auction-list-item flex flex-col gap-2 p-3 rounded-xl cursor-pointer transition-all border relative overflow-hidden ${cardBg}`}>
        {hasBids && <div className="scanner-shimmer" />}
        {/* Row 1: badges 一行，商品名稱獨立一行 */}
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex items-center justify-end gap-1.5">
            {!!isDisplayOnly && (<Badge className="bg-blue-600 text-white text-[9px] px-1.5 py-0.5 shrink-0">FB競投</Badge>)}
        {!isDisplayOnly && reservePrice && Number(reservePrice) > 0 && !highestBidderId && (
              <Badge className="bg-sky-500 text-white text-[9px] px-1.5 py-0.5 shrink-0">
                設有底價{currentUserId && createdBy && currentUserId === createdBy && (
                  <span className="ml-1 font-bold">{curr}{Number(reservePrice).toLocaleString()}</span>
                )}
              </Badge>
            )}
            {isEndingSoon && (
              <Badge className="bg-orange-500 text-white text-[9px] px-1.5 py-0.5 animate-pulse shrink-0">
                {endingSoonText}
              </Badge>
            )}
            <Badge className={`text-[9px] px-1.5 py-0.5 shrink-0 ${!isEnded ? "bg-emerald-500 text-white" : "bg-gray-400 text-white"}`}>
              {isDisplayOnly ? (displayStatus === "sold" ? "已成交" : displayStatus === "unsold" ? "流拍" : displayStatus === "ended" || isEnded ? "已結束" : "競投中") : (!isEnded ? "競拍中" : "已結束")}
            </Badge>
          </div>
          <h3 className="font-semibold text-[15px] truncate text-amber-900 min-w-0">{title}</h3>
        </div>

        {/* Row 2: 圖片 + 資料 */}
        <div className="flex gap-3">
          <div className="relative w-20 h-20 rounded-xl overflow-hidden bg-amber-100 flex items-center justify-center shrink-0 shadow-sm">
            {imageUrl ? (
              <img src={imageUrl} alt={title} className="w-full h-full object-cover" loading="lazy" decoding="async" width={80} height={80} />
            ) : (
              <span className="text-3xl">🪙</span>
            )}
            <AuctionImageOverlay endTime={endTime} />
          </div>

          <div className="flex-1 flex flex-col justify-between gap-1 min-w-0">
            {sellerName && (
              <div className="flex items-center gap-1">
                <Store className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                <span className="text-[10px] text-amber-600 truncate">{sellerName}</span>
              </div>
            )}

            {/* 出價資訊行 */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground shrink-0">{priceLabel}</span>
              {belowReserve && <span className="text-[9px] bg-sky-500 text-white rounded px-1 font-semibold shrink-0">底價未達</span>}
              {renderBidderTag()}
              {(bidCount ?? 0) > 0 && (
                <div className="flex items-center gap-0.5 text-[10px] text-amber-700 bg-amber-50 border border-amber-100 px-1.5 py-0.5 rounded-full">
                  <Users className="w-2.5 h-2.5" />
                  <span className="font-semibold">{bidCount}</span>
                </div>
              )}
            </div>

            {/* 價錢 + 分享 + 閃出價 */}
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-amber-600 flex-1">{curr}{displayAmount.toLocaleString()}</span>
              <div onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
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
        {isDisplayOnly && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] leading-snug text-gray-600">
            {!isEnded && <span className="min-w-0 max-w-full truncate">領先：{leaderName || "未有出價"}</span>}
            {isEnded && displayStatus === "sold" && leaderName && <span className="min-w-0 max-w-full truncate">得標：{leaderName}</span>}
            {!isEnded && <span className="shrink-0">下一口 {curr}{displayNextBid.toLocaleString()}</span>}
            {startingPrice != null && <span className="shrink-0">起拍價 {curr}{startingPrice.toLocaleString()}</span>}
            <span className="shrink-0">結標 {endDateText}</span>
          </div>
        )}
        {isFbDisplay && (
          <div className="flex items-center gap-1 text-[11px] font-bold leading-snug text-[#1877F2]">
            <span>{isEnded ? "撳入去睇 Facebook 原帖" : "撳入去 Facebook 出價"}</span>
            <span aria-hidden="true">↗</span>
          </div>
        )}
              {!isDisplayOnly && (
              <div onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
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

            {/* 倒計時進度條 */}
            {timeProgress != null && !isEnded && (
              <div>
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
