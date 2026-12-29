import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useContext } from "react";
import { useParams, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import Header from "@/components/Header";
import { useConfirm } from "@/components/ui/confirm-provider";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { buildWhatsAppUrl } from "@/lib/utils";
import { buildVirtualShopCaseGroupTabs, listVirtualShopCaseGroupNames, normalizeVirtualShopCaseGroupName } from "@shared/virtualShopCaseGroups";
import { clientCoordinateToDotPercent } from "@shared/virtualShopDotPosition";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  ShoppingBag,
  HelpCircle,
  Play,
  Lock,
  Store,
  Plus,
  Trash2,
  Check,
  MessageCircle,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Loader2,
  Info,
  Images,
  Upload,
  Star,
  Link2,
  Clock,
  ShieldAlert,
  Eye,
  Flame,
  Pencil,
  Video,
  Share2,
  Copy,
  Heart,
  BarChart3,
  RefreshCw,
  X,
} from "lucide-react";
import { PRICE_UNITS, priceUnitLabel, safeArray, matchesMultiFilters, detailRows, isTestItem, extractGrade, extractYear, priceRangeOf } from "@shared/virtualShop11";

function PriceUnitMenu({ value, onChange }: { value: string; onChange: (v: any) => void }) { const [open, setOpen] = useState(false); const cur = PRICE_UNITS.find((u) => u.value === value) ?? PRICE_UNITS[0]; return (<span className="relative inline-block align-middle"><button type="button" data-price-unit-menu aria-label="價錢單位" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(open === false)} className="ml-1 h-9 min-w-[76px] rounded-lg border-2 border-amber-500 bg-amber-50 px-2 text-sm font-extrabold text-slate-900 shadow-sm">{cur.label} ▾</button>{open ? (<span role="listbox" className="absolute left-1 top-full z-[90] mt-1 block w-28 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">{PRICE_UNITS.map((u) => (<button key={u.value} type="button" role="option" aria-selected={u.value === cur.value} onClick={() => { onChange(u.value); setOpen(false); }} className={"flex h-10 w-full items-center justify-between px-3 text-sm font-bold " + (u.value === cur.value ? 'bg-amber-100 text-slate-900' : 'bg-white text-slate-700')}>{u.label}{u.value === cur.value ? ' ✓' : ''}</button>))}</span>) : null}</span>); }
import VirtualShopGuestLinksSheet, {
  formatCountdown,
  formatDateTimeHK,
} from "@/components/VirtualShopGuestLinksSheet";
import VirtualShopAnalyticsSheet from "@/components/VirtualShopAnalyticsSheet";
import BottomSheet, {
  useBottomSheetPullDismiss,
  useBottomSheetScrollLock,
} from "@/components/BottomSheet";
import {
  VirtualShopFavoritesSheet,
  FavoriteAuthPromptSheet,
  type FavoriteItemEntry,
} from "@/components/VirtualShopFavoritesSheet";
import { VirtualShopItemShareMenu } from "@/components/ShareMenu";
import PublicItemLinksSheet from "@/components/PublicItemLinksSheet";
import VirtualShopPinchZoomPhoto from "@/components/VirtualShopPinchZoomPhoto";
import { VirtualShopSoldHiddenNotice } from "@/components/VirtualShopSoldHiddenNotice";
import { BottomNavVisibilityContext } from "@/contexts/BottomNavVisibilityContext";
import { shouldHideBottomNavForVirtualShopPopups } from "@/lib/virtualShopPopupVisibility";
import {
  HIDDEN_ITEM_NOTICE_TEXT,
  shouldShowHiddenItemNotice,
  VirtualShopHiddenItemNotice,
} from "@/components/VirtualShopHiddenItemNotice";
import { usePhotoCarousel } from "@/hooks/usePhotoCarousel";
import { scoreVirtualShopItemSearch } from "@/lib/virtualShopSearch";
import JoaPresetSettingsEditor from "@/components/JoaPresetSettingsEditor";
import VirtualShopHomeHero from "@/components/VirtualShopHomeHero";
import { caseDisplayName, caseShortName, groupTabLabel, matchesQuickFilter, normalizeDisplayText, pickTodayPicks, normalizeTodayPickSettings, type TodayPickSettings, joaPresetAnswer, joaQuestionLabel, normalizeJoaPresetSettings, scrollAnswerIntoView, type JoaPresetSettings, quickFilterForKeyword, type QuickFilter } from "@/lib/virtualShopHome";
import { photoCollectionsMatch } from "@/lib/virtualShopPhotoVerification";

const MORE_INFO_LINKS = [
  {
    label: "大BB錢幣店® | FB拍賣",
    url: "https://www.facebook.com/share/g/1BtsCT2xjc/",
  },
  {
    label: "大BB錢幣店® | 網上拍賣",
    url: "https://hongxcollections.com/",
  },
  {
    label: "CardZx® 卡牌網店",
    url: "https://hongxcollections.com/cardzx/market",
  },
  {
    label: "hongX Collections® 卡牌專頁",
    url: "https://www.facebook.com/100054307897484/",
  },
] as const;

const VIRTUAL_SHOP_CATEGORIES = [
  "全部類別",
  "現代幣",
  "機制幣",
  "中港澳紙幣",
  "外國硬幣紙幣",
  "龍珠卡牌",
  "Pokemon卡牌",
  "其他類別卡牌",
  "中港澳紀念鈔",
] as const;

type SortMode = "default" | "price_asc" | "price_desc";

interface ShopPhoto {
  id: number;
  itemId: number;
  photoUrl: string;
  photoType: "merged" | "closeup";
  caption: string | null;
  sortOrder: number;
}

type ItemEditConflict = {
  conflictFields: string[];
  currentItem: Pick<
    ShopItem,
    | "id"
    | "name"
    | "infoText"
    | "privateNote"
    | "status"
    | "priceType"
    | "price"
    | "salePrice"
    | "priceDisplay"
    | "isDualPrice"
    | "editVersion"
  > & {
    lastEditAt: string | null;
    lastEditSource: string | null;
    fieldEditMetadata: Partial<Record<string, { at: string; source: string }>>;
  };
  photos: ShopPhoto[];
};

function clampVideoPos(pos: number | null | undefined, photoCount: number): number {
  if (pos == null || !Number.isFinite(pos)) return photoCount;
  return Math.min(Math.max(Math.trunc(pos), 0), photoCount);
}

interface ShopItem {
  id: number;
  shopId: number;
  caseId: number | null;
  itemCode: string;
  itemNumber: number;
  name: string;
  tagLabel?: string | null;
  category: string;
  priceType: "fixed" | "sale" | "inquire" | "dual";
  price: number | null;
  salePrice: number | null;
  priceDisplay: string | null;
  isMerged: boolean;
  isDualPrice: boolean;
  status: "available" | "reserved" | "sold";
  soldVisibility?: "public" | "hidden";
  isTestItem?: boolean;
  dotX: number;
  dotY: number;
  boxX: number | null;
  boxY: number | null;
  boxW: number | null;
  boxH: number | null;
  infoText: string | null;
  privateNote?: string | null;
  editVersion: number;
  sortOrder: number;
  viewCount?: number;
  videoUrl?: string | null;
  videoPosterUrl?: string | null;
  videoDurationSec?: number | null;
  videoSizeBytes?: number | null;
  videoSortOrder?: number | null;
  createdAt?: string | null;
  thumbnailUrl?: string | null;
  photos: ShopPhoto[];
}

interface DotPointerDrag {
  pointerId: number;
  itemId: number;
  startClientX: number;
  startClientY: number;
  rect: DOMRect;
  moved: boolean;
  originalDotX: number;
  originalDotY: number;
  dotX: number;
  dotY: number;
}

interface ShopCase {
  id: number;
  shopId: number;
  caseCode: string;
  title: string;
  sortOrder: number;
  manualSortLocked?: boolean;
  isOpen?: boolean;
  displayLayout?: "wide" | "portrait" | "presenter";
  wideImageUrl: string;
  wideImageWidth: number | null;
  wideImageHeight: number | null;
  createdAt?: string | null;
  items: ShopItem[];
}

interface ShopCover {
  id: number;
  shopId: number;
  imageUrl: string;
  isDefault: boolean;
  sortOrder: number;
  createdAt?: string | null;
}

function isItemOnSale(item: Pick<ShopItem, "priceType" | "salePrice">): boolean {
  return item.priceType === "sale" && item.salePrice != null && item.salePrice > 0;
}

const NEW_BADGE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 判斷貨品或展櫃是否仍在建立後 7 日內（now - createdAt < 7×24 小時）。
 * 滿 7 日自動回傳 false，無需人手操作。
 */
function isWithinNewBadgeWindow(createdAt?: string | Date | null): boolean {
  if (!createdAt) return false;
  const ts = typeof createdAt === "string" ? Date.parse(createdAt) : createdAt.getTime();
  if (!Number.isFinite(ts)) return false;
  const ageMs = Date.now() - ts;
  return ageMs >= 0 && ageMs < NEW_BADGE_WINDOW_MS;
}

/**
 * 判斷展櫃是否正處於「7日內自動置頂」狀態（未經商戶手動重新排序鎖定）。
 */
function isCaseAutoFronted(c: Pick<ShopCase, "createdAt" | "manualSortLocked">): boolean {
  if (c.manualSortLocked) return false;
  return isWithinNewBadgeWindow(c.createdAt);
}

/**
 * 計算展櫃顯示次序（不改寫 sortOrder）：
 * 1) 未手動鎖定且建立 7 日內的新展櫃置頂，並按建立時間最新排最前；
 * 2) 其餘展櫃維持商戶儲存的 sortOrder 次序。
 */
function sortShopCasesForDisplay(list: ShopCase[]): ShopCase[] {
  const autoFronted: ShopCase[] = [];
  const normal: ShopCase[] = [];
  for (const c of list) {
    if (isCaseAutoFronted(c)) autoFronted.push(c);
    else normal.push(c);
  }
  autoFronted.sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
    return tb - ta || b.id - a.id;
  });
  normal.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  return [...autoFronted, ...normal];
}

interface ShopMeta {
  id: number;
  merchantUserId: number;
  shopName: string;
  enabled: boolean;
  introVideoUrl: string | null;
  introPosterUrl: string | null;
  whatsapp: string | null;
  messengerUrl: string | null;
  stockNotice: string;
  merchantIcon: string | null;
}

const WhatsAppIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.15-.174.2-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
  </svg>
);

const MessengerIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.652V24l4.088-2.242c1.092.301 2.246.464 3.443.464 6.627 0 12-4.974 12-11.111S18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26L10.732 8l3.13 3.26L19.752 8l-6.561 6.963z" />
  </svg>
);

function getNumericPrice(item: ShopItem): number | null {
  if (item.isDualPrice || item.priceType === "dual" || item.priceType === "inquire") {
    return null;
  }
  if (item.priceType === "sale" && item.salePrice != null && item.salePrice > 0) {
    return item.salePrice;
  }
  if (item.price != null && item.price > 0) {
    return item.price;
  }
  return null;
}

function formatPriceShort(item: ShopItem): string {
  if (item.priceDisplay) return item.priceDisplay;
  if (item.priceType === "inquire") return "查詢";
  if (item.priceType === "dual" || item.isDualPrice) {
    if (item.price != null && item.salePrice != null) {
      return `$${item.price.toLocaleString()} / $${item.salePrice.toLocaleString()}`;
    }
    return item.price != null ? `$${item.price.toLocaleString()}（雙價）` : "查詢";
  }
  if (item.priceType === "sale" && item.salePrice != null) {
    return `特價 $${item.salePrice.toLocaleString()}`;
  }
  if (item.price != null && item.price > 0) {
    return `$${item.price.toLocaleString()}`;
  }
  return "查詢";
}

function formatStatusLabel(status: ShopItem["status"]): string {
  if (status === "sold") return "已售出";
  if (status === "reserved") return "預留中";
  return "有貨";
}

function buildMessengerLink(raw: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const s = raw.trim();
  if (/^https?:\/\/(m\.me|www\.messenger\.com|messenger\.com)/i.test(s)) return s;
  const fbMatch = s.match(/facebook\.com\/([^/?#]+)/i);
  if (fbMatch?.[1] && fbMatch[1] !== "profile.php" && fbMatch[1] !== "share") {
    return `https://m.me/${fbMatch[1]}`;
  }
  if (/^https?:\/\//i.test(s)) return s;
  return `https://m.me/${s.replace(/^@/, "")}`;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

// 強引用預載與已解碼快取：避免手機瀏覽器提前 GC 取消背景預載，並於開啟詳情時 0ms 辨識已就緒高清圖
const _loadedImageUrls = new Set<string>();
const _inflightImages = new Map<string, HTMLImageElement>();

function markImageLoaded(url: string): void {
  if (!url) return;
  _loadedImageUrls.add(url);
  _inflightImages.delete(url);
}

function prefetchImageUrl(url: string, highPriority = false): void {
  if (!url || _loadedImageUrls.has(url) || _inflightImages.has(url)) return;
  const img = new Image();
  img.decoding = "async";
  if (highPriority && "fetchPriority" in img) {
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "high";
  }
  _inflightImages.set(url, img);
  img.onload = () => {
    if (typeof img.decode === "function") {
      img.decode().catch(() => {}).finally(() => markImageLoaded(url));
    } else {
      markImageLoaded(url);
    }
  };
  img.onerror = () => {
    _inflightImages.delete(url);
  };
  img.src = url;
  if (img.complete && img.naturalWidth > 0) {
    markImageLoaded(url);
  }
}

interface CabinetCropFallback {
  wideImageUrl: string;
  dotX: number;
  dotY: number;
  boxX: number | null;
  boxY: number | null;
  boxW: number | null;
  boxH: number | null;
}

function CabinetCropPreview({
  crop,
  alt,
  badgeText,
}: {
  crop: CabinetCropFallback;
  alt: string;
  badgeText?: string;
}) {
  // 以貨品圓點／框選中心即時裁切放大已載入嘅展櫃闊相，零等待、絕不黑底空白
  const cx = crop.boxX != null && crop.boxW != null ? crop.boxX + crop.boxW / 2 : crop.dotX;
  const cy = crop.boxY != null && crop.boxH != null ? crop.boxY + crop.boxH / 2 : crop.dotY;
  const clampedX = Math.max(8, Math.min(92, cx));
  const clampedY = Math.max(8, Math.min(92, cy));
  const zoomScale =
    crop.boxW != null && crop.boxW > 0
      ? Math.max(1.8, Math.min(3.5, 78 / crop.boxW))
      : 2.6;

  return (
    <div className="absolute inset-0 overflow-hidden bg-slate-900">
      <img
        src={crop.wideImageUrl}
        alt={alt}
        loading="eager"
        decoding="sync"
        className="w-full h-full object-cover"
        style={{
          transformOrigin: `${clampedX}% ${clampedY}%`,
          transform: `scale(${zoomScale})`,
        }}
        draggable={false}
      />
      {badgeText && (
        <div className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-black/60 text-white backdrop-blur-sm pointer-events-none">
          <Loader2 className="w-3 h-3 animate-spin text-pink-300" />
          <span>{badgeText}</span>
        </div>
      )}
    </div>
  );
}

// ─── Pinch-to-Zoom Photo Viewer（重用共用 VirtualShopPinchZoomPhoto 元件） ──
function PinchZoomPhoto({
  src,
  alt,
  fallbackCrop,
  infoOpen,
  infoText,
  onToggleInfo,
  onZoomChange,
  onSwipeNext,
  onSwipePrev,
}: {
  src: string;
  alt: string;
  fallbackCrop?: CabinetCropFallback | null;
  infoOpen: boolean;
  infoText: string | null;
  onToggleInfo?: () => void;
  onZoomChange?: (zoomed: boolean) => void;
  onSwipeNext?: () => void;
  onSwipePrev?: () => void;
}) {
  return (
    <VirtualShopPinchZoomPhoto
      src={src}
      alt={alt}
      height={280}
      infoOpen={infoOpen}
      infoText={infoText}
      onToggleInfo={onToggleInfo}
        onZoomChange={onZoomChange}
        onSwipeNext={onSwipeNext}
        onSwipePrev={onSwipePrev}
      onImageLoad={(url) => markImageLoaded(url)}
      onImageError={(url) => _inflightImages.delete(url)}
      fallbackNode={
        fallbackCrop ? (
          <CabinetCropPreview
            crop={fallbackCrop}
            alt={`${alt}（展櫃即時預覽）`}
            badgeText="高清載入中..."
          />
        ) : undefined
      }
    />
  );
}

// ─── Ref-counted Body Scroll Lock（徹底鎖定 iOS Safari & Android Chrome 背景頁面，關閉時無跳位還原）─
let _vsScrollLockCount = 0;
let _vsSavedScrollY = 0;
let _vsPrevStyles: {
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverflow: string;
  bodyOverscroll: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
} | null = null;

export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    if (_vsScrollLockCount === 0) {
      _vsSavedScrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
      const html = document.documentElement;
      const body = document.body;
      _vsPrevStyles = {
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
      body.style.top = `-${_vsSavedScrollY}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
    }
    _vsScrollLockCount += 1;
    return () => {
      _vsScrollLockCount = Math.max(0, _vsScrollLockCount - 1);
      if (_vsScrollLockCount === 0 && _vsPrevStyles) {
        const html = document.documentElement;
        const body = document.body;
        html.style.overflow = _vsPrevStyles.htmlOverflow;
        html.style.overscrollBehavior = _vsPrevStyles.htmlOverscroll;
        body.style.overflow = _vsPrevStyles.bodyOverflow;
        body.style.overscrollBehavior = _vsPrevStyles.bodyOverscroll;
        body.style.position = _vsPrevStyles.bodyPosition;
        body.style.top = _vsPrevStyles.bodyTop;
        body.style.left = _vsPrevStyles.bodyLeft;
        body.style.right = _vsPrevStyles.bodyRight;
        body.style.width = _vsPrevStyles.bodyWidth;
        _vsPrevStyles = null;
        window.scrollTo({ top: _vsSavedScrollY, left: 0, behavior: "instant" as ScrollBehavior });
      }
    };
  }, [locked]);
}

// ─── 商戶相片管理底層彈窗（簡單版：多張原解像度上載、刪除確認、上移/下移、設為第一張、儲存）───
interface DraftPhoto {
  localKey: string;
  id: number | null;
  photoUrl: string;
  photoType: "merged" | "closeup";
  caption: string | null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("讀取相片失敗"));
    reader.readAsDataURL(file);
  });
}

interface MerchantVideoPatch {
  videoUrl: string | null;
  videoPosterUrl: string | null;
  videoDurationSec: number | null;
  videoSizeBytes: number | null;
  videoSortOrder?: number | null;
}

function formatVideoDuration(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "0:00";
  const s = Math.round(sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function formatBytesMB(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function uploadItemVideoWithProgress(
  itemId: number,
  file: File,
  onProgress: (phase: "uploading" | "processing", pct: number) => void
): Promise<MerchantVideoPatch & { width?: number; height?: number; bitrateKbps?: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/virtual-shop/item-video/${itemId}`, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name || "video.mp4"));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        onProgress("uploading", pct);
      }
    };
    xhr.upload.onload = () => {
      onProgress("processing", 100);
    };
    xhr.onerror = () => {
      reject(new Error("網絡連線中斷，影片上載失敗，原有影片已保留"));
    };
    xhr.ontimeout = () => {
      reject(new Error("影片處理逾時，原有影片已保留，請稍後再試"));
    };
    xhr.timeout = 260_000;
    xhr.onload = () => {
      let data: any = null;
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.ok) {
        resolve({
          videoUrl: data.videoUrl ?? null,
          videoPosterUrl: data.videoPosterUrl ?? null,
          videoDurationSec: data.videoDurationSec ?? null,
          videoSizeBytes: data.videoSizeBytes ?? null,
          width: data.width,
          height: data.height,
          bitrateKbps: data.bitrateKbps,
        });
      } else {
        reject(new Error(data?.error || `影片上載失敗（HTTP ${xhr.status}），原有影片已保留`));
      }
    };
    xhr.send(file);
  });
}

interface MerchantItemPatch {
  name: string;
  infoText?: string | null;
  isTestItem?: boolean;
  privateNote?: string | null;
  status: ShopItem["status"];
  priceType: ShopItem["priceType"];
  price: number | null;
  salePrice: number | null;
  priceDisplay: string | null;
  tagLabel: string | null;
  isDualPrice: boolean;
  editVersion: number;
}

interface MergedSubItemRow {
  localKey: string;
  name: string;
  priceText: string;
}

function parseSingleSubItemLine(rawLine: string): { name: string; priceText: string } | null {
  const cleaned = rawLine.replace(/^[・•\-\*]\s*/, "").trim();
  if (!cleaned) return null;

  // Pattern 1: "名稱：$150" / "名稱: $150 / 套" / "名稱：查詢"
  const colonIdx = Math.max(cleaned.lastIndexOf("："), cleaned.lastIndexOf(":"));
  if (colonIdx > 0 && colonIdx < cleaned.length - 1) {
    const left = cleaned.slice(0, colonIdx).trim();
    const right = cleaned.slice(colonIdx + 1).trim();
    if (left && right && /[\$＄\d]|查詢/.test(right)) {
      return { name: left, priceText: right };
    }
  }

  // Pattern 2: "龍鈔 $120/張" / "0139龍鈔 $120" / "銅牛 HK$650"
  const dollarMatch = cleaned.match(/^(.+?)\s+((?:HK|HKD)?\s*[\$＄]\s*\d[\d,]*(?:\.\d+)?(?:\s*\/\s*[^\s]+)?|價錢請查詢|查詢)$/i);
  if (dollarMatch && dollarMatch[1].trim() && dollarMatch[2].trim()) {
    return { name: dollarMatch[1].trim(), priceText: dollarMatch[2].trim() };
  }

  return null;
}

function parseMergedPriceDisplay(priceDisplay: string | null): {
  parsed: boolean;
  rows: MergedSubItemRow[];
  raw: string;
} {
  const raw = (priceDisplay ?? "").trim();
  if (!raw) {
    return {
      parsed: true,
      rows: [
        { localKey: "sub-0", name: "", priceText: "" },
        { localKey: "sub-1", name: "", priceText: "" },
      ],
      raw: "",
    };
  }

  // Try newline-separated lines first
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const parsedLines = lines.map(parseSingleSubItemLine);
    if (parsedLines.every((x): x is { name: string; priceText: string } => x !== null)) {
      return {
        parsed: true,
        rows: parsedLines.map((x, idx) => ({
          localKey: `sub-${idx}-${Date.now()}`,
          name: x.name,
          priceText: x.priceText,
        })),
        raw,
      };
    }
    return { parsed: false, rows: [], raw };
  }

  // Try full-width slash "／"-separated items (e.g. "銅牛 $650／銀牛 $50/枚")
  if (raw.includes("／") && !raw.includes("；") && !raw.includes("、")) {
    const segs = raw.split("／").map((s) => s.trim()).filter(Boolean);
    if (segs.length >= 2) {
      const parsedSegs = segs.map(parseSingleSubItemLine);
      if (parsedSegs.every((x): x is { name: string; priceText: string } => x !== null)) {
        return {
          parsed: true,
          rows: parsedSegs.map((x, idx) => ({
            localKey: `sub-${idx}-${Date.now()}`,
            name: x.name,
            priceText: x.priceText,
          })),
          raw,
        };
      }
    }
  }

  return { parsed: false, rows: [], raw };
}

const isSoldHiddenShopItem = (it: { status?: string; soldVisibility?: string | null }) => it.status === "sold" && it.soldVisibility === "hidden";
function PhotoManagerSheet({
  merchantUserId,
  item,
  initialPhotos,
  initialVideo,
  onSaved,
  onVideoChanged,
  onClose,
}: {
  merchantUserId: number;
  item: ShopItem;
  initialPhotos: ShopPhoto[];
  initialVideo: MerchantVideoPatch;
  onSaved: (result: { photos?: ShopPhoto[]; itemPatch?: MerchantItemPatch }) => void;
  onVideoChanged: (video: MerchantVideoPatch) => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const confirm = useConfirm();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  // 貨品影片 state（每件限 1 條；上載／更換／刪除即時生效並保留舊片防失敗）
  const [videoState, setVideoState] = useState<MerchantVideoPatch>(initialVideo);
  const [videoPos, setVideoPos] = useState<number | null>(initialVideo.videoSortOrder ?? item.videoSortOrder ?? null);
  const [videoUploadState, setVideoUploadState] = useState<{
    phase: "uploading" | "processing";
    pct: number;
  } | null>(null);
  const deleteVideoMutation = trpc.virtualShop.deleteItemVideo.useMutation();
  const setVideoPosMutation = trpc.virtualShop.setItemVideoSortOrder.useMutation();

  // 標題編輯 state
  const [titleDraft, setTitleDraft] = useState<string>(item.name);
  const initialItemSnapshotRef = useRef<ShopItem>({ ...item, photos: initialPhotos });
  const [pendingItemConflict, setPendingItemConflict] = useState<ItemEditConflict | null>(null);
  const [isVerifyingSave, setIsVerifyingSave] = useState(false);

  // 貨品資訊（公開顯示）編輯 state（純文字，上限 4000 字）
  const [infoDraft, setInfoDraft] = useState<string>(item.infoText ?? "");
  const [infoTouched, setInfoTouched] = useState(false);

  // 狀態編輯 state
  const [statusDraft, setStatusDraft] = useState<ShopItem["status"]>(item.status);
  const [soldVisibilityDraft, setSoldVisibilityDraft] = useState<"public" | "hidden">(item.soldVisibility ?? "public");

  // 售價編輯 state（string-backed，跟從 replit.md 規則）
  const initialIsMerged = Boolean(item.isDualPrice || item.priceType === "dual");
  const initialParsedMerged = parseMergedPriceDisplay(item.priceDisplay);
  const initialPriceMode: "fixed" | "sale" | "inquire" | "dual" =
    initialIsMerged
      ? "dual"
      : item.priceType === "sale"
        ? "sale"
        : item.priceType === "inquire" || (item.price == null && item.salePrice == null)
          ? "inquire"
          : "fixed";
  const [priceMode, setPriceMode] = useState<"fixed" | "sale" | "inquire" | "dual">(initialPriceMode);
  const [priceStr, setPriceStr] = useState<string>(
    item.price != null && item.price > 0 ? String(item.price) : ""
  );
  const [salePriceStr, setSalePriceStr] = useState<string>(
    item.salePrice != null && item.salePrice > 0 ? String(item.salePrice) : ""
  );
  const [subItemRows, setSubItemRows] = useState<MergedSubItemRow[]>(() =>
    initialParsedMerged.parsed
      ? initialParsedMerged.rows
      : [
          { localKey: "sub-init-0", name: "", priceText: "" },
          { localKey: "sub-init-1", name: "", priceText: "" },
        ]
  );
  const [useRawDualText, setUseRawDualText] = useState<boolean>(
    initialIsMerged && !initialParsedMerged.parsed
  );
  const [rawDualText, setRawDualText] = useState<string>(initialParsedMerged.raw);
  const [priceTouched, setPriceTouched] = useState(false);
  const [priceUnitEdit, setPriceUnitEdit] = useState<string>((item as any).priceUnit ?? 'all'); const updateDetails11EditMut = trpc.virtualShop.updateItemDetails11.useMutation();
  const [detailTextEdit, setDetailTextEdit] = useState<string>((item as any).conditionText ?? '');

  // 相片草稿 state
  const [drafts, setDrafts] = useState<DraftPhoto[]>(() =>
    initialPhotos.map((p, idx) => ({
      localKey: `existing-${p.id}-${idx}`,
      id: p.id,
      photoUrl: p.photoUrl,
      photoType: p.photoType,
      caption: p.caption,
    }))
  );
  const photoSignature = (photos: Array<{
    id?: number | null;
    photoUrl: string;
    photoType: ShopPhoto["photoType"];
    caption?: string | null;
  }>) =>
    JSON.stringify(
      photos.map((photo) => ({
        id: photo.id ?? null,
        photoUrl: photo.photoUrl,
        photoType: photo.photoType,
        caption: photo.caption ?? null,
      }))
    );
  const photosChanged =
    photoSignature(drafts) !== photoSignature(initialItemSnapshotRef.current.photos);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);

  // 私人備註 state（僅商戶本人／超級管理員可見）
  const trpcUtils = trpc.useUtils();
  const privateNoteQuery = trpc.virtualShop.getItemPrivateNote.useQuery(
    { itemId: item.id },
    { staleTime: 30_000 }
  );
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [noteTouched, setNoteTouched] = useState(false);

  useEffect(() => {
    if (!noteTouched && privateNoteQuery.data !== undefined) {
      setNoteDraft(privateNoteQuery.data.privateNote ?? "");
    }
  }, [privateNoteQuery.data, noteTouched]);

  useEffect(() => {
    const baseline = initialItemSnapshotRef.current;
    if (item.id !== baseline.id || item.editVersion <= baseline.editVersion) return;

    const hasDraftChanges =
      titleDraft.trim() !== baseline.name.trim() ||
      infoDraft.trim() !== (baseline.infoText ?? "").trim() ||
      statusDraft !== baseline.status || (statusDraft === "sold" ? soldVisibilityDraft : "public") !== (baseline.status === "sold" ? (baseline.soldVisibility ?? "public") : "public") ||
      priceTouched ||
      photosChanged ||
      noteTouched;
    // Keep all local edits intact. The server compares each edited field against
    // this baseline at save time and only asks for a choice on overlapping edits.
    if (hasDraftChanges) return;

    const nextItem = item;
    const nextIsMerged = Boolean(nextItem.isDualPrice || nextItem.priceType === "dual");
    const nextParsedMerged = parseMergedPriceDisplay(nextItem.priceDisplay);
    const nextPriceMode: "fixed" | "sale" | "inquire" | "dual" =
      nextIsMerged
        ? "dual"
        : nextItem.priceType === "sale"
          ? "sale"
          : nextItem.priceType === "inquire" || (nextItem.price == null && nextItem.salePrice == null)
            ? "inquire"
            : "fixed";

    initialItemSnapshotRef.current = { ...nextItem, photos: initialPhotos };
    setPendingItemConflict(null);
    setTitleDraft(nextItem.name);
    setInfoDraft(nextItem.infoText ?? "");
    setInfoTouched(false);
    setStatusDraft(nextItem.status);
    setPriceMode(nextPriceMode);
    setPriceStr(nextItem.price != null && nextItem.price > 0 ? String(nextItem.price) : "");
    setSalePriceStr(nextItem.salePrice != null && nextItem.salePrice > 0 ? String(nextItem.salePrice) : "");
    setSubItemRows(
      nextParsedMerged.parsed
        ? nextParsedMerged.rows
        : [
            { localKey: `sub-sync-${nextItem.id}-0`, name: "", priceText: "" },
            { localKey: `sub-sync-${nextItem.id}-1`, name: "", priceText: "" },
          ]
    );
    setUseRawDualText(nextIsMerged && !nextParsedMerged.parsed);
    setRawDualText(nextParsedMerged.raw);
    setPriceTouched(false);
    setDrafts(
      initialPhotos.map((photo, index) => ({
        localKey: `existing-${photo.id}-${index}`,
        id: photo.id,
        photoUrl: photo.photoUrl,
        photoType: photo.photoType,
        caption: photo.caption,
      }))
    );
    setVideoState(initialVideo);
    setNoteTouched(false);
    void privateNoteQuery.refetch();
  }, [
    item.editVersion,
    item.id,
    item.name,
    item.infoText,
    item.status,
    item.isDualPrice,
    item.priceType,
    item.price,
    item.salePrice,
    item.priceDisplay,
    initialPhotos,
    initialVideo,
    titleDraft,
    infoTouched,
    statusDraft,
    priceTouched,
    photosChanged,
    noteTouched,
    privateNoteQuery.refetch,
  ]);

  const uploadMutation = trpc.virtualShop.uploadItemPhoto.useMutation();
  const updateItemMutation = trpc.virtualShop.merchantUpdateItem.useMutation();

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = "";

    const allowed = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
    setUploadProgress({ current: 0, total: files.length });
    let uploadedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgress({ current: i + 1, total: files.length });
        const mime = (file.type || "").toLowerCase();
        if (!allowed.has(mime)) {
          toast.error(`「${file.name}」格式不支援，只接受 JPG、PNG 或 WebP`, {
            className: "bb-toast-err",
            duration: 4000,
          });
          continue;
        }
        if (file.size > 20 * 1024 * 1024) {
          toast.error(`「${file.name}」超過 20MB 上限`, {
            className: "bb-toast-err",
            duration: 4000,
          });
          continue;
        }
        // 原解像度直接讀取並上載至 S3，絕不壓縮或縮細解像度
        const dataUrl = await readFileAsDataUrl(file);
        const res = await uploadMutation.mutateAsync({
          itemId: item.id,
          base64Data: dataUrl,
          mimeType: mime,
        });
        setDrafts((prev) => [
          ...prev,
          {
            localKey: `new-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
            id: null,
            photoUrl: res.photoUrl,
            photoType: "closeup",
            caption: null,
          },
        ]);
        uploadedCount++;
      }
      if (uploadedCount > 0) {
        toast.success(`已上載 ${uploadedCount} 張原解像度相片，按「儲存設定」即可生效`, {
          className: "bb-toast-success",
          duration: 3500,
        });
      }
    } catch (err: any) {
      toast.error(err?.message || "上載相片失敗，請稍後再試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    } finally {
      setUploadProgress(null);
    }
  };

  const movePhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= drafts.length) return;
    setDrafts((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const setAsFirst = (index: number) => {
    if (index <= 0 || index >= drafts.length) return;
    setDrafts((prev) => {
      const next = [...prev];
      const [picked] = next.splice(index, 1);
      next.unshift(picked);
      return next;
    });
  };

  const handleDeletePhoto = async (index: number) => {
    const ok = await confirm({
      title: "確定刪除此相片？",
      description: "刪除後按「儲存設定」即會從貨品詳情移除此相片。",
      confirmText: "確定刪除",
      cancelText: "取消",
      tone: "danger",
    });
    if (!ok) return;
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const editSourceLabel = (source: string | null) => {
    const labels: Record<string, string> = {
      merchant_edit: "商戶編輯",
      admin_edit: "管理員編輯",
      photo_update: "相片更新",
      private_note: "私人備註更新",
      package_import: "資料匯入",
      auto_info: "自動生成資訊",
    };
    return source ? labels[source] ?? "其他資料更新" : "舊資料未記錄來源";
  };

  const editTimeLabel = (value: string | null) => {
    if (!value) return "時間未記錄";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "時間未記錄"
      : date.toLocaleString("zh-HK", { timeZone: "Asia/Hong_Kong" });
  };

  const handleSave = async () => {
    if (pendingItemConflict) {
      toast.info("請先選擇如何處理已變更的欄位；草稿仍保留。", {
        className: "bb-toast-info",
        duration: 3500,
      });
      return;
    }
    try {
      const baseline = initialItemSnapshotRef.current;
      const trimmedTitle = titleDraft.trim();
      if (!trimmedTitle) {
        toast.error("貨品標題不可空白", { className: "bb-toast-err", duration: 3500 });
        return;
      }
      const titleChanged = trimmedTitle !== baseline.name.trim();
      const trimmedInfo = infoDraft.trim();
      const infoChanged = infoTouched && trimmedInfo !== (baseline.infoText ?? "").trim();
      const statusChanged = statusDraft !== baseline.status;
    const effectiveSoldVisibility = statusDraft === "sold" ? soldVisibilityDraft : "public";
    const soldVisibilityChanged = effectiveSoldVisibility !== (baseline.status === "sold" ? (baseline.soldVisibility ?? "public") : "public");
      let parsedPrice: number | null = null;
      let parsedSalePrice: number | null = null;
      let validSubItems: Array<{ name: string; priceText: string }> | undefined;
      let validRawDualText: string | undefined;

      if (priceTouched) {
        if (priceMode === "dual") {
          if (useRawDualText) {
            const rawTrimmed = rawDualText.trim();
            if (!rawTrimmed) {
              toast.error("請輸入多價貨品的價錢文字", { className: "bb-toast-err", duration: 3500 });
              return;
            }
            validRawDualText = rawTrimmed;
          } else {
            const cleaned = subItemRows.map((r) => ({
              name: r.name.trim(),
              priceText: r.priceText.trim(),
            }));
            if (cleaned.length === 0) {
              toast.error("請至少保留一個合併子項", { className: "bb-toast-err", duration: 3500 });
              return;
            }
            for (let i = 0; i < cleaned.length; i++) {
              if (!cleaned[i].name || !cleaned[i].priceText) {
                toast.error(`第 ${i + 1} 行子項請填寫完整名稱及價錢`, {
                  className: "bb-toast-err",
                  duration: 3500,
                });
                return;
              }
            }
            validSubItems = cleaned;
          }
        } else if (priceMode === "fixed") {
          const trimmed = priceStr.trim();
          if (trimmed !== "") {
            const num = Number(trimmed);
            if (!Number.isFinite(num) || num < 0) {
              toast.error("請輸入有效的售價金額", { className: "bb-toast-err", duration: 3500 });
              return;
            }
            parsedPrice = num > 0 ? num : null;
          }
        } else if (priceMode === "sale") {
          const spNum = Number(salePriceStr.trim());
          if (!salePriceStr.trim() || !Number.isFinite(spNum) || spNum <= 0) {
            toast.error("請輸入有效的特價金額", { className: "bb-toast-err", duration: 3500 });
            return;
          }
          parsedSalePrice = spNum;
          const pTrim = priceStr.trim();
          if (pTrim !== "") {
            const pNum = Number(pTrim);
            if (Number.isFinite(pNum) && pNum > 0) parsedPrice = pNum;
          }
        }
      }

      let pricePatch:
        | {
            priceType: ShopItem["priceType"];
            price: number | null;
            salePrice: number | null;
            priceDisplay?: string | null;
            subItems?: Array<{ name: string; priceText: string }>;
          }
        | undefined;
      if (priceTouched) {
        if (priceMode === "dual") {
          const nextPriceDisplay = validSubItems
            ? validSubItems.map((row) => `${row.name} ${row.priceText}`).join("\n")
            : validRawDualText ?? "";
          const priceUnchanged =
            baseline.priceType === "dual" &&
            baseline.isDualPrice &&
            baseline.priceDisplay === nextPriceDisplay;
          if (!priceUnchanged) {
            pricePatch = {
              priceType: "dual",
              price: null,
              salePrice: null,
              ...(validSubItems ? { subItems: validSubItems } : { priceDisplay: validRawDualText }),
            };
          }
        } else {
          const nextType: ShopItem["priceType"] =
            priceMode === "fixed" && parsedPrice == null ? "inquire" : priceMode;
          const nextPrice = priceMode === "inquire" ? null : parsedPrice;
          const nextSalePrice = priceMode === "sale" ? parsedSalePrice : null;
          const priceUnchanged =
            baseline.priceType === nextType &&
            Number(baseline.price ?? 0) === Number(nextPrice ?? 0) &&
            Number(baseline.salePrice ?? 0) === Number(nextSalePrice ?? 0) &&
            !baseline.isDualPrice;
          if (!priceUnchanged) {
            pricePatch = {
              priceType: nextType,
              price: nextPrice,
              salePrice: nextSalePrice,
            };
          }
        }
      }

      const noteValue = noteDraft.trim().length > 0 ? noteDraft : null;
      const noteChanged =
        noteTouched && (privateNoteQuery.data?.privateNote ?? null) !== noteValue;
      const itemChanged = titleChanged || infoChanged || statusChanged || soldVisibilityChanged || Boolean(pricePatch);
      const details11Changed = priceUnitEdit !== ((item as any).priceUnit ?? 'all') || (detailTextEdit || null) !== ((item as any).conditionText ?? null);
      const videoPosChanged = Boolean(videoState?.videoUrl) && clampVideoPos(videoPos, drafts.length) !== clampVideoPos(initialVideo.videoSortOrder ?? item.videoSortOrder, drafts.length);
      const shouldSave = details11Changed || itemChanged || photosChanged || noteChanged || videoPosChanged || statusDraft === 'sold';
      if (!shouldSave) {
        toast.info("沒有更改，未送出儲存", {
          className: "bb-toast-info",
          duration: 3000,
        });
        return;
      }

      // 價錢單位／詳情欄獨立儲存，唔受主貨品版本衝突或核對阻擋。
    if (details11Changed) {
        await updateDetails11EditMut.mutateAsync({ shopId: (item as any).shopId, itemId: item.id, priceUnit: priceUnitEdit, conditionText: detailTextEdit || null, certificateText: (item as any).certificateText ?? null, flawText: (item as any).flawText ?? null, handoverText: (item as any).handoverText ?? null });
    }
    const changedLabels: string[] = [];
      if (titleChanged) changedLabels.push("名稱");
      if (pricePatch) changedLabels.push("價錢");
      if (infoChanged) changedLabels.push("資訊");
      if (statusChanged) changedLabels.push("狀態");
      if (soldVisibilityChanged) changedLabels.push("已售出顯示");
      if (photosChanged) changedLabels.push("相片");
      if (noteChanged) changedLabels.push("私人備註");
      if (details11Changed) changedLabels.push("價錢單位／詳情");

      const res = await updateItemMutation.mutateAsync({
        itemId: item.id,
        expectedVersion: Number(baseline.editVersion ?? 0),
        baseValues: {
          name: baseline.name,
          infoText: baseline.infoText ?? null,
          privateNote: privateNoteQuery.data?.privateNote ?? baseline.privateNote ?? null,
          status: baseline.status,
          soldVisibility: baseline.soldVisibility ?? "public",
          price: {
            priceType: baseline.priceType,
            price: baseline.price,
            salePrice: baseline.salePrice,
            priceDisplay: baseline.priceDisplay,
            isDualPrice: baseline.isDualPrice,
          },
          photos: (baseline.photos ?? []).map((photo, index) => ({
            id: photo.id,
            photoUrl: photo.photoUrl,
            photoType: photo.photoType,
            caption: photo.caption,
            sortOrder: photo.sortOrder ?? index + 1,
          })),
        },
        ...(titleChanged ? { name: trimmedTitle } : {}),
        ...(infoChanged ? { infoText: trimmedInfo.length > 0 ? trimmedInfo : null } : {}),
        ...(noteChanged ? { privateNote: noteValue } : {}),
        status: statusDraft,
        soldVisibility: effectiveSoldVisibility,
        ...(pricePatch ?? {}),
        ...(photosChanged
          ? {
              photos: drafts.filter((draft) => draft.photoType !== "presenter" && (draft.id == null || draft.id > 0)).map((draft) => ({
                id: draft.id,
                photoUrl: draft.photoUrl,
                photoType: draft.photoType,
                caption: draft.caption,
              })),
            }
          : {}),
      });
      if (!res.ok) {
        const conflict = res;
        setPendingItemConflict({
          conflictFields: conflict.conflictFields,
          currentItem: conflict.currentItem,
          photos: conflict.photos,
        });
        const fieldLabels: Record<string, string> = {
          name: "名稱",
          infoText: "貨品資訊",
          privateNote: "私人備註",
          status: "狀態", soldVisibility: "已售出顯示",
          price: "價錢",
          photos: "相片",
          unknown: "貨品資料",
        };
        const affectedFields = conflict.conflictFields
          .map((field) => {
            const fieldMetadata =
              conflict.currentItem.fieldEditMetadata[
                field as keyof typeof conflict.currentItem.fieldEditMetadata
              ];
            return fieldMetadata
              ? `${fieldLabels[field] ?? field}（${editTimeLabel(fieldMetadata.at)}，${editSourceLabel(fieldMetadata.source)}）`
              : `${fieldLabels[field] ?? field}（來源／時間未記錄）`;
          })
          .join("、");
        toast.warning(
          `${affectedFields || "貨品資料"}有較新版本。今次草稿未儲存，內容已保留；請選擇覆蓋或合併。`,
          { className: "bb-toast-info", duration: 6000 }
        );
        return;
      }
      const updatedItemPatch = res.item;
      if ((statusChanged || soldVisibilityChanged) && updatedItemPatch.soldVisibility !== effectiveSoldVisibility) throw new Error("儲存後讀回核實失敗：已售出顯示設定未有正確儲存，請重新開啟表單再試。");
      const savedPhotos: ShopPhoto[] = res.photos ?? baseline.photos ?? [];
      const committedSnapshot: ShopItem = {
        ...baseline,
        ...updatedItemPatch,
        photos: savedPhotos,
      };
      // Mutation 回覆代表 server transaction 已提交；先更新 baseline，避免讀回失敗後
      // 用同一張舊表單重試時誤觸發自我版本衝突。
      initialItemSnapshotRef.current = committedSnapshot;
      setIsVerifyingSave(true);

      const verificationIssues: string[] = [];
      let hasContentMismatch = false;
      let remoteVersionAdvanced = false;
      let freshItem: ShopItem | undefined;
      let freshPhotos: ShopPhoto[] | undefined;
      const sameNullableNumber = (left: number | null, right: number | null) =>
        left == null && right == null
          ? true
          : left != null && right != null && Number(left) === Number(right);

      try {
        await trpcUtils.virtualShop.getShopData.invalidate({ merchantUserId });
        if (item.caseId != null) {
          await trpcUtils.virtualShop.getCaseItemDetails.invalidate({ caseId: item.caseId });
        }
        const freshShop = await trpcUtils.virtualShop.getShopData.fetch({ merchantUserId });
        freshItem = [
          ...(freshShop.cases ?? []).flatMap((shopCase) => shopCase.items ?? []),
          ...(freshShop.unassignedItems ?? []),
        ].find((candidate) => candidate.id === item.id);

        if (!freshItem) {
          verificationIssues.push("貨品欄位讀回");
          hasContentMismatch = true;
        } else {
          const itemFieldsMatch =
            freshItem.name === updatedItemPatch.name &&
            (freshItem.infoText ?? null) === (updatedItemPatch.infoText ?? null) &&
            freshItem.status === updatedItemPatch.status && (freshItem.soldVisibility ?? "public") === (updatedItemPatch.soldVisibility ?? "public") &&
            freshItem.priceType === updatedItemPatch.priceType &&
            sameNullableNumber(freshItem.price, updatedItemPatch.price) &&
            sameNullableNumber(freshItem.salePrice, updatedItemPatch.salePrice) &&
            (freshItem.priceDisplay ?? null) === (updatedItemPatch.priceDisplay ?? null);
          if (!itemFieldsMatch) {
            verificationIssues.push("名稱／價錢／資訊讀回");
            hasContentMismatch = true;
          }
          if (Number(freshItem.editVersion ?? 0) > Number(updatedItemPatch.editVersion ?? 0)) {
            verificationIssues.push("儲存後另有更新");
            hasContentMismatch = true;
            remoteVersionAdvanced = true;
          } else if (Number(freshItem.editVersion ?? 0) < Number(updatedItemPatch.editVersion ?? 0)) {
            verificationIssues.push("讀回版本未追上");
          }
        }

        if (photosChanged) {
          await trpcUtils.virtualShop.getItemDetail.invalidate({ itemId: item.id });
          if (videoState?.videoUrl) {
        await setVideoPosMutation.mutateAsync({
          itemId: item.id,
          videoSortOrder: clampVideoPos(videoPos, drafts.filter((d) => d.photoType !== "presenter").length),
        });
        onVideoChanged({ ...videoState, videoSortOrder: clampVideoPos(videoPos, drafts.length) });
      }
      const freshDetail = await trpcUtils.virtualShop.getItemDetail.fetch({ itemId: item.id });
          freshPhotos = freshDetail.photos ?? [];
          const sentMatchesSaved = photoCollectionsMatch(drafts, savedPhotos, {
            origin: window.location.origin,
          });
          const savedMatchesReadback = photoCollectionsMatch(savedPhotos, freshPhotos, {
            origin: window.location.origin,
            actualPrimaryUrl: freshItem?.thumbnailUrl,
          });
          if (!sentMatchesSaved || !savedMatchesReadback) {
            verificationIssues.push("相片內容／順序／主圖");
            hasContentMismatch = true;
          }
        }

        if (noteChanged) {
          trpcUtils.virtualShop.getItemPrivateNote.setData(
            { itemId: item.id },
            { itemId: item.id, privateNote: updatedItemPatch.privateNote ?? null }
          );
        }
      } catch {
        verificationIssues.push("重新讀取核對");
      } finally {
        setIsVerifyingSave(false);
      }

      onSaved({ photos: savedPhotos, itemPatch: updatedItemPatch });

      if (!hasContentMismatch) {
        const canonicalItem: ShopItem = {
          ...committedSnapshot,
          ...(freshItem ?? {}),
          editVersion: Math.max(
            Number(committedSnapshot.editVersion ?? 0),
            Number(freshItem?.editVersion ?? 0)
          ),
          privateNote: updatedItemPatch.privateNote ?? null,
          photos: savedPhotos,
        };
        initialItemSnapshotRef.current = canonicalItem;
        setTitleDraft(canonicalItem.name);
        setInfoDraft(canonicalItem.infoText ?? "");
        setInfoTouched(false);
        setStatusDraft(canonicalItem.status);
        const nextIsMerged = Boolean(canonicalItem.isDualPrice || canonicalItem.priceType === "dual");
        const nextParsedMerged = parseMergedPriceDisplay(canonicalItem.priceDisplay);
        const nextPriceMode: "fixed" | "sale" | "inquire" | "dual" =
          nextIsMerged
            ? "dual"
            : canonicalItem.priceType === "sale"
              ? "sale"
              : canonicalItem.priceType === "inquire" ||
                  (canonicalItem.price == null && canonicalItem.salePrice == null)
                ? "inquire"
                : "fixed";
        setPriceMode(nextPriceMode);
        setPriceStr(canonicalItem.price != null && canonicalItem.price > 0 ? String(canonicalItem.price) : "");
        setSalePriceStr(
          canonicalItem.salePrice != null && canonicalItem.salePrice > 0
            ? String(canonicalItem.salePrice)
            : ""
        );
        setSubItemRows(
          nextParsedMerged.parsed
            ? nextParsedMerged.rows
            : [
                { localKey: `sub-saved-${canonicalItem.id}-0`, name: "", priceText: "" },
                { localKey: `sub-saved-${canonicalItem.id}-1`, name: "", priceText: "" },
              ]
        );
        setUseRawDualText(nextIsMerged && !nextParsedMerged.parsed);
        setRawDualText(nextParsedMerged.raw);
        setPriceTouched(false);
        setDrafts(
          canonicalItem.photos.map((photo, index) => ({
            localKey: `existing-${photo.id}-${index}`,
            id: photo.id,
            photoUrl: photo.photoUrl,
            photoType: photo.photoType,
            caption: photo.caption,
          }))
        );
        if (noteChanged) {
          setNoteDraft(canonicalItem.privateNote ?? "");
          setNoteTouched(false);
        }
        setPendingItemConflict(null);
      } else if (remoteVersionAdvanced) {
        if (freshItem) {
          setPendingItemConflict({
            conflictFields: ["unknown"],
            currentItem: {
              id: freshItem.id,
              name: freshItem.name,
              infoText: freshItem.infoText,
              privateNote: freshItem.privateNote ?? null,
              status: freshItem.status,
              priceType: freshItem.priceType,
              price: freshItem.price,
              salePrice: freshItem.salePrice,
              priceDisplay: freshItem.priceDisplay,
              isDualPrice: freshItem.isDualPrice,
              editVersion: freshItem.editVersion,
              lastEditAt: null,
              lastEditSource: null,
              fieldEditMetadata: {},
            },
            photos: freshPhotos ?? savedPhotos,
          });
        }
      }

      if (verificationIssues.length === 0) {

        toast.success(`已儲存並核實：${changedLabels.join("、")}`, {
          className: "bb-toast-success",
          duration: 3000,
        });
      } else {
        toast.warning(
          `已儲存：${changedLabels.join("、")}。重新讀取發現${verificationIssues.join("、")}問題；伺服器已提交並更新版本。${
            hasContentMismatch ? "草稿已保留，請檢查後再決定是否重試。" : "表單已同步伺服器回覆，可稍後再核對。"
          }`,
          {
            className: "bb-toast-info",
            duration: 5000,
          }
        );
      }
    } catch (err: any) {
      const isConflict =
        err?.data?.code === "CONFLICT" ||
        String(err?.message ?? "").includes("已被其他操作更新");
      toast.error(
        isConflict
          ? "伺服器拒絕了過期草稿；今次未儲存，草稿仍保留。請重試，或先載入最新資料再合併。"
          : (String(err?.message ?? "").includes("baseValues") || String(err?.message ?? "").includes("too_small") || String(err?.message ?? "").includes("invalid_") ? "儲存唔到：有相片資料唔完整。請取消並重新開啟表單再試；如果再出現，請截圖俾管理員跟進。" : err?.message) || "儲存失敗，請稍後再試",
        {
        className: "bb-toast-err",
        duration: 4000,
        }
      );
    } finally {
      setIsVerifyingSave(false);
    }
  };

  const resolvePendingItemConflict = (resolution: "overwrite" | "merge") => {
    if (!pendingItemConflict) return;
    const conflict = pendingItemConflict;
    const previous = initialItemSnapshotRef.current;
    const latest: ShopItem = {
      ...previous,
      ...conflict.currentItem,
      photos: conflict.photos,
      privateNote: conflict.currentItem.privateNote ?? null,
    };
    const conflictFields = new Set(conflict.conflictFields);
    const mergeUnknown = resolution === "merge" && conflictFields.has("unknown");
    const useRemote = (field: string, locallyDirty: boolean) =>
      !locallyDirty || (resolution === "merge" && (conflictFields.has(field) || mergeUnknown));

    const nameDirty = titleDraft.trim() !== previous.name.trim();
    const infoDirty = infoDraft.trim() !== (previous.infoText ?? "").trim();
    const statusDirty = statusDraft !== previous.status;
    const priceDirty = priceTouched;
    const photoDirty = photosChanged;
    const noteDirty =
      noteTouched &&
      (privateNoteQuery.data?.privateNote ?? previous.privateNote ?? null) !==
        (noteDraft.trim().length > 0 ? noteDraft : null);

    initialItemSnapshotRef.current = latest;
    if (useRemote("name", nameDirty)) setTitleDraft(latest.name);
    if (useRemote("infoText", infoDirty)) {
      setInfoDraft(latest.infoText ?? "");
      setInfoTouched(false);
    }
    if (useRemote("status", statusDirty)) setStatusDraft(latest.status);
    if (useRemote("price", priceDirty)) {
      const nextIsMerged = Boolean(latest.isDualPrice || latest.priceType === "dual");
      const nextParsed = parseMergedPriceDisplay(latest.priceDisplay);
      const nextMode: "fixed" | "sale" | "inquire" | "dual" = nextIsMerged
        ? "dual"
        : latest.priceType === "sale"
          ? "sale"
          : latest.priceType === "inquire" || (latest.price == null && latest.salePrice == null)
            ? "inquire"
            : "fixed";
      setPriceMode(nextMode);
      setPriceStr(latest.price != null && latest.price > 0 ? String(latest.price) : "");
      setSalePriceStr(latest.salePrice != null && latest.salePrice > 0 ? String(latest.salePrice) : "");
      setSubItemRows(
        nextParsed.parsed
          ? nextParsed.rows
          : [
              { localKey: `sub-conflict-${latest.id}-0`, name: "", priceText: "" },
              { localKey: `sub-conflict-${latest.id}-1`, name: "", priceText: "" },
            ]
      );
      setUseRawDualText(nextIsMerged && !nextParsed.parsed);
      setRawDualText(nextParsed.raw);
      setPriceTouched(false);
    }
    if (useRemote("photos", photoDirty)) {
      setDrafts(
        conflict.photos.map((photo, index) => ({
          localKey: `existing-${photo.id}-${index}`,
          id: photo.id,
          photoUrl: photo.photoUrl,
          photoType: photo.photoType,
          caption: photo.caption,
        }))
      );
    }
    if (useRemote("privateNote", noteDirty)) {
      setNoteDraft(latest.privateNote ?? "");
      setNoteTouched(false);
      trpcUtils.virtualShop.getItemPrivateNote.setData(
        { itemId: item.id },
        { itemId: item.id, privateNote: latest.privateNote ?? null }
      );
    }
    setPendingItemConflict(null);
    if (resolution === "overwrite") {
      toast.info("已載入最新版本作為比較基準；你的草稿仍保留。按「儲存設定」即可覆蓋同欄位最新值。", {
        className: "bb-toast-info",
        duration: 4500,
      });
    } else {
      toast.info("已採用伺服器最新的衝突欄位；其他草稿仍保留。按「儲存設定」保存其餘修改。", {
        className: "bb-toast-info",
        duration: 4500,
      });
    }
  };

  const handleVideoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const mime = (file.type || "").toLowerCase();
    const allowedMimes = new Set(["video/mp4", "video/quicktime", "video/webm", "video/x-m4v", ""]);
    const allowedExts = new Set(["mp4", "mov", "webm", "m4v"]);
    if (!allowedMimes.has(mime) || !allowedExts.has(ext)) {
      toast.error("影片格式不支援，只接受 MP4、MOV 或 WebM 格式", {
        className: "bb-toast-err",
        duration: 4000,
      });
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      toast.error(`「${file.name}」超過 100MB 原檔上限，請先裁剪後再上載`, {
        className: "bb-toast-err",
        duration: 4000,
      });
      return;
    }

    setVideoUploadState({ phase: "uploading", pct: 0 });
    try {
      const res = await uploadItemVideoWithProgress(item.id, file, (phase, pct) => {
        setVideoUploadState({ phase, pct });
      });
      const nextVideo: MerchantVideoPatch = {
        videoUrl: res.videoUrl,
        videoPosterUrl: res.videoPosterUrl,
        videoDurationSec: res.videoDurationSec,
        videoSizeBytes: res.videoSizeBytes,
      };
      setVideoState(nextVideo);
      onVideoChanged(nextVideo);
      toast.success(
        `貨品影片已壓縮上載完成（${formatVideoDuration(res.videoDurationSec)} · ${formatBytesMB(res.videoSizeBytes)}）`,
        {
          className: "bb-toast-success",
          duration: 4000,
        }
      );
    } catch (err: any) {
      toast.error(err?.message || "影片處理失敗，原有影片已保留", {
        className: "bb-toast-err",
        duration: 4000,
      });
    } finally {
      setVideoUploadState(null);
    }
  };

  const handleDeleteVideo = async () => {
    const ok = await confirm({
      title: "確定刪除此貨品影片？",
      description: "刪除後會立即移除詳情頁影片及伺服器儲存檔案，不可復原。",
      confirmText: "確定刪除",
      cancelText: "取消",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await deleteVideoMutation.mutateAsync({ itemId: item.id });
      const cleared: MerchantVideoPatch = {
        videoUrl: null,
        videoPosterUrl: null,
        videoDurationSec: null,
        videoSizeBytes: null,
      };
      setVideoState(cleared);
      onVideoChanged(cleared);
      toast.success("貨品影片已刪除", {
        className: "bb-toast-success",
        duration: 3000,
      });
    } catch (err: any) {
      toast.error(err?.message || "刪除影片失敗，請稍後再試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const isBusy =
    Boolean(uploadProgress) ||
    Boolean(videoUploadState) ||
    isVerifyingSave ||
    deleteVideoMutation.isPending ||
    updateItemMutation.isPending;

  const photoMgrScrollRef = useRef<HTMLDivElement | null>(null);
  const photoMgrPull = useBottomSheetPullDismiss({
    onClose,
    disabled: isBusy,
    scrollRef: photoMgrScrollRef,
  });

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-end overscroll-none"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60 touch-none" />
      <div
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "90vh", ...photoMgrPull.sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...photoMgrPull.sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        {/* 標題（統一向下拉關閉，無右上角按鈕；底部保留取消） */}
        <div className="px-4 pb-3 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-[#D81B60]" />
                商戶管理
              </h3>
              <p className="text-xs text-gray-500 truncate mt-0.5">
                #{item.itemNumber} {item.name}
              </p>
            </div>
          </div>
        </div>

        {/* 單一可滾動內容：0. 貨品標題  1. 貨品狀態  2. 貨品售價／合併子項  3. 私人備註  4. 相片管理 */}
        <div
          ref={photoMgrScrollRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-4"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {pendingItemConflict && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-xs text-amber-950 space-y-2"
            >
              <p className="font-semibold">
                {pendingItemConflict.conflictFields
                  .map((field) => {
                    const labels: Record<string, string> = {
                      name: "名稱",
                      infoText: "貨品資訊",
                      privateNote: "私人備註",
                      status: "狀態",
                      price: "價錢",
                      photos: "相片",
                      unknown: "貨品資料",
                    };
                    const fieldMetadata = pendingItemConflict.currentItem.fieldEditMetadata[field];
                    const label = labels[field] ?? field;
                    return fieldMetadata
                      ? `${label}（${editTimeLabel(fieldMetadata.at)}，${editSourceLabel(fieldMetadata.source)}）`
                      : `${label}（欄位來源／時間未記錄）`;
                  })
                  .join("、") || "貨品資料"}
                有較新版本。今次草稿未儲存，草稿仍保留。
              </p>
              <p>選擇「合併」會保留最新衝突欄位；選擇「用我的草稿覆蓋」會以你的草稿取代衝突欄位。</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => resolvePendingItemConflict("merge")}
                  className="rounded-lg border border-amber-500 bg-white px-3 py-1.5 font-bold text-amber-900"
                >
                  合併並保留最新值
                </button>
                <button
                  type="button"
                  onClick={() => resolvePendingItemConflict("overwrite")}
                  className="rounded-lg bg-amber-700 px-3 py-1.5 font-bold text-white"
                >
                  用我的草稿覆蓋
                </button>
              </div>
            </div>
          )}
          {/* 0. 貨品標題（2 行 textarea，上限 200 字並顯示字數計數） */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="merchant-item-title-input" className="block text-xs font-bold text-slate-700">
                貨品標題
              </label>
              <span
                data-testid="merchant-item-title-count"
                className={`text-[11px] font-semibold tabular-nums ${
                  titleDraft.length >= 190 ? "text-rose-600" : "text-slate-400"
                }`}
              >
                {titleDraft.length}/200
              </span>
            </div>
            <textarea
              id="merchant-item-title-input"
              data-testid="merchant-item-title-input"
              rows={2}
              maxLength={200}
              disabled={isBusy}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value.replace(/\r\n?/g, "\n"))}
              placeholder="請輸入貨品標題（不可空白，最多 200 字）"
              className="w-full px-3 py-2 text-sm text-slate-900 outline-none resize-none leading-snug"
              style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
            />
          </div>

          <div className="space-y-2"><label className="block text-xs font-bold text-slate-700">詳情（品相／證書／瑕疵／交收）</label><textarea data-item-detail rows={3} value={detailTextEdit} onChange={(e) => setDetailTextEdit(e.target.value)} placeholder="輸入品相、證書、瑕疵、交收詳情（無資料可留空，客人唔會見到）" className="w-full rounded-xl border px-3 py-2 text-sm text-slate-900 outline-none resize-none" /></div>
        {/* 0.5. 貨品資訊（公開顯示，純文字，上限 4000 字） */}
          <div className="space-y-1.5 pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="merchant-item-info-input" className="block text-xs font-bold text-slate-700">
                貨品資訊（公開顯示）
              </label>
              <span
                data-testid="merchant-item-info-count"
                className={`text-[11px] font-semibold tabular-nums ${
                  infoDraft.length >= 3800 ? "text-rose-600" : "text-slate-400"
                }`}
              >
                {infoDraft.length}/4000
              </span>
            </div>
            <textarea
              id="merchant-item-info-input"
              data-testid="merchant-item-info-input"
              rows={4}
              maxLength={4000}
              disabled={isBusy}
              value={infoDraft}
              onChange={(e) => {
                setInfoDraft(e.target.value);
                setInfoTouched(true);
              }}
              placeholder="填寫或修改貨品背景資訊（年份、地區、面額、材質、圖案背景等，純文字顯示予買家）"
              className="w-full px-3 py-2 text-sm text-slate-900 outline-none resize-y leading-relaxed"
              style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
            />
          </div>

          {/* 1. 貨品狀態 */}
          <div className="space-y-2 pt-3 border-t border-gray-100">
            <p className="text-xs font-bold text-slate-700">貨品狀態</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { value: "available", label: "有貨", activeCls: "bg-emerald-600 text-white border-emerald-600" },
                  { value: "reserved", label: "預留中", activeCls: "bg-amber-500 text-white border-amber-500" },
                  { value: "sold", label: "已售出", activeCls: "bg-gray-700 text-white border-gray-700" },
                ] as const
              ).map((opt) => {
                const active = statusDraft === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setStatusDraft(opt.value)}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
                      active
                        ? opt.activeCls
                        : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {statusDraft === "sold" && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="sold-visibility-choice">
            <p className="text-xs font-bold text-slate-700">已售出後，客人可以睇到啲乜？</p>
            <div className="grid grid-cols-1 gap-2">
              <button type="button" disabled={isBusy} onClick={() => setSoldVisibilityDraft("public")} className={`rounded-xl border px-3 py-2 text-left text-xs ${soldVisibilityDraft === "public" ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-slate-200 bg-white text-slate-700"}`}><span className="font-bold">正常公開一切資料</span><span className="block mt-0.5 text-slate-500">客人照睇到相、名、價錢同資訊，只顯示已售出。</span></button>
              <button type="button" disabled={isBusy} onClick={() => setSoldVisibilityDraft("hidden")} className={`rounded-xl border px-3 py-2 text-left text-xs ${soldVisibilityDraft === "hidden" ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-700"}`}><span className="font-bold">屏蔽一切貨品資料</span><span className={`block mt-0.5 ${soldVisibilityDraft === "hidden" ? "text-slate-200" : "text-slate-500"}`}>客人只見已售出提示，睇唔到相、名、價錢同資訊；店主照睇到全部。</span></button>
            </div>
          </div>
        )}
        {/* 2. 貨品售價 */}
          <div className="space-y-2 pt-3 border-t border-gray-100">
            <p className="inline-block text-xs font-bold text-slate-700">貨品售價（HKD）</p>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { value: "fixed", label: "定價" },
                  { value: "sale", label: "特價" },
                  { value: "inquire", label: "查詢／無售價" },
                  { value: "dual", label: "多價／合併" },
                ] as const
              ).map((opt) => {
                const active = priceMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isBusy}
                      data-testid={`merchant-price-mode-${opt.value}`}
                    onClick={() => {
                      setPriceMode(opt.value);
                      setPriceTouched(true);
                    }}
                      className={`min-w-0 whitespace-nowrap px-0.5 py-2 rounded-xl text-[9px] sm:text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
                      active
                        ? "bg-[#D81B60] text-white border-[#D81B60]"
                        : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {priceMode === "dual" && (
              <div className="space-y-2.5 pt-1" data-testid="merchant-merged-subitems-editor">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-slate-600">
                    {useRawDualText ? "原始多價文字（後備編輯）" : `合併子項（共 ${subItemRows.length} 項）`}
                  </p>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (!useRawDualText) {
                        const composed = subItemRows
                          .map((r) => `${r.name.trim()} ${r.priceText.trim()}`.trim())
                          .filter(Boolean)
                          .join("\n");
                        if (composed) setRawDualText(composed);
                        setUseRawDualText(true);
                      } else {
                        const reparsed = parseMergedPriceDisplay(rawDualText);
                        if (reparsed.parsed && reparsed.rows.length > 0) {
                          setSubItemRows(reparsed.rows);
                        }
                        setUseRawDualText(false);
                      }
                      setPriceTouched(true);
                    }}
                    className="text-[11px] font-semibold text-[#D81B60] underline cursor-pointer"
                  >
                    {useRawDualText ? "轉為逐行子項" : "改用原始文字"}
                  </button>
                </div>

                {useRawDualText ? (
                  <textarea
                    rows={4}
                    maxLength={1000}
                    disabled={isBusy}
                    value={rawDualText}
                    onChange={(e) => {
                      setRawDualText(e.target.value);
                      setPriceTouched(true);
                    }}
                    placeholder={"例如：\n龍鈔 $120/張\n0139龍鈔 $120"}
                    className="w-full px-3 py-2 text-sm text-slate-900 outline-none resize-y"
                    style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                  />
                ) : (
                  <div className="space-y-2">
                    {subItemRows.map((row, idx) => (
                      <div key={row.localKey} className="flex items-center gap-1.5" data-testid={`merged-subitem-row-${idx}`}>
                        <input
                          type="text"
                          maxLength={120}
                          disabled={isBusy}
                          value={row.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSubItemRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, name: val } : r))
                            );
                            setPriceTouched(true);
                          }}
                          placeholder={`子項 ${idx + 1} 名稱`}
                          className="flex-1 min-w-0 px-2.5 py-2 text-sm text-slate-900 outline-none"
                          style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                        />
                        <input
                          type="text"
                          maxLength={80}
                          disabled={isBusy}
                          value={row.priceText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSubItemRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, priceText: val } : r))
                            );
                            setPriceTouched(true);
                          }}
                          placeholder="$120/張"
                          className="w-28 shrink-0 px-2.5 py-2 text-sm text-slate-900 outline-none"
                          style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                        />
                        <button
                          type="button"
                          disabled={isBusy || subItemRows.length <= 1}
                          onClick={() => {
                            setSubItemRows((prev) => prev.filter((_, i) => i !== idx));
                            setPriceTouched(true);
                          }}
                          aria-label={`刪除第 ${idx + 1} 個子項`}
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      disabled={isBusy || subItemRows.length >= 30}
                      onClick={() => {
                        setSubItemRows((prev) => [
                          ...prev,
                          { localKey: `sub-new-${Date.now()}-${prev.length}`, name: "", priceText: "" },
                        ]);
                        setPriceTouched(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#D81B60] bg-pink-50 hover:bg-pink-100 border border-pink-200 px-3 py-1.5 rounded-xl cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      新增子項
                    </button>
                  </div>
                )}

                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2">
                  多價錢合併貨不計入查詢清單總額，儲存後會逐項保留名稱與價錢並即時更新標籤短名。
                </p>
              </div>
            )}

            {priceMode === "fixed" && (
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-500">
                  售價（HKD，留空則視為「查詢」）
                </label>
                <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  disabled={isBusy}
                  value={priceStr}
                  onChange={(e) => {
                    setPriceStr(e.target.value);
                    setPriceTouched(true);
                  }}
                  placeholder="例如：350"
                  className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                  style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                /></div><PriceUnitMenu value={priceUnitEdit} onChange={(unit) => setPriceUnitEdit(unit)} /></div>
              </div>
            )}

            {priceMode === "sale" && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-pink-700">特價（HKD）</label>
                  <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    disabled={isBusy}
                    value={salePriceStr}
                    onChange={(e) => {
                      setSalePriceStr(e.target.value);
                      setPriceTouched(true);
                    }}
                    placeholder="例如：280"
                    className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                    style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                  /></div><PriceUnitMenu value={priceUnitEdit} onChange={(unit) => setPriceUnitEdit(unit)} /></div>
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-slate-500">原牌價（選填）</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    disabled={isBusy}
                    value={priceStr}
                    onChange={(e) => {
                      setPriceStr(e.target.value);
                      setPriceTouched(true);
                    }}
                    placeholder="例如：350"
                    className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                    style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                  />
                </div>
              </div>
            )}

            {priceMode === "inquire" && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2">
                儲存後將顯示「查詢」（無售價），且不計入查詢清單金額小計。
              </p>
            )}
          </div>

          {/* 3. 私人備註（僅商戶本人及超級管理員可見，絕不公開） */}
          <div className="space-y-2 pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                私人備註（僅商戶本人及管理員可見）
              </p>
              {noteDraft.length > 0 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setNoteDraft("");
                    setNoteTouched(true);
                  }}
                  className="text-[11px] font-semibold text-gray-500 hover:text-red-600 px-2 py-0.5 rounded bg-gray-100 cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
            <textarea
              rows={3}
              maxLength={4000}
              disabled={isBusy || privateNoteQuery.isLoading}
              value={noteDraft}
              onChange={(e) => {
                setNoteDraft(e.target.value);
                setNoteTouched(true);
              }}
              placeholder="輸入私人備註（如來貨成本、底價、存倉位置等，客人及其他用戶絕看不到）..."
              className="w-full px-3 py-2 text-sm text-slate-900 outline-none resize-y leading-relaxed"
              style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
            />
            <p className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>不公開，不會出現在搜尋結果、查詢清單或任何公開頁面</span>
              <span>{noteDraft.length} / 4000</span>
            </p>
          </div>

          {/* 4. 相片管理 */}
          <div className="space-y-2.5 pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Images className="w-3.5 h-3.5 text-[#D81B60]" />
                貨品相片（{drafts.length} 張）
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={handleFilesSelected}
            />
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#FCE4EC] hover:bg-[#F8BBD0] border border-[#F4A7C3] text-[#AD1457] text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {uploadProgress ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  原解像度上載中（{uploadProgress.current}/{uploadProgress.total}）...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  上載新相（可一次揀多張・保持原高清）
                </>
              )}
            </button>

            <div className="flex flex-col gap-2.5">
          {drafts.length === 0 ? (
            <div className="py-12 text-center text-gray-400 text-xs">
              暫無相片，請按上方「上載新相」從手機揀選相片。
            </div>
          ) : (
            drafts.map((photo, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === drafts.length - 1;
              return (
                <div
                  key={photo.localKey} style={{ order: idx < clampVideoPos(videoPos, drafts.length) ? idx : idx + 1 }}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border ${
                    isFirst
                      ? "bg-[#FFF8FA] border-[#D81B60]/50"
                      : "bg-slate-50 border-slate-200/80"
                  }`}
                >
                  <div className="relative w-16 h-16 rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-slate-200">
                    <img
                      src={photo.photoUrl}
                      alt={`相片 ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold leading-none ${
                        isFirst
                          ? "bg-[#D81B60] text-white"
                          : "bg-black/70 text-white"
                      }`}
                    >
                      {isFirst ? "第一張" : `#${idx + 1}`}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-gray-800">
                        {isFirst ? "第一張（封面主圖）" : `第 ${idx + 1} 張`}
                      </span>
                      {photo.id === null && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                          新上載
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!isFirst && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setAsFirst(idx)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-pink-300 text-pink-700 text-[11px] font-bold active:scale-95 disabled:opacity-40 cursor-pointer"
                        >
                          <Star className="w-3 h-3" />
                          設為第一張
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy || isFirst}
                        onClick={() => movePhoto(idx, -1)}
                        aria-label={`上移第 ${idx + 1} 張`}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-semibold active:scale-95 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                        上移
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || isLast}
                        onClick={() => movePhoto(idx, 1)}
                        aria-label={`下移第 ${idx + 1} 張`}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-semibold active:scale-95 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                        下移
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDeletePhoto(idx)}
                        aria-label={`刪除第 ${idx + 1} 張`}
                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-white border border-red-200 text-red-600 text-[11px] font-semibold active:scale-95 disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        刪除
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
            
{videoState?.videoUrl && (
<div data-testid="editor-video-card" data-position={clampVideoPos(videoPos, drafts.length)} style={{ order: clampVideoPos(videoPos, drafts.length) }} className="flex items-center gap-3 rounded-xl border-2 border-pink-300 bg-pink-50/60 p-2.5">
<div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-black">
{videoState.videoPosterUrl ? <img src={videoState.videoPosterUrl} alt="貨品影片" className="h-full w-full object-cover" /> : null}
<span className="absolute inset-0 flex items-center justify-center text-white"><Play className="h-7 w-7 fill-white" /></span>
</div>
<div className="min-w-0 flex-1"><p className="text-sm font-bold text-slate-800">貨品影片</p><p className="text-xs text-slate-500">相簿第 {clampVideoPos(videoPos, drafts.length) + 1} 位 / 共 {drafts.length + 1} 項，用上下掣同相片一齊排位</p></div>
<div className="flex shrink-0 flex-col gap-2">
<button type="button" aria-label="影片上移" data-testid="video-move-up" disabled={isBusy || clampVideoPos(videoPos, drafts.length) === 0} onClick={() => setVideoPos(Math.max(0, clampVideoPos(videoPos, drafts.length) - 1))} className="flex min-h-[48px] min-w-[92px] items-center justify-center gap-1 rounded-lg bg-white px-3 text-sm font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 disabled:opacity-40"><ArrowUp className="h-5 w-5" />上移</button>
<button type="button" aria-label="影片下移" data-testid="video-move-down" disabled={isBusy || clampVideoPos(videoPos, drafts.length) >= drafts.length} onClick={() => setVideoPos(Math.min(drafts.length, clampVideoPos(videoPos, drafts.length) + 1))} className="flex min-h-[48px] min-w-[92px] items-center justify-center gap-1 rounded-lg bg-white px-3 text-sm font-bold text-slate-700 shadow-sm ring-1 ring-slate-200 disabled:opacity-40"><ArrowDown className="h-5 w-5" />下移</button>
</div></div>)}
</div>
          </div>

          {/* 5. 貨品影片管理（每件限 1 條，自動壓縮至 720p H.264/AAC ≤15MB） */}
          <div
            data-testid="item-video-manager-section"
            className="space-y-2.5 pt-3 border-t border-gray-100"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5 text-[#D81B60]" />
                貨品影片（{videoState.videoUrl ? "已上載 1 條" : "未上載"}・每件限 1 條）
              </p>
            </div>

            <input
              ref={videoInputRef}
              type="file"
              data-testid="item-video-file-input"
              accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
              className="hidden"
              onChange={handleVideoSelected}
            />

            {videoUploadState && (
              <div
                data-testid="item-video-upload-progress"
                className="rounded-xl bg-pink-50 border border-pink-200 p-3 space-y-2"
              >
                <div className="flex items-center justify-between text-xs font-bold text-pink-800">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {videoUploadState.phase === "uploading"
                      ? `上載影片中（${videoUploadState.pct}%）...`
                      : "伺服器自動壓縮轉碼至 720p 及產生縮圖中..."}
                  </span>
                  <span className="tabular-nums">{videoUploadState.pct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-pink-200/70 overflow-hidden">
                  <div
                    className="h-full bg-[#D81B60] transition-all duration-200"
                    style={{ width: `${videoUploadState.pct}%` }}
                  />
                </div>
              </div>
            )}

            {videoState.videoUrl ? (
              <div
                data-testid="item-video-current-card"
                className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 bg-slate-50"
              >
                <div className="relative w-20 h-14 rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-slate-200">
                  {videoState.videoPosterUrl ? (
                    <img
                      src={videoState.videoPosterUrl}
                      alt="影片縮圖"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/70">
                      <Video className="w-5 h-5" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                    <span className="w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center">
                      <Play className="w-3 h-3 fill-white ml-0.5" />
                    </span>
                  </div>
                  {videoState.videoDurationSec != null && (
                    <span className="absolute bottom-0.5 right-0.5 px-1 py-px rounded bg-black/75 text-white text-[9px] font-bold tabular-nums">
                      {formatVideoDuration(videoState.videoDurationSec)}
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap text-xs font-bold text-slate-800">
                    <span>720p MP4 影片</span>
                    {videoState.videoSizeBytes != null && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold tabular-nums">
                        {formatBytesMB(videoState.videoSizeBytes)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      data-testid="item-video-replace-btn"
                      disabled={isBusy}
                      onClick={() => videoInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-pink-300 text-pink-700 text-[11px] font-bold active:scale-95 disabled:opacity-40 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      更換影片
                    </button>
                    <button
                      type="button"
                      data-testid="item-video-delete-btn"
                      disabled={isBusy}
                      onClick={handleDeleteVideo}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 text-[11px] font-semibold active:scale-95 disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      刪除影片
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                data-testid="item-video-upload-btn"
                disabled={isBusy}
                onClick={() => videoInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Video className="w-4 h-4 text-[#D81B60]" />
                上載貨品影片（MP4／MOV／WebM・上限 100MB）
              </button>
            )}
            <p className="text-[11px] text-slate-400">
              系統會自動轉碼壓縮為 720p H.264 MP4（≤15MB）並產生縮圖，客戶點按才播放、不自動播。
            </p>
          </div>
        </div>

        {/* 底部儲存 / 取消按鈕 */}
        <div className="px-4 pt-3 pb-1 border-t border-gray-100 bg-white flex-shrink-0 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="py-2.5 rounded-xl border border-gray-300 bg-white text-gray-700 text-sm font-bold disabled:opacity-50 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={isBusy || Boolean(pendingItemConflict)}
            onClick={handleSave}
            className="py-2.5 rounded-xl bg-[#D81B60] hover:bg-[#C2185B] text-white text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 cursor-pointer"
          >
            {updateItemMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                儲存中...
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                儲存設定
              </>
            )}
          </button>
        </div>

        {/* 底部固定空位 — 嚴格依循 bottom-sheet-modal-pattern.md */}
        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

// 防止 React StrictMode / re-render / refetch 於同一次打開貨品詳情時重複 +2
const _recordedItemViewSessions = new Set<string>();

function getCaseTabLabel(title: string, idx: number): string {
  const trimmed = (title || "").trim();
  if (!trimmed) return `展櫃${idx + 1}`;
  const colonIdx = trimmed.search(/[：:]/);
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx).trim();
    if (prefix.length > 0) return prefix;
  }
  return trimmed;
}

// ─── 展櫃名稱及排序管理 Bottom Sheet（嚴格依循 bottom-sheet-modal-pattern.md + input-field-rounding.md） ─
function CabinetManagerSheet({
  shopId,
  cases,
  onSaved,
  onCreated,
  onDeleted,
  onClose,
}: {
  shopId: number;
  cases: ShopCase[];
  onSaved: (updated: Array<{ id: number; title: string; sortOrder: number; isOpen: boolean; displayLayout: "wide" | "portrait" | "presenter"; groupName: string | null }>) => void;
  onCreated?: (createdCaseId: number) => void;
  onDeleted: (deletedCaseId: number, deletedItemIds: number[]) => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const [draft, setDraft] = useState<Array<{
    id: number;
    origTitle: string;
    title: string;
    itemCount: number;
    autoFronted: boolean;
    isOpen: boolean;
    displayLayout: "wide" | "portrait" | "presenter";
    groupName: string;
    origGroupName: string;
  }>>(() =>
    cases.map((c) => ({
      id: c.id,
      origTitle: c.title,
      title: c.title,
      itemCount: c.items.length,
      autoFronted: isCaseAutoFronted(c),
      isOpen: c.isOpen !== false,
      displayLayout: c.displayLayout === "portrait" || c.displayLayout === "presenter" ? c.displayLayout : "wide",
          groupName: normalizeVirtualShopCaseGroupName(c.groupName) ?? "",
          origGroupName: normalizeVirtualShopCaseGroupName(c.groupName) ?? "",
    }))
  );
  const [addCaseOpen, setAddCaseOpen] = useState(false);
  const [newCaseTitle, setNewCaseTitle] = useState("");
  const [newCasePhoto, setNewCasePhoto] = useState<{
    name: string;
    mimeType: string;
    base64Data: string;
    previewUrl: string;
    sizeBytes: number;
  } | null>(null);
  const newCaseFileRef = useRef<HTMLInputElement | null>(null);
  const [deleteFlow, setDeleteFlow] = useState<{
    id: number;
    title: string;
    itemCount: number;
    step: 1 | 2 | 3;
    typedName: string;
  } | null>(null);
  const existingGroupNames = listVirtualShopCaseGroupNames(draft.map(d => ({ groupName: d.groupName })));
  const updateCasesMutation = trpc.virtualShop.updateCases.useMutation();
  const createCaseMutation = trpc.virtualShop.createCase.useMutation();
  const deleteCaseMutation = trpc.virtualShop.deleteCase.useMutation();

  const handleNewCasePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const allowed = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
    if (!allowed.has(file.type.toLowerCase())) {
      toast.error("只支援 JPG、PNG 或 WebP 格式原圖", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error("展櫃原圖不可超過 20MB", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    // 直接讀取原圖 bytes（不經 canvas 壓縮或裁切，保留完整 HD 闊相質素）
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl) return;
      setNewCasePhoto({
        name: file.name,
        mimeType: file.type || "image/jpeg",
        base64Data: dataUrl,
        previewUrl: dataUrl,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleCreateCase = async () => {
    if (createCaseMutation.isPending) return;
    const cleanTitle = newCaseTitle.replace(/\r?\n/g, " ").trim();
    if (!cleanTitle) {
      toast.error("請輸入展櫃名稱", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    if (cleanTitle.length > 120) {
      toast.error("展櫃名稱最多 120 個字元", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    if (!newCasePhoto) {
      toast.error("請上載展櫃闊相原圖", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    try {
      const res = await createCaseMutation.mutateAsync({
        shopId,
        title: cleanTitle,
        wideImage: {
          base64Data: newCasePhoto.base64Data,
          mimeType: newCasePhoto.mimeType,
        },
      });
      setDraft((prev) => [
        ...prev,
        {
          id: res.case.id,
          origTitle: res.case.title,
          title: res.case.title,
          itemCount: 0,
          autoFronted: false,
          isOpen: true,
          displayLayout: "wide",
          groupName: "",
          origGroupName: "",
        },
      ]);
      setNewCaseTitle("");
      setNewCasePhoto(null);
      setAddCaseOpen(false);
      toast.success(`已新增展櫃「${res.case.title}」，可進入加點模式新增貨品`, {
        className: "bb-toast-success",
        duration: 3500,
      });
      onCreated?.(res.case.id);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "新增展櫃失敗，請重試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deleteFlow || deleteFlow.step !== 3 || deleteCaseMutation.isPending) return;
    if (deleteFlow.typedName !== deleteFlow.title) return;
    try {
      const res = await deleteCaseMutation.mutateAsync({
        shopId,
        caseId: deleteFlow.id,
        confirmName: deleteFlow.typedName,
      });
      setDraft((prev) => prev.filter((r) => r.id !== deleteFlow.id));
      const removedId = deleteFlow.id;
      setDeleteFlow(null);
      toast.success(`已永久刪除展櫃「${deleteFlow.title}」及 ${res.deletedItemCount} 件貨品`, {
        className: "bb-toast-success",
        duration: 4000,
      });
      onDeleted(removedId, res.deletedItemIds);
    } catch (err: any) {
      toast.error(err?.message || "永久刪除展櫃失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const moveRow = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const validationError = useMemo(() => {
    for (let i = 0; i < draft.length; i++) {
      const t = draft[i].title.trim();
      if (!t) return `第 ${i + 1} 個展櫃名稱不可為空白`;
      if (t.length > 120) return `第 ${i + 1} 個展櫃名稱最多 120 個字元`;
    }
    return null;
  }, [draft]);

  const handleSave = async () => {
    if (validationError || updateCasesMutation.isPending) return;
    try {
      const res = await updateCasesMutation.mutateAsync({
        shopId,
        cases: draft.map((d) => ({
          id: d.id,
          title: d.title.trim(),
          isOpen: d.isOpen,
          displayLayout: d.displayLayout, groupName: normalizeVirtualShopCaseGroupName(d.groupName),
        })),
      });
      toast.success("已儲存展櫃名稱及排序", {
        className: "bb-toast-success",
        duration: 3500,
      });
      onSaved(res.cases);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "儲存展櫃設定失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const cabScrollRef = useRef<HTMLDivElement | null>(null);
  const cabPull = useBottomSheetPullDismiss({
    onClose,
    scrollRef: cabScrollRef,
  });

  return (
    <div
      data-testid="virtual-shop-cabinet-manager-backdrop"
      className="fixed inset-0 z-[10020] flex items-end overscroll-none"
      onClick={onClose}
    >
      {/* 背景遮罩 — 獨立 absolute 層 */}
      <div className="absolute inset-0 bg-black/50 touch-none" />

      {/* Sheet 主體 — relative z-10，不加 paddingLeft/Right */}
      <div
        data-testid="virtual-shop-cabinet-manager-sheet"
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "85vh", ...cabPull.sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...cabPull.sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        {/* Header（統一向下拉關閉，無右上角 X） */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">管理展櫃名稱與排序</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              可新增展櫃、修改名稱、上移／下移排序或刪除展櫃。
            </p>
          </div>
          <button
            type="button"
            data-testid="cabinet-add-new-btn"
            disabled={createCaseMutation.isPending}
            onClick={() => setAddCaseOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#D81B60] hover:bg-[#AD1457] text-white text-xs font-bold shadow-xs shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{addCaseOpen ? "收起表單" : "新增展櫃"}</span>
          </button>
        </div>

        {/* 可滾動展櫃清單 */}
        <div
          ref={cabScrollRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-2.5"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {/* 新增展櫃表單（原圖 HD 闊相直傳，不壓縮不裁切） */}
          {addCaseOpen && (
            <div
              data-testid="cabinet-create-form"
              className="p-3 rounded-xl bg-pink-50/60 border border-pink-200 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-[#AD1457]">新增空展櫃（排於現有展櫃之後）</p>
                <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                  {newCaseTitle.length}/120
                </span>
              </div>
              <input
                type="text"
                data-testid="cabinet-create-title-input"
                maxLength={120}
                disabled={createCaseMutation.isPending}
                value={newCaseTitle}
                onChange={(e) => setNewCaseTitle(e.target.value)}
                placeholder="輸入展櫃名稱，例如：2026 香港塑膠鈔專櫃"
                className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
              />
              <input
                ref={newCaseFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleNewCasePhotoSelect}
              />
              {newCasePhoto ? (
                <div className="space-y-1.5">
                  <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-900/5">
                    <img
                      src={newCasePhoto.previewUrl}
                      alt="展櫃闊相預覽"
                      className="w-full h-auto max-h-44 object-contain block mx-auto"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] gap-2">
                    <span className="text-emerald-700 font-semibold truncate">
                      HD 原圖直送 · {newCasePhoto.name}（{(newCasePhoto.sizeBytes / 1024).toFixed(0)} KB）
                    </span>
                    <button
                      type="button"
                      disabled={createCaseMutation.isPending}
                      onClick={() => setNewCasePhoto(null)}
                      className="text-rose-600 font-bold shrink-0 cursor-pointer"
                    >
                      重選相片
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="cabinet-create-upload-btn"
                  disabled={createCaseMutation.isPending}
                  onClick={() => newCaseFileRef.current?.click()}
                  className="w-full py-3 px-3 rounded-xl border border-dashed border-pink-300 bg-white hover:bg-pink-50/70 text-xs font-bold text-[#AD1457] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  上載展櫃闊相（保留 HD 原圖尺寸與比例，不壓縮）
                </button>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={createCaseMutation.isPending}
                  onClick={() => {
                    setAddCaseOpen(false);
                    setNewCaseTitle("");
                    setNewCasePhoto(null);
                  }}
                  className="flex-1 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  data-testid="cabinet-create-submit-btn"
                  disabled={createCaseMutation.isPending}
                  onClick={() => {
                    void handleCreateCase();
                  }}
                  className="flex-[1.5] py-2 rounded-xl bg-[#D81B60] hover:bg-[#AD1457] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {createCaseMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  建立展櫃
                </button>
              </div>
            </div>
          )}
          <datalist id="cabinet-group-names">{existingGroupNames.map(name => <option key={name} value={name} />)}</datalist>
              {draft.map((row, idx) => {
            const trimmed = row.title.trim();
            const isEmpty = trimmed.length === 0;
            const isTooLong = trimmed.length > 120;
            return (
              <div
                key={row.id}
                data-testid={`cabinet-edit-row-${row.id}`}
                className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80"
              >
                <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                  <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded-full bg-slate-900 text-white text-[10px] font-bold tabular-nums">
                    #{idx + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`cabinet-move-up-${row.id}`}
                      aria-label={`上移第 ${idx + 1} 個展櫃`}
                      disabled={idx === 0 || updateCasesMutation.isPending}
                      onClick={() => moveRow(idx, -1)}
                      className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid={`cabinet-move-down-${row.id}`}
                      aria-label={`下移第 ${idx + 1} 個展櫃`}
                      disabled={idx === draft.length - 1 || updateCasesMutation.isPending}
                      onClick={() => moveRow(idx, 1)}
                      className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-w-0">
                  <input
                    type="text"
                    data-testid={`cabinet-title-input-${row.id}`}
                    value={row.title}
                    maxLength={125}
                    placeholder="輸入展櫃名稱"
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraft((prev) =>
                        prev.map((d) => (d.id === row.id ? { ...d, title: val } : d))
                      );
                    }}
                    className="w-full px-3 py-2 text-xs font-medium text-slate-900 outline-none"
                    style={{
                      background: "#fff",
                      border: isEmpty || isTooLong ? "1px solid #DC2626" : "1px solid #E5E5E5",
                      borderRadius: "12px",
                    }}
                  />
                  <div className="flex items-center justify-between gap-1.5 mt-1 px-1 flex-wrap">
                    <span className="text-[10px] text-slate-500 inline-flex items-center gap-1.5 flex-wrap">
                      <span>{row.itemCount} 件貨品 · 分頁簡稱：{getCaseTabLabel(row.title, idx)}</span>
                      {row.autoFronted && (
                        <span
                          data-testid={`cabinet-auto-front-badge-${row.id}`}
                          className="inline-flex items-center px-1.5 py-px rounded-full bg-pink-100 text-[#D81B60] text-[9px] font-bold"
                        >
                          自動置頂中（7日內）
                        </span>
                      )}
                    </span>
                    <span
                      className={`text-[10px] tabular-nums ${
                        isEmpty || isTooLong ? "text-red-600 font-bold" : "text-slate-400"
                      }`}
                    >
                      {trimmed.length}/120
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2 px-1">
                    <button
                      type="button"
                      data-testid={`cabinet-open-toggle-${row.id}`}
                      aria-pressed={row.isOpen}
                      disabled={updateCasesMutation.isPending}
                      onClick={() => setDraft((prev) => prev.map((d) => d.id === row.id ? { ...d, isOpen: !d.isOpen } : d))}
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                        row.isOpen
                          ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                          : "bg-amber-50 border-amber-200 text-amber-800"
                      }`}
                    >
                      {row.isOpen ? "開放中" : "已關閉 · 客人見更新中"}
                    </button>
                    <select
                      data-testid={`cabinet-layout-select-${row.id}`}
                      aria-label={`${row.title}展示版式`}
                      value={row.displayLayout}
                      disabled={updateCasesMutation.isPending}
                      onChange={(e) => setDraft((prev) => prev.map((d) => d.id === row.id ? { ...d, displayLayout: e.target.value as typeof d.displayLayout } : d))}
                      className="px-2 py-1.5 text-[11px] font-medium text-slate-700 outline-none"
                      style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "10px" }}
                    >
                      <option value="wide">打橫櫃相</option>
                      <option value="portrait">A 直式大圖</option>
                      <option value="presenter">C 主持人櫃</option>
                    </select>
                  </div>
                                      {/* 分組（方案 B）：同組櫃合併上下顯示；留空 = 唔分組 */}
                    <div className="mt-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-500 shrink-0">分組</span>
                        <input
                          type="text"
                          value={row.groupName}
                          maxLength={64}
                          placeholder="留空 = 唔分組，例：龍銀區"
                          list="cabinet-group-names"
                          data-testid={`cabinet-group-input-${row.id}`}
                          onChange={e => setDraft(prev => prev.map(d => d.id === row.id ? { ...d, groupName: e.target.value } : d))}
                          className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-pink-300"
                        />
                        {row.groupName.trim() ? (
                          <button type="button" data-testid={`cabinet-group-clear-${row.id}`} onClick={() => setDraft(prev => prev.map(d => d.id === row.id ? { ...d, groupName: "" } : d))} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-500 cursor-pointer">唔分組</button>
                        ) : null}
                      </div>
                      {existingGroupNames.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {existingGroupNames.map(name => (
                            <button
                              key={name}
                              type="button"
                              data-testid={`cabinet-group-chip-${row.id}-${name}`}
                              onClick={() => setDraft(prev => prev.map(d => d.id === row.id ? { ...d, groupName: name } : d))}
                              className={row.groupName.trim() === name ? "rounded-full bg-[#D81B60] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer" : "rounded-full border border-pink-200 bg-pink-50 px-2.5 py-1 text-[11px] font-bold text-pink-700 cursor-pointer"}
                            >{name}</button>
                          ))}
                        </div>
                      )}
                      <p className="mt-1 text-[10px] leading-relaxed text-slate-400">同一組嘅展櫃會喺客人畫面上下排同一頁；撳上面現有組名即揀，唔使打字。打新名即開新組。</p>
                    </div>
{/* 危險操作區獨立分開，避免與改名／上下排序按鈕誤觸 */}
                  <div className="flex justify-end mt-2 pt-1.5 border-t border-slate-200/70">
                    <button
                      type="button"
                      data-testid={`cabinet-delete-btn-${row.id}`}
                      disabled={updateCasesMutation.isPending || deleteCaseMutation.isPending}
                      onClick={() =>
                        setDeleteFlow({
                          id: row.id,
                          title: row.origTitle,
                          itemCount: row.itemCount,
                          step: 1,
                          typedName: "",
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>永久刪除</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex-shrink-0 px-4 py-3 border-t border-gray-100 bg-gray-50 space-y-2">
          {validationError && (
            <p className="text-[11px] font-semibold text-red-600">{validationError}</p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={updateCasesMutation.isPending}
              className="flex-1 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              data-testid="virtual-shop-cabinet-save-btn"
              disabled={Boolean(validationError) || updateCasesMutation.isPending}
              onClick={handleSave}
              className="flex-1 py-2.5 rounded-xl bg-[#D81B60] hover:bg-[#C2185B] text-white text-xs font-bold shadow-sm disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {updateCasesMutation.isPending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  儲存中...
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  儲存變更
                </>
              )}
            </button>
          </div>
        </div>

        {/* 底部固定空位 — 嚴格依循 bottom-sheet-modal-pattern.md */}
        <div className="h-6 flex-shrink-0" />
      </div>

      {/* 三重彈窗確認：永久刪除展櫃（任何一步取消即中止） */}
      {deleteFlow && (
        <div
          data-testid={`cabinet-delete-step-${deleteFlow.step}`}
          className="fixed inset-0 z-[10040] flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            if (!deleteCaseMutation.isPending) setDeleteFlow(null);
          }}
        >
          <div className="absolute inset-0 bg-black/60 touch-none" />
          <div
            className="relative z-10 w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-red-100 p-4 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            {deleteFlow.step === 1 && (
              <>
                <div className="flex items-center gap-2 text-red-700">
                  <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-extrabold">永久刪除展櫃？（第 1／3 步）</h4>
                    <p className="text-[11px] text-red-600 font-semibold">此操作不可復原</p>
                  </div>
                </div>
                <div className="rounded-xl bg-red-50/70 border border-red-200/80 p-3 text-xs text-slate-800 space-y-1">
                  <p className="font-bold text-slate-900 break-words">展櫃名稱：{deleteFlow.title}</p>
                  <p className="text-red-700 font-semibold">
                    將一併永久刪除展櫃內全部 {deleteFlow.itemCount} 件貨品，刪除後無法復原。
                  </p>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="cabinet-delete-cancel-1"
                    onClick={() => setDeleteFlow(null)}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    data-testid="cabinet-delete-next-1"
                    onClick={() => setDeleteFlow({ ...deleteFlow, step: 2 })}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                  >
                    繼續
                  </button>
                </div>
              </>
            )}

            {deleteFlow.step === 2 && (
              <>
                <div className="flex items-center gap-2 text-red-700">
                  <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-extrabold">再次確認不可復原（第 2／3 步）</h4>
                    <p className="text-[11px] text-red-600 font-semibold">以下所有資料將永久清除</p>
                  </div>
                </div>
                <ul className="rounded-xl bg-red-50/70 border border-red-200/80 p-3 text-xs text-slate-800 space-y-1.5 list-disc pl-6">
                  <li>展櫃「<span className="font-bold">{deleteFlow.title}</span>」及展櫃主闊相</li>
                  <li>全部 <span className="font-bold text-red-700">{deleteFlow.itemCount} 件貨品</span>及其標註位置</li>
                  <li>相關貨品近照相片、影片及封面縮圖（共用檔案會保留）</li>
                  <li>會員收藏清單、查詢清單及數據紀錄中的相關引用</li>
                </ul>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="cabinet-delete-cancel-2"
                    onClick={() => setDeleteFlow(null)}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    data-testid="cabinet-delete-next-2"
                    onClick={() => setDeleteFlow({ ...deleteFlow, step: 3, typedName: "" })}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                  >
                    我明白，繼續刪除
                  </button>
                </div>
              </>
            )}

            {deleteFlow.step === 3 && (
              <>
                <div className="space-y-1">
                  <h4 className="text-sm font-extrabold text-red-700">
                    最終確認：輸入展櫃完整名稱（第 3／3 步）
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    請一字不差輸入以下完整展櫃名稱以啟用永久刪除：
                  </p>
                  <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-200 text-xs font-extrabold text-slate-900 break-words select-all">
                    {deleteFlow.title}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <input
                    type="text"
                    data-testid="cabinet-delete-confirm-input"
                    value={deleteFlow.typedName}
                    onChange={(e) => setDeleteFlow({ ...deleteFlow, typedName: e.target.value })}
                    placeholder="請輸入完整展櫃名稱"
                    autoComplete="off"
                    className="w-full px-3 py-2.5 text-sm outline-none"
                    style={{
                      background: "#fff",
                      border:
                        deleteFlow.typedName.length > 0 && deleteFlow.typedName !== deleteFlow.title
                          ? "1px solid #DC2626"
                          : "1px solid #E5E5E5",
                      borderRadius: "12px",
                    }}
                  />
                  {deleteFlow.typedName.length > 0 && deleteFlow.typedName !== deleteFlow.title && (
                    <p
                      data-testid="cabinet-delete-mismatch-hint"
                      className="text-[11px] font-semibold text-red-600"
                    >
                      輸入的名稱與展櫃完整名稱不一致，請重新核對。
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="cabinet-delete-cancel-3"
                    disabled={deleteCaseMutation.isPending}
                    onClick={() => setDeleteFlow(null)}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-40"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    data-testid="cabinet-delete-confirm-submit"
                    disabled={deleteFlow.typedName !== deleteFlow.title || deleteCaseMutation.isPending}
                    onClick={() => void handleConfirmPermanentDelete()}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1"
                  >
                    {deleteCaseMutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>永久刪除</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Cover Manager Bottom Sheet（商戶／超級管理員管理多張商店封面圖）─────────
function CoverManagerSheet({
  shopId,
  covers,
  onUpdated,
  onClose,
}: {
  shopId: number;
  covers: ShopCover[];
  onUpdated: () => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const confirm = useConfirm();
  const [localCovers, setLocalCovers] = useState<ShopCover[]>(safeArray(covers));
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadCoverMut = trpc.virtualShop.uploadCover.useMutation();
  const setDefaultMut = trpc.virtualShop.setDefaultCover.useMutation();
  const deleteCoverMut = trpc.virtualShop.deleteCover.useMutation();

  useEffect(() => {
    setLocalCovers(covers);
  }, [covers]);

  const readAndCompressToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("讀取圖片失敗"));
      reader.onload = () => {
        const dataUrl = String(reader.result || "");
        const img = new Image();
        img.onerror = () => resolve(dataUrl);
        img.onload = () => {
          const maxDim = 1600;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(dataUrl);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.86));
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    setUploading(true);
    try {
      for (const f of files) {
        const b64 = await readAndCompressToBase64(f);
        const res = await uploadCoverMut.mutateAsync({
          shopId,
          imageBase64: b64,
        });
        setLocalCovers(safeArray(res.covers) as ShopCover[]);
      }
      toast.success(`已上載 ${files.length} 張商店封面圖`, {
        className: "bb-toast-success",
        duration: 3500,
      });
      onUpdated();
    } catch (err: any) {
      toast.error(err?.message || "上載封面圖失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSetDefault = async (coverId: number) => {
    try {
      const res = await setDefaultMut.mutateAsync({ shopId, coverId });
      setLocalCovers(safeArray(res.covers) as ShopCover[]);
      toast.success("已更新預設商店封面", {
        className: "bb-toast-success",
        duration: 3000,
      });
      onUpdated();
    } catch (err: any) {
      toast.error(err?.message || "設定預設封面失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const handleDelete = async (coverId: number, isDef: boolean) => {
    const ok = await confirm({
      title: "刪除商店封面圖？",
      description: isDef
        ? "此為目前預設封面，刪除後系統會自動以另一張封面作為預設封面（如無其他封面則用系統預設圖）。"
        : "確定要永久刪除此封面圖嗎？",
      confirmText: "確定刪除",
      cancelText: "取消",
    });
    if (!ok) return;
    try {
      const res = await deleteCoverMut.mutateAsync({ shopId, coverId });
      setLocalCovers(safeArray(res.covers) as ShopCover[]);
      toast.success("已刪除封面圖", {
        className: "bb-toast-success",
        duration: 3000,
      });
      onUpdated();
    } catch (err: any) {
      toast.error(err?.message || "刪除封面圖失敗", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const busy = uploading || setDefaultMut.isPending || deleteCoverMut.isPending;

  const coverScrollRef = useRef<HTMLDivElement | null>(null);
  const coverPull = useBottomSheetPullDismiss({
    onClose,
    disabled: busy,
    scrollRef: coverScrollRef,
  });

  return (
    <div
      data-testid="virtual-shop-cover-manager-backdrop"
      className="fixed inset-0 z-[10020] flex items-end overscroll-none"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/50 touch-none" />
      <div
        data-testid="virtual-shop-cover-manager-sheet"
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "85vh", ...coverPull.sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...coverPull.sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">管理商店封面圖（{localCovers.length} 張）</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              可上載多張封面並設定預設封面；分享虛擬商店時可挑選任意封面產生專屬預覽連結。
            </p>
          </div>
        </div>

        <div ref={coverScrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFilesSelected}
          />
          <button
            type="button"
            data-testid="virtual-shop-cover-upload-btn"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-2.5 px-4 rounded-xl border-2 border-dashed border-pink-300 bg-pink-50/60 hover:bg-pink-50 text-[#D81B60] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>壓縮並上載封面中...</span>
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                <span>上載新商店封面圖（可多選）</span>
              </>
            )}
          </button>

          {localCovers.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-6">
              暫未上載自訂封面圖，分享時會使用系統預設圖。
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {localCovers.map((c, idx) => (
                <div
                  key={c.id}
                  data-testid={`cover-manager-card-${c.id}`}
                  className={`rounded-xl overflow-hidden border bg-slate-50 flex flex-col ${
                    c.isDefault ? "border-[#D81B60] ring-1 ring-[#D81B60]/30" : "border-slate-200"
                  }`}
                >
                  <div className="relative aspect-[16/10] bg-slate-200 overflow-hidden">
                    <img
                      src={c.imageUrl}
                      alt={`商店封面 ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    {c.isDefault && (
                      <span
                        data-testid={`cover-default-badge-${c.id}`}
                        className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#D81B60] text-white text-[10px] font-bold shadow-sm"
                      >
                        <Star className="w-2.5 h-2.5 fill-current" />
                        預設封面
                      </span>
                    )}
                  </div>
                  <div className="p-2 flex items-center justify-between gap-1.5">
                    {c.isDefault ? (
                      <span className="text-[10px] font-semibold text-[#D81B60]">目前預設</span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`cover-set-default-${c.id}`}
                        disabled={busy}
                        onClick={() => handleSetDefault(c.id)}
                        className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:border-pink-400 text-[10px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        設為預設
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`cover-delete-${c.id}`}
                      disabled={busy}
                      onClick={() => handleDelete(c.id, c.isDefault)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                      aria-label="刪除此封面"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

// ─── Virtual Shop Share Bottom Sheet（選擇分享封面 + 專屬 OG 分享連結）─────────
function VirtualShopShareSheet({
  shop,
  covers,
  onClose,
}: {
  shop: ShopMeta;
  covers: ShopCover[];
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const defaultCover = covers.find((c) => c.isDefault) ?? covers[0] ?? null;
  const [selectedCoverId, setSelectedCoverId] = useState<number | null>(defaultCover?.id ?? null);

  // 分享連結只含公開商店路徑與所選 coverId，絕不包含訪客 token 或任何私人資料
  const shareUrl = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://hongxcollections.com";
    const base = `${origin}/virtual-store/${shop.merchantUserId}`;
    return selectedCoverId ? `${base}?cover=${selectedCoverId}` : base;
  }, [shop.merchantUserId, selectedCoverId]);

  const shareText = `歡迎參觀「${shop.shopName}」虛擬商店！`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("已複製虛擬商店分享連結", {
        className: "bb-toast-success",
        duration: 3000,
      });
    } catch {
      toast.info(shareUrl, { className: "bb-toast-info", duration: 4000 });
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;

  const shareScrollRef = useRef<HTMLDivElement | null>(null);
  const sharePull = useBottomSheetPullDismiss({
    onClose,
    scrollRef: shareScrollRef,
  });

  return (
    <div
      data-testid="virtual-shop-share-backdrop"
      className="fixed inset-0 z-[10020] flex items-end overscroll-none"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/50 touch-none" />
      <div
        data-testid="virtual-shop-share-sheet"
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "85vh", ...sharePull.sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...sharePull.sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">分享虛擬商店</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              選擇分享預覽封面圖，不同封面會產生對應的專屬預覽連結。
            </p>
          </div>
        </div>

        <div ref={shareScrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-3.5">
          {covers.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">
                選擇分享封面（共 {covers.length} 張）
              </p>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {covers.map((c, idx) => {
                  const isSel = c.id === selectedCoverId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`share-cover-option-${c.id}`}
                      aria-pressed={isSel}
                      onClick={() => setSelectedCoverId(c.id)}
                      className={`relative w-28 aspect-[16/10] rounded-xl overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                        isSel
                          ? "border-[#D81B60] ring-2 ring-[#D81B60]/30"
                          : "border-slate-200 opacity-80 hover:opacity-100"
                      }`}
                    >
                      <img
                        src={c.imageUrl}
                        alt={`封面 ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      {c.isDefault && (
                        <span className="absolute top-1 left-1 px-1.5 py-px rounded-full bg-black/65 text-white text-[9px] font-bold">
                          預設
                        </span>
                      )}
                      {isSel && (
                        <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D81B60] text-white flex items-center justify-center shadow">
                          <Check className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2">
            <p className="text-[10px] font-semibold text-slate-500 mb-0.5">專屬分享連結</p>
            <p
              data-testid="share-selected-url"
              className="text-xs font-mono text-slate-800 break-all select-all"
            >
              {shareUrl}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-testid="share-copy-link-btn"
              onClick={handleCopy}
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>複製連結</span>
            </button>
            <a
              data-testid="share-whatsapp-btn"
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
            <a
              data-testid="share-facebook-btn"
              href={facebookHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-bold"
            >
              <Share2 className="w-4 h-4" />
              <span>Facebook</span>
            </a>
          </div>
        </div>

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

interface PromoQueueTaskItem {
  id: number;
  shopId: number;
  merchantUserId: number;
  itemId: number;
  itemName: string;
  firstPhotoUrl: string | null;
  originalPrice: number | null;
  originalPriceDisplay: string | null;
  promoPrice: number;
  expiresAt: string;
  expiresAtHkt: string;
  publicLinkId: number;
  publicToken: string;
  publicUrl: string;
  status: "pending" | "posted" | "closed";
  facebookPostUrl: string | null;
  postedAt: string | null;
  closedAt: string | null;
  createdAt: string;
}

type PromoQueueFilter = "all" | "active" | "pending" | "posted" | "closed" | "expired";

function isPromoTaskExpired(task: Pick<PromoQueueTaskItem, "expiresAt">, nowMs: number): boolean {
  const ts = new Date(task.expiresAt).getTime();
  return !Number.isFinite(ts) || ts <= nowMs;
}

function isPromoTaskActive(
  task: Pick<PromoQueueTaskItem, "status" | "expiresAt">,
  nowMs: number
): boolean {
  return (task.status === "pending" || task.status === "posted") && !isPromoTaskExpired(task, nowMs);
}

function derivePromoPublicLinkState(
  task: Pick<PromoQueueTaskItem, "status" | "expiresAt" | "publicUrl">,
  nowMs: number
): { kind: "valid" | "expired" | "revoked" | "none"; label: string; usable: boolean } {
  if (!task.publicUrl || !task.publicUrl.trim()) {
    return { kind: "none", label: "無公開連結", usable: false };
  }
  if (task.status === "closed") {
    return { kind: "revoked", label: "已撤銷／不可用", usable: false };
  }
  if (isPromoTaskExpired(task, nowMs)) {
    return { kind: "expired", label: "已過期", usable: false };
  }
  return { kind: "valid", label: "有效", usable: true };
}

function formatPromoStatusMeta(
  task: Pick<PromoQueueTaskItem, "status" | "expiresAt">,
  nowMs: number
): { label: string; toneClass: string } {
  if (task.status === "closed") {
    return { label: "已結束 closed", toneClass: "bg-slate-200 text-slate-700" };
  }
  if (isPromoTaskExpired(task, nowMs)) {
    return {
      label: task.status === "posted" ? "已過期（已出帖）" : "已過期（待出帖）",
      toneClass: "bg-orange-100 text-orange-800",
    };
  }
  if (task.status === "posted") {
    return { label: "進行中 · 已出帖 posted", toneClass: "bg-emerald-100 text-emerald-800" };
  }
  return { label: "進行中 · 待出帖 pending", toneClass: "bg-amber-100 text-amber-800" };
}

// ─── Item Detail Bottom Sheet (嚴格跟從 bottom-sheet-modal-pattern.md，無右上角 X，支援向下拉關閉) ─
function ItemDetailSheet({
  item,
  caseTitle,
  caseWideImageUrl,
  joaPhotoUrl,
  shop,
  prefetchedDetail,
  guestToken,
  canManagePhotos, joaSettings, onSaveJoaSettings, savingJoaSettings,
  promoTasks,
  onPromoCreated,
  openSessionKey,
  onViewCountUpdated,
  onItemManaged,
  onItemDeleted,
  inInquiry,
  onToggleInquiry,
  isFavorited,
  onToggleFavorite,
  onClose,
}: {
  item: ShopItem;
  caseTitle: string;
  caseWideImageUrl?: string | null;
  joaPhotoUrl?: string | null;
  shop: ShopMeta;
  prefetchedDetail?: {
    itemId: number;
    infoText: string | null;
    viewCount?: number;
    videoUrl?: string | null;
    videoPosterUrl?: string | null;
    videoDurationSec?: number | null;
    videoSizeBytes?: number | null;
  videoSortOrder?: number | null;
    photos: ShopPhoto[];
  } | null;
  guestToken?: string;
  canManagePhotos: boolean;
  joaSettings?: JoaPresetSettings;
  onSaveJoaSettings?: (settings: JoaPresetSettings) => Promise<void> | void;
  savingJoaSettings?: boolean;
  promoTasks: PromoQueueTaskItem[];
  onPromoCreated: () => void;
  openSessionKey: number;
  onViewCountUpdated?: (itemId: number, viewCount: number) => void;
  onItemManaged: (result: {
    photos?: ShopPhoto[];
    itemPatch?: MerchantItemPatch;
    videoPatch?: MerchantVideoPatch;
  }) => void;
  onItemDeleted?: (deletedItemId: number) => void;
  inInquiry: boolean;
  onToggleInquiry: () => void;
  isFavorited: boolean;
  onToggleFavorite: () => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const confirm = useConfirm();
  const deleteItemMutation = trpc.virtualShop.deleteItem.useMutation();
  const handleDeleteItem = async () => {
    if (deleteItemMutation.isPending) return;
    const ok = await confirm({
      title: `永久刪除「#${item.itemNumber} ${item.name}」？`,
      description:
        "此操作無法復原，將會一併刪除展櫃粉紅點、編號標籤、所有相片及影片記錄、收藏及查詢清單引用；同展櫃餘下貨品編號將自動重新連續編排。",
      confirmText: "永久刪除",
      cancelText: "取消",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await deleteItemMutation.mutateAsync({ itemId: item.id });
      toast.success(`已刪除 #${item.itemNumber} ${item.name}，同展櫃編號已自動重新編排`, {
        className: "bb-toast-success",
        duration: 3500,
      });
      onItemDeleted?.(item.id);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "刪除貨品失敗，請重試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };
  const [localPhotos, setLocalPhotos] = useState<ShopPhoto[] | null>(null);
  const [joaAnswer, setJoaAnswer] = useState("");
  const joaAnswerRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => { if (joaAnswer) scrollAnswerIntoView(joaAnswerRef.current); }, [joaAnswer]);
  const [joaActiveQuestion, setJoaActiveQuestion] = useState<string | null>(null);
  const [localVideo, setLocalVideo] = useState<MerchantVideoPatch | null>(null);
  const [photoManagerOpen, setPhotoManagerOpen] = useState(false);
  const [publicLinksOpen, setPublicLinksOpen] = useState(false);
  const [promoPostOpen, setPromoPostOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [activeMediaKind, setActiveMediaKind] = useState<"photo" | "video">(item.videoUrl && item.videoSortOrder === 0 ? "video" : "photo");
  const itemVideoRef = useRef<HTMLVideoElement | null>(null);
  useBodyScrollLock(shareMenuOpen);
  const fallbackCrop: CabinetCropFallback | null = useMemo(
    () =>
      caseWideImageUrl
        ? {
            wideImageUrl: caseWideImageUrl,
            dotX: item.dotX,
            dotY: item.dotY,
            boxX: item.boxX,
            boxY: item.boxY,
            boxW: item.boxW,
            boxH: item.boxH,
          }
        : null,
    [caseWideImageUrl, item.dotX, item.dotY, item.boxX, item.boxY, item.boxW, item.boxH]
  );
  // 若所屬展櫃已於背景預載詳情則 0ms 立即顯示；未預載（如搜尋無展櫃貨品）才單件按需查詢
  const hasPrefetched = Boolean(prefetchedDetail);
  const detailQuery = trpc.virtualShop.getItemDetail.useQuery(
    guestToken ? { itemId: item.id, guestToken } : { itemId: item.id },
    {
      enabled: item.photos.length === 0 && !hasPrefetched,
      staleTime: 5 * 60 * 1000,
    }
  );
  const resolvedPhotos =
    localPhotos !== null
      ? localPhotos
      : item.photos.length > 0
        ? item.photos
        : (prefetchedDetail?.photos ?? detailQuery.data?.photos ?? []);
  const resolvedInfoText =
    item.infoText ?? prefetchedDetail?.infoText ?? detailQuery.data?.infoText ?? null;
  const resolvedVideo: MerchantVideoPatch = useMemo(() => {
    if (localVideo !== null) return localVideo;
    const videoUrl =
      item.videoUrl ?? prefetchedDetail?.videoUrl ?? detailQuery.data?.videoUrl ?? null;
    const videoPosterUrl =
      item.videoPosterUrl ??
      prefetchedDetail?.videoPosterUrl ??
      detailQuery.data?.videoPosterUrl ??
      null;
    const videoDurationSec =
      item.videoDurationSec ??
      prefetchedDetail?.videoDurationSec ??
      detailQuery.data?.videoDurationSec ??
      null;
    const videoSizeBytes =
      item.videoSizeBytes ??
      prefetchedDetail?.videoSizeBytes ??
      detailQuery.data?.videoSizeBytes ??
      null;
    const videoSortOrder =
      item.videoSortOrder ??
      prefetchedDetail?.videoSortOrder ??
      detailQuery.data?.videoSortOrder ??
      null;
    return { videoUrl, videoPosterUrl, videoDurationSec, videoSizeBytes, videoSortOrder };
  }, [localVideo, item, prefetchedDetail, detailQuery.data]);

  // 切換至相片、切換貨品或關閉詳情時強制暫停影片
  useEffect(() => {
    if (activeMediaKind !== "video" && itemVideoRef.current && !itemVideoRef.current.paused) {
      itemVideoRef.current.pause();
    }
  }, [activeMediaKind]);

  useEffect(() => {
    if (!resolvedVideo.videoUrl && activeMediaKind === "video") {
      setActiveMediaKind("photo");
    }
  }, [resolvedVideo.videoUrl, activeMediaKind]);

  useEffect(() => {
    return () => {
      if (itemVideoRef.current && !itemVideoRef.current.paused) {
        itemVideoRef.current.pause();
      }
    };
  }, []);

  // 貨品瀏覽次數（每次真正打開詳情原子 +1，同一次打開不因 re-render / StrictMode / refetch 重複遞增）
  const initialViewCount = Math.max(
    Number(item.viewCount ?? 0),
    Number(prefetchedDetail?.viewCount ?? 0),
    Number(detailQuery.data?.viewCount ?? 0)
  );
  const [displayViewCount, setDisplayViewCount] = useState<number>(initialViewCount);
  const recordItemViewMutation = trpc.virtualShop.recordItemView.useMutation();
  const recordItemViewRef = useRef(recordItemViewMutation.mutateAsync);
  recordItemViewRef.current = recordItemViewMutation.mutateAsync;
  const onViewCountUpdatedRef = useRef(onViewCountUpdated);
  onViewCountUpdatedRef.current = onViewCountUpdated;

  useEffect(() => {
    setDisplayViewCount((prev) => Math.max(prev, initialViewCount));
  }, [initialViewCount]);

  useEffect(() => {
    const sessionKey = `${item.id}:${openSessionKey}`;
    if (_recordedItemViewSessions.has(sessionKey)) return;
    _recordedItemViewSessions.add(sessionKey);
    let cancelled = false;
    void recordItemViewRef
      .current(guestToken ? { itemId: item.id, guestToken } : { itemId: item.id })
      .then((res) => {
        if (cancelled) return;
        const nextCount = Number(res.viewCount ?? 0);
        setDisplayViewCount(nextCount);
        onViewCountUpdatedRef.current?.(item.id, nextCount);
      })
      .catch(() => {
        // 瀏覽次數紀錄失敗不影響正常查看貨品詳情
      });
    return () => {
      cancelled = true;
    };
  }, [item.id, openSessionKey, guestToken]);

  // 嚴格依商戶設定之 sortOrder 排序（預設舊資料合併相已為 sortOrder=1）
  const orderedPhotos = useMemo(() => {
    const sorted = resolvedPhotos.filter(ph => ph.id > 0 && ph.photoType !== "presenter" && !!ph.photoUrl).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const closeups = sorted.filter((ph) => ph.photoType === "closeup");
    const rest = sorted.filter((ph) => ph.photoType !== "closeup");
    const first = closeups[0] ?? rest[0];
    const tail = sorted.filter((ph) => ph !== first);
    return first ? [first, ...tail] : tail;
  }, [resolvedPhotos, joaPhotoUrl]);

  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const detailThumbStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = detailThumbStripRef.current; if (!strip) return;
    const el = strip.children[activePhotoIdx] as HTMLElement | undefined;
    if (el) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [activePhotoIdx]);
  const [infoOpen, setInfoOpen] = useState(false);
  const [isTestItemHidden, setIsTestItemHidden] = useState(Boolean(item.isTestItem));
  const { setPhotoZoomed, resetCarouselTimer } = usePhotoCarousel({
    count: orderedPhotos.length,
    activeIndex: activePhotoIdx,
    onAdvance: setActivePhotoIdx,
    enabled: activeMediaKind === "photo",
  });
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 私人備註（只限該商戶本人與超級管理員查詢及編輯，訪客與其他會員絕不呼叫及不渲染）
  const trpcUtils = trpc.useUtils();
  const privateNoteQuery = trpc.virtualShop.getItemPrivateNote.useQuery(
    { itemId: item.id },
    { enabled: canManagePhotos, staleTime: 30_000 }
  );
  const savePrivateNoteMutation = trpc.virtualShop.saveItemPrivateNote.useMutation();
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [noteDirty, setNoteDirty] = useState(false);

  useEffect(() => {
    setLocalPhotos(null);
    setPhotoManagerOpen(false);
    setActivePhotoIdx(0);
    setInfoOpen(false);
    setIsTestItemHidden(Boolean(item.isTestItem));
    setDragY(0);
    setNoteDraft("");
    setNoteDirty(false);
  }, [item.id, item.isTestItem]);

  useEffect(() => {
    if (!canManagePhotos) return;
    if (!noteDirty && privateNoteQuery.data !== undefined) {
      setNoteDraft(privateNoteQuery.data.privateNote ?? "");
    }
  }, [canManagePhotos, privateNoteQuery.data, noteDirty]);

  const handleSavePrivateNote = async (overrideValue?: string | null) => {
    if (!canManagePhotos || savePrivateNoteMutation.isPending) return;
    const raw = overrideValue !== undefined ? overrideValue : noteDraft;
    const normalized = raw != null && raw.trim().length > 0 ? raw : null;
    try {
      const res = await savePrivateNoteMutation.mutateAsync({
        itemId: item.id,
        privateNote: normalized,
        expectedVersion: item.editVersion,
      });
      await trpcUtils.virtualShop.getItemPrivateNote.invalidate({ itemId: item.id });
      const freshNote = await trpcUtils.virtualShop.getItemPrivateNote.fetch({ itemId: item.id });
      if ((freshNote.privateNote ?? null) !== normalized) {
        throw new Error("儲存後讀回的私人備註與送出值不一致，未確認成功。");
      }
      trpcUtils.virtualShop.getItemPrivateNote.setData(
        { itemId: item.id },
        { itemId: item.id, privateNote: freshNote.privateNote }
      );
      onItemManaged({
        itemPatch: {
          name: item.name,
          infoText: item.infoText,
          status: item.status,
          priceType: item.priceType,
          price: item.price,
          salePrice: item.salePrice,
          priceDisplay: item.priceDisplay,
          tagLabel: item.tagLabel ?? null,
          isDualPrice: item.isDualPrice,
          editVersion: res.editVersion,
        },
      });
      void trpcUtils.virtualShop.getShopData.invalidate({ merchantUserId: shop.merchantUserId });
      setNoteDraft(freshNote.privateNote ?? "");
      setNoteDirty(false);
      toast.success(freshNote.privateNote ? "私人備註已儲存並核實" : "私人備註已清空並核實", {
        className: "bb-toast-success",
        duration: 2800,
      });
    } catch (err: any) {
      const isConflict =
        err?.data?.code === "CONFLICT" ||
        String(err?.message ?? "").includes("已被其他操作更新");
      toast.error(
        isConflict
          ? "貨品資料已被更新，請重新載入後再修改私人備註。"
          : err?.message || "儲存私人備註失敗，請稍後再試",
        {
        className: "bb-toast-err",
        duration: 4000,
        }
      );
    }
  };

  useEffect(() => {
    if (activePhotoIdx >= orderedPhotos.length && orderedPhotos.length > 0) {
      setActivePhotoIdx(0);
    }
  }, [orderedPhotos.length, activePhotoIdx]);

  const handleSheetTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const atTop = !scrollRef.current || scrollRef.current.scrollTop <= 2;
    if (atTop) {
      dragStartY.current = e.touches[0].clientY;
    } else {
      dragStartY.current = null;
    }
  };

  const handleSheetTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0) {
      setDragY(dy);
    }
  };

  const handleSheetTouchEnd = () => {
    if (dragY > 85) {
      onClose();
    } else {
      setDragY(0);
    }
    dragStartY.current = null;
  };

  const activePhoto = orderedPhotos[activePhotoIdx] ?? null;
  const priceText = formatPriceShort(item);
  const waMessage = [
    `你好，我想查詢「${shop.shopName}」虛擬商店貨品：`,
    `展櫃：${caseTitle}`,
    `編號：#${item.itemNumber}`,
    `名稱：${item.name}`,
    `價錢：${priceText}${item.isDualPrice ? "（雙價錢合併貨，請確認所選件數）" : ""}`,
  ].join("\n");

  const waUrl = shop.whatsapp ? buildWhatsAppUrl(shop.whatsapp, waMessage) : null;
  const messengerUrl = buildMessengerLink(shop.messengerUrl);

  const handleMessengerOrder = async () => {
    if (!messengerUrl) {
      toast.info("此商戶尚未設定 Messenger 連結，請使用 WhatsApp 聯繫", {
        className: "bb-toast-info",
        duration: 4000,
      });
      return;
    }
    await copyTextSafe(waMessage);
    toast.success("貨品查詢內容已複製，請於 Messenger 貼上傳送", {
      className: "bb-toast-success",
      duration: 4000,
    });
    window.open(messengerUrl, "_blank", "noopener,noreferrer");
  };

  const updateDetails11Mut = trpc.virtualShop.updateItemDetails11.useMutation();
  const isSold = item.status === "sold";
  const handleToggleItemVisibility = async () => {
    if (!canManagePhotos || updateDetails11Mut.isPending) return;
    const previousHidden = isTestItemHidden;
    const nextHidden = !previousHidden;
    setIsTestItemHidden(nextHidden);
    try {
      await updateDetails11Mut.mutateAsync({
        shopId: item.shopId,
        itemId: item.id,
        isTestItem: nextHidden,
      });
      onItemManaged({
        itemPatch: {
          name: item.name,
          infoText: item.infoText,
          isTestItem: nextHidden,
          status: item.status,
          priceType: item.priceType,
          price: item.price,
          salePrice: item.salePrice,
          priceDisplay: item.priceDisplay,
          tagLabel: item.tagLabel ?? null,
          isDualPrice: item.isDualPrice,
          editVersion: item.editVersion,
        },
      });
      toast.success(
        nextHidden ? "商品已隱藏，客人即時看不到" : "商品已恢復正常，客人可再次查看",
        { className: "bb-toast-success", duration: 3000 },
      );
      void Promise.all([
        trpcUtils.virtualShop.getShopData.invalidate({ merchantUserId: shop.merchantUserId }),
        trpcUtils.virtualShop.getItemDetail.invalidate({ itemId: item.id }),
        item.caseId == null
          ? Promise.resolve()
          : trpcUtils.virtualShop.getCaseItemDetails.invalidate({ caseId: item.caseId }),
      ]).catch(() => undefined);
    } catch (err: any) {
      setIsTestItemHidden(previousHidden);
      toast.error(err?.message || "商品狀態未能更新，已還原原狀", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };
  if (isSoldHiddenShopItem(item) && !canManagePhotos) {
    return <VirtualShopSoldHiddenNotice onClose={onClose} />;
  }
  const activeItemPromos = useMemo(() => {
    if (!canManagePhotos || promoTasks.length === 0) return [];
    const nowMs = Date.now();
    return promoTasks
      .filter((t) => t.itemId === item.id && isPromoTaskActive(t, nowMs))
      .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
  }, [canManagePhotos, promoTasks, item.id]);
  const earliestActivePromo = activeItemPromos[0] ?? null;

  const handleOpenPromoPost = async () => {
    if (earliestActivePromo) {
      const statusText = earliestActivePromo.status === "posted" ? "已出帖 posted" : "待出帖 pending";
      const countLine =
        activeItemPromos.length > 1
          ? `此貨品目前共有 ${activeItemPromos.length} 筆限時優惠進行中，最快到期時間為 ${earliestActivePromo.expiresAtHkt}`
          : `此貨品目前已有 1 筆限時優惠進行中（${statusText}，優惠價 HKD $${earliestActivePromo.promoPrice.toLocaleString()}），到期時間為 ${earliestActivePromo.expiresAtHkt}`;
      const ok = await confirm({
        title: "此貨品已有限時優惠進行中",
        description: `${countLine}。為免重複出帖，確定仍要再建立一筆限時優惠排程嗎？`,
        confirmText: "確定繼續建立",
        cancelText: "取消",
        tone: "danger",
      });
      if (!ok) return;
    }
    setPromoPostOpen(true);
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-end overscroll-none" onClick={onClose}>
      {/* 背景遮罩 — 獨立 absolute 層，禁止觸控捲動穿透 */}
      <div className="absolute inset-0 bg-black/55 touch-none" />

      {/* Sheet 主體 — relative z-10，不加 paddingLeft/Right */}
      <div
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{
          maxHeight: "88vh",
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragStartY.current ? "none" : "transform 0.2s ease-out",
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleSheetTouchStart}
        onTouchMove={handleSheetTouchMove}
        onTouchEnd={handleSheetTouchEnd}
      >
        {/* Drag handle（向下拉關閉，刻意不設右上角 X） */}
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        {/* 可滾動內容（overscroll-contain 避免捲動穿透至背景） */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-contain"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {/* 近照大圖或貨品影片（支援雙指放大 + 右上角「？資訊」+ 右下角統一「分享」按鈕） */}
          <div className="relative">
          {activeMediaKind === "photo" && isWithinNewBadgeWindow(item.createdAt) && (
            <span
              data-testid="detail-item-new-badge"
              className="absolute top-3 left-3 z-20 inline-flex items-center px-2.5 py-1 rounded-full bg-[#EC3B83] text-white text-[11px] font-extrabold tracking-wide leading-none shadow-md pointer-events-none"
            >
              NEW
            </span>
          )}
          {activeMediaKind === "photo" && isItemOnSale(item) && (
            <span
              data-testid="detail-item-sale-badge"
              className="absolute bottom-11 left-3 z-20 inline-flex items-center px-2.5 py-1 rounded-full bg-gradient-to-r from-[#EF4444] to-[#F97316] text-white text-[11px] font-extrabold tracking-wide leading-none shadow-md pointer-events-none"
            >
              特價
            </span>
          )}
          {activeMediaKind === "video" && resolvedVideo.videoUrl ? (
            <div
              data-testid="detail-video-player-wrap"
              className="relative w-full bg-black flex items-center justify-center overflow-hidden"
              style={{ maxHeight: 420, minHeight: 260 }}
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            >
              <video
                ref={itemVideoRef}
                data-testid="detail-item-video"
                src={resolvedVideo.videoUrl}
                poster={resolvedVideo.videoPosterUrl ?? undefined}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[420px] object-contain bg-black"
              />
            </div>
          ) : activePhoto ? (
            <PinchZoomPhoto
              src={activePhoto.photoUrl}
              alt={item.name}
              fallbackCrop={activePhotoIdx === 0 ? fallbackCrop : null}
              infoOpen={infoOpen}
              infoText={resolvedInfoText}
              onToggleInfo={() => setInfoOpen((v) => !v)}
              onZoomChange={setPhotoZoomed}
              onSwipeNext={() => {
                if (orderedPhotos.length <= 1) return;
                resetCarouselTimer();
                setActivePhotoIdx((activePhotoIdx + 1) % orderedPhotos.length);
              }}
              onSwipePrev={() => {
                if (orderedPhotos.length <= 1) return;
                resetCarouselTimer();
                setActivePhotoIdx(
                  (activePhotoIdx - 1 + orderedPhotos.length) % orderedPhotos.length,
                );
              }}
            />
          ) : detailQuery.isLoading ? (
            <div className="relative w-full bg-slate-950 overflow-hidden" style={{ height: 280 }}>
              {fallbackCrop ? (
                <CabinetCropPreview
                  crop={fallbackCrop}
                  alt={`${item.name}（展櫃即時預覽）`}
                  badgeText="高清載入中..."
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900">
                  <Loader2 className="w-6 h-6 animate-spin text-pink-400" />
                  <span className="text-[11px] text-slate-300">載入貨品近照中...</span>
                </div>
              )}
            </div>
          ) : (
            <div className="relative w-full h-56 bg-slate-100 flex flex-col items-center justify-center text-slate-400">
              <Store className="w-10 h-10 mb-1.5 opacity-50" />
              <span className="text-xs">暫無近照相片</span>
              <button
                type="button"
                onClick={() => setInfoOpen((v) => !v)}
                className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-white"
              >
                <HelpCircle className="w-3.5 h-3.5 text-pink-300" />
                資訊
              </button>
              {infoOpen && (
                <div
                  className="absolute inset-0 bg-slate-950/90 text-white p-4 overflow-y-auto overscroll-contain"
                  style={{ WebkitOverflowScrolling: "touch" }}
                  onClick={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-bold text-pink-300">品種背景資訊</span>
                    <button
                      type="button"
                      onClick={() => setInfoOpen(false)}
                      className="text-xs px-2 py-0.5 rounded bg-white/10"
                    >
                      返回
                    </button>
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-line">
                    {resolvedInfoText?.trim() || "資料待補／請向店主查詢"}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 分享按鈕（統一 ShareMenu，與出售商品頁款式一致，位於圖片右下角；影片播放模式下讓開原生控制列） */}
          {!infoOpen && activeMediaKind !== "video" && (
            <div
              className="absolute bottom-2.5 right-2.5 z-20"
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
            >
              <VirtualShopItemShareMenu
                merchantUserId={shop.merchantUserId}
                itemId={item.id}
                itemName={item.name}
                priceLabel={priceText}
                photoUrl={activePhoto?.photoUrl ?? null}
                onOpenChange={setShareMenuOpen}
              />
            </div>
          )}
          </div>

          {/* 相片及影片縮圖列（合併相打橫排第一張，後接單張近照，如有貨品影片則附於列尾） */}
          {(orderedPhotos.length > 1 || Boolean(resolvedVideo.videoUrl)) && (
            <div
              ref={detailThumbStripRef} data-testid="detail-media-strip"
              className="px-4 py-2.5 bg-slate-50 border-b border-gray-100 flex items-center gap-2 overflow-x-auto"
            >
              {orderedPhotos.map((p, idx) => {
                const isMergedPhoto = p.photoType === "merged";
                const active = activeMediaKind === "photo" && idx === activePhotoIdx;
                return (
                  <button
                    key={p.id} data-testid="detail-photo-thumb" data-position={idx < clampVideoPos(resolvedVideo.videoSortOrder, orderedPhotos.length) ? idx : idx + 1} style={{ order: idx < clampVideoPos(resolvedVideo.videoSortOrder, orderedPhotos.length) ? idx : idx + 1 }}
                    type="button"
                    onClick={() => {
                      if (itemVideoRef.current && !itemVideoRef.current.paused) {
                        itemVideoRef.current.pause();
                      }
                      setActiveMediaKind("photo");
                      setActivePhotoIdx(idx);
                        resetCarouselTimer();
                      setInfoOpen(false);
                    }}
                    className={`relative shrink-0 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                      isMergedPhoto ? "w-24 h-14" : "w-14 h-14"
                    } ${active ? "border-pink-500 ring-2 ring-pink-200" : "border-gray-200 opacity-75 hover:opacity-100"}`}
                  >
                    <img
                      src={p.photoUrl}
                      alt={p.caption || item.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                    {isMergedPhoto && (
                      <span className="absolute bottom-0.5 left-0.5 px-1 py-px text-[9px] font-bold bg-pink-600/90 text-white rounded">
                        合併相
                      </span>
                    )}
                  </button>
                );
              })}

              {resolvedVideo.videoUrl && (
                <button
                  type="button"
                  data-testid="detail-video-thumb" data-position={clampVideoPos(resolvedVideo.videoSortOrder, orderedPhotos.length)} style={{ order: clampVideoPos(resolvedVideo.videoSortOrder, orderedPhotos.length) }}
                  aria-label="觀看貨品影片"
                  onClick={() => {
                    setActiveMediaKind("video");
                    setInfoOpen(false);
                  }}
                  className={`relative shrink-0 w-20 h-14 rounded-lg overflow-hidden border-2 bg-slate-900 transition-all cursor-pointer ${
                    activeMediaKind === "video"
                      ? "border-pink-500 ring-2 ring-pink-200"
                      : "border-gray-200 opacity-85 hover:opacity-100"
                  }`}
                >
                  {resolvedVideo.videoPosterUrl ? (
                    <img
                      src={resolvedVideo.videoPosterUrl}
                      alt={`${item.name} 影片縮圖`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/70">
                      <Video className="w-5 h-5" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                    <span className="w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center shadow">
                      <Play className="w-3 h-3 fill-white ml-0.5" />
                    </span>
                  </div>
                  <span className="absolute bottom-0.5 right-0.5 px-1 py-px rounded bg-black/80 text-white text-[9px] font-bold tabular-nums">
                    {formatVideoDuration(resolvedVideo.videoDurationSec)}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* 貨品資訊主體 */}
          <div className="px-4 py-3.5 space-y-3">
            {/* 展櫃 / 類別 / 狀態 / 瀏覽 pills（全闊橫排 wrap，絕不被右側按鈕擠壓成窄欄） */}
            <div data-testid="detail-item-pills" className="flex items-center gap-1.5 flex-wrap w-full">
              <span
                data-testid="detail-item-case-pill"
                className={`inline-flex items-center max-w-full px-2.5 py-0.5 rounded-lg text-[11px] font-bold leading-snug ${
                  isSold ? "bg-gray-200 text-gray-600" : "bg-pink-100 text-pink-700"
                }`}
              >
                {caseTitle.includes("#") ? caseTitle : `${caseTitle} · #${item.itemNumber}`}
              </span>
              <span
                data-testid="detail-item-category-pill"
                className="inline-flex items-center whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600"
              >
                {item.category}
              </span>
              <span
                data-testid="detail-item-status-pill"
                className={`inline-flex items-center whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  isSold
                    ? "bg-gray-200 text-gray-600"
                    : item.status === "reserved"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-emerald-100 text-emerald-700"
                }`}
              >
                {formatStatusLabel(item.status)}
              </span>
              <span
                data-testid="virtual-shop-item-view-count"
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-1.5 py-0.5 text-[11px] font-medium text-slate-400 tabular-nums"
              >
                <Eye className="w-3 h-3 shrink-0" />
                瀏覽 {displayViewCount.toLocaleString()}
              </span>
            </div>

            {/* 貨品標題（100% 全闊橫排換行，不受任何按鈕或 pill 擠壓） */}
            <h3
              data-testid="detail-item-title"
              className={`whitespace-pre-line w-full text-base font-bold leading-snug break-words ${isSold ? "text-gray-500 line-through" : "text-gray-900"}`}
            >
              {item.name}
            </h3>

            {detailRows(item as any).length>0 && <div data-detail11 className="mt-3 space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-50/60 p-3 text-sm">{detailRows(item as any).map(r=><div key={r.label} className="flex gap-2"><span className="shrink-0 font-bold">{r.label}</span><span className="whitespace-pre-wrap">{r.value}</span></div>)}</div>}
      {/* 詳情操作按鈕列（收藏 / 公開連結 / 商戶管理：單行文字、橫排 wrap、零重疊） */}
            <div data-testid="detail-item-actions" className="flex items-center gap-2 flex-wrap w-full">
              <button
                type="button"
                data-testid="detail-item-fav-btn"
                aria-label={isFavorited ? "取消收藏" : "收藏此貨品"}
                aria-pressed={isFavorited}
                onClick={onToggleFavorite}
                className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer active:scale-95 ${
                  isFavorited
                    ? "bg-pink-50 border-pink-300 text-[#EC3B83]"
                    : "bg-slate-50 hover:bg-pink-50 border-slate-200 text-slate-600 hover:text-[#EC3B83]"
                }`}
              >
                <Heart className={`w-4 h-4 shrink-0 ${isFavorited ? "fill-current" : ""}`} />
                {isFavorited ? "已收藏" : "收藏"}
              </button>
              {canManagePhotos && (
                <>
                  <button
                    type="button"
                    data-testid="item-public-links-btn"
                    onClick={() => setPublicLinksOpen(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white hover:bg-rose-50 border border-[#F4A7C3] text-[#AD1457] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform"
                  >
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    公開連結
                  </button>
                  <button
                    type="button"
                    data-testid="item-merchant-manage-btn"
                    onClick={() => setPhotoManagerOpen(true)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#FCE4EC] hover:bg-[#F8BBD0] border border-[#F4A7C3] text-[#AD1457] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    商戶管理
                  </button>
                  <button
                    type="button"
                    data-testid="item-promo-post-btn"
                    onClick={() => {
                      void handleOpenPromoPost();
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform"
                  >
                    <Flame className="w-3.5 h-3.5 shrink-0" />
                    限時優惠出帖
                  </button>
                </>
              )}
            </div>

            {/* 商戶／擁有者重複出帖警告（只對進行中 pending/posted 且未過期未 closed 顯示） */}
            {canManagePhotos && earliestActivePromo && (
              <div
                role="alert"
                data-testid="item-active-promo-warning"
                className="rounded-xl bg-red-50 border border-red-300 px-3 py-2 text-xs text-red-800 space-y-0.5"
              >
                <p className="font-extrabold">
                  ⚠ 已有限時優惠進行中
                  {activeItemPromos.length > 1 ? `（共 ${activeItemPromos.length} 筆）` : ""}
                </p>
                <p className="leading-snug text-red-700">
                  {activeItemPromos.length > 1 ? "最快到期：" : "到期："}
                  {earliestActivePromo.expiresAtHkt}｜狀態：
                  {earliestActivePromo.status === "posted" ? "已出帖 posted" : "待出帖 pending"}｜優惠價 HKD $
                  {earliestActivePromo.promoPrice.toLocaleString()}
                </p>
              </div>
            )}

            {/* 價錢顯示區 */}
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
              {item.priceType === "sale" && item.salePrice != null ? (
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span className="text-xl font-extrabold text-pink-600">
                    ${item.salePrice}<span data-price-unit-display className="text-sm font-bold text-amber-700">/{priceUnitLabel((item as any).priceUnit)}</span></span>
                  {item.price != null && item.price > 0 && (
                    <span className="text-xs text-gray-400 line-through">
                      牌價 HKD ${item.price.toLocaleString()}
                    </span>
                  )}
                  <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-pink-100 text-pink-700">
                    頁面特價
                  </span>
                </div>
              ) : item.priceType === "inquire" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-extrabold text-amber-700">查詢</span>
                  <span className="text-[11px] text-gray-500">請向店主查詢最新報價</span>
                </div>
              ) : item.isDualPrice || item.priceType === "dual" ? (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-0"><div className="text-base font-extrabold text-slate-900 whitespace-pre-line leading-relaxed">{priceText}</div><span data-price-unit-display className="text-sm font-bold text-amber-700">/{priceUnitLabel((item as any).priceUnit)}</span></div>
                  <p className="text-[11px] text-amber-700">
                    多價錢合併貨：加入查詢清單時不計入總額，請向店主確認所選件數與價錢。
                  </p>
                </div>
              ) : (<>
                <span className="text-xl font-extrabold text-slate-900">
                  {item.price != null ? `$${item.price}` : priceText}
                </span><span data-price-unit-display className="text-sm font-bold text-amber-700">/{priceUnitLabel((item as any).priceUnit)}</span>
              </>)}
                </div>
                {canManagePhotos && (
                  <button
                    type="button"
                    data-testid="detail-item-visibility-toggle"
                    data-hidden={isTestItemHidden}
                    aria-label={isTestItemHidden ? "恢復商品正常顯示" : "隱藏商品"}
                    aria-pressed={isTestItemHidden}
                    title={isTestItemHidden ? "目前隱藏；按此恢復正常顯示" : "目前正常；按此隱藏商品"}
                    disabled={updateDetails11Mut.isPending}
                    onClick={() => void handleToggleItemVisibility()}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-bold leading-tight transition-colors disabled:opacity-50 ${
                      isTestItemHidden
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : "border-rose-300 bg-rose-50 text-rose-800"
                    }`}
                  >
                    {updateDetails11Mut.isPending ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    {isTestItemHidden ? "正常" : "隱藏"}
                  </button>
                )}
              </div>
            </div>

            {/* 私人備註區（僅貨品所屬商戶本人與超級管理員可見及編輯，絕不公開） */}
            {canManagePhotos && (
              <div
                data-testid="virtual-shop-private-note"
                className="rounded-xl bg-amber-50/70 border border-amber-200/90 px-3.5 py-3 space-y-2"
                onTouchStart={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span className="text-xs font-bold text-amber-900">私人備註</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      不公開・僅店主可見
                    </span>
                  </div>
                  <span className="text-[10px] text-amber-700/80">
                    {noteDraft.length} / 4000
                  </span>
                </div>
                <textarea
                  aria-label="私人備註"
                  rows={3}
                  maxLength={4000}
                  disabled={privateNoteQuery.isLoading || savePrivateNoteMutation.isPending}
                  value={noteDraft}
                  onChange={(e) => {
                    setNoteDraft(e.target.value);
                    setNoteDirty(true);
                  }}
                  placeholder={
                    privateNoteQuery.isLoading
                      ? "載入私人備註中..."
                      : "記錄來貨價、底價、保管位置等只供自己查閱的備註（客人絕不會見到）..."
                  }
                  className="w-full px-3 py-2 text-sm text-slate-900 outline-none resize-y leading-relaxed"
                  style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                />
                <div className="flex items-center justify-end gap-2">
                  {(noteDraft.length > 0 || Boolean(privateNoteQuery.data?.privateNote)) && (
                    <button
                      type="button"
                      disabled={savePrivateNoteMutation.isPending}
                      onClick={() => void handleSavePrivateNote(null)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100/60 text-xs font-bold disabled:opacity-50 cursor-pointer active:scale-95 transition-transform"
                    >
                      清空備註
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      privateNoteQuery.isLoading ||
                      savePrivateNoteMutation.isPending ||
                      !noteDirty
                    }
                    onClick={() => void handleSavePrivateNote()}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#D81B60] hover:bg-[#C2185B] text-white text-xs font-bold shadow-sm disabled:opacity-45 cursor-pointer active:scale-95 transition-transform"
                  >
                    {savePrivateNoteMutation.isPending ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        儲存中...
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        儲存備註
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* 商戶／超級管理員：刪除單件貨品與粉紅點 */}
            {canManagePhotos && (
              <div className="pt-0.5">
                <button
                  type="button"
                  data-testid="item-detail-delete-btn"
                  disabled={deleteItemMutation.isPending}
                  onClick={() => {
                    void handleDeleteItem();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {deleteItemMutation.isPending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>刪除貨品（連同粉紅點、相片影片及引用）</span>
                </button>
              </div>
            )}

                      {/* 小編預設問答（取代死咗嘅 AI客服掣） */}
          <div className="rounded-2xl bg-pink-50 border border-pink-100 p-3 space-y-2">
            <p className="text-[13px] font-bold text-pink-700">問小編 Joa</p>
            <div className="flex flex-wrap gap-2">
              {(["price", "stock", "delivery"] as const).map((q) => (
                <button key={q} type="button" onClick={() => { if (joaActiveQuestion === q) { setJoaActiveQuestion(null); setJoaAnswer(""); } else { setJoaActiveQuestion(q); setJoaAnswer(joaPresetAnswer(q, item, normalizeDisplayText(caseTitle), joaSettings)); } }} aria-pressed={joaActiveQuestion === q} data-testid={`joa-detail-preset-${q}`}
                  className="min-h-9 rounded-full bg-white px-3 py-1.5 text-[13px] font-bold text-pink-700 shadow-sm">
                  {joaQuestionLabel(joaSettings, q)}
                </button>
              ))}
              <button type="button" onClick={() => { if (waUrl) window.open(waUrl, "_blank", "noopener"); }}
                className="min-h-9 rounded-full bg-emerald-500 px-3 py-1.5 text-[13px] font-bold text-white shadow-sm">問店主</button>
            </div>
            {joaAnswer && <p ref={joaAnswerRef} data-testid="joa-detail-answer" style={{ scrollMarginBottom: "7rem" }} className="whitespace-pre-line rounded-xl bg-white px-3 py-2 text-[13px] leading-relaxed text-slate-800" role="status"><span className="font-bold text-pink-600">Joa：</span>{joaAnswer}</p>}
            {canManagePhotos && onSaveJoaSettings && joaSettings && (<div className="mt-3"><JoaPresetSettingsEditor key={JSON.stringify(joaSettings)} settings={joaSettings} onSave={onSaveJoaSettings} saving={savingJoaSettings} idPrefix="detail" /></div>)}
            {joaAnswer && <div aria-hidden="true" className="h-20" />}
          </div>
</div>
        </div>
        {/* 落單掣固定置底，唔使碌到底 */}
        <div className="shrink-0 border-t border-pink-100 bg-white/95 backdrop-blur px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] grid grid-cols-3 gap-2 z-10">
          <button type="button" disabled={isSold} onClick={() => onToggleInquiry(item)}
            className="min-h-11 rounded-full bg-pink-600 px-2 text-[13px] font-bold text-white disabled:opacity-40">
            {inInquiry ? "已在清單 ✓" : "加入查詢清單"}
          </button>
          <button type="button" disabled={isSold || !waUrl} onClick={() => { if (waUrl) window.open(waUrl, "_blank", "noopener"); }}
            className="min-h-11 rounded-full bg-emerald-500 px-2 text-[13px] font-bold text-white disabled:opacity-40">WhatsApp</button>
          <button type="button" disabled={isSold} onClick={handleMessengerOrder}
            className="min-h-11 rounded-full bg-sky-500 px-2 text-[13px] font-bold text-white disabled:opacity-40">Messenger</button>
        </div>
        {/* 底部固定空位 — 嚴格依循 bottom-sheet-modal-pattern.md */}
        <div className="h-6 flex-shrink-0" />
      </div>

      {/* 公開單件連結管理彈窗（僅超級管理員或該商店商戶開啟） */}
      {canManagePhotos && publicLinksOpen && (
        <PublicItemLinksSheet
          itemId={item.id}
          itemName={item.name}
          onClose={() => setPublicLinksOpen(false)}
        />
      )}

      {/* 限時優惠出帖排程彈窗（僅超級管理員或該商店商戶開啟；只建立 pending 排程，不由網站直接出 Facebook 帖） */}
      {canManagePhotos && promoPostOpen && (
        <PromoPostQueueSheet
          item={item}
          firstPhotoUrl={orderedPhotos[0]?.photoUrl ?? null}
          onCreated={onPromoCreated}
          onClose={() => setPromoPostOpen(false)}
        />
      )}

      {/* 商戶管理彈窗（狀態＋售價＋私人備註＋相片＋影片，僅超級管理員或該商店商戶開啟） */}
      {canManagePhotos && photoManagerOpen && (
        <PhotoManagerSheet
          merchantUserId={shop.merchantUserId}
          item={item}
          initialPhotos={orderedPhotos.filter((photo) => photo.photoType !== "presenter" && photo.id > 0)}
          initialVideo={resolvedVideo}
          onSaved={(result) => {
            if (result.photos) {
              setLocalPhotos(result.photos);
              setActiveMediaKind("photo");
              setActivePhotoIdx(0);
            }
            onItemManaged(result);
          }}
          onVideoChanged={(videoPatch) => {
            setLocalVideo(videoPatch);
            if (!videoPatch.videoUrl) {
              setActiveMediaKind("photo");
            }
            onItemManaged({ videoPatch });
          }}
          onClose={() => setPhotoManagerOpen(false)}
        />
      )}
    </div>
  );
}

// ─── Promo Post Queue Bottom Sheet (Merchant / Super-Admin Only) ─────────────

function PromoPostQueueSheet({
  item,
  firstPhotoUrl,
  onCreated,
  onClose,
}: {
  item: ShopItem;
  firstPhotoUrl: string | null;
  onCreated?: () => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const [promoPriceStr, setPromoPriceStr] = useState<string>("");
  const [preset, setPreset] = useState<"1h" | "tonight_23" | "24h" | "custom">("tonight_23");
  const [customExpiresAt, setCustomExpiresAt] = useState<string>("");
  const [createdTask, setCreatedTask] = useState<{
    id: number;
    promoPrice: number;
    expiresAtHkt: string;
    publicUrl: string;
  } | null>(null);

  const createPromoMut = trpc.virtualShop.createPromoPostTask.useMutation();

  const handleSubmit = async () => {
    const num = Number(promoPriceStr.trim());
    if (!promoPriceStr.trim() || !Number.isFinite(num) || num <= 0) {
      toast.error("請輸入有效的限時優惠價（HKD）", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    if (preset === "custom" && !customExpiresAt.trim()) {
      toast.error("請選擇自訂到期時間（HKT）", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    try {
      const res = await createPromoMut.mutateAsync({
        itemId: item.id,
        promoPrice: num,
        preset,
        ...(preset === "custom" ? { customExpiresAt: customExpiresAt.trim() } : {}),
      });
      setCreatedTask({
        id: res.task.id,
        promoPrice: res.task.promoPrice,
        expiresAtHkt: res.task.expiresAtHkt,
        publicUrl: res.task.publicUrl,
      });
      onCreated?.();
      toast.success("已建立限時優惠待發帖排程（pending）", {
        className: "bb-toast-success",
        duration: 3500,
      });
    } catch (err: any) {
      toast.error(err?.message || "建立排程失敗，請稍後再試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  const fullPublicUrl = createdTask
    ? `${typeof window !== "undefined" ? window.location.origin : "https://hongxcollections.com"}${createdTask.publicUrl}`
    : "";

  const promoPostScrollRef = useRef<HTMLDivElement | null>(null);
  const promoPostPull = useBottomSheetPullDismiss({
    onClose,
    disabled: createPromoMut.isPending,
    scrollRef: promoPostScrollRef,
  });

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-end overscroll-none"
      onClick={() => {
        if (!createPromoMut.isPending) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60 touch-none" />
      <div
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "88vh", ...promoPostPull.sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...promoPostPull.sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        <div className="px-4 pb-3 border-b border-gray-100 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-amber-600" />
              限時優惠出帖
            </h3>
            <p className="text-xs text-gray-500 truncate mt-0.5">
              #{item.itemNumber} {item.name}
            </p>
          </div>
        </div>

        <div ref={promoPostScrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-4">
          {createdTask ? (
            <div className="space-y-3" data-testid="promo-queue-created-box">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-1.5">
                <p className="text-sm font-bold text-emerald-800 flex items-center gap-1.5">
                  <Check className="w-4 h-4" />
                  已建立待發帖排程（Queue #{createdTask.id} · pending）
                </p>
                <p className="text-xs text-emerald-700">
                  優惠價：HKD ${createdTask.promoPrice.toLocaleString()}｜到期：{createdTask.expiresAtHkt}
                </p>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-700">同步到期公開單件連結（不含私人備註）</p>
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-mono text-slate-700 break-all">
                  {fullPublicUrl}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await copyTextSafe(fullPublicUrl);
                    toast.success("已複製公開單件連結", { className: "bb-toast-success", duration: 2500 });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D81B60] text-white text-xs font-bold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  複製連結
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 border border-slate-200/80 p-2.5">
                {firstPhotoUrl ? (
                  <img
                    src={firstPhotoUrl}
                    alt={item.name}
                    className="w-12 h-12 rounded-lg object-cover shrink-0 border border-slate-200"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-slate-200 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="whitespace-pre-line text-xs font-bold text-slate-900 line-clamp-2">{item.name}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">原價：{formatPriceShort(item)}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="promo-price-input" className="block text-xs font-bold text-slate-700">
                  限時優惠價（HKD）
                </label>
                <input
                  id="promo-price-input"
                  data-testid="promo-price-input"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  step="any"
                  disabled={createPromoMut.isPending}
                  value={promoPriceStr}
                  onChange={(e) => setPromoPriceStr(e.target.value)}
                  placeholder="例如：180"
                  className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                  style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700">優惠到期時間（HKT）</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "1h", label: "1 小時" },
                      { value: "tonight_23", label: "今晚 23:00 HKT" },
                      { value: "24h", label: "24 小時" },
                      { value: "custom", label: "自訂時間" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={createPromoMut.isPending}
                      onClick={() => setPreset(opt.value)}
                      className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        preset === opt.value
                          ? "bg-[#D81B60] text-white border-[#D81B60]"
                          : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {preset === "custom" && (
                  <input
                    type="datetime-local"
                    disabled={createPromoMut.isPending}
                    value={customExpiresAt}
                    onChange={(e) => setCustomExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 text-sm text-slate-900 outline-none"
                    style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
                  />
                )}
              </div>

              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2 leading-relaxed">
                確認後只會建立待發帖排程（status: pending）及同步到期的公開單件連結，絕不會由網站直接出 Facebook 帖，亦絕不會包含任何私人備註。
              </p>
            </>
          )}
        </div>

        <div className="px-4 py-3 border-t border-gray-100 flex items-center gap-2 flex-shrink-0 bg-white">
          {createdTask ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-[#D81B60] text-white text-sm font-bold cursor-pointer"
            >
              完成
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={createPromoMut.isPending}
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="promo-queue-submit-btn"
                disabled={createPromoMut.isPending}
                onClick={handleSubmit}
                className="flex-[1.5] py-2.5 rounded-xl bg-[#D81B60] hover:bg-[#AD1457] text-white text-sm font-bold disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
              >
                {createPromoMut.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                建立排程（Pending）
              </button>
            </>
          )}
        </div>
        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

// ─── Promo Queue List Bottom Sheet (Owner / Super-Admin Only) ────────────────

function PromoQueueListSheet({
  tasks,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onClose,
}: {
  tasks: PromoQueueTaskItem[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const confirm = useConfirm();
  const [filter, setFilter] = useState<PromoQueueFilter>("all");
  const [editingPostedId, setEditingPostedId] = useState<number | null>(null);
  const [fbUrlDraft, setFbUrlDraft] = useState<string>("");
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);
  const updatePromoMut = trpc.virtualShop.updatePromoPostTask.useMutation();
  const nowMs = Date.now();

  const handleMarkPosted = async (task: PromoQueueTaskItem) => {
    const trimmed = fbUrlDraft.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      toast.error("Facebook 帖文網址須以 http:// 或 https:// 開頭", {
        className: "bb-toast-err",
        duration: 3500,
      });
      return;
    }
    setBusyTaskId(task.id);
    try {
      await updatePromoMut.mutateAsync({
        taskId: task.id,
        status: "posted",
        facebookPostUrl: trimmed || null,
      });
      setEditingPostedId(null);
      setFbUrlDraft("");
      toast.success(`排程 #${task.id} 已標記為「已出帖」`, {
        className: "bb-toast-success",
        duration: 3000,
      });
      onRetry();
    } catch (err: any) {
      toast.error(err?.message || "更新排程狀態失敗，請重試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleMarkClosed = async (task: PromoQueueTaskItem) => {
    const ok = await confirm({
      title: `標記排程 #${task.id} 為已結束？`,
      description: `確認後會將「${task.itemName}」的限時優惠排程標記為 closed，並同步停用其公開單件連結。`,
      confirmText: "確定結束",
      cancelText: "取消",
      tone: "danger",
    });
    if (!ok) return;
    setBusyTaskId(task.id);
    try {
      await updatePromoMut.mutateAsync({
        taskId: task.id,
        status: "closed",
      });
      if (editingPostedId === task.id) {
        setEditingPostedId(null);
        setFbUrlDraft("");
      }
      toast.success(`排程 #${task.id} 已標記為「已結束」`, {
        className: "bb-toast-success",
        duration: 3000,
      });
      onRetry();
    } catch (err: any) {
      toast.error(err?.message || "結束排程失敗，請重試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    } finally {
      setBusyTaskId(null);
    }
  };

  const counts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let posted = 0;
    let closed = 0;
    let expired = 0;
    for (const t of tasks) {
      if (isPromoTaskActive(t, nowMs)) active++;
      if (t.status === "pending") pending++;
      if (t.status === "posted") posted++;
      if (t.status === "closed") closed++;
      if (t.status !== "closed" && isPromoTaskExpired(t, nowMs)) expired++;
    }
    return { all: tasks.length, active, pending, posted, closed, expired };
  }, [tasks, nowMs]);

  const filtered = useMemo(() => {
    return tasks.filter((t) => {
      if (filter === "all") return true;
      if (filter === "active") return isPromoTaskActive(t, nowMs);
      if (filter === "pending") return t.status === "pending";
      if (filter === "posted") return t.status === "posted";
      if (filter === "closed") return t.status === "closed";
      if (filter === "expired") return t.status !== "closed" && isPromoTaskExpired(t, nowMs);
      return true;
    });
  }, [tasks, filter, nowMs]);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://hongxcollections.com";

  const promoListScrollRef = useRef<HTMLDivElement | null>(null);
  const promoListPull = useBottomSheetPullDismiss({
    onClose,
    scrollRef: promoListScrollRef,
  });

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-end overscroll-none"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/60 touch-none" />
      <div
        data-testid="promo-queue-list"
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight: "88vh", ...promoListPull.sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...promoListPull.sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        <div className="px-4 pb-3 border-b border-gray-100 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-amber-600" />
              限時優惠排程
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              共 {counts.all} 筆｜進行中 {counts.active} 筆（絕不含私人備註）
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRetry}
              disabled={isLoading}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
              重新整理
            </button>
          </div>
        </div>

        {/* 篩選列 */}
        <div className="px-4 py-2.5 border-b border-gray-100 flex items-center gap-1.5 overflow-x-auto flex-shrink-0">
          {(
            [
              { key: "all", label: `全部 (${counts.all})` },
              { key: "active", label: `進行中 (${counts.active})` },
              { key: "pending", label: `待出帖 (${counts.pending})` },
              { key: "posted", label: `已出帖 (${counts.posted})` },
              { key: "closed", label: `已結束 (${counts.closed})` },
              { key: "expired", label: `已過期 (${counts.expired})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setFilter(opt.key)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                filter === opt.key
                  ? "bg-[#D81B60] text-white border-[#D81B60]"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div ref={promoListScrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-3">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-500 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[#D81B60]" />
              <p className="text-xs font-medium">載入限時優惠排程中...</p>
            </div>
          ) : isError ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-center space-y-2.5">
              <p className="text-xs font-bold text-red-700">
                {errorMessage || "載入限時優惠排程失敗，請稍後重試"}
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                重試
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center space-y-1">
              <p className="text-sm font-bold text-slate-600">目前沒有符合條件的限時優惠排程</p>
              <p className="text-xs text-slate-400">可於貨品詳情點擊「限時優惠出帖」建立新排程。</p>
            </div>
          ) : (
            filtered.map((task) => {
              const statusMeta = formatPromoStatusMeta(task, nowMs);
              const linkState = derivePromoPublicLinkState(task, nowMs);
              const fullPublicUrl = task.publicUrl ? `${origin}${task.publicUrl}` : "";
              const origPriceText =
                task.originalPrice != null && task.originalPrice > 0
                  ? `HKD $${task.originalPrice.toLocaleString()}`
                  : task.originalPriceDisplay || "—";

              return (
                <div
                  key={task.id}
                  data-testid={`promo-queue-row-${task.id}`}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 break-words leading-snug">
                        {task.itemName}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Queue #{task.id} · 貨品 #{task.itemId}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 ${statusMeta.toneClass}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs bg-slate-50 rounded-lg px-2.5 py-2">
                    <div>
                      <span className="text-slate-400">原價：</span>
                      <span className="font-semibold text-slate-700">{origPriceText}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">優惠價：</span>
                      <span className="font-extrabold text-[#D81B60]">
                        HKD ${task.promoPrice.toLocaleString()}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-400">到期時間：</span>
                      <span className="font-semibold text-slate-800">{task.expiresAtHkt}</span>
                    </div>
                    <div className="col-span-2 flex items-center gap-1 flex-wrap">
                      <span className="text-slate-400">Facebook 帖文：</span>
                      {task.facebookPostUrl ? (
                        <a
                          href={task.facebookPostUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-semibold text-blue-600 hover:underline break-all"
                        >
                          開啟帖文
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </div>
                    <div className="col-span-2 flex items-center justify-between gap-2 flex-wrap pt-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">公開連結：</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                            linkState.usable
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {linkState.label}
                        </span>
                      </div>
                      {linkState.usable && fullPublicUrl && (
                        <div className="flex items-center gap-1.5">
                          <a
                            href={fullPublicUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            開啟
                            <ArrowUpRight className="w-3 h-3" />
                          </a>
                          <button
                            type="button"
                            onClick={async () => {
                              await copyTextSafe(fullPublicUrl);
                              toast.success("已複製公開單件連結", {
                                className: "bb-toast-success",
                                duration: 2500,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FCE4EC] border border-[#F4A7C3] text-[11px] font-bold text-[#AD1457] cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            複製
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Owner-only 狀態操作：標記已出帖（可填 FB URL）／標記已結束 */}
                  {task.status !== "closed" && (
                    <div className="pt-1 space-y-2">
                      {editingPostedId === task.id ? (
                        <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-2.5 space-y-2">
                          <label className="block text-[11px] font-bold text-emerald-900">
                            Facebook 帖文網址（選填，建議貼上完整連結）
                          </label>
                          <input
                            type="url"
                            data-testid={`promo-fb-url-input-${task.id}`}
                            disabled={busyTaskId === task.id}
                            value={fbUrlDraft}
                            onChange={(e) => setFbUrlDraft(e.target.value)}
                            placeholder="https://www.facebook.com/groups/..."
                            className="w-full px-2.5 py-1.5 text-xs text-slate-900 outline-none"
                            style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "10px" }}
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={busyTaskId === task.id}
                              onClick={() => {
                                setEditingPostedId(null);
                                setFbUrlDraft("");
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600 cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              data-testid={`promo-confirm-posted-btn-${task.id}`}
                              disabled={busyTaskId === task.id}
                              onClick={() => {
                                void handleMarkPosted(task);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                            >
                              {busyTaskId === task.id && <Loader2 className="w-3 h-3 animate-spin" />}
                              確定標記已出帖
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            data-testid={`promo-mark-posted-btn-${task.id}`}
                            disabled={busyTaskId === task.id}
                            onClick={() => {
                              setEditingPostedId(task.id);
                              setFbUrlDraft(task.facebookPostUrl || "");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            {task.status === "posted" ? "更新 FB 連結" : "標記已出帖"}
                          </button>
                          <button
                            type="button"
                            data-testid={`promo-mark-closed-btn-${task.id}`}
                            disabled={busyTaskId === task.id}
                            onClick={() => {
                              void handleMarkClosed(task);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            標記已結束
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

// ─── Add Dot Item Bottom Sheet (Merchant / Super-Admin Only; HD Original Photo) ─

function AddDotItemSheet({
  caseId,
  caseTitle,
  dotX,
  dotY,
  onCreated,
  onClose,
}: {
  caseId: number;
  caseTitle: string;
  dotX: number;
  dotY: number;
  onCreated: (meta?: { pendingBackgroundAi?: boolean }) => void;
  onClose: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [priceType, setPriceType] = useState<"fixed" | "inquire">("fixed");
  const [priceStr, setPriceStr] = useState("");
  const [photoFile, setPhotoFile] = useState<{
    name: string;
    mimeType: string;
    base64Data: string;
    previewUrl: string;
    sizeBytes: number;
  } | null>(null);

  const createDotMut = trpc.virtualShop.createCabinetDotItem.useMutation();
  const [addPriceUnit, setAddPriceUnit] = useState<string>('all'); const updateDetails11AddMut = trpc.virtualShop.updateItemDetails11.useMutation();

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const allowed = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
    if (!allowed.has(file.type.toLowerCase())) {
      toast.error("只支援 JPG、PNG 或 WebP 格式原圖", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error("單張原圖不可超過 20MB", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    // 直接讀取原始檔案 bytes（絕不經 canvas 縮圖或壓縮，保留完整 HD 原圖質素）
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl) return;
      setPhotoFile({
        name: file.name,
        mimeType: file.type || "image/jpeg",
        base64Data: dataUrl,
        previewUrl: dataUrl,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    if (createDotMut.isPending) return;
    const cleanName = nameDraft.replace(/\r?\n/g, " ").trim();
    if (!cleanName) {
      toast.error("請輸入貨品名稱", { className: "bb-toast-err", duration: 3500 });
      return;
    }
    let priceVal: number | null = null;
    if (priceType === "fixed") {
      const parsed = Number(priceStr.trim());
      if (!priceStr.trim() || !Number.isFinite(parsed) || parsed <= 0) {
        toast.error("請輸入有效的貨品價格（HKD）", { className: "bb-toast-err", duration: 3500 });
        return;
      }
      priceVal = parsed;
    }
    try {
      const res = await createDotMut.mutateAsync({
        caseId,
        name: cleanName,
        priceType,
        price: priceVal,
        dotX,
        dotY,
        photo: photoFile
          ? { base64Data: photoFile.base64Data, mimeType: photoFile.mimeType }
          : null,
      });
      if (addPriceUnit !== 'all') { try { await updateDetails11AddMut.mutateAsync({ shopId: (res.item as any).shopId, itemId: res.item.id, priceUnit: addPriceUnit as any }); } catch {} } toast.success(`已於展櫃新增 #${res.item.itemNumber} ${res.item.name}`, {
        className: "bb-toast-success",
        duration: 3000,
      });
      onCreated({ pendingBackgroundAi: Boolean(photoFile && !res.item.infoText) });
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "新增貨品失敗，請重試", {
        className: "bb-toast-err",
        duration: 4000,
      });
    }
  };

  return (
    <BottomSheet
      testId="add-dot-item-sheet"
      onClose={onClose}
      disabled={createDotMut.isPending}
      scrollRef={scrollRef}
    >
      <div className="px-4 pb-3 border-b border-gray-100 flex-shrink-0">
        <h3 className="text-base font-bold text-gray-900 flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-[#D81B60]" />
          展櫃加點新增貨品
        </h3>
        <p className="text-xs text-gray-500 mt-0.5 truncate">
          {caseTitle} · 座標 ({dotX.toFixed(1)}%, {dotY.toFixed(1)}%)
        </p>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-4"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="add-dot-item-name" className="block text-xs font-bold text-slate-700">
              貨品名稱（必填）
            </label>
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
              {nameDraft.length}/200
            </span>
          </div>
          <textarea
            id="add-dot-item-name"
            data-testid="add-dot-item-name"
            rows={2}
            maxLength={200}
            disabled={createDotMut.isPending}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value.replace(/\r\n?/g, "\n"))}
            placeholder="例如：PMG67 2019 拾圓塑膠鈔"
            className="w-full px-3 py-2 text-sm text-slate-900 outline-none resize-none leading-snug"
            style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-700">價格設定</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={createDotMut.isPending}
              onClick={() => setPriceType("fixed")}
              className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                priceType === "fixed"
                  ? "bg-[#D81B60] text-white border-[#D81B60]"
                  : "bg-white text-slate-700 border-slate-200"
              }`}
            >
              固定售價（HKD）
            </button>
            <button
              type="button"
              disabled={createDotMut.isPending}
              onClick={() => setPriceType("inquire")}
              className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                priceType === "inquire"
                  ? "bg-[#D81B60] text-white border-[#D81B60]"
                  : "bg-white text-slate-700 border-slate-200"
              }`}
            >
              查詢報價
            </button>
          </div>
          {priceType === "fixed" && (<>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              data-testid="add-dot-item-price"
              disabled={createDotMut.isPending}
              value={priceStr}
              onChange={(e) => setPriceStr(e.target.value)}
              placeholder="輸入 HKD 售價，例如：280"
              className="inline-block w-[calc(100%-150px)] align-middle px-3 py-2 text-sm text-slate-900 outline-none"
              style={{ background: "#fff", border: "1px solid #E5E5E5", borderRadius: "12px" }}
            /><span className="ml-1 shrink-0 text-xs font-bold text-slate-500">價錢單位</span><PriceUnitMenu value={addPriceUnit} onChange={(unit) => setAddPriceUnit(unit)} /></>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-700">近鏡原圖（選填，保留 HD 原檔）</p>
            {photoFile && (
              <button
                type="button"
                disabled={createDotMut.isPending}
                onClick={() => setPhotoFile(null)}
                className="text-[11px] font-bold text-rose-600 cursor-pointer"
              >
                移除相片
              </button>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handlePhotoSelect}
          />
          {photoFile ? (
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <img
                src={photoFile.previewUrl}
                alt="近鏡原圖預覽"
                className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
              />
              <div className="min-w-0 text-xs">
                <p className="font-bold text-slate-800 truncate">{photoFile.name}</p>
                <p className="text-[11px] text-emerald-700 mt-0.5">
                  HD 原圖直送 · {(photoFile.sizeBytes / 1024).toFixed(0)} KB（不縮圖、不壓縮）
                </p>
              </div>
            </div>
          ) : (
            <button
              type="button"
              data-testid="add-dot-upload-photo-btn"
              disabled={createDotMut.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-3 px-3 rounded-xl border border-dashed border-pink-300 bg-pink-50/50 hover:bg-pink-50 text-xs font-bold text-[#AD1457] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              選擇近鏡相片（保留 HD 原圖質素）
            </button>
          )}
        </div>
      </div>

      <div className="px-4 py-3 border-t border-gray-100 flex items-center gap-2 flex-shrink-0 bg-white">
        <button
          type="button"
          data-testid="add-dot-cancel-btn"
          disabled={createDotMut.isPending}
          onClick={onClose}
          className="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-sm font-bold cursor-pointer disabled:opacity-50"
        >
          取消
        </button>
        <button
          type="button"
          data-testid="add-dot-save-btn"
          disabled={createDotMut.isPending}
          onClick={() => {
            void handleSubmit();
          }}
          className="flex-[1.5] py-2.5 rounded-xl bg-[#D81B60] hover:bg-[#AD1457] text-white text-sm font-bold disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
        >
          {createDotMut.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
          儲存貨品
        </button>
      </div>
    </BottomSheet>
  );
}

// ─── Inquiry List Bottom Sheet ───────────────────────────────────────────────
function InquiryListSheet({
  items,
  caseTitleById,
  shop,
  onRemove,
  onClear,
  onClose,
}: {
  items: ShopItem[];
  caseTitleById: Map<number, string>;
  shop: ShopMeta;
  onRemove: (itemId: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { totalAmount, countedItems, excludedDualOrInquire } = useMemo(() => {
    let total = 0;
    let counted = 0;
    let excluded = 0;
    for (const it of items) {
      const p = getNumericPrice(it);
      if (p != null && !it.isDualPrice) {
        total += p;
        counted++;
      } else {
        excluded++;
      }
    }
    return { totalAmount: total, countedItems: counted, excludedDualOrInquire: excluded };
  }, [items]);

  const buildBatchWaMessage = () => {
    const lines = [`你好，我想查詢「${shop.shopName}」虛擬商店以下貨品：`];
    items.forEach((it, idx) => {
                  const cTitle = it.caseId != null ? (caseTitleById.get(it.caseId) || "展櫃") : "未分配展櫃";
      const note = it.isDualPrice ? "（雙價錢合併貨，請向店主確認所選件數）" : "";
      lines.push(`${idx + 1}. [${cTitle} #${it.itemNumber}] ${it.name} — ${formatPriceShort(it)}${note}`);
    });
    if (countedItems > 0) {
      lines.push(`參考小計（已定價 ${countedItems} 件）：HKD $${totalAmount.toLocaleString()}`);
    }
    if (items.some((it) => it.isDualPrice)) {
      lines.push("註：雙價錢合併貨未計入總數，請與店主確認所選件數與價錢。");
    }
    return lines.join("\n");
  };

  const waBatchUrl = shop.whatsapp ? buildWhatsAppUrl(shop.whatsapp, buildBatchWaMessage()) : null;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const atTop = !scrollRef.current || scrollRef.current.scrollTop <= 2;
    dragStartY.current = atTop ? e.touches[0].clientY : null;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy > 0) setDragY(dy);
  };
  const handleTouchEnd = () => {
    if (dragY > 85) onClose();
    else setDragY(0);
    dragStartY.current = null;
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-end overscroll-none" onClick={onClose}>
      <div className="absolute inset-0 bg-black/55 touch-none" />
      <div
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{
          maxHeight: "82vh",
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragStartY.current ? "none" : "transform 0.2s ease-out",
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          <span className="text-[10px] text-gray-400 mt-1">向下拉即可關閉</span>
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 flex-shrink-0">
          <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
            <ShoppingBag className="w-4 h-4 text-pink-600" />
            查詢清單（{items.length} 件）
          </h3>
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="text-xs text-gray-500 hover:text-red-600 cursor-pointer"
            >
              清空清單
            </button>
          )}
        </div>

        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-2.5"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {items.length === 0 ? (
            <div className="py-10 text-center text-gray-400 text-xs">
              尚未加入任何貨品，點擊展櫃圓點或標籤可將貨品加入查詢清單。
            </div>
          ) : (
            items.map((it) => (
              <div
                key={it.id}
                className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-pink-700 font-semibold">
                    <span>{it.caseId != null ? (caseTitleById.get(it.caseId) || "展櫃") : "未分配展櫃"}</span>
                    <span>#{it.itemNumber}</span>
                  </div>
                  <p className="whitespace-pre-line text-sm font-bold text-gray-900 leading-snug">{it.name}</p>
                  <p className="text-xs font-semibold text-slate-700 mt-0.5 whitespace-pre-line leading-relaxed">{formatPriceShort(it)}</p>
                  {it.isDualPrice && (
                    <p className="text-[11px] text-amber-700 mt-0.5">
                      多價錢合併貨不計入總額，請向店主確認所選件數與價錢
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onRemove(it.id)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 cursor-pointer"
                  aria-label="移除貨品"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="flex-shrink-0 px-4 py-3 border-t border-gray-100 bg-slate-50 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-600">
                已定價小計（{countedItems} 件
                {excludedDualOrInquire > 0 ? `，另有 ${excludedDualOrInquire} 件查詢／多價合併貨未計入總額` : ""}）
              </span>
              <span className="text-base font-extrabold text-slate-900">
                HKD ${totalAmount.toLocaleString()}
              </span>
            </div>
            {waBatchUrl ? (
              <a
                href={waBatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold bg-[#25D366] hover:bg-[#1ebe5d] text-white shadow-sm transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4" />
                一次透過 WhatsApp 傳送查詢清單予商戶
              </a>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await copyTextSafe(buildBatchWaMessage());
                  toast.success("查詢清單文字已複製，請直接傳送給商戶", {
                    className: "bb-toast-success",
                    duration: 4000,
                  });
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold bg-slate-800 text-white"
              >
                <MessageCircle className="w-4 h-4" />
                複製查詢清單內容
              </button>
            )}
          </div>
        )}

        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}

// ─── Main VirtualStore Page ──────────────────────────────────────────────────
export default function VirtualStore() {
  const params = useParams<{ merchantUserId?: string }>();
  const [, navigate] = useLocation();
  const { user, loading: authLoading } = useAuth();
  const setBottomNavHidden = useContext(BottomNavVisibilityContext);
  const trpcUtils = trpc.useUtils();

  const merchantUserId = params?.merchantUserId ? Number(params.merchantUserId) : undefined;
  const validMerchantId = merchantUserId && Number.isInteger(merchantUserId) && merchantUserId > 0 ? merchantUserId : undefined;

  const guestToken = useMemo(() => {
    if (typeof window === "undefined") return undefined;
    const raw = new URLSearchParams(window.location.search).get("pass");
    const trimmed = raw?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  }, []);

  const shopQueryInput = useMemo(() => {
    if (guestToken) return { guestToken };
    if (validMerchantId) return { merchantUserId: validMerchantId };
    return undefined;
  }, [guestToken, validMerchantId]);

  const shopQuery = trpc.virtualShop.getShopData.useQuery(
    shopQueryInput,
    {
      enabled: Boolean(guestToken) || Boolean(user),
      retry: false,
    }
  );

  const [guestLinksOpen, setGuestLinksOpen] = useState(false);
  const [cabinetManagerOpen, setCabinetManagerOpen] = useState(false);
  const [coverManagerOpen, setCoverManagerOpen] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [promoQueueOpen, setPromoQueueOpen] = useState(false);
  const [addDotMode, setAddDotMode] = useState(false);
  // 移動紅點開關：正常預設關閉，避免上下拉展示櫃時誤觸拖移紅點；撳開先可以拖，拖完可關返。
  const [moveDotMode, setMoveDotMode] = useState(false);
  const [pendingDot, setPendingDot] = useState<{ caseId: number; caseTitle: string; dotX: number; dotY: number } | null>(null);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [favPromptReturnUrl, setFavPromptReturnUrl] = useState<string | null>(null);
  const recordedEventsRef = useRef<Set<string>>(new Set());
  const recordEventMut = trpc.virtualShop.recordEvent.useMutation();
  const toggleFavoriteMut = trpc.virtualShop.toggleFavorite.useMutation();
  const updateTodayPickSettingsMut = trpc.virtualShop.updateTodayPickSettings.useMutation();
  const updateJoaPresetSettingsMut = trpc.virtualShop.updateJoaPresetSettings.useMutation();
  const [joaSettingsOverride, setJoaSettingsOverride] = useState<JoaPresetSettings | null>(null);
  const [todayPickSettingsOverride, setTodayPickSettingsOverride] = useState<TodayPickSettings | null>(null);
  const updateDotPositionMut = trpc.virtualShop.updateItemDotPosition.useMutation();
  const dotPointerDragRef = useRef<DotPointerDrag | null>(null);
  const suppressDotClickRef = useRef<number | null>(null);
  const [draggingDot, setDraggingDot] = useState<{ itemId: number; dotX: number; dotY: number } | null>(null);
  const [guestRemainingSec, setGuestRemainingSec] = useState<number | null>(null);
  const guestExpiryTriggeredRef = useRef(false);

  const [caseIdx, setCaseIdx] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [browseView11, setBrowseView11] = useState<'showcase'|'grid'>('showcase');
  const [multi11, setMulti11] = useState<{statuses:string[];priceRanges:string[];grades:string[];years:string[];priceUnits:string[]}>({statuses:[],priceRanges:[],grades:[],years:[],priceUnits:[]});
  const toggleMulti11=(key:keyof typeof multi11,value:string)=>setMulti11(prev=>({...prev,[key]:prev[key].includes(value)?prev[key].filter(v=>v!==value):[...prev[key],value]}));
  const [sortMode, setSortMode] = useState<SortMode>("default");
  const [selectedCategory, setSelectedCategory] = useState<string>("全部類別");
  const [catMenuOpen, setCatMenuOpen] = useState(false);

  // Highlighted tag on wide photo (pink box + arrow + unnumbered label)
  const [highlightedItemId, setHighlightedItemId] = useState<number | null>(null);
  const [hiddenItemNoticeOpen, setHiddenItemNoticeOpen] = useState(false);
  // Zoom-in transition before opening detail sheet
  const [zoomTarget, setZoomTarget] = useState<{ x: number; y: number } | null>(null);
  const detailOpenSeqRef = useRef(0);
  const [detailItem, setDetailItem] = useState<{ item: ShopItem; caseTitle: string; openSeq: number } | null>(null);

  // Inquiry list state
  const [inquiryIds, setInquiryIds] = useState<number[]>([]);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  // 「更多資訊...」展開收起狀態（預設收起）
  const [moreInfoOpen, setMoreInfoOpen] = useState(false);

  // Intro video click-to-play state
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const showcaseSectionRef = useRef<HTMLDivElement>(null);
  const caseTabsRef = useRef<HTMLDivElement>(null);
  const caseTabBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const groupFrameRef = useRef<HTMLDivElement | null>(null);
  const groupSectionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const groupFrameUserScrollAtRef = useRef(0);
  const groupFrameScrollRafRef = useRef<number | null>(null);
  const groupFrameProgrammaticRef = useRef<{ index: number; until: number } | null>(null);
  const groupFramePrevKeyRef = useRef<string | null>(null);

  // Horizontal swipe & two-finger pinch-to-zoom state for cabinet wide photo
  const swipeStartX = useRef<number | null>(null);
  const [caseZoomScale, setCaseZoomScale] = useState(1);
  const [caseZoomTranslate, setCaseZoomTranslate] = useState({ x: 0, y: 0 });
  const casePinchDist = useRef<number | null>(null);
  const casePinchStartScale = useRef(1);
  const casePanStart = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const caseLastTap = useRef(0);

  const shop = shopQuery.data?.shop as ShopMeta | undefined;
  const covers = ((shopQuery.data as any)?.covers ?? []) as ShopCover[];
  const cases = useMemo(
    () => sortShopCasesForDisplay((shopQuery.data?.cases ?? []) as ShopCase[]),
    [shopQuery.data?.cases]
  );
  const unassignedItems = ((shopQuery.data as any)?.unassignedItems ?? []) as ShopItem[];
  const guestPass = (shopQuery.data as any)?.guestPass as
    | {
        id: number;
        shopId: number;
        durationHours: number;
        label: string | null;
        activatedAt: string;
        expiresAt: string;
        remainingSeconds: number;
      }
    | null
    | undefined;
  const isGuestMode = Boolean(guestToken && (shopQuery.data as any)?.isGuestMode && guestPass);
  const canManageShop = Boolean(
    !guestToken &&
      !isGuestMode &&
      user &&
      shop &&
      (user.role === "admin" || user.id === shop.merchantUserId)
  );
  // 只有店主／super-admin（canManageShop）開咗「移動紅點」而且唔係加點模式，先可以拖紅點。
  const canMoveDots = canManageShop && moveDotMode && !addDotMode;
  // 轉舖或離開商戶模式時自動關返開關，回復預設關閉。
  useEffect(() => {
    setMoveDotMode(false);
    setDraggingDot(null);
  }, [shop?.id, canManageShop]);

  // 僅限商戶本人或超級管理員讀取限時優惠排程（訪客／一般用戶絕不 fetch 亦不渲染）
  const promoQueueQuery = trpc.virtualShop.listPromoPostTasks.useQuery(
    { status: "all", shopId: shop?.id, limit: 200 },
    {
      enabled: Boolean(canManageShop && shop?.id),
      staleTime: 30_000,
      retry: false,
    }
  );
  const promoQueueTasks = (canManageShop ? promoQueueQuery.data?.tasks : undefined) ?? [];
  const activePromoCount = useMemo(() => {
    const nowMs = Date.now();
    return promoQueueTasks.filter((t) => isPromoTaskActive(t, nowMs)).length;
  }, [promoQueueTasks]);
  // Grouped display (option B): tabs are groups; ungrouped cases keep their own tab.
  const caseGroupTabs = useMemo(() => buildVirtualShopCaseGroupTabs(cases), [cases]);
  const activeCaseGroupTabIndex = caseGroupTabs.findIndex(tab => tab.entries.some(e => e.index === caseIdx));
  const activeCaseGroupTab = activeCaseGroupTabIndex >= 0 ? caseGroupTabs[activeCaseGroupTabIndex] : undefined;
  const isStackedGroupView = Boolean(activeCaseGroupTab?.groupName && activeCaseGroupTab.entries.length > 1);
  // 合併檢視：櫃相框內上下拉，框外標題/標籤跟住框內主要可見嘅櫃
  const handleGroupFrameScroll = () => {
    const programmatic = groupFrameProgrammaticRef.current;
    if (programmatic && Date.now() < programmatic.until) return;
    groupFrameProgrammaticRef.current = null;
    groupFrameUserScrollAtRef.current = Date.now();
    if (groupFrameScrollRafRef.current != null) return;
    groupFrameScrollRafRef.current = requestAnimationFrame(() => {
      groupFrameScrollRafRef.current = null;
      const frame = groupFrameRef.current;
      if (!frame || !activeCaseGroupTab || activeCaseGroupTab.entries.length < 2) return;
      const frameRect = frame.getBoundingClientRect();
      let bestIndex = caseIdx;
      let bestVisible = -1;
      for (const entry of activeCaseGroupTab.entries) {
        const section = groupSectionRefs.current[entry.index];
        if (!section) continue;
        const rect = section.getBoundingClientRect();
        const visible = Math.max(0, Math.min(rect.bottom, frameRect.bottom) - Math.max(rect.top, frameRect.top));
        if (visible > bestVisible) { bestVisible = visible; bestIndex = entry.index; }
      }
      if (bestVisible > 0 && bestIndex !== caseIdx) setCaseIdx(bestIndex);
    });
  };
  useEffect(() => {
    const key = activeCaseGroupTab?.key ?? null;
    const keyChanged = groupFramePrevKeyRef.current !== key;
    groupFramePrevKeyRef.current = key;
    if (!isStackedGroupView || !activeCaseGroupTab) return;
    if (!keyChanged && Date.now() - groupFrameUserScrollAtRef.current < 600) return;
    const frame = groupFrameRef.current;
    const section = groupSectionRefs.current[caseIdx];
    if (!frame || !section) return;
    const target = frame.scrollTop + section.getBoundingClientRect().top - frame.getBoundingClientRect().top;
    if (Math.abs(frame.scrollTop - target) <= 4) return;
    groupFrameProgrammaticRef.current = { index: caseIdx, until: Date.now() + 900 };
    frame.scrollTo({ top: target, behavior: keyChanged ? "auto" : "smooth" });
  }, [caseIdx, activeCaseGroupTab?.key, isStackedGroupView]);

  // Sync guest countdown to server remainingSeconds, tick every 1s, and re-verify on expiry
  useEffect(() => {
    if (!isGuestMode || !guestPass) {
      setGuestRemainingSec(null);
      guestExpiryTriggeredRef.current = false;
      return;
    }
    const deadlineMs = Date.now() + Math.max(0, Number(guestPass.remainingSeconds || 0)) * 1000;
    guestExpiryTriggeredRef.current = false;
    const update = () => {
      const rem = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setGuestRemainingSec(rem);
      if (rem <= 0 && !guestExpiryTriggeredRef.current) {
        guestExpiryTriggeredRef.current = true;
        void shopQuery.refetch();
      }
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [isGuestMode, guestPass?.id, guestPass?.expiresAt, guestPass?.remainingSeconds]);

  useEffect(() => {
    if (caseIdx >= cases.length && cases.length > 0) {
      setCaseIdx(0);
    }
  }, [cases.length, caseIdx]);

  useEffect(() => {
    setHighlightedItemId(null);
    setCaseZoomScale(1);
    setCaseZoomTranslate({ x: 0, y: 0 });
    const container = caseTabsRef.current;
    const tabEl = caseTabBtnRefs.current[activeCaseGroupTabIndex];
    if (container && tabEl) {
      const targetLeft = tabEl.offsetLeft - (container.clientWidth - tabEl.offsetWidth) / 2;
      const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
      const clampedLeft = Math.max(0, Math.min(maxScroll, targetLeft));
      container.scrollTo({ left: clampedLeft, behavior: "smooth" });
    }
  }, [caseIdx, activeCaseGroupTabIndex, caseGroupTabs.length]);

  const cabinetItems = useMemo(() => cases.flatMap((c) => c.items), [cases]);
  const allItems = useMemo(() => [...cabinetItems, ...unassignedItems], [cabinetItems, unassignedItems]);
  const liveDetailItem = detailItem
    ? allItems.find((item) => item.id === detailItem.item.id) ?? detailItem.item
    : null;
  const soldHiddenPopupOpen = Boolean(
    liveDetailItem && isSoldHiddenShopItem(liveDetailItem) && !canManageShop,
  );
  const hideBottomNavForPopup = shouldHideBottomNavForVirtualShopPopups(
    hiddenItemNoticeOpen,
    soldHiddenPopupOpen,
  );
  useLayoutEffect(() => {
    if (!setBottomNavHidden) return;
    setBottomNavHidden(hideBottomNavForPopup);
  }, [hideBottomNavForPopup, setBottomNavHidden]);
  useLayoutEffect(
    () => () => setBottomNavHidden?.(false),
    [setBottomNavHidden],
  );
  const filteredItems11 = useMemo(()=>allItems.filter((i:any)=>matchesMultiFilters(i,multi11)),[allItems,multi11]);
  const gradeOptions11 = useMemo(()=>Array.from(new Set(allItems.map((i:any)=>extractGrade(i)?.replace(/[0-9]+$/,'')).filter(Boolean))) as string[],[allItems]);
  const yearOptions11 = useMemo(()=>Array.from(new Set(allItems.map((i:any)=>extractYear(i)).filter(Boolean))) as string[],[allItems]);

  // 登入會員收藏清單（未登入／訪客模式不查詢）
  const favoritesQuery = trpc.virtualShop.listFavorites.useQuery(
    { shopId: shop?.id },
    { enabled: Boolean(user && !isGuestMode && shop?.id), staleTime: 15_000 }
  );
  const favoriteItemIds = useMemo(
    () => new Set<number>(favoritesQuery.data?.itemIds ?? []),
    [favoritesQuery.data?.itemIds]
  );
  const favoriteItems = (favoritesQuery.data?.items ?? []) as FavoriteItemEntry[];

  // 記錄商店瀏覽與展櫃瀏覽（防 re-render 重複記錄；商戶店主及管理員由後端排除）
  useEffect(() => {
    if (!shop?.id) return;
    if (!isGuestMode && user && !canManageShop) {
      const key = `shop_view:${shop.id}`;
      if (!recordedEventsRef.current.has(key)) {
        recordedEventsRef.current.add(key);
        recordEventMut.mutate({ shopId: shop.id, eventType: "shop_view" });
      }
    }
  }, [shop?.id, user?.id, isGuestMode, canManageShop]);

  useEffect(() => {
    const activeCase = cases[caseIdx];
    if (!shop?.id || !activeCase?.id) return;
    if (canManageShop) return;
    const key = `case_view:${shop.id}:${activeCase.id}`;
    if (!recordedEventsRef.current.has(key)) {
      recordedEventsRef.current.add(key);
      recordEventMut.mutate({
        shopId: shop.id,
        eventType: "case_view",
        caseId: activeCase.id,
        guestToken: isGuestMode ? guestToken : undefined,
      });
    }
  }, [shop?.id, caseIdx, cases.length, isGuestMode, guestToken, canManageShop]);

  // 建構返回站內路徑（保留目前商店、展櫃及貨品詳情位置；絕不含訪客 token）
  const buildReturnUrl = (overrideItemId?: number | null): string => {
    const mId = shop?.merchantUserId ?? validMerchantId;
    if (!mId) return "/virtual-store";
    const qs = new URLSearchParams();
    const activeCase = cases[caseIdx];
    if (activeCase?.id) qs.set("case", String(activeCase.id));
    const targetItem = overrideItemId !== undefined ? overrideItemId : detailItem?.item.id;
    if (targetItem) qs.set("item", String(targetItem));
    const qStr = qs.toString();
    return qStr ? `/virtual-store/${mId}?${qStr}` : `/virtual-store/${mId}`;
  };

  const handleToggleFavorite = async (itemId: number) => {
    if (!user || isGuestMode) {
      setFavPromptReturnUrl(buildReturnUrl(itemId));
      return;
    }
    try {
      const res = await toggleFavoriteMut.mutateAsync({ itemId }); if((res as any)?.favorited!==false && shop?.id) recordEventMut.mutate({shopId:shop.id,eventType:'favorite_add',itemId,guestToken:isGuestMode?guestToken:undefined});
      toast.success(res.favorited ? "已加入我的收藏" : "已從收藏移除", {
        className: "bb-toast-success",
        duration: 2500,
      });
      void trpcUtils.virtualShop.listFavorites.invalidate();
    } catch (err: any) {
      toast.error(err?.message || "更新收藏失敗", {
        className: "bb-toast-err",
        duration: 3500,
      });
    }
  };

  // 支援從分享或註冊返回連結 ?item=<itemId> 或 ?case=<caseId> 直接定位展櫃並打開貨品詳情
  const deepLinkOpenedRef = useRef(false);
  useEffect(() => {
    if (deepLinkOpenedRef.current || cases.length === 0) return;
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const rawItemId = sp.get("item");
    const rawCaseId = sp.get("case");
    if (rawItemId && allItems.length > 0) {
      const targetId = Number(rawItemId);
      if (Number.isInteger(targetId) && targetId > 0) {
        const target = allItems.find((it) => it.id === targetId);
        if (target && (canManageShop || !isTestItem(target as any))) {
          deepLinkOpenedRef.current = true;
          const matchedCaseIdx = cases.findIndex((c) => c.id === target.caseId);
          if (matchedCaseIdx >= 0) setCaseIdx(matchedCaseIdx);
          const cTitle = matchedCaseIdx >= 0 ? cases[matchedCaseIdx].title : "未分配展櫃";
          detailOpenSeqRef.current += 1;
          setDetailItem({ item: target, caseTitle: cTitle, openSeq: detailOpenSeqRef.current });
          return;
        }
      }
    }
    if (rawCaseId && !rawItemId) {
      const cid = Number(rawCaseId);
      if (Number.isInteger(cid) && cid > 0) {
        const matchedCaseIdx = cases.findIndex((c) => c.id === cid);
        if (matchedCaseIdx >= 0) {
          deepLinkOpenedRef.current = true;
          setCaseIdx(matchedCaseIdx);
        }
      }
    }
  }, [allItems, cases, canManageShop]);
  const matchingUnassignedItems = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    const scored: Array<{ item: ShopItem; score: number }> = [];
    for (const it of unassignedItems) {
      if (selectedCategory !== "全部類別" && it.category !== selectedCategory) continue;
      const score = scoreVirtualShopItemSearch({ ...it, caseTitle: "暫未分配展櫃" }, q);
      if (score > 0) scored.push({ item: it, score });
    }
    scored.sort((a, b) => b.score - a.score || a.item.itemNumber - b.item.itemNumber || a.item.id - b.item.id);
    return scored.map((s) => s.item);
  }, [unassignedItems, searchQuery, selectedCategory]);

  // --- 首頁優化 1-6：小編櫃／今日推介／快速篩選 ---
  const presenterCase = useMemo(
    () => cases.find((c) => c.layoutMode === "presenter") ?? cases.find((c) => normalizeDisplayText(c.title).includes("小編")),
    [cases],
  );
  const joaPhotoUrl = (presenterCase as { imageUrl?: string | null } | undefined)?.imageUrl ?? presenterCase?.items.find((it) => it.thumbnailUrl)?.thumbnailUrl ?? (presenterCase?.items.flatMap((it) => it.photos ?? [])[0] as { imageUrl?: string } | undefined)?.imageUrl ?? null;
  const itemLocationText = (itemId: number): string => {
    for (let idx = 0; idx < cases.length; idx++) {
      const pos = cases[idx].items.findIndex((i) => i.id === itemId);
      if (pos >= 0) return `${caseDisplayName(cases[idx].title, idx)} · #${cases[idx].items[pos].itemNumber ?? pos + 1}`;
    }
    return "暫未分配展櫃";
  };
  const todayPickSettings = todayPickSettingsOverride ?? normalizeTodayPickSettings(shopQuery.data?.todayPickSettings);
  const pickableItems = useMemo(
    () => allItems.filter((i) => canManageShop || (!isTestItem(i as any) && !isSoldHiddenShopItem(i))),
    [allItems, canManageShop],
  );
  const joaSettings = joaSettingsOverride ?? normalizeJoaPresetSettings((shopQuery.data as { joaPresetSettings?: unknown } | undefined)?.joaPresetSettings);
  const handleSaveJoaSettings = async (settings: JoaPresetSettings) => {
    if (!shop?.merchantUserId) return;
    const saved = await updateJoaPresetSettingsMut.mutateAsync({ merchantUserId: shop.merchantUserId, settings });
    setJoaSettingsOverride(normalizeJoaPresetSettings(saved));
    toast.success("小編按鈕文字已儲存");
  };
  const heroPicks = useMemo(
    () => pickTodayPicks(pickableItems, todayPickSettings)
      .map((item) => ({ ...item, photoUrl: item.firstPhotoUrl ?? item.photos?.[0]?.photoUrl ?? null, locationText: itemLocationText(item.id) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pickableItems, todayPickSettings.mode, todayPickSettings.itemIds.join(","), cases],
  );
  const displayedPickIds = useMemo(() => new Set(heroPicks.map((i) => i.id)), [heroPicks]);
  const handleSaveTodayPicks = async (settings: TodayPickSettings) => {
    if (!shop?.merchantUserId) return;
    try {
      const res = await updateTodayPickSettingsMut.mutateAsync({ merchantUserId: shop.merchantUserId, mode: settings.mode, itemIds: settings.itemIds });
      setTodayPickSettingsOverride(res.todayPickSettings);
      toast.success(settings.mode === "auto" ? "已切換自動輪換，今日推介貨品即時更新" : "已儲存自己揀嘅三件，今日推介貨品即時更新");
      void shopQuery.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "儲存今日推介設定失敗");
    }
  };
  const quickCounts = useMemo(() => {
    const visible = allItems.filter((i) => canManageShop || !isTestItem(i as any));
    return {
      all: visible.length,
      new: visible.filter((i) => matchesQuickFilter(i, "new", displayedPickIds)).length,
      sale: visible.filter((i) => matchesQuickFilter(i, "sale", displayedPickIds)).length,
      editor: visible.filter((i) => matchesQuickFilter(i, "editor", displayedPickIds)).length,
    };
  }, [allItems, displayedPickIds, canManageShop]);
  const filterActive = quickFilter !== "all" || selectedCategory !== "全部類別" || searchQuery.trim().length > 0;
  const scrollToResults = () => {
    requestAnimationFrame(() => document.getElementById("shop-results")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const applyQuickFilter = (f: QuickFilter) => { setQuickFilter(f); if (f !== "all") scrollToResults(); };
  const applyCategory = (cat: string) => { setSelectedCategory(cat); if (cat !== "全部類別") scrollToResults(); };
  const clearAllFilters = () => { setQuickFilter("all"); setSelectedCategory("全部類別"); setSearchQuery(""); };
  const openPickDetail = (id: number) => {
    const item = allItems.find((i) => i.id === id);
    if (item) setDetailItem({ item, caseTitle: itemLocationText(id), openSeq: Date.now() });
  };
  // 跨全部展櫃（及未分配貨品）之中文複合搜尋與排名結果
  const crossCabinetSearchResults = useMemo(() => {
    const q = searchQuery.trim();
    const keywordFilter = q ? quickFilterForKeyword(q) : null;
    const effectiveFilter = keywordFilter ?? quickFilter;
    if (!q && effectiveFilter === "all" && selectedCategory === "全部類別") return [];
    const entries: Array<{
      item: ShopItem;
      caseIndex: number | null;
      caseTitle: string;
      score: number;
    }> = [];
    cases.forEach((c, idx) => {
      for (const it of c.items) {
        if (!canManageShop && (isTestItem(it as any) || isSoldHiddenShopItem(it))) continue;
        if (selectedCategory !== "全部類別" && it.category !== selectedCategory) continue;
        if (!matchesQuickFilter(it, effectiveFilter, displayedPickIds)) continue;
        const score = keywordFilter || !q ? 1 : scoreVirtualShopItemSearch({ ...it, caseTitle: caseDisplayName(c.title, idx) }, q);
        if (score > 0) {
          entries.push({ item: it, caseIndex: idx, caseTitle: `${caseDisplayName(c.title, idx)} · #${c.items.indexOf(it) + 1}`, score });
        }
      }
    });
    for (const it of unassignedItems) {
      if (!canManageShop && (isTestItem(it as any) || isSoldHiddenShopItem(it))) continue;
      if (selectedCategory !== "全部類別" && it.category !== selectedCategory) continue;
      if (!matchesQuickFilter(it, effectiveFilter, displayedPickIds)) continue;
      const score = keywordFilter || !q ? 1 : scoreVirtualShopItemSearch({ ...it, caseTitle: "暫未分配展櫃" }, q);
      if (score > 0) {
        entries.push({ item: it, caseIndex: null, caseTitle: "暫未分配展櫃", score });
      }
    }
    entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ca = a.caseIndex ?? 999;
      const cb = b.caseIndex ?? 999;
      if (ca !== cb) return ca - cb;
      return a.item.itemNumber - b.item.itemNumber || a.item.id - b.item.id;
    });
    return entries;
  }, [cases, unassignedItems, searchQuery, selectedCategory, quickFilter, displayedPickIds, canManageShop]);
  const caseTitleById = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of cases) m.set(c.id, c.title);
    return m;
  }, [cases]);

  const inquiryItems = useMemo(
    () => inquiryIds.map((id) => allItems.find((it) => it.id === id)).filter((it) => it && (canManageShop || !isTestItem(it as any))) as ShopItem[],
    [inquiryIds, allItems, canManageShop]
  );

  const toggleInquiry = (itemId: number) => {
    setInquiryIds((prev) => {
      const adding = !prev.includes(itemId);
      if (adding && shop?.id && !canManageShop) {
        recordEventMut.mutate({
          shopId: shop.id,
          eventType: "inquiry_add",
          itemId,
          guestToken: isGuestMode ? guestToken : undefined,
        });
      }
      return adding ? [...prev, itemId] : prev.filter((id) => id !== itemId);
    });
  };

  const currentCase = cases[caseIdx] ?? null;

  // 背景預載「目前正在瀏覽的展櫃」全部貨品高清近照（先載入每件首張高清相，再載入其餘近照 + 下一個展櫃闊相）
  const caseDetailsQuery = trpc.virtualShop.getCaseItemDetails.useQuery(
    guestToken
      ? { caseId: currentCase?.id ?? 1, guestToken }
      : { caseId: currentCase?.id ?? 1 },
    {
      enabled: Boolean(currentCase?.id) && (Boolean(guestToken) || Boolean(user)),
      staleTime: 5 * 60 * 1000,
    }
  );

  useEffect(() => {
    const details = caseDetailsQuery.data;
    if (!details) return;
    const primaryUrls: string[] = [];
    const secondaryUrls: string[] = [];
    for (const d of Object.values(details)) {
      const ordered = [...d.photos].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
      if (ordered[0]?.photoUrl) primaryUrls.push(ordered[0].photoUrl);
      for (let k = 1; k < ordered.length; k++) {
        if (ordered[k]?.photoUrl) secondaryUrls.push(ordered[k].photoUrl);
      }
    }
    const allUrls = [...primaryUrls, ...secondaryUrls];
    let cancelled = false;
    const timers: number[] = [];
    // 經同源 Cloudflare HTTP/2 多工派送，每批 6 張高速預載全部貨品高清近照
    const batchSize = 6;
    for (let i = 0; i < allUrls.length; i += batchSize) {
      const batch = allUrls.slice(i, i + batchSize);
      const delayMs = i === 0 ? 0 : Math.floor(i / batchSize) * 60;
      const t = window.setTimeout(() => {
        if (cancelled) return;
        for (const u of batch) prefetchImageUrl(u, i === 0);
      }, delayMs);
      timers.push(t);
    }
    // 順帶預載下一個展櫃嘅闊相，令滑動切換展櫃同樣即時顯示
    const nextCase = cases[caseIdx + 1];
    if (nextCase?.wideImageUrl) {
      const tNext = window.setTimeout(() => {
        if (!cancelled) prefetchImageUrl(nextCase.wideImageUrl);
      }, 300);
      timers.push(tNext);
    }
    return () => {
      cancelled = true;
      for (const t of timers) window.clearTimeout(t);
    };
  }, [caseDetailsQuery.data, cases, caseIdx]);

  const getCaseItems = (caseObj: (typeof cases)[number] | undefined) => {
    if (!caseObj) return [];
    const q = searchQuery.trim();
    const scoredList: Array<{ item: ShopItem; score: number }> = [];
    for (const it of caseObj.items) {
      if (selectedCategory !== "全部類別" && it.category !== selectedCategory) continue;
      if (q) {
        const score = scoreVirtualShopItemSearch({ ...it, caseTitle: caseObj.title }, q);
        if (score <= 0) continue;
        scoredList.push({ item: it, score });
      } else {
        scoredList.push({ item: it, score: 1 });
      }
    }

    if (sortMode === "price_asc") {
      scoredList.sort((a, b) => {
        const pa = getNumericPrice(a.item) ?? Number.MAX_SAFE_INTEGER;
        const pb = getNumericPrice(b.item) ?? Number.MAX_SAFE_INTEGER;
        return pa - pb || a.item.itemNumber - b.item.itemNumber;
      });
    } else if (sortMode === "price_desc") {
      scoredList.sort((a, b) => {
        const pa = getNumericPrice(a.item) ?? -1;
        const pb = getNumericPrice(b.item) ?? -1;
        return pb - pa || a.item.itemNumber - b.item.itemNumber;
      });
    } else if (q) {
      scoredList.sort(
        (a, b) =>
          b.score - a.score || a.item.itemNumber - b.item.itemNumber || a.item.id - b.item.id
      );
    }
    return scoredList.map((s) => s.item);
  };
  const filteredAndSortedItems = useMemo(() => getCaseItems(currentCase), [currentCase, searchQuery, selectedCategory, sortMode]);

  const hotItems = useMemo(() => {
    const entries: Array<{
      item: ShopItem;
      caseIndex: number;
      caseTitle: string;
      caseWideImageUrl: string;
    }> = [];
    cases.forEach((c, idx) => {
      for (const it of c.items) {
        if (Number(it.viewCount ?? 0) > 0 && it.status !== 'sold' && !isTestItem(it as any)) {
          entries.push({
            item: it,
            caseIndex: idx,
            caseTitle: c.title,
            caseWideImageUrl: c.wideImageUrl,
          });
        }
      }
    });
    entries.sort((a, b) => {
      const diff = Number(b.item.viewCount ?? 0) - Number(a.item.viewCount ?? 0);
      if (diff !== 0) return diff;
      return a.item.id - b.item.id;
    });
    return entries.slice(0, 10);
  }, [cases, canManageShop]);

  const highlightedItem = useMemo(
    () => (highlightedItemId ? currentCase?.items.find((it) => it.id === highlightedItemId) ?? null : null),
    [highlightedItemId, currentCase]
  );

  const openDetailWithZoom = (item: ShopItem, caseTitle: string) => {
    // 立即以最高優先級預載該貨品所有高清圖（若尚未命中快取）
    const pref = caseDetailsQuery.data?.[item.id];
    if (pref?.photos?.length) {
      const merged = pref.photos.filter((p) => p.photoType === "merged");
          const closeups = pref.photos.filter(p => p.id > 0 && p.photoType !== "merged" && p.photoType !== "presenter");
      const ordered = [...merged, ...closeups];
      ordered.forEach((p, idx) => prefetchImageUrl(p.photoUrl, idx === 0));
    }
    setZoomTarget({ x: item.dotX, y: item.dotY });
    window.setTimeout(() => {
      detailOpenSeqRef.current += 1;
      setDetailItem({ item, caseTitle, openSeq: detailOpenSeqRef.current });
      setZoomTarget(null);
    }, 80);
  };

  const setCachedDotPosition = (itemId: number, dotX: number, dotY: number) => {
    trpcUtils.virtualShop.getShopData.setData(shopQueryInput, (old) => {
      if (!old) return old;
      return {
        ...old,
        cases: old.cases.map((c) => ({
          ...c,
          items: c.items.map((it) => it.id === itemId ? { ...it, dotX, dotY } : it),
        })),
        unassignedItems: old.unassignedItems.map((it) => it.id === itemId ? { ...it, dotX, dotY } : it),
      };
    });
  };

  const handleDotPointerDown = (item: ShopItem, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!canMoveDots || updateDotPositionMut.isPending) return;
    e.stopPropagation();
    const rect = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    dotPointerDragRef.current = {
      pointerId: e.pointerId,
      itemId: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      rect,
      moved: false,
      originalDotX: item.dotX,
      originalDotY: item.dotY,
      dotX: item.dotX,
      dotY: item.dotY,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      dotPointerDragRef.current = null;
    }
  };

  const handleDotPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dotPointerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    e.preventDefault();
    drag.dotX = clientCoordinateToDotPercent(e.clientX, drag.rect.left, drag.rect.width);
    drag.dotY = clientCoordinateToDotPercent(e.clientY, drag.rect.top, drag.rect.height);
    setDraggingDot({
      itemId: drag.itemId,
      dotX: drag.dotX,
      dotY: drag.dotY,
    });
  };

  const handleDotPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dotPointerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const moved = drag.moved;
    const nextX = clientCoordinateToDotPercent(e.clientX, drag.rect.left, drag.rect.width);
    const nextY = clientCoordinateToDotPercent(e.clientY, drag.rect.top, drag.rect.height);
    dotPointerDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Pointer capture may already have been released by the browser.
    }
    if (!moved) {
      setDraggingDot(null);
      return;
    }

    suppressDotClickRef.current = drag.itemId;
    window.setTimeout(() => {
      if (suppressDotClickRef.current === drag.itemId) suppressDotClickRef.current = null;
    }, 500);
    setDraggingDot({ itemId: drag.itemId, dotX: nextX, dotY: nextY });
    setCachedDotPosition(drag.itemId, nextX, nextY);
    void updateDotPositionMut.mutateAsync({ itemId: drag.itemId, dotX: nextX, dotY: nextY })
      .then((saved) => {
        setCachedDotPosition(saved.itemId, saved.dotX, saved.dotY);
        void trpcUtils.virtualShop.getShopData.invalidate(shopQueryInput);
      })
      .catch((error: unknown) => {
        setCachedDotPosition(drag.itemId, drag.originalDotX, drag.originalDotY);
        toast.error(
          error instanceof Error ? `圓點位置儲存失敗，已還原：${error.message}` : "圓點位置儲存失敗，已還原原位置",
          { className: "bb-toast-err", duration: 4000 }
        );
      })
      .finally(() => setDraggingDot(null));
  };

  const handleDotPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dotPointerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dotPointerDragRef.current = null;
    setDraggingDot(null);
  };

  const handlePlayIntroVideo = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = true;
    v.play()
      .then(() => setVideoPlaying(true))
      .catch(() => {});
  };

  const handleEnterShowcase = () => {
    showcaseSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleCaseTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      swipeStartX.current = null;
      casePanStart.current = null;
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      casePinchDist.current = Math.hypot(dx, dy);
      casePinchStartScale.current = caseZoomScale;
    } else if (e.touches.length === 1) {
      if (caseZoomScale > 1.05) {
        const now = Date.now();
        if (now - caseLastTap.current < 280) {
          setCaseZoomScale(1);
          setCaseZoomTranslate({ x: 0, y: 0 });
          caseLastTap.current = 0;
          return;
        }
        caseLastTap.current = now;
        swipeStartX.current = null;
        casePanStart.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          tx: caseZoomTranslate.x,
          ty: caseZoomTranslate.y,
        };
      } else {
        swipeStartX.current = e.touches[0].clientX;
      }
    }
  };
  const handleCaseTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && casePinchDist.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = Math.max(1, Math.min(3.5, casePinchStartScale.current * (dist / casePinchDist.current)));
      setCaseZoomScale(next);
      if (next <= 1.03) setCaseZoomTranslate({ x: 0, y: 0 });
    } else if (e.touches.length === 1 && casePanStart.current && caseZoomScale > 1.05) {
      const dx = e.touches[0].clientX - casePanStart.current.x;
      const dy = e.touches[0].clientY - casePanStart.current.y;
      setCaseZoomTranslate({ x: casePanStart.current.tx + dx, y: casePanStart.current.ty + dy });
    }
  };
  const handleCaseTouchEnd = (e: React.TouchEvent) => {
    casePinchDist.current = null;
    casePanStart.current = null;
    if (caseZoomScale <= 1.05) {
      setCaseZoomScale(1);
      setCaseZoomTranslate({ x: 0, y: 0 });
      if (swipeStartX.current !== null && e.changedTouches.length > 0) {
        const dx = e.changedTouches[0].clientX - swipeStartX.current;
        swipeStartX.current = null;
        if (!isStackedGroupView && dx < -45 && activeCaseGroupTabIndex < caseGroupTabs.length - 1) setCaseIdx(caseGroupTabs[activeCaseGroupTabIndex + 1].entries[0].index);
        else if (!isStackedGroupView && dx > 45 && activeCaseGroupTabIndex > 0) setCaseIdx(caseGroupTabs[activeCaseGroupTabIndex - 1].entries[0].index);
      }
    } else {
      swipeStartX.current = null;
    }
  };

  // Compute bounding box & arrow + floating label coordinates for highlighted item
  const highlightGeometry = useMemo(() => {
    if (!highlightedItem) return null;
    const w = highlightedItem.boxW ?? 14;
    const h = highlightedItem.boxH ?? 16;
    const bx = highlightedItem.boxX ?? Math.max(1, Math.min(99 - w, highlightedItem.dotX - w / 2));
    const by = highlightedItem.boxY ?? Math.max(1, Math.min(99 - h, highlightedItem.dotY - h / 2));
    const cx = bx + w / 2;
    const cy = by + h / 2;
    // Place floating label in nearby open space away from edges
    const placeRight = cx < 55;
    const placeBelow = cy < 32;
    const lx = placeRight ? Math.min(72, bx + w + 8) : Math.max(4, bx - 28);
    const ly = placeBelow ? Math.min(82, by + h + 10) : Math.max(6, by - 14);
    const arrowStartX = placeRight ? lx : lx + 22;
    const arrowStartY = ly + 4;
    const arrowEndX = placeRight ? bx + w : bx;
    const arrowEndY = cy;
    return { bx, by, w, h, lx, ly, arrowStartX, arrowStartY, arrowEndX, arrowEndY };
  }, [highlightedItem]);

  // ── 1. Loading Auth (非訪客連結模式才等待 authLoading) ──
  if (!guestToken && authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 pb-20">
        <Header />
        <div className="flex items-center justify-center py-24">
          <Loader2 className="w-6 h-6 animate-spin text-pink-600" />
        </div>
      </div>
    );
  }

  // ── 2. Unauthenticated Gate (無有效訪客連結時嚴禁未登入存取任何虛擬商店資料) ──
  if (!guestToken && !user) {
    const returnUrl = validMerchantId ? `/virtual-store/${validMerchantId}` : "/virtual-store";
    return (
      <div className="min-h-screen bg-slate-50 pb-20">
        <Header />
        <div className="container max-w-md mx-auto px-4 py-14">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-pink-50 border border-pink-100 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-pink-600" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-gray-900">會員專屬虛擬商店</h1>
              <p className="text-xs text-gray-500 leading-relaxed">
                虛擬商店只開放予已登入會員瀏覽。請先登入你的帳號再進入展櫃。
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => navigate(`/login?from=${encodeURIComponent(returnUrl)}`)}
                className="w-full py-2.5 rounded-xl text-sm font-bold bg-pink-600 hover:bg-pink-700 text-white cursor-pointer"
              >
                前往登入
              </button>
              <button
                type="button"
                onClick={() => navigate("/merchants")}
                className="w-full py-2 rounded-xl text-xs font-semibold text-gray-500 hover:bg-gray-100 cursor-pointer"
              >
                返回商戶頁
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── 3. Loading Shop Data ──
  if (shopQuery.isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 pb-20">
        <Header />
        <div className="flex flex-col items-center justify-center py-24 gap-2 text-gray-500 text-xs">
          <Loader2 className="w-6 h-6 animate-spin text-pink-600" />
          載入虛擬商店展櫃中...
        </div>
      </div>
    );
  }

  // ── 4. Not Found / Forbidden / Guest Pass Blocked Gate ──
  if (shopQuery.error || !shop) {
    const errMsg = shopQuery.error?.message || "";
    const isDeviceMismatch = guestToken && errMsg.includes("已綁定其他裝置");
    const isExpired = guestToken && errMsg.includes("連結已過期");
    const isRevoked = guestToken && errMsg.includes("撤銷");
    const gateTitle = guestToken
      ? isDeviceMismatch
        ? "已綁定其他裝置"
        : isExpired
          ? "連結已過期請聯絡店主"
          : isRevoked
            ? "連結已被店主撤銷"
            : errMsg || "無效的訪客連結"
      : "暫未能進入虛擬商店";
    const gateDesc = guestToken
      ? isDeviceMismatch
        ? "此訪客通行連結已於其他裝置或瀏覽器開啟並綁定，無法於本裝置使用。如需瀏覽虛擬商店，請聯絡店主索取新連結。"
        : isExpired
          ? "此訪客通行連結的有效時限已屆滿。如需繼續瀏覽虛擬商店，請聯絡店主重新發送通行連結。"
          : isRevoked
            ? "此訪客通行連結已被店主即時撤銷，無法再開啟。如需瀏覽請聯絡店主。"
            : "找不到此訪客通行連結或連結無效，請確認網址是否完整，或聯絡店主索取新連結。"
      : errMsg || "此商戶尚未開通虛擬商店，或你的會員權限暫未能存取。";

    return (
      <div className="min-h-screen bg-slate-50 pb-20">
        <Header />
        <div className="container max-w-md mx-auto px-4 py-14">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 text-center space-y-4">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                guestToken ? "bg-red-50 border border-red-100" : "bg-slate-100"
              }`}
            >
              {isDeviceMismatch ? (
                <ShieldAlert className="w-6 h-6 text-red-600" />
              ) : isExpired ? (
                <Clock className="w-6 h-6 text-amber-600" />
              ) : guestToken ? (
                <Lock className="w-6 h-6 text-red-600" />
              ) : (
                <Store className="w-6 h-6 text-slate-500" />
              )}
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-extrabold text-gray-900">{gateTitle}</h1>
              <p className="text-xs text-gray-500 leading-relaxed">{gateDesc}</p>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              {!user && (
                <button
                  type="button"
                  onClick={() => navigate("/login?from=%2Fvirtual-store")}
                  className="w-full py-2.5 rounded-xl text-xs font-bold bg-pink-600 hover:bg-pink-700 text-white cursor-pointer"
                >
                  會員登入
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate("/merchants")}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white cursor-pointer"
              >
                返回商戶頁
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // One cabinet card: title/count above the photo, dots on the photo, label
  // row below. Grouped cases stack these cards vertically in one screen.
  const renderCaseCard = (caseObj: (typeof cases)[number], caseIndexForCard: number, stacked: boolean, part: "full" | "header" | "photo" | "labels" = "full", directDetail = false) => {
    const cardItems = getCaseItems(caseObj);
    const isActiveCard = caseIndexForCard === caseIdx;
    return (
      <>
              {/* 展櫃主卡片：深藍底白字標題＋粉紅底線喺相上面，相入面只有細粉紅編號圓點 */}
        {part !== "labels" && (
              <div data-testid={`cabinet-card-${caseObj.id}`} data-group-name={caseObj.groupName ?? ""}
                className="rounded-2xl overflow-hidden shadow-md bg-[#191D38]"
                onTouchStart={(e) => { if (caseIndexForCard !== caseIdx) { setCaseIdx(caseIndexForCard); resetCaseZoom(); } handleCaseTouchStart(e); }}
                onTouchMove={handleCaseTouchMove}
                onTouchEnd={handleCaseTouchEnd}
              >
        {part !== "photo" && (<>
                {/* 深藍底白字展櫃標題欄（位於展櫃闊相上方，底部粉紅分隔線） */}
                <div className="px-4 py-3 bg-[#191D38] border-b-[3px] border-[#D81B60] flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold leading-snug text-white">
                    {caseObj.title}
                  </h2>
                  <div className="flex items-center gap-2">
                    {canManageShop && !caseObj.isOpen && (
                      <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-1 text-[10px] font-bold text-amber-100">
                        已關閉 · 客人只見更新中
                      </span>
                    )}
                    {(isActiveCard ? caseZoomScale : 1) > 1.05 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCaseZoomScale(1);
                        setCaseZoomTranslate({ x: 0, y: 0 });
                      }}
                      className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/15 text-white border border-white/25 cursor-pointer"
                    >
                      {(isActiveCard ? caseZoomScale : 1).toFixed(1)}x 還原
                    </button>
                    )}
                  </div>
                </div>
        </>)}

        {part !== "header" && (<>
                {/* 展櫃圖片與百分比圓點共用同一實際圖片邊界，避免不同版式令標註錯位 */}
                <div
                  className={`relative w-full overflow-hidden select-none ${
                    caseObj.displayLayout === "presenter" ? "bg-[#F2EDE4]" : "bg-slate-900"
                  }`}
                  style={{
                    touchAction: (isActiveCard ? caseZoomScale : 1) > 1.05 ? "none" : "pan-y",
                    ...(caseObj.displayLayout === "wide"
                      ? {
                          aspectRatio:
                            caseObj.wideImageWidth && caseObj.wideImageHeight
                              ? `${caseObj.wideImageWidth} / ${caseObj.wideImageHeight}`
                              : "4 / 3",
                        }
                      : {
                          minHeight: caseObj.displayLayout === "portrait" ? "55vh" : "42vh",
                          maxHeight: caseObj.displayLayout === "portrait" ? "82vh" : "70vh",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }),
                  }}
                  onClick={() => setHighlightedItemId(null)}
                >
                  {!caseObj.isOpen && !canManageShop ? (
                    <div
                      data-testid={`closed-case-placeholder-${caseObj.id}`}
                      className="absolute inset-0 flex min-h-[220px] items-center justify-center bg-slate-100 text-slate-600"
                    >
                      <div className="text-center">
                        <p className="text-lg font-bold">更新中</p>
                        <p className="mt-1 text-sm">店主正在整理此展櫃，請稍後再來。</p>
                      </div>
                    </div>
                  ) : (
                  <div
                    className={`relative ${
                      caseObj.displayLayout === "wide" ? "w-full" : "mx-auto w-fit max-w-full"
                    } ${(isActiveCard ? caseZoomScale : 1) > 1.05 ? "" : "transition-transform duration-200 ease-out"}`}
                    style={
                      zoomTarget
                        ? {
                            transformOrigin: `${zoomTarget.x}% ${zoomTarget.y}%`,
                            transform: "scale(1.22)",
                          }
                        : (isActiveCard ? caseZoomScale : 1) > 1.05
                          ? {
                              transform: `translate3d(${(isActiveCard ? caseZoomTranslate.x : 0)}px, ${(isActiveCard ? caseZoomTranslate.y : 0)}px, 0) scale(${(isActiveCard ? caseZoomScale : 1)})`,
                            }
                          : undefined
                    }
                  >
                    {canManageShop && addDotMode && (
                      <div
                        data-testid="add-dot-mode-banner"
                        className="px-3 py-1.5 bg-[#D81B60] text-white text-xs font-bold flex items-center justify-between gap-2"
                      >
                        <span>加點模式：點擊展櫃相片任意位置新增編號粉紅點</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAddDotMode(false);
                            setPendingDot(null);
                          }}
                          className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          完成
                        </button>
                      </div>
                    )}
                    <img
                      key={caseObj.id}
                      src={caseObj.wideImageUrl}
                      alt={caseObj.title}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      onLoad={() => markImageLoaded(caseObj.wideImageUrl)}
                      onClick={(e) => {
                        if (!canManageShop || !addDotMode) return;
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (rect.width <= 0 || rect.height <= 0) return;
                        const xPct = Math.max(1, Math.min(99, ((e.clientX - rect.left) / rect.width) * 100));
                        const yPct = Math.max(1, Math.min(99, ((e.clientY - rect.top) / rect.height) * 100));
                        setPendingDot({
                          caseId: caseObj.id,
                          caseTitle: caseObj.title,
                          dotX: Number(xPct.toFixed(2)),
                          dotY: Number(yPct.toFixed(2)),
                        });
                      }}
                      className={`${caseObj.displayLayout === "wide" ? "w-full" : "w-auto max-w-full object-contain"} h-auto block ${
                        canManageShop && addDotMode ? "cursor-crosshair" : ""
                      }`}
                      style={caseObj.displayLayout === "wide"
                        ? undefined
                        : {
                            maxHeight: caseObj.displayLayout === "portrait" ? "82vh" : "70vh",
                            maxWidth: caseObj.displayLayout === "presenter" ? "min(100%, 720px)" : "100%",
                          }}
                      draggable={false}
                    />

                    {/* 臨時加點預覽粉紅點（取消即移除） */}
                    {canManageShop && addDotMode && pendingDot && pendingDot.caseId === caseObj.id && (
                      <span
                        data-testid="temp-dot-preview"
                        style={{ left: `${pendingDot.dotX}%`, top: `${pendingDot.dotY}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[#EC3B83] text-white border-2 border-white shadow-lg flex items-center justify-center text-xs font-extrabold z-30 animate-pulse pointer-events-none"
                      >
                        +
                      </span>
                    )}

                    {/* 相入面只有細粉紅編號圓點（已售出變灰；加點模式時禁止誤觸既有貨品） */}
                    {cardItems.map((it) => {
                      const isSold = it.status === "sold";
                      const isHighlighted = it.id === highlightedItemId;
                      const isDragging = draggingDot?.itemId === it.id;
                      const dotX = isDragging ? draggingDot.dotX : it.dotX;
                      const dotY = isDragging ? draggingDot.dotY : it.dotY;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onPointerDown={(e) => handleDotPointerDown(it, e)}
                          onPointerMove={handleDotPointerMove}
                          onPointerUp={handleDotPointerUp}
                          onPointerCancel={handleDotPointerCancel}
                          onTouchStart={(e) => {
                            if (canMoveDots) e.stopPropagation();
                          }}
                          onTouchMove={(e) => {
                            if (!canMoveDots) return;
                            e.stopPropagation();
                            e.preventDefault();
                          }}
                          onTouchEnd={(e) => {
                            if (canMoveDots) e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (suppressDotClickRef.current === it.id) {
                              suppressDotClickRef.current = null;
                              return;
                            }
                            if (shouldShowHiddenItemNotice(it, canManageShop)) {
                              setHiddenItemNoticeOpen(true);
                              return;
                            }
                            if (canManageShop && addDotMode) return;
                            openDetailWithZoom(it, caseObj.title);
                          }}
                          style={{
                            left: `${dotX}%`,
                            top: `${dotY}%`,
                            touchAction: canMoveDots ? "none" : undefined,
                          }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full ${
                            canMoveDots ? "w-7 h-7 sm:w-5 sm:h-5 cursor-grab active:cursor-grabbing" : "w-5 h-5 cursor-pointer"
                          } ${canManageShop && addDotMode ? "pointer-events-none opacity-75" : ""} ${isDragging ? "z-50" : ""}`}
                          aria-label={
                            shouldShowHiddenItemNotice(it, canManageShop)
                              ? HIDDEN_ITEM_NOTICE_TEXT
                              : `查看 #${it.itemNumber} ${it.name}`
                          }
                          aria-grabbed={isDragging}
                          data-testid={`virtual-shop-dot-${it.id}`}
                          data-hidden-item={isTestItem(it as any) ? "true" : "false"}
                          data-can-move-dot={canMoveDots ? "true" : "false"}
                        >
                          <span
                            className={`flex w-5 h-5 items-center justify-center rounded-full text-[10px] leading-none font-extrabold shadow-md transition-transform border-[1.5px] ${
                              isSold
                                ? "bg-gray-400/90 text-white border-white/80"
                                : isHighlighted
                                  ? "bg-[#D81B60] text-white border-white scale-125 ring-2 ring-pink-300 z-20"
                                  : "bg-[#D81B60]/95 hover:bg-[#C2185B] text-white border-white z-10"
                            }`}
                          >
                            {it.itemNumber}
                          </span>
                        </button>
                      );
                    })}

                    {/* 點擊下方標籤後：粉紅框 + 箭咀 + 不帶編號數字的懸浮標籤 */}
                    {highlightedItem &&
                      !shouldShowHiddenItemNotice(highlightedItem, canManageShop) &&
                      highlightGeometry && (
                      <>
                        {/* 粉紅框 */}
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            openDetailWithZoom(highlightedItem, caseObj.title);
                          }}
                          style={{
                            left: `${highlightGeometry.bx}%`,
                            top: `${highlightGeometry.by}%`,
                            width: `${highlightGeometry.w}%`,
                            height: `${highlightGeometry.h}%`,
                          }}
                          className="absolute z-20 border-2 border-[#D81B60] rounded-md bg-pink-500/10 shadow-[0_0_0_2px_rgba(255,255,255,0.7)] cursor-pointer"
                        />

                        {/* SVG 箭咀連線 */}
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none z-20"
                        >
                          <defs>
                            <marker
                              id="vs-pink-arrow"
                              viewBox="0 0 10 10"
                              refX="8"
                              refY="5"
                              markerWidth="6"
                              markerHeight="6"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1 L 10 5 L 0 9 z" fill="#D81B60" />
                            </marker>
                          </defs>
                          <line
                            x1={highlightGeometry.arrowStartX}
                            y1={highlightGeometry.arrowStartY}
                            x2={highlightGeometry.arrowEndX}
                            y2={highlightGeometry.arrowEndY}
                            stroke="#D81B60"
                            strokeWidth="0.7"
                            markerEnd="url(#vs-pink-arrow)"
                          />
                        </svg>

                        {/* 附近空位標籤（不帶編號數字；點擊推近入詳情） */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDetailWithZoom(highlightedItem, caseObj.title);
                          }}
                          style={{
                            left: `${highlightGeometry.lx}%`,
                            top: `${highlightGeometry.ly}%`,
                          }}
                          className="absolute z-30 max-w-[46%] text-left px-2.5 py-1 rounded-lg bg-white/95 border-2 border-[#D81B60] shadow-lg cursor-pointer"
                        >
                          <p className="text-[11px] font-bold text-slate-900 truncate">
                            {highlightedItem.name}
                          </p>
                          <p className="text-[10px] font-extrabold text-[#D81B60]">
                            {formatPriceShort(highlightedItem)} · 點擊看近鏡
                          </p>
                        </button>
                      </>
                    )}
                  </div>
                  )}
                </div>
        </>)}
              </div>
        )}

        {part === "full" && (<>
              {/* 展櫃分頁圓點（居中，目前展櫃粉紅長膠囊） */}
              <div className="flex items-center justify-center gap-2 pt-0.5">
                {(stacked ? [] : cases).map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCaseIdx(idx)}
                    aria-label={`切換至展櫃 ${idx + 1}`}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === caseIdx
                        ? "w-7 bg-[#D81B60]"
                        : "w-2 bg-slate-300/80 hover:bg-slate-400"
                    }`}
                  />
                ))}
              </div>

        </>)}
        {part !== "header" && part !== "photo" && (<>
              {/* 相下面說明文字（與試點版一致） */}
              <p className="text-xs text-slate-600 text-center leading-relaxed px-2">
                {directDetail ? "相上面只有細圓點，唔遮貨・撳下面編號標籤直接睇貨品詳情・兩隻手指放大展櫃" : "相上面只有細圓點，唔遮貨・撳下面標籤會框住件貨加箭咀指住，再撳個牌或者圓點睇近鏡・兩隻手指放大展櫃"}
              </p>

              {/* 下面白色卡「展櫃X標籤（N件）」＋粉紅邊自動換行細字標籤牌 */}
              <div className="rounded-2xl bg-white border border-slate-200/90 shadow-sm p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-extrabold text-slate-900 shrink-0 whitespace-nowrap">
                    {caseShortName(caseObj.title, caseIndexForCard)}標籤（{cardItems.length}件）
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {directDetail ? "撳標籤直接睇詳情" : "撳標籤，展櫃相入面會框住件貨"}
                  </span>
                </div>

                {cardItems.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-3">
                    此展櫃沒有符合搜尋或類別篩選的貨品
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {cardItems.map((it) => {
                      const isSold = it.status === "sold";
                      const isHighlighted = it.id === highlightedItemId;
                      const hiddenForGuest = shouldShowHiddenItemNotice(it, canManageShop);
                      const pillLabel = hiddenForGuest
                        ? HIDDEN_ITEM_NOTICE_TEXT
                        : it.tagLabel && it.tagLabel.trim()
                          ? it.tagLabel.trim()
                          : `${it.name} ${formatPriceShort(it)}`;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          data-testid={`virtual-shop-item-label-${it.id}`}
                          data-hidden-item={isTestItem(it as any) ? "true" : "false"}
                          aria-label={hiddenForGuest ? HIDDEN_ITEM_NOTICE_TEXT : undefined}
                          onClick={() => {
                            if (hiddenForGuest) {
                              setHiddenItemNoticeOpen(true);
                              return;
                            }
                            if (directDetail || isHighlighted) {
                              if (directDetail) { setCaseIdx(caseIndexForCard); setHighlightedItemId(it.id); }
                              openDetailWithZoom(it, caseObj.title);
                            } else {
                              setHighlightedItemId(it.id);
                              const pref = caseDetailsQuery.data?.[it.id];
                              pref?.photos?.forEach((p, idx) => prefetchImageUrl(p.photoUrl, idx === 0));
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold leading-tight transition-all cursor-pointer ${
                            isSold
                              ? "bg-gray-100 border-gray-200 text-gray-400 line-through"
                              : isHighlighted
                                ? "bg-[#FCE4EC] border-[#D81B60] text-[#AD1457] ring-1 ring-[#D81B60]/35"
                                : "bg-[#FFF8FA] border-[#F4A7C3] text-slate-800 hover:border-[#D81B60]"
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full text-[9px] font-extrabold inline-flex items-center justify-center shrink-0 ${
                              isSold ? "bg-gray-400 text-white" : "bg-[#D81B60] text-white"
                            }`}
                          >
                            {it.itemNumber}
                          </span>
                          {!hiddenForGuest && isWithinNewBadgeWindow(it.createdAt) && (
                            <span
                              data-testid={`list-item-new-badge-${it.id}`}
                              className="inline-flex items-center px-1.5 py-px rounded-full bg-[#EC3B83] text-white text-[8px] font-extrabold tracking-wide leading-tight shrink-0"
                            >
                              NEW
                            </span>
                          )}
                          {!hiddenForGuest && isItemOnSale(it) && (
                            <span
                              data-testid={`list-item-sale-badge-${it.id}`}
                              className="inline-flex items-center px-1.5 py-px rounded-full bg-gradient-to-r from-[#EF4444] to-[#F97316] text-white text-[8px] font-extrabold tracking-wide leading-tight shrink-0"
                            >
                              特價
                            </span>
                          )}
                          <span className="max-w-[230px] truncate">{pillLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
        </>)}
      </>
    );
  };

  return (
    <div className="min-h-screen bg-[#F5F6FA] overflow-x-clip pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))]">
      <Header />

      {/* 頂部商戶標題列 + 八大類別篩選 + 詢問AI客服 + 查詢清單 + 訪客倒數／商戶訪客連結 */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
        {isGuestMode && guestPass && !user && (
          <div
            data-testid="guest-countdown-banner"
            className={`border-b px-3 py-2 ${
              (guestRemainingSec ?? guestPass.remainingSeconds) <= 900
                ? "bg-amber-50 border-amber-200 text-amber-950"
                : "bg-[#191D38] border-[#D81B60]/40 text-white"
            }`}
          >
            <div className="container max-w-3xl mx-auto flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 min-w-0 whitespace-nowrap">
                  <Clock className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <span data-testid="guest-countdown-timer" className="font-mono font-extrabold tabular-nums">
                    剩餘 {formatCountdown(guestRemainingSec ?? guestPass.remainingSeconds)}
                  </span>
                </span>
                <button
                  type="button"
                  data-testid="guest-banner-register-btn"
                  onClick={() =>
                    navigate(`/login?mode=register&from=${encodeURIComponent(buildReturnUrl())}`)
                  }
                  className="px-2.5 py-1 rounded-full bg-[#EC3B83] hover:bg-[#D81B60] text-white text-[10px] font-extrabold whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
                >
                  免費註冊
                </button>
              </div>
              <p
                data-testid="guest-countdown-cta-text"
                className="text-[11px] font-semibold leading-snug opacity-95"
              >
                註冊成為網站免費會員 不受瀏覽虛擬商店限制時限
              </p>
            </div>
          </div>
        )}
        {canManageShop && (
          <div
            data-testid="virtual-shop-admin-bar"
            className="border-b border-slate-200/80 bg-slate-900 text-white px-3 py-2"
          >
            <div className="container max-w-3xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <span className="text-[11px] font-semibold text-slate-300 whitespace-nowrap shrink-0">
                店主／管理員模式
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                type="button"
                role="switch"
                aria-checked={moveDotMode}
                aria-label="移動紅點"
                data-testid="virtual-shop-move-dot-toggle"
                onClick={() => {
                  if (moveDotMode) setDraggingDot(null);
                  else setAddDotMode(false);
                  setMoveDotMode(!moveDotMode);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shadow-xs shrink-0 cursor-pointer transition-colors border ${moveDotMode ? "bg-red-600 hover:bg-red-500 text-white border-red-300 ring-2 ring-red-300" : "bg-slate-700 hover:bg-slate-600 text-white border-slate-600"}`}
                title={moveDotMode ? "移動紅點已開啟：可以拖紅點移位，拖完自動儲存；撳返關閉" : "移動紅點已關閉：上下拉展示櫃唔會移位，輕撳紅點開詳情；撳開先可以拖紅點"}
              >
                <span>移動紅點</span>
                <span aria-hidden="true" className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${moveDotMode ? "bg-white/35" : "bg-white/20"}`}>
                  <span className={`inline-block h-3 w-3 rounded-full bg-white shadow transition-transform ${moveDotMode ? "translate-x-3.5" : "translate-x-0.5"}`} />
                </span>
                <span>{moveDotMode ? "開" : "關"}</span>
              </button>
              {cases.length > 0 && (

              <button
                    type="button"
                    data-testid="virtual-shop-add-dot-toggle"
                    onClick={() => {
                      setAddDotMode((v) => !v); setMoveDotMode(false); setDraggingDot(null);
                      setPendingDot(null);
                      setHighlightedItemId(null);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shadow-xs shrink-0 cursor-pointer transition-colors ${
                      addDotMode
                        ? "bg-[#EC3B83] text-white ring-2 ring-pink-300"
                        : "bg-pink-600/90 hover:bg-pink-600 text-white"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>{addDotMode ? "退出加點模式" : "加點模式"}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="virtual-shop-manage-cases-btn"
                  onClick={() => setCabinetManagerOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap bg-slate-700 hover:bg-slate-600 text-white border border-slate-600 shadow-xs shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3 h-3 shrink-0" />
                  <span>管理展櫃</span>
                </button>
                <button
                  type="button"
                  data-testid="virtual-shop-analytics-btn"
                  onClick={() => setAnalyticsOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs shrink-0 cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                  <span>數據報告</span>
                </button>
                <button
                  type="button"
                  data-testid="virtual-shop-cover-manager-btn"
                  onClick={() => setCoverManagerOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap bg-white hover:bg-pink-100 text-[#D81B60] border border-pink-300 shadow-xs shrink-0 cursor-pointer"
                >
                  <Images className="w-3.5 h-3.5 shrink-0" />
                  <span>封面管理</span>
                </button>
                <button
                  type="button"
                  data-testid="virtual-shop-promo-queue-btn"
                  onClick={() => setPromoQueueOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap bg-amber-500 hover:bg-amber-600 text-white shadow-xs shrink-0 cursor-pointer"
                >
                  <Flame className="w-3.5 h-3.5 shrink-0" />
                  <span>限時優惠排程{activePromoCount > 0 ? ` (${activePromoCount})` : ""}</span>
                </button>
                <button
                  type="button"
                  data-testid="virtual-shop-guest-links-btn"
                  onClick={() => setGuestLinksOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap bg-[#D81B60] hover:bg-[#C2185B] text-white shadow-xs shrink-0 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>訪客通行連結</span>
                </button>
              </div>
            </div>
          </div>
        )}
        <div
          data-testid="virtual-shop-toolbar"
          className="container max-w-3xl mx-auto px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
        >
          {/* 商店標題＋展櫃統計：手機版佔滿整行橫排顯示，絕不逐字直排 */}
          <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => navigate("/merchants")}
              className="p-1.5 -ml-1 rounded-lg hover:bg-slate-100 text-slate-600 shrink-0 cursor-pointer"
              aria-label="返回商戶頁"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 flex-1">
              <h1
                data-testid="virtual-shop-title"
                className="text-sm font-bold text-slate-900 leading-tight truncate"
              >
                {shop.shopName} · 虛擬商店
              </h1>
              <p
                data-testid="virtual-shop-stats"
                className="text-[11px] text-slate-500 leading-tight whitespace-nowrap mt-0.5"
              >
                {cases.length > 0 ? `共 ${cases.length} 個展櫃 · ${allItems.length} 件貨品` : "展櫃資料待匯入"}
              </p>
            </div>
          </div>

          {/* 操作按鈕列：手機版整齊 wrap（文字單行、不縮形、不溢出、不裁切類別下拉選單） */}
          <div
            data-testid="virtual-shop-action-bar"
            className="flex flex-wrap items-center gap-1.5 sm:shrink-0"
          >
            {/* 收藏清單按鈕（會員開啟收藏清單；訪客彈出免費註冊提示） */}
            <button
              type="button"
              data-testid="virtual-shop-favorites-btn"
              onClick={() => {
                if (!user || isGuestMode) {
                  setFavPromptReturnUrl(buildReturnUrl());
                } else {
                  setFavoritesOpen(true);
                }
              }}
              className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 bg-pink-50 hover:bg-pink-100 text-[#D81B60] border border-pink-200 cursor-pointer"
              aria-label="我的收藏"
            >
              <Heart className={`w-3.5 h-3.5 shrink-0 ${favoriteItemIds.size > 0 ? "fill-current" : ""}`} />
              <span>我的收藏</span>
              {favoriteItemIds.size > 0 && (
                <span className="text-[10px] font-extrabold tabular-nums">
                  {favoriteItemIds.size}
                </span>
              )}
            </button>

            {/* 分享商店（含封面選擇與專屬 OG 連結） */}
            <button
              type="button"
              data-testid="virtual-shop-share-btn"
              onClick={() => setShareSheetOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0 text-amber-700" />
              <span>分享</span>
            </button>

            {/* 查詢清單按鈕 */}
            <button
              type="button"
              data-testid="virtual-shop-inquiry-btn"
              onClick={() => setInquiryOpen(true)}
              className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 bg-pink-600 hover:bg-pink-700 text-white cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
              <span>清單</span>
              {inquiryIds.length > 0 && (
                <span className="ml-0.5 px-1.5 py-px rounded-full bg-white text-pink-700 text-[10px] font-extrabold">
                  {inquiryIds.length}
                </span>
              )}
            </button>

            {/* 八大類別篩選 */}
            <div className="relative shrink-0">
              <button
                type="button"
                data-testid="virtual-shop-category-btn"
                onClick={() => setCatMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap border cursor-pointer ${
                  selectedCategory !== "全部類別"
                    ? "bg-pink-50 text-pink-700 border-pink-300"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-[72px] truncate">{selectedCategory === "全部類別" ? "類別" : selectedCategory}</span>
              </button>

              {catMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setCatMenuOpen(false)} />
                  <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 z-50 w-44 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5">
                    {VIRTUAL_SHOP_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          applyCategory(cat);
                          setCatMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between cursor-pointer ${
                          selectedCategory === cat
                            ? "bg-pink-50 text-pink-700 font-bold"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span>{cat}</span>
                        {selectedCategory === cat && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="container max-w-3xl mx-auto px-3 pt-3 space-y-4 pb-28">
          <VirtualShopHomeHero
            searchQuery={searchQuery}
            onSearchChange={(q) => { setSearchQuery(q); if (q.trim()) scrollToResults(); }}
            quickFilter={quickFilter}
            onQuickFilter={applyQuickFilter}
            counts={quickCounts}
            joaPhotoUrl={joaPhotoUrl}
            picks={heroPicks}
            canManageTodayPicks={canManageShop}
            todayPickSettings={todayPickSettings}
            pickableItems={pickableItems}
            onSaveTodayPicks={handleSaveTodayPicks}
            savingTodayPicks={updateTodayPickSettingsMut.isPending}
            joaSettings={joaSettings}
            onSaveJoaSettings={handleSaveJoaSettings}
            savingJoaSettings={updateJoaPresetSettingsMut.isPending}
            onPickClick={openPickDetail}
            whatsappUrl={shop?.whatsapp ? `https://wa.me/${String(shop.whatsapp).replace(/[^0-9]/g, "")}?text=${encodeURIComponent("你好，我想查詢虛擬商店貨品")}` : null}
          />
      {/* 首頁頂部入店影片（poster 先行，未點播放不下載 5MB 影片檔；點擊才載入並靜音播放）＋ 進入展櫃按鈕 */}
        <section className="rounded-2xl overflow-hidden bg-white border border-slate-200/90 shadow-sm">
          {shop.introVideoUrl ? (
            <div className="relative w-full bg-slate-950 aspect-video">
              {videoPlaying ? (
                <video
                  ref={videoRef}
                  src={shop.introVideoUrl}
                  poster={shop.introPosterUrl || undefined}
                  preload="auto"
                  autoPlay
                  muted
                  playsInline
                  controls
                  onPause={() => setVideoPlaying(false)}
                  onEnded={() => setVideoPlaying(false)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <>
                  {shop.introPosterUrl ? (
                    <img
                      src={shop.introPosterUrl}
                      alt={`${shop.shopName} 入店封面`}
                      loading="eager"
                      fetchPriority="high"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900" />
                  )}
                  <button
                    type="button"
                    onClick={() => setVideoPlaying(true)}
                    className="absolute inset-0 flex flex-col items-center justify-center bg-black/25 hover:bg-black/35 transition-colors cursor-pointer"
                    aria-label="播放入店影片"
                  >
                    <span className="w-14 h-14 rounded-full bg-white/90 text-pink-600 flex items-center justify-center shadow-lg">
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    </span>
                    <span className="mt-2 px-3 py-1 rounded-full bg-black/60 text-white text-xs font-semibold">
                      點擊播放入店影片（靜音）
                    </span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="w-full py-8 px-4 bg-gradient-to-br from-slate-900 via-slate-800 to-pink-950 text-white text-center space-y-1.5">
              <p className="text-base font-bold">{shop.shopName} 虛擬商店</p>
              <p className="text-xs text-slate-300">
                {cases.length > 0 ? "瀏覽店內實景展櫃，點擊圓點或標籤查看近照與價錢" : "入店影片與展櫃資料待匯入"}
              </p>
            </div>
          )}

          <div className="p-3 space-y-2.5 bg-white">
            <p
              data-testid="virtual-shop-intro-hint"
              className="text-xs text-slate-500 leading-relaxed"
            >
              {cases.length > 0 ? "橫向滑動切換展櫃，點擊粉紅圓點查看詳情" : "資料包匯入後將即時顯示全部展櫃"}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="virtual-shop-more-info-btn"
                onClick={() => setMoreInfoOpen((v) => !v)}
                aria-expanded={moreInfoOpen}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap bg-[#D81B60] hover:bg-[#C2185B] text-white shadow-sm transition-colors cursor-pointer"
              >
                <span>更多資訊...</span>
                <span className="text-[10px] leading-none" aria-hidden="true">
                  {moreInfoOpen ? "▲" : "▼"}
                </span>
              </button>
              <button
                type="button"
                data-testid="virtual-shop-enter-showcase-btn"
                onClick={handleEnterShowcase}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap bg-pink-600 hover:bg-pink-700 text-white shadow-sm transition-colors cursor-pointer"
              >
                <span>進入展櫃</span>
                <ArrowDown className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        </section>

        {/* 「更多資訊...」展開四條粉紅連結卡與 QR code */}
        {moreInfoOpen && (
          <section data-testid="virtual-shop-more-info-panel" className="space-y-3">
            <div className="rounded-2xl bg-white border border-slate-200/85 shadow-md p-4 space-y-2.5">
              {MORE_INFO_LINKS.map((link) => (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-[#FCE8F0] hover:bg-[#F9D8E6] transition-colors"
                >
                  <span className="text-sm font-extrabold text-slate-900">{link.label}</span>
                  <ArrowUpRight className="w-4 h-4 text-[#D81B60] shrink-0" />
                </a>
              ))}

              <div className="pt-4 pb-1 flex flex-col items-center text-center space-y-2.5">
                <a
                  href="https://hongxcollections.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="前往 hongxcollections.com"
                  className="inline-block p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm hover:border-[#F4A7C3] transition-colors"
                >
                  <QRCodeSVG
                    value="https://hongxcollections.com/"
                    size={168}
                    fgColor="#191D38"
                    bgColor="#ffffff"
                    level="M"
                  />
                </a>
                <p className="text-sm font-extrabold text-slate-900">
                  掃碼去 hongxcollections.com
                </p>
                <p className="text-xs text-slate-500 leading-relaxed max-w-xs">
                  舖面／Facebook 貼呢個 QR code，客人掃一掃就入到網站。虛擬店搬入網站之後，會換做虛擬店嘅正式連結。
                </p>
              </div>
            </div>
          </section>
        )}

        {/* 熱門貨品 Top 10（跨全部展櫃按瀏覽次數排名，只於虛擬商店頁內顯示；無瀏覽時隱藏） */}
        {!filterActive && hotItems.length > 0 && (
          <section
            data-testid="virtual-shop-hot-items-section"
            className="rounded-2xl bg-white border border-slate-200/90 shadow-sm p-3.5 space-y-2.5 min-w-0 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Flame className="w-4 h-4 text-[#D81B60] shrink-0" />
                <h2 className="text-sm font-extrabold text-slate-900 truncate">熱門貨品</h2>
                <span className="px-1.5 py-0.5 rounded-full bg-pink-50 text-[#D81B60] text-[10px] font-extrabold shrink-0">
                  Top {hotItems.length}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 shrink-0">橫向滑動</span>
            </div>

            <div
              data-testid="virtual-shop-hot-items-strip"
              className="flex gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1"
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {hotItems.map((entry, idx) => {
                const { item: it, caseIndex, caseTitle, caseWideImageUrl } = entry;
                const rank = idx + 1;
                const thumbUrl = it.thumbnailUrl || it.photos?.[0]?.photoUrl || null;
                const rankBadgeCls =
                  rank === 1
                    ? "bg-amber-400 text-slate-950"
                    : rank === 2
                      ? "bg-slate-200 text-slate-900"
                      : rank === 3
                        ? "bg-orange-300 text-slate-950"
                        : "bg-slate-900/80 text-white";
                const priceText = formatPriceShort(it);
                const openHotItem = () => {
                  if (caseIndex >= 0 && caseIndex !== caseIdx) {
                    setCaseIdx(caseIndex);
                  }
                  setHighlightedItemId(it.id);
                  if (thumbUrl) prefetchImageUrl(thumbUrl, true);
                  detailOpenSeqRef.current += 1;
                  setDetailItem({
                    item: it,
                    caseTitle,
                    openSeq: detailOpenSeqRef.current,
                  });
                };
                return (
                  <div
                    key={it.id}
                    data-testid={`hot-item-card-wrap-${it.id}`}
                    data-rank={rank}
                    className="relative snap-start shrink-0 w-[138px] sm:w-[152px] rounded-xl bg-white border border-slate-200/90 hover:border-[#D81B60]/50 shadow-xs overflow-hidden transition-colors flex flex-col"
                  >
                    {/* 卡片本體按鈕（與分享按鈕為兄弟節點，無巢狀 button，鍵盤可獨立 focus 與啟動） */}
                    <button
                      type="button"
                      data-testid={`hot-item-card-${it.id}`}
                      data-rank={rank}
                      aria-label={`查看熱門貨品 #${rank} ${it.name}`}
                      onClick={openHotItem}
                      className="absolute inset-0 z-10 rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D81B60] focus-visible:ring-inset"
                    />

                    {/* 收藏心心按鈕（右上角，已售時向左移避開已售標示，絕不遮擋左上 NEW/#rank、左下特價、右下分享） */}
                    <button
                      type="button"
                      data-testid={`hot-item-fav-btn-${it.id}`}
                      aria-label={favoriteItemIds.has(it.id) ? "取消收藏" : "收藏此貨品"}
                      aria-pressed={favoriteItemIds.has(it.id)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleFavorite(it.id);
                      }}
                      className={`absolute top-1.5 ${
                        it.status === "sold" ? "right-11" : "right-1.5"
                      } z-20 w-7 h-7 rounded-full flex items-center justify-center shadow-sm border transition-all cursor-pointer active:scale-95 ${
                        favoriteItemIds.has(it.id)
                          ? "bg-white/95 border-pink-300 text-[#EC3B83]"
                          : "bg-white/85 hover:bg-white border-slate-200/80 text-slate-500 hover:text-[#EC3B83]"
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${favoriteItemIds.has(it.id) ? "fill-current" : ""}`}
                      />
                    </button>

                    <div className="relative aspect-square w-full bg-slate-100 overflow-hidden pointer-events-none">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={it.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                          draggable={false}
                        />
                      ) : caseWideImageUrl ? (
                        <CabinetCropPreview
                          crop={{
                            wideImageUrl: caseWideImageUrl,
                            dotX: it.dotX,
                            dotY: it.dotY,
                            boxX: it.boxX,
                            boxY: it.boxY,
                            boxW: it.boxW,
                            boxH: it.boxH,
                          }}
                          alt={it.name}
                        />
                      ) : null}

                      <div className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1 pointer-events-none">
                        {isWithinNewBadgeWindow(it.createdAt) && (
                          <span
                            data-testid={`hot-item-new-badge-${it.id}`}
                            className="inline-flex items-center justify-center h-5 px-2 rounded-full bg-[#EC3B83] text-white text-[9px] font-extrabold tracking-wide leading-none shadow-sm"
                          >
                            NEW
                          </span>
                        )}
                        <span
                          data-testid={`hot-item-rank-${it.id}`}
                          className={`inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[10px] font-extrabold leading-none shadow-sm ${rankBadgeCls}`}
                        >
                          #{rank}
                        </span>
                      </div>

                      {it.status === "sold" && (
                        <span className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-full bg-slate-900/75 text-white text-[9px] font-bold">
                          已售
                        </span>
                      )}

                      {isItemOnSale(it) && (
                        <span
                          data-testid={`hot-item-sale-badge-${it.id}`}
                          className="absolute bottom-1.5 left-1.5 z-10 inline-flex items-center justify-center h-5 px-2 rounded-full bg-gradient-to-r from-[#EF4444] to-[#F97316] text-white text-[9px] font-extrabold tracking-wide leading-none shadow-sm pointer-events-none"
                        >
                          特價
                        </span>
                      )}

                      {/* 相片右下角分享按鈕：重用詳情同款 VirtualShopItemShareMenu，完全隔離卡片點擊 */}
                      <div
                        className="absolute bottom-1.5 right-1.5 z-20 pointer-events-auto"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <VirtualShopItemShareMenu
                          merchantUserId={shop.merchantUserId}
                          itemId={it.id}
                          itemName={it.name}
                          priceLabel={priceText}
                          photoUrl={thumbUrl}
                          iconOnly
                          testId={`hot-item-share-btn-${it.id}`}
                          ariaLabel={`分享 ${it.name}`}
                          buttonClassName="flex items-center justify-center w-7 h-7 rounded-full bg-white/95 hover:bg-amber-50 text-amber-700 border border-amber-200/90 shadow-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D81B60]"
                        />
                      </div>
                    </div>

                    <div className="p-2 flex-1 flex flex-col justify-between gap-1 min-w-0 pointer-events-none">
                      <p
                        data-testid={`hot-item-name-${it.id}`}
                        className="text-[11px] font-bold text-slate-900 line-clamp-2 leading-snug"
                      >
                        {it.name}
                      </p>
                      <div className="space-y-0.5 min-w-0">
                        <p
                          data-testid={`hot-item-price-${it.id}`}
                          className="text-xs font-extrabold text-[#D81B60] truncate flex items-baseline gap-1"
                        >
                          {isItemOnSale(it) ? (
                            <>
                              <span className="text-[#EA580C]">${it.salePrice!.toLocaleString()}</span>
                              {it.price != null && it.price > it.salePrice! && (
                                <span className="text-[10px] font-medium text-slate-400 line-through">
                                  ${it.price.toLocaleString()}
                                </span>
                              )}
                            </>
                          ) : (
                            <span>{priceText}</span>
                          )}
                        </p>
                        <p
                          data-testid={`hot-item-views-${it.id}`}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 tabular-nums"
                        >
                          <Eye className="w-3 h-3 shrink-0" />
                          <span>瀏覽 {Number(it.viewCount ?? 0).toLocaleString()}</span>
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 搜尋列 + 價錢排序 */}
        <section ref={showcaseSectionRef} className="space-y-3 scroll-mt-16">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="virtual-shop-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋：馬鈔 / 龍銀 / 熊貓…"
                className="w-full pl-9 pr-8 py-2 text-sm outline-none"
                style={{
                  background: "#fff",
                  border: "1px solid #E5E5E5",
                  borderRadius: "12px",
                }}
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  data-testid="virtual-shop-search-clear"
                  aria-label="清除搜尋"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="px-3 py-2 text-xs font-semibold text-slate-700 outline-none cursor-pointer"
              style={{
                background: "#fff",
                border: "1px solid #E5E5E5",
                borderRadius: "12px",
              }}
              aria-label="價錢排序"
            >
              <option value="default">排序：預設編號</option>
              <option value="price_asc">價錢：由低至高</option>
              <option value="price_desc">價錢：由高至低</option>
            </select>
          </div>

          {/* 跨展櫃中文複合搜尋結果（當輸入搜尋詞時即時顯示全部展櫃及未分配貨品之排名結果） */}
          {filterActive && (
            <div
              id="shop-results" data-testid="virtual-shop-search-results"
              className="rounded-2xl bg-white border border-pink-200/90 shadow-sm p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-slate-800">
                  {selectedCategory !== "全部類別" ? `${selectedCategory} · 全店結果` : quickFilter === "sale" ? "特價 · 全店結果" : quickFilter === "new" ? "NEW 新貨 · 全店結果" : quickFilter === "editor" ? "小編推介 · 全店結果" : "全店搜尋結果"}（{crossCabinetSearchResults.length} 件）
                </p>
                <button type="button" onClick={clearAllFilters} className="shrink-0 rounded-full bg-pink-600 px-3 py-1.5 text-[12px] font-bold text-white">清除篩選 ✕</button>
              </div>
              {crossCabinetSearchResults.length === 0 ? (
                <p
                  data-testid="virtual-shop-search-empty"
                  className="text-center text-xs text-slate-400 py-3"
                >
                  找不到符合條件的貨品，請清除篩選或者問店主
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {crossCabinetSearchResults.map(({ item: it, caseIndex: cIdx, caseTitle: cTitle }) => {
                    const isSold = it.status === "sold";
                    const isNewItem = isWithinNewBadgeWindow(it.createdAt);
                    const thumb = it.thumbnailUrl || it.photos?.[0]?.photoUrl || null;
                    return (
                      <div
                        key={it.id}
                        className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 hover:border-pink-400 hover:bg-pink-50/40 transition-colors"
                      >
                      <button
                        type="button"
                        data-testid={`search-result-item-${it.id}`}
                        onClick={() => {
                          if (cIdx !== null) {
                            setCaseIdx(cIdx);
                            setHighlightedItemId(it.id);
                          }
                          detailOpenSeqRef.current += 1;
                          setDetailItem({
                            item: it,
                            caseTitle: cTitle,
                            openSeq: detailOpenSeqRef.current,
                          });
                        }}
                        className="flex items-center justify-between gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                      >
                        {thumb && (
                          <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-slate-200 shrink-0 border border-slate-200">
                            <img
                              src={thumb}
                              alt={it.name}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                            {isNewItem && (
                              <span
                                data-testid={`search-item-new-badge-${it.id}`}
                                className="absolute top-0.5 left-0.5 z-10 px-1.5 py-[1px] rounded-full bg-[#EC3B83] text-white text-[8px] font-extrabold tracking-wide leading-tight shadow-sm"
                              >
                                NEW
                              </span>
                            )}
                            {isItemOnSale(it) && (
                              <span
                                data-testid={`search-item-sale-badge-${it.id}`}
                                className="absolute bottom-0.5 left-0.5 z-10 px-1.5 py-[1px] rounded-full bg-gradient-to-r from-[#EF4444] to-[#F97316] text-white text-[8px] font-extrabold tracking-wide leading-tight shadow-sm"
                              >
                                特價
                              </span>
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                            {isNewItem && !thumb && (
                              <span
                                data-testid={`search-item-new-badge-${it.id}`}
                                className="inline-flex items-center px-1.5 py-px rounded-full bg-[#EC3B83] text-white text-[9px] font-extrabold tracking-wide leading-tight shrink-0"
                              >
                                NEW
                              </span>
                            )}
                            {isItemOnSale(it) && !thumb && (
                              <span
                                data-testid={`search-item-sale-badge-${it.id}`}
                                className="inline-flex items-center px-1.5 py-px rounded-full bg-gradient-to-r from-[#EF4444] to-[#F97316] text-white text-[9px] font-extrabold tracking-wide leading-tight shrink-0"
                              >
                                特價
                              </span>
                            )}
                            <span className="inline-flex items-center px-1.5 py-px rounded bg-pink-100 text-pink-700 text-[10px] font-bold shrink-0">
                              {cIdx !== null ? `${caseShortName(cases[cIdx]?.title, cIdx)} · #${it.itemNumber}` : "未分配展櫃"}
                            </span>
                            {isSold && (
                              <span className="text-[10px] font-bold text-gray-400">已售</span>
                            )}
                          </div>
                          <p className="whitespace-pre-line text-xs font-semibold text-slate-800">{it.name}</p>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          {isItemOnSale(it) ? (
                            <div className="flex flex-col items-end">
                              <span className="text-xs font-extrabold text-[#EA580C]">
                                ${it.salePrice!.toLocaleString()}
                              </span>
                              {it.price != null && it.price > it.salePrice! && (
                                <span className="text-[10px] text-slate-400 line-through">
                                  ${it.price.toLocaleString()}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-bold text-slate-900">
                              {formatPriceShort(it)}
                            </span>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        data-testid={`search-item-fav-btn-${it.id}`}
                        aria-label={favoriteItemIds.has(it.id) ? "取消收藏" : "收藏此貨品"}
                        aria-pressed={favoriteItemIds.has(it.id)}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleFavorite(it.id);
                        }}
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border transition-colors cursor-pointer ${
                          favoriteItemIds.has(it.id)
                            ? "bg-pink-50 border-pink-300 text-[#EC3B83]"
                            : "bg-white border-slate-200 text-slate-400 hover:text-[#EC3B83]"
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${favoriteItemIds.has(it.id) ? "fill-current" : ""}`} />
                      </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 尚未匯入資料包時的乾淨待匯入狀態（不虛構任何貨品與價錢） */}
          {cases.length === 0 ? (
            <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center space-y-2">
              <Store className="w-10 h-10 text-slate-300 mx-auto" />
              <h2 className="text-sm font-bold text-slate-800">展櫃資料待匯入</h2>
              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                「{shop.shopName}」虛擬商店已開通並完成系統架設，待匯入 virtual-shop-import.zip 資料包後即會呈現全部展櫃、實物相片與標註圓點。
              </p>
            </div>
          ) : currentCase ? (
            <div className="space-y-3">
              {/* 展櫃快速切換 Tabs（橫向捲動，隱藏捲動條，預留上方 pt-3.5 令新展櫃 NEW icon 不被容器裁切，保留原有白圓黑字數量 badge） */}
              <div
                ref={caseTabsRef}
                data-testid="cabinet-tabs-strip"
                className="relative flex flex-wrap items-center gap-1.5 pt-3.5 pb-1"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
                {caseGroupTabs.map((tab, idx) => {
                const c = tab.entries[0].caseObj;
                const tabItemCount = tab.entries.reduce((sum, e) => sum + e.caseObj.items.length, 0);
                const tabAllClosed = tab.entries.every(e => e.caseObj.isOpen === false);
                  const isActive = tab.entries.some(e => e.index === caseIdx);
                  const tabLabel = tab.groupName ? groupTabLabel(tab.groupName, tab.entries.map((e) => ({ title: e.caseObj.title, index: e.index }))) : caseDisplayName(c.title, tab.entries[0].index);
                  const isNewCase = tab.entries.some(e => isWithinNewBadgeWindow(e.caseObj.createdAt));
                  return (
                    <button
                      key={c.id}
                      ref={(el) => {
                        caseTabBtnRefs.current[idx] = el;
                      }}
                      type="button"
                      data-testid={`cabinet-tab-${tab.groupName ? `group-${tab.groupName}` : c.id}`} data-group-name={tab.groupName ?? ""}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => setCaseIdx(tab.entries[0].index)}
                      className={`relative inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                        isActive
                          ? "bg-[#D81B60] text-white shadow-sm"
                          : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {isNewCase && (
                        <span
                          data-testid={`cabinet-tab-new-badge-${c.id}`}
                          className="absolute -top-2.5 left-2 z-10 inline-flex items-center px-1.5 py-[1px] rounded-full bg-[#EC3B83] text-white text-[8px] font-extrabold tracking-wide leading-tight shadow-sm pointer-events-none"
                        >
                          NEW
                        </span>
                      )}
                      <span className="max-w-[140px] truncate">{tabLabel}</span>
                      {tabAllClosed && (
                        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                          更新中
                        </span>
                      )}
                      <span
                        data-testid={`cabinet-tab-badge-${c.id}`}
                        className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-white text-black text-[11px] font-bold leading-none tabular-nums shrink-0 ${
                          isActive
                            ? "shadow-xs ring-1 ring-black/10"
                            : "border border-slate-300 shadow-xs"
                        }`}
                      >
                        {tabItemCount}
                      </span>
                    </button>
                  );
                })}
              </div>

            {isStackedGroupView && activeCaseGroupTab && currentCase ? (
                <div data-testid="cabinet-group-stack" data-group-name={activeCaseGroupTab.groupName ?? ""} className="space-y-2.5">
                  {/* 框外固定：目前櫃標題列 */}
                  {renderCaseCard(currentCase, caseIdx, true, "header")}
                  <div className="flex items-center justify-between px-1 text-[11px] font-bold text-slate-500">
                    <span>{normalizeDisplayText(activeCaseGroupTab.groupName)} · 第 {activeCaseGroupTab.entries.findIndex(entry => entry.index === caseIdx) + 1}/{activeCaseGroupTab.entries.length} 櫃</span>
                    <span className="flex items-center gap-1.5">
                      <span>框內上下拉睇其他櫃</span>
                      {activeCaseGroupTab.entries.map(entry => (
                        <button key={entry.caseObj.id} type="button" aria-label={entry.caseObj.title} onClick={() => setCaseIdx(entry.index)} className={entry.index === caseIdx ? "h-2 w-5 rounded-full bg-[#D81B60] transition-all" : "h-2 w-2 rounded-full bg-slate-300 transition-all"} />
                      ))}
                    </span>
                  </div>
                  {/* 櫃相框：固定高度，組內櫃相連圓點喺框入面上下拉；overscroll 隔離，唔帶住成頁碌 */}
                  <div ref={groupFrameRef} data-testid="cabinet-group-frame" onScroll={handleGroupFrameScroll} onPointerDown={() => { groupFrameProgrammaticRef.current = null; }} onWheel={() => { groupFrameProgrammaticRef.current = null; }} className="snap-y snap-proximity space-y-4 overflow-y-auto overscroll-contain rounded-2xl [-webkit-overflow-scrolling:touch] [scrollbar-width:thin]" style={{ height: "clamp(380px, 68dvh, 760px)" }}>
                    {activeCaseGroupTab.entries.map(entry => (
                      <div key={entry.caseObj.id} ref={el => { groupSectionRefs.current[entry.index] = el; }} data-testid={`cabinet-group-section-${entry.caseObj.id}`} className="snap-start space-y-2.5">
                        {renderCaseCard(entry.caseObj, entry.index, true, "photo")}
                        {/* 框內：櫃相下面即刻列曬呢個櫃全部編號/名/價錢，撳標籤直接開詳情 */}
                        {renderCaseCard(entry.caseObj, entry.index, true, "labels", true)}
                      </div>
                    ))}
                  </div>
                </div>
              ) : currentCase ? renderCaseCard(currentCase, caseIdx, false) : null}
            </div>
          ) : null}

          {/* 搜尋命中無展櫃貨品時顯示（不擅自放入任何展櫃） */}
          {matchingUnassignedItems.length > 0 && (
            <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-3 space-y-2">
              <p className="text-xs font-bold text-slate-700">搜尋結果（暫未分配展櫃）</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {matchingUnassignedItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      detailOpenSeqRef.current += 1;
                      setDetailItem({ item: it, caseTitle: "暫未分配展櫃", openSeq: detailOpenSeqRef.current });
                    }}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50/70 hover:border-pink-300 text-left cursor-pointer"
                  >
                    <span className="whitespace-pre-line text-xs font-semibold text-slate-800">{it.name}</span>
                    <span className="text-xs font-bold text-slate-900 shrink-0">{formatPriceShort(it)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 存貨提示（依規格保留） */}
        <footer className="rounded-xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2.5 text-center">
          <p className="text-xs font-medium text-amber-900">
            {shop.stockNotice || "所有貨品以店內存貨為準，來店前請先網上查詢確認。"}
          </p>
        </footer>
      </div>

      {/* 右下粉紅「查詢清單」浮動掣連數量（位於 BottomNav 上方安全距離，不遮擋「進入展櫃」與底部內容） */}
      <button
        type="button"
        data-testid="virtual-shop-floating-inquiry-btn"
        onClick={() => setInquiryOpen(true)}
        className="fixed right-3 bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))] z-40 inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full opacity-95 bg-[#D81B60] hover:bg-[#C2185B] text-white text-xs sm:text-sm font-extrabold whitespace-nowrap shadow-[0_6px_20px_rgba(216,27,96,0.42)] transition-transform active:scale-95 cursor-pointer"
        aria-label={`開啟查詢清單（目前 ${inquiryIds.length} 件）`}
      >
        <span>查詢清單</span>
        <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-white text-[#D81B60] text-[11px] sm:text-xs font-extrabold inline-flex items-center justify-center tabular-nums">
          {inquiryIds.length}
        </span>
      </button>

      {/* 貨品詳情底層彈窗 */}
      {detailItem && (() => {
        const liveItem = allItems.find((x) => x.id === detailItem.item.id) ?? detailItem.item;
        return (
          <ItemDetailSheet
            item={liveItem}
            caseTitle={detailItem.caseTitle}
            caseWideImageUrl={
              liveItem.caseId != null
                ? cases.find((c) => c.id === liveItem.caseId)?.wideImageUrl ?? null
                : null
            }
            joaPhotoUrl={joaPhotoUrl}
            shop={shop}
            prefetchedDetail={caseDetailsQuery.data?.[liveItem.id] ?? null}
            guestToken={guestToken}
            canManagePhotos={canManageShop}
        joaSettings={joaSettings}
        onSaveJoaSettings={handleSaveJoaSettings}
        savingJoaSettings={updateJoaPresetSettingsMut.isPending}
            promoTasks={promoQueueTasks}
            onPromoCreated={() => {
              void promoQueueQuery.refetch();
            }}
            openSessionKey={detailItem.openSeq}
            onViewCountUpdated={(itemId, nextCount) => {
              setDetailItem((prev) =>
                prev && prev.item.id === itemId
                  ? { ...prev, item: { ...prev.item, viewCount: nextCount } }
                  : prev
              );
              trpcUtils.virtualShop.getShopData.setData(shopQueryInput, (old) => {
                if (!old) return old;
                return {
                  ...old,
                  cases: old.cases.map((c) => ({
                    ...c,
                    items: c.items.map((it) =>
                      it.id === itemId ? { ...it, viewCount: nextCount } : it
                    ),
                  })),
                  unassignedItems: old.unassignedItems.map((it) =>
                    it.id === itemId ? { ...it, viewCount: nextCount } : it
                  ),
                };
              });
            }}
            onItemManaged={({ photos, itemPatch, videoPatch }) => {
              if (itemPatch || videoPatch) {
                setDetailItem((prev) =>
                  prev && prev.item.id === liveItem.id
                    ? {
                        ...prev,
                        item: {
                          ...prev.item,
                          ...(itemPatch ?? {}),
                          ...(videoPatch ?? {}),
                        },
                      }
                    : prev
                );
                void trpcUtils.virtualShop.getShopData.invalidate();
              }
              if (photos || videoPatch) {
                void trpcUtils.virtualShop.getItemDetail.invalidate({ itemId: liveItem.id });
                if (liveItem.caseId != null) {
                  void trpcUtils.virtualShop.getCaseItemDetails.invalidate({
                    caseId: liveItem.caseId,
                  });
                }
              }
            }}
            onItemDeleted={(deletedItemId) => {
              setInquiryIds((prev) => prev.filter((id) => id !== deletedItemId));
              setDetailItem(null);
              void trpcUtils.virtualShop.getShopData.invalidate();
              void trpcUtils.virtualShop.getCaseItemDetails.invalidate();
              void trpcUtils.virtualShop.listFavorites.invalidate();
              void promoQueueQuery.refetch();
            }}
            inInquiry={inquiryIds.includes(liveItem.id)}
            onToggleInquiry={() => toggleInquiry(liveItem.id)}
            isFavorited={favoriteItemIds.has(liveItem.id)}
            onToggleFavorite={() => void handleToggleFavorite(liveItem.id)}
            onClose={() => setDetailItem(null)}
          />
        );
      })()}

      {/* 查詢清單底層彈窗 */}
      {inquiryOpen && (
        <InquiryListSheet
          items={inquiryItems}
          caseTitleById={caseTitleById}
          shop={shop}
          onRemove={(id) => setInquiryIds((prev) => prev.filter((x) => x !== id))}
          onClear={() => setInquiryIds([])}
          onClose={() => setInquiryOpen(false)}
        />
      )}

      {/* 商戶／超級管理員：訪客通行連結管理底層彈窗 */}
      {canManageShop && guestLinksOpen && (
        <VirtualShopGuestLinksSheet
          shopId={shop.id}
          shopName={shop.shopName}
          onClose={() => setGuestLinksOpen(false)}
        />
      )}

      {/* 商戶／超級管理員：封面圖管理底層彈窗 */}
      {canManageShop && coverManagerOpen && (
        <CoverManagerSheet
          shopId={shop.id}
          covers={safeArray(covers)}
          onUpdated={() => {
            void trpcUtils.virtualShop.getShopData.invalidate();
          }}
          onClose={() => setCoverManagerOpen(false)}
        />
      )}

      {/* 商戶／超級管理員：展櫃加點新增貨品底層彈窗 */}
      {canManageShop && pendingDot && (
        <AddDotItemSheet
          caseId={pendingDot.caseId}
          caseTitle={pendingDot.caseTitle}
          dotX={pendingDot.dotX}
          dotY={pendingDot.dotY}
          onCreated={(meta) => {
            setPendingDot(null);
            void trpcUtils.virtualShop.getShopData.invalidate();
            void trpcUtils.virtualShop.getCaseItemDetails.invalidate();
            if (meta?.pendingBackgroundAi) {
              setTimeout(() => {
                void trpcUtils.virtualShop.getShopData.invalidate();
                void trpcUtils.virtualShop.getCaseItemDetails.invalidate();
              }, 10_000);
            }
          }}
          onClose={() => setPendingDot(null)}
        />
      )}

      {/* 商戶／超級管理員：限時優惠排程列表底層彈窗 */}
      {canManageShop && promoQueueOpen && (
        <PromoQueueListSheet
          tasks={promoQueueTasks}
          isLoading={promoQueueQuery.isLoading || promoQueueQuery.isFetching}
          isError={promoQueueQuery.isError}
          errorMessage={promoQueueQuery.error?.message}
          onRetry={() => {
            void promoQueueQuery.refetch();
          }}
          onClose={() => setPromoQueueOpen(false)}
        />
      )}

      {/* 商戶／超級管理員：數據報告圖表底層彈窗 */}
      {canManageShop && analyticsOpen && (
        <VirtualShopAnalyticsSheet
          shopId={shop.id}
          shopName={shop.shopName}
          onClose={() => setAnalyticsOpen(false)}
        />
      )}

      {/* 登入會員：收藏清單底層彈窗 */}
      {user && !isGuestMode && favoritesOpen && (
        <VirtualShopFavoritesSheet
          items={favoriteItems}
          onSelectItem={(itemId) => {
            const target = allItems.find((x) => x.id === itemId);
            if (!target) return;
            const cIdx = cases.findIndex((c) => c.id === target.caseId);
            if (cIdx >= 0) setCaseIdx(cIdx);
            const cTitle = cIdx >= 0 ? cases[cIdx].title : "未分配展櫃";
            detailOpenSeqRef.current += 1;
            setDetailItem({ item: target, caseTitle: cTitle, openSeq: detailOpenSeqRef.current });
          }}
          onRemoveFavorite={(itemId) => void handleToggleFavorite(itemId)}
          onClose={() => setFavoritesOpen(false)}
        />
      )}

      {/* 訪客點收藏心心：免費註冊／登入提示彈窗（保留 returnUrl） */}
      {favPromptReturnUrl && (
        <FavoriteAuthPromptSheet
          returnUrl={favPromptReturnUrl}
          onNavigate={(path) => navigate(path)}
          onClose={() => setFavPromptReturnUrl(null)}
        />
      )}

      {hiddenItemNoticeOpen && (
        <VirtualShopHiddenItemNotice onClose={() => setHiddenItemNoticeOpen(false)} />
      )}

      {/* 分享虛擬商店底層彈窗（含封面選擇與專屬 OG 連結） */}
      {shareSheetOpen && (
        <VirtualShopShareSheet
          shop={shop}
          covers={safeArray(covers)}
          onClose={() => setShareSheetOpen(false)}
        />
      )}

      {/* 商戶／超級管理員：展櫃名稱及排序管理底層彈窗 */}
      {canManageShop && cabinetManagerOpen && cases.length > 0 && (
        <CabinetManagerSheet
          shopId={shop.id}
          cases={cases}
          onSaved={(updatedCases) => {
            const activeCaseId = currentCase?.id;
            if (activeCaseId != null) {
              const nextIdx = updatedCases.findIndex((u) => u.id === activeCaseId);
              if (nextIdx >= 0) setCaseIdx(nextIdx);
            }
            void trpcUtils.virtualShop.getShopData.invalidate();
          }}
          onCreated={() => {
            const nextIdx = cases.length;
            setCaseIdx(nextIdx);
            void trpcUtils.virtualShop.getShopData.invalidate();
          }}
          onDeleted={(deletedCaseId, deletedItemIds) => {
            if (deletedItemIds.length > 0) {
              const delSet = new Set(deletedItemIds);
              setInquiryIds((prev) => prev.filter((id) => !delSet.has(id)));
              setDetailItem((prev) => (prev && delSet.has(prev.item.id) ? null : prev));
            }
            if (currentCase?.id === deletedCaseId) {
              setCaseIdx(0);
            }
            void trpcUtils.virtualShop.getShopData.invalidate();
            void trpcUtils.virtualShop.listFavorites.invalidate();
          }}
          onClose={() => setCabinetManagerOpen(false)}
        />
      )}
    </div>
  );
}
