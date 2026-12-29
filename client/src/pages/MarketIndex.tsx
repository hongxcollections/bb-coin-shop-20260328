import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import Header from "@/components/Header";
import MarketIndexPriceTrend from "@/components/MarketIndexPriceTrend";
import { Link } from "wouter";
import { toast } from "sonner";
import { Bookmark, BookmarkCheck, Image as ImageIcon, Search, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  addMarketIndexFavorite,
  createMarketIndexFavorite,
  dismissMarketIndexFavoriteDealUpdates,
  formatMarketIndexTrialExpiry,
  getDefaultMarketIndexScores,
  getDefaultMarketIndexVarietySelection,
  getMarketIndexFavoriteDealUpdates,
  marketIndexTrialMessage,  
  hasSelectedMarketIndexSubVarieties,
  hasMarketIndexResults,
  hasNewMarketIndexDeals,
  MARKET_INDEX_EMPTY_RESULTS_HINT,
  MARKET_INDEX_YEAR3_VARIETIES,
  MARKET_INDEX_SCORE_FILTER_OPTIONS,
  expandMarketIndexScoreSelections,
  marketIndexSubscriptionClickAction,
  marketIndexSubscriptionLoginHref,
  marketIndexFavoriteId,
  marketIndexFavoriteStorageKey,
  marketIndexYear3VarietyLabel,
  MARKET_INDEX_YEAR8_VARIETIES,
  MARKET_INDEX_YEAR9_VARIETIES, MARKET_INDEX_YEAR10_VARIETIES,  MARKET_INDEX_SUN_VARIETIES,MARKET_INDEX_JUNK21_VARIETIES,MARKET_INDEX_JUNK22_VARIETIES,MARKET_INDEX_JUNK23_VARIETIES,MARKET_INDEX_TOOLS_DEFAULT_EXPANDED,
  marketIndexToolsToggleLabel,
  normalizeMarketIndexFilters,
  parseMarketIndexSearch,
  readMarketIndexFavorites,
  removeMarketIndexFavorite,
  markMarketIndexFavoriteViewed,
  writeMarketIndexFavorites,
  type MarketIndexFavorite,
  type MarketIndexFilters,
  type MarketIndexSnapshot,
} from "@/lib/marketIndexEnhancements";
import {
  createMarketIndexShareImage,
  getMarketIndexShareQrUrl,
} from "@/lib/marketIndexShareImage";
import {
  photoViewerDistance,
  photoViewerImageSource,
  photoViewerNextIndex,
  photoViewerScale,
  photoViewerSwipeDirection,
  type PhotoViewerGesture,
} from "@/lib/marketIndexPhotoViewer";
import {
  hasPendingMarketIndexConfirmation,
  marketIndexSubscriptionEntryStep,
  pendingMarketIndexOrderToCancel,
} from "@/lib/marketIndexSubscriptionFlow";
// @ts-ignore JSON data file
import rawData from "@/data/marketIndexData.json"; import rawSun from "@/data/marketIndexSun.json";
// @ts-ignore JSON data file
import rawYear8 from "@/data/marketIndexYear8.json";
// @ts-ignore JSON data file
import rawYear9 from "@/data/marketIndexYear9.json";
// @ts-ignore JSON data file
import rawYear3Varieties from "../data/marketIndexYear3Varieties.json";
import rawYear10 from "@/data/marketIndexYear10.json";

type Rec = { date: string; house: string; lot: string; variety: string; published_price: string; hammer_hkd: number; url: string; auction?: string; title?: string; auction_name?: string; title_zh?: string; excerpt?: string; photo?: string; photos?: string[]; };
type Grade = { summary: { count: number; median_hkd: number | null; high_hkd: number | null; low_hkd: number | null; yearly_index: Record<string, { avg_hkd: number; index: number; count: number }> | null }; note: string; records: Rec[] };
type DataSet = { item: string; basis: string; grades: Record<string, Grade> };
const data = rawData as unknown as DataSet;
const SUB_VARIETIES = ["袁大頭3年","袁大頭8年","袁大頭9年","袁大頭10年","孫小頭","帆船21年","帆船22年","帆船23年","廣東龍銀"];
const DATA_BY_SUB: Record<string, DataSet> = { "袁大頭3年": data, "袁大頭8年": rawYear8 as unknown as DataSet, "袁大頭9年": rawYear9 as unknown as DataSet, "袁大頭10年": rawYear10 as unknown as DataSet, "孫小頭": rawSun as unknown as DataSet, "帆船21年": {grades:{}} as unknown as DataSet, "帆船22年": {grades:{}} as unknown as DataSet, "帆船23年": {grades:{}} as unknown as DataSet };
const fmt = (n: number | null | undefined) => n == null ? "—" : "HK$" + n.toLocaleString("en-HK");
const VARIETIES = ["機制幣", "紙幣"];
const RATINGS = ["PCGS", "NGC", "公博", "中乾"];
const MARKET_INDEX_CHANGELOG = ["2026-12-29 帆船21年三鳥 XF 紀錄：Heritage #3134 Lot 33099（2026-06-17，PCGS XF45，含佣US$20,740，落槌HK$132,600）補齊4張相及直接lot連結。","2026-12-27 來源連結修正：Heritage成交來源改為直接lot拍品頁，撳連結即見同一lot大相及成交價（例：三鳥Lot33095/33096）。","2026-12-27 資料核實：移除帆船23年44單及廣東龍銀3單不可核實紀錄，按Heritage實際已售清單重建2024-2025帆船23年標準版34單連相，尾7單補相。","2026-12-27 保利第一批：北京保利2026秋拍帆船23年標準版 PCGS AU55 Lot15410 成交RMB1725入庫，落槌HK$1635。","2026-12-27 補2024-2026最近成交第七批：Heritage廣東輔幣同喜敦20單、孫小頭5單、袁大頭9年精髮11單、袁大頭3年7單、袁大頭10年2單入庫。","2026-12-27 補2024-2026最近成交第六批：Heritage帆船23年標準版67單、帆船22年3單、帆船21年三鳥22單、孫小頭22單、袁大頭10年4單、廣東龍銀5單入庫。","2026-12-27 補2024-2026最近成交第五批：Heritage帆船23年標準版2026年18單成交入庫（2026-06至2026-12，含佣除1.22反推落槌）。","2026-12-27 補2024-2026最近成交第四批：袁大頭3年3單、10年3單Stack's Bowers成交入庫；並修正廣東龍銀2025/2024年81單種子未寫入問題。","2026-12-27 補2024-2026最近成交第三批：帆船23年Stack's Bowers成交4單（標準版MS66+ 1單、半精制PL 3單）入庫，含佣除1.2反推落槌港幣。","2026-12-27 補2024-2026最近成交第二批：廣東龍銀2025年42單、2024年39單Stack's Bowers成交入庫，含佣除1.2反推落槌港幣，Details、組拍、宣統及民國輔幣剔除。","2026-12-27 補2024-2026最近成交第一批：廣東龍銀2026年Stack's Bowers成交40單（標準版9/喜敦版5/73反版1/五角2/二角10/一角7/五分6），含佣除1.22反推落槌港幣，Details及組拍剔除。","2026-12-27 新增品種「廣東龍銀」11個版別（標準版(7.2)/喜敦版 Heaton/火珠旋渦版 Swirl/73反版 七錢三分/72反版 七錢二分/三錢六分 五角/一錢四分四厘 二角/七分二厘 一角/三分六厘 五分/廣東壽字壹兩/錯體 Error），PCGS Auction Prices逐頁查齊入庫：標準版46單、喜敦版29單、火珠旋渦版1單、三錢六分五角55單、一錢四分四厘二角24單、七分二厘一角77單、三分六厘五分52單，含佣按年代佣金率反推落槌港幣，Details及八大之外剔除；訂閱彈窗加免費/基本/進階方案對照表（基本HK$88/月、進階HK$188/月，slab識別及新成交提示標明開發中）","2026-12-27 深查入庫 — 用 PCGS Auction Prices 公開成交表查帆船23年標準版（1934 LM-110）同半精制 PL，入庫標準版676單（2011-04至2023-07，PCGS表748單逐頁查齊，剔除Details及八大之外）、半精制3單（Stack's Bowers/Heritage/北京保利/北京誠軒，含佣按年代佣金率反推落槌港幣，保留 Lot 同來源）；其餘版別 PCGS 表冇專屬版別編號、公開含佣價未能核實，留空。","2026-12-27 標籤品種/版式改為品種/版別。","2026-12-27 錯體 Error 版式 — 袁大頭3/8/9/10年、孫小頭、帆船21年、帆船22年各加版式錯體 Error、半精制 PL；帆船23年加標準版、飄帶版、火炬版 Torch、異耳版 Modified ear、美國費城版 Philadelphia Restrike、雲南滇版 Yunnan、幽靈船、一繩版 1 Sail Line、六繩版 6 Sail Lines、錯體 Error、半精制 PL，不再顯示數據更新中；查過去20年八大拍賣行 PCGS 成交，只入可核實紀錄（錯體／半精制／帆船23年各版式入庫單數見成交明細），未有可核實含佣價紀錄嘅版式顯示冇數據，含佣價按年代佣金率反推落槌換港幣。","2026-12-27 未選版式不顯示結果 — 全部品種未選版式時不顯示成交結果，揀咗版式先顯示。","2026-12-27 帆船22年標準版 — 帆船22年加版式標準版，查過去20年八大PCGS成交入庫119單（2013-04至2023-06），含佣價按年代佣金率反推落槌換港幣。","2026-12-27 帆船21年三鳥 — 帆船21年加版式三鳥 Birds，查過去20年八大PCGS成交入庫133單（2011-09至2023-06），含佣價按年代佣金率反推落槌換港幣。","2026-12-27 版式篩選修正 — 修正孫小頭版式篩選結果不吻合（揀其他版式顯示全部普通六角星），現按所選版式正確篩選。","2026-12-27 帆船版式取消 — 帆船21/22/23年版式全部取消，點選顯示數據更新中。","2026-12-27 袁大頭20年成交 — 袁大頭3/8/9/10年重新搜查過去20年八大PCGS成交補入約162單（3年至2011-04、8年至2018-08、9年海南版至2018-08、10年至2017-08），含佣價按年代佣金率反推落槌換港幣。","2026-12-27 品種改名 — 袁大頭品種改名為袁大頭3年、袁大頭8年、袁大頭9年、袁大頭10年。","2026-12-27 孫小頭擴大成交 — 擴大年份來源再查八大成交，孫小頭由27單擴大至271單（2011–2023，普通六角星為主、上五星1單；Stack's Bowers同Heritage公開成交表），含佣價按年代佣金率（20%／19.5%）反推落槌換港幣。全部類別以查過去20年成交為準則。","2026-12-27 孫小頭成交 — 再查八大拍賣行孫小頭（孫中山一元銀幣 Memento Dollar）PCGS 成交，入庫 27 筆（普通六角星 26 筆、上五星 High ★s 1 筆；Stack's Bowers 23 筆、Heritage 4 筆），含佣價按佣金率（20%／19.5%）反推落槌價再換算港幣（USD1=HKD7.8）。","2026-12-27 孫小頭帆船 — 加品種孫小頭（普通六角星、出頭圓、右三花 3Lvs RT、左右三花 3Lvs L/R、日字花/三大O、單日/雙日開 Var Single/Double 日、海南版、八字貝(南京初版)、軍閥 Military Issue、上五星 High ★s、下五星 Low ★s）同帆船21年、帆船22年、帆船23年，品種未有版式按鈕一律顯示數據更新中；查八大拍賣行 PCGS 成交，暫時未有公開可核實落槌價，顯示冇數據。","2026-12-27 Admin 永久使用 — 市場行情訂閱延續到期日加永久使用選項。","2026-12-27 類別、品種/版別及分數選擇 — 類別、品種/版別同分數免費版／基本版只可選一個，進階版可多選；版式點選淺藍底黑字，年份及其他按鈕維持原用顏色；類別、品種/版別、評級、分數四個標籤按免費／基本／進階版自動顯示單選/多選。","2026-12-27 十年大耳版 — 袁大頭10年 10年9像後加版式大耳版 Large Ear。","2026-12-26 軍閥版式 — 袁大頭3年軍阀 Military 改為軍閥 Military Issue；袁大頭8年、九年、十年加版式軍閥 Military Issue。","2026-12-26 大耳版 — 袁大頭3年新疆版後加版式大耳版 Large Ear；袁大頭9年大耳版改為大耳版 Large Ear。", "2026-12-26 袁大頭10年行情 — 開通十年查詢及11個版式（標準版、7點/T點年、豎點年 Vertical 年 CN(名譽品)、六角星 6 Star、方肩章、開口中 Open 中、缺口造 造 Missing Bars、10年8背 Reverse of 1919、10年9像 Type of 1920、(P)八九不離十 5 Dots Type of 1920、(N)八九不離十 BUST OF 1920 REVERSE OF 1919），加入八大拍賣行 PCGS 成交。","2026-12-26 基本版訊息格式 — 改為基本版免費試用至到期日加剩餘日數，整行靠右，剩餘日數閃亮顯示，UAT 與 production 同步。","2026-12-26 基本版訂閱訊息 — 訂閱中有效期與剩餘日數同步最新版式整行靠右顯示，UAT 與 production 一致。","2026-12-26 袁大頭3年版式 — 三角圓後加修肩 Recut、大星 Lg⛤、中星 Med☆，查八大拍賣行 PCGS 成交。","2026-12-26 袁大頭9年行情 — 開通九年查詢及10個版式（精髮 Fine Hair、九精三背、中髮、中髮(小嘉禾)、粗髮、海南版 Hainan、牛口造7點年、缺口造、大肩章、大耳版），加入八大拍賣行 PCGS 成交。",  "2026-12-26 分數選項維持 — 轉換品種/細分時保留用戶之前揀嘅分數，唔自動切換任何分數。",   "2026-12-26 袁大頭8年行情 — 開通八年查詢及11個細分版式，加入八大拍賣行 PCGS MS61-70 落槌價成交。",   "2026-12-26 分數篩選 — 預設任何分數，加入 XF或以下、任何AU分數及 MS61/+-MS69/+ 包 + 分多選。",   "2026-12-26 品種細分預設 — 首次進入行情頁品種細分全部冇預設選項。",   "2026-12-26 新刊物興趣推送 — 加入新刊物興趣設定及推送。",
  "2026-12-26 轉數快付款方式 — 付款頁新增兩個轉數快收款方式。",
  "2026-12-26 功能更新日誌 — 頁底可展開查看歷次市場行情功能更新。",
  "2026-12-26 最高／最低價訂閱解鎖 — 免費版鎖定價位卡可點擊開啟訂閱流程。",
  "2026-12-26 免費版紀錄遮掩 — 鎖定成交不渲染真實標題或價錢，亦不依賴模糊效果。",
  "2026-12-26 基本版試用訊息 — 到期日與剩餘日數整行靠右顯示。",
  "2026-12-26 收藏新成交提示 — 收藏組合有新增成交時顯示單數並可直接查看。",
  "2026-12-26 分享圖 QR 與試用倒數 — 分享圖加入行情頁 QR，試用狀態顯示剩餘日數。",
  "2026-12-25 相片瀏覽器 — 成交明細支援相片切換、滑動及手勢放大。",
  "2026-12-25 試用與訂閱流程 — 加入一次性 30 日基本版試用及付款離開後重設流程。",
  "2026-12-25 走勢分享圖 — 分享 PNG 加入成交走勢、中位線及拍賣來源。",
  "2026-12-25 搜尋與收藏工具 — 加入關鍵字搜尋、收藏查詢、新成交提示及上線清單入口。",
  "2026-12-25 行情結果與篩選 — 加入成交走勢圖，並隱藏沒有成交的結果格。",
  "2026-12-24 成交明細一鍵分享 — 成交紀錄可分享拍品與價格資訊。",
  "2026-12-24 免費與訂閱模式 — 加入最近三年基本版解鎖及訂閱方案流程。",
  "2026-12-24 品種與評級篩選 — 加入袁大頭年份版式、評級及分數篩選。",
  "2026-12-24 市場行情指數 — 上線成交紀錄、價格統計及升跌指數表。",
];

function MarketIndexTrialMessage({ expiresAt }: { expiresAt: Date | string | null | undefined }) {
  const message = marketIndexTrialMessage(true, expiresAt);
  if (!message) return null;
  return (
    <span
      className="mt-2 ml-auto inline-flex w-fit max-w-full flex-nowrap items-center justify-end justify-self-end gap-1 text-right whitespace-nowrap rounded-full border border-green-200 bg-green-50 px-2 py-1 text-[9px] leading-tight font-bold text-green-700 sm:px-3 sm:text-xs"
      aria-label={message.text}
      data-testid="market-index-trial-countdown"
    >
      <span>基本版 免費試用至 {message.expiryDate}</span>
      <span className="market-index-no-data-hint" data-testid="market-index-trial-remaining">{message.remainingText}</span>
    </span>
  );
}

function ChipGroup({ label, options, selected, onToggle, single }: { label: string; options: string[]; selected: string[]; onToggle: (v: string) => void; single?: boolean }) {
  return (
    <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4">
      <div className="text-sm font-bold text-gray-700 mb-2">{label}（{single ? "單選" : "多選"}）</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map(o => {
          const on = selected.includes(o);
          return <button key={o} type="button" aria-pressed={on} onClick={() => onToggle(o)} className={on ? "px-2.5 py-[5px] rounded-full text-[11px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2.5 py-[5px] rounded-full text-[11px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>;
        })}
      </div>
    </div>
  );
}

const YEAR3_VARIETIES = MARKET_INDEX_YEAR3_VARIETIES;
const varietyLabel = marketIndexYear3VarietyLabel;
const YEAR8_VARIETIES = [...MARKET_INDEX_YEAR8_VARIETIES];const YEAR9_VARIETIES = [...MARKET_INDEX_YEAR9_VARIETIES]; const YEAR10_VARIETIES = [...MARKET_INDEX_YEAR10_VARIETIES]; const SUN_VARIETIES = [...MARKET_INDEX_SUN_VARIETIES]; const JUNK21_VARIETIES = [...MARKET_INDEX_JUNK21_VARIETIES]; const JUNK22_VARIETIES = [...MARKET_INDEX_JUNK22_VARIETIES]; const JUNK23_VARIETIES = [...MARKET_INDEX_JUNK23_VARIETIES];
const VARIETIES_BY_SUB: Record<string, string[]> = {
  "袁大頭3年": YEAR3_VARIETIES,
  "袁大頭8年": YEAR8_VARIETIES,  "袁大頭9年": YEAR9_VARIETIES, "袁大頭10年": YEAR10_VARIETIES, "孫小頭": SUN_VARIETIES, "帆船21年": ["三鳥 Birds", "錯體 Error", "半精制 PL"], "帆船22年": ["標準版", "錯體 Error", "半精制 PL"], "帆船23年": JUNK23_VARIETIES, "廣東龍銀": ["標準版(7.2)","喜敦版 Heaton","火珠旋渦版 Swirl","73反版 七錢三分","72反版 七錢二分","三錢六分 五角","一錢四分四厘 二角","七分二厘 一角","三分六厘 五分","廣東壽字壹兩","錯體 Error"],  
};
function describeMarketIndexFilters(filters: MarketIndexFilters): string {
  const subLabel = filters.subVarieties.map((sub) => sub.replace("袁大頭", "")).join("、") || "袁大頭3年";
  const year3Label = filters.subVarieties.includes("袁大頭3年")
    ? filters.year3Varieties.map(varietyLabel).join("、") || "普通版"
    : "";
  const year8Label = filters.subVarieties.includes("袁大頭8年")
    ? filters.year8Varieties?.join("、") || "未選版式"
    : "";
  return [
    filters.categories.join("、") || "機制幣",
    subLabel,
    year3Label,
    year8Label,
    filters.ratings.join("、") || "PCGS",
    filters.scores.join("、") || "任何分數",
  ].filter(Boolean).join(" · ");
}
function year3Dataset(varieties: string[]): DataSet {
  const byGrade: Record<string, Rec[]> = {};
  const seen = new Set<string>();
  const add = (score: string, r: Rec) => { const k = [r.date, r.house, r.lot, r.published_price, r.url].join("|"); if (seen.has(k)) return; seen.add(k); (byGrade[score] = byGrade[score] || []).push(r); };
  for (const variety of varieties) {
    if (variety === "普通版" || variety === "三角圓") {
      for (const [score, g] of Object.entries(data.grades)) for (const r of g.records) if (/三角[圓圆]/.test((r.variety || "") + (r.title || "") + (r.title_zh || "")) === (variety === "三角圓")) add(score, r);
    } else {
      for (const r of (rawYear3Varieties as { records: (Rec & { grade?: string })[] }).records) {
        if (r.variety !== variety) continue;
        const m = (r.grade || "").match(/MS\d+/); if (m) add(m[0], r);
      }
    }
  }
  const grades: Record<string, Grade> = {};
  for (const [score, records] of Object.entries(byGrade)) {
    const vals = records.map(r => r.hammer_hkd).filter((n): n is number => n != null).sort((a, b) => a - b);
    const median = vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2] : Math.round((vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2)) : null;
    grades[score] = { records, summary: { count: records.length, median_hkd: median, high_hkd: vals.length ? vals[vals.length - 1] : null, low_hkd: vals.length ? vals[0] : null, yearly_index: null }, note: "" };
  }
  return { item: "袁大頭3年", basis: data.basis, grades };
}
const HOUSES = ["全部", "Spink", "Stack's Bowers", "Heritage", "北京阿城哥", "上海泓盛", "中國嘉德", "北京誠軒", "北京保利"];
function PhotoViewer({ rec, src, onClose }: { rec: Rec; src?: string; onClose: () => void }) {
  const [scale, setScale] = useState(1); const [tx, setTx] = useState(0); const [ty, setTy] = useState(0);
  const photos = rec.photos?.length ? rec.photos : rec.photo ? [rec.photo] : [];
  const [idx, setIdx] = useState(() => Math.max(0, photos.indexOf(src || rec.photo || "")));
  const [imageFailed, setImageFailed] = useState(false);
  const activePhotoSrc = photoViewerImageSource(photos, idx, src || rec.photo);
  const go = useCallback((direction: number) => {
    if (!photos.length) return;
    setIdx((current) => photoViewerNextIndex(current, direction, photos.length));
    setScale(1);
    setTx(0);
    setTy(0);
  }, [photos.length]);
  const last = useRef<PhotoViewerGesture | null>(null);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight" && photos.length > 1) {
        event.preventDefault();
        go(1);
      } else if (event.key === "ArrowLeft" && photos.length > 1) {
        event.preventDefault();
        go(-1);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [go, onClose, photos.length]);
  useEffect(() => setImageFailed(false), [activePhotoSrc]);
  const handleBackdropClick = (event: React.MouseEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) onClose();
  };
  return (
    <div data-testid="market-index-photo-viewer" className="fixed inset-0 z-[90] bg-black/95 flex flex-col" role="dialog" aria-modal="true" aria-label="拍品相片" onClick={handleBackdropClick}>
      <button type="button" aria-label="關閉相片" onClick={(event) => { event.stopPropagation(); onClose(); }} className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-xl leading-none">✕</button>
      <div className="flex-1 overflow-hidden flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
        onClick={handleBackdropClick}
        onTouchStart={(event) => {
          const distance = photoViewerDistance(event.touches);
          const firstTouch = event.touches[0];
          last.current = distance != null
            ? { kind: "pinch", distance }
            : firstTouch
              ? { kind: "swipe", x: firstTouch.clientX, y: firstTouch.clientY }
              : null;
        }}
        onTouchMove={(event) => {
          if (!last.current) return;
          const distance = photoViewerDistance(event.touches);
          if (distance != null) {
            const previousDistance = last.current.kind === "pinch" ? last.current.distance : 0;
            if (previousDistance > 0 && distance > 0) {
              setScale((current) => photoViewerScale(current, distance / previousDistance));
            }
            last.current = { kind: "pinch", distance };
            return;
          }
          const touch = event.touches[0];
          if (touch && scale > 1 && (last.current.kind === "swipe" || last.current.kind === "pan")) {
            const deltaX = touch.clientX - last.current.x;
            const deltaY = touch.clientY - last.current.y;
            setTx((current) => current + deltaX);
            setTy((current) => current + deltaY);
            last.current = { kind: "pan", x: touch.clientX, y: touch.clientY };
          }
        }}
        onTouchEnd={(event) => {
          const direction = photoViewerSwipeDirection(last.current, event.changedTouches, scale, photos.length);
          last.current = null;
          if (scale <= 1) { setTx(0); setTy(0); }
          if (direction != null) go(direction);
        }}
        onTouchCancel={() => { last.current = null; }}
        onMouseDown={(event) => { last.current = { kind: "mouse", x: event.clientX, y: event.clientY }; }}
        onMouseMove={(event) => {
          if (last.current?.kind === "mouse" && event.buttons === 1 && scale > 1) {
            const deltaX = event.clientX - last.current.x;
            const deltaY = event.clientY - last.current.y;
            setTx((current) => current + deltaX);
            setTy((current) => current + deltaY);
            last.current = { kind: "mouse", x: event.clientX, y: event.clientY };
          }
        }}
        onMouseUp={() => { last.current = null; }}
        onMouseLeave={() => { last.current = null; }}
        onWheel={(event) => setScale((current) => photoViewerScale(current, event.deltaY < 0 ? 1.1 : 0.9))}
        onDoubleClick={() => { if (scale > 1) { setScale(1); setTx(0); setTy(0); } else setScale(2); }}>
        {activePhotoSrc && !imageFailed
          ? <img data-testid="market-index-photo-image" src={activePhotoSrc} alt={rec.title_zh || rec.title || "拍品相片"} draggable={false} onError={() => setImageFailed(true)} className="max-w-full max-h-full object-contain select-none" style={{ transform: "translate(" + tx + "px," + ty + "px) scale(" + scale + ")" }} />
          : <p role="status" data-testid="market-index-photo-error" className="px-6 text-center text-sm text-white/80">{activePhotoSrc ? "相片載入失敗，請切換其他相片或關閉視窗。" : "目前沒有可顯示的相片。"}</p>}
      </div>
      {photos.length > 1 && (<><button type="button" aria-label="上一幅" onClick={(event) => { event.stopPropagation(); go(-1); }} className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-2xl leading-none">‹</button><button type="button" aria-label="下一幅" onClick={(event) => { event.stopPropagation(); go(1); }} className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-2xl leading-none">›</button></>)}
      <p onClick={(event) => event.stopPropagation()} className="text-center text-white/80 text-sm pb-[calc(16px+env(safe-area-inset-bottom))] pt-2">來源：{rec.house}{photos.length > 1 ? `（${idx + 1}/${photos.length}，左右滑動睇其他相，雙指拉大縮小）` : "（雙指拉大縮小，拖動移動）"}</p>
    </div>
  );
}

function GradeSection({
  score,
  free,
  sub,
  varieties,
  ratings,
  label,
  onSubscribe,
}: {
  score: string;
  free: boolean;
  sub: string;
  varieties: string[];
  ratings: string[];
  label: string;
  onSubscribe: () => void;
}) {
  const [src, setSrc] = useState<Rec | null>(null); const [photo, setPhoto] = useState<{ rec: Rec; src: string } | null>(null);
  const [sharingImage, setSharingImage] = useState(false);
  const shareQrContainer = useRef<HTMLDivElement>(null);
  const [houses, setHouses] = useState<string[]>(["全部"]);
  const toggleHouse = (h: string) => setHouses(prev => h === "全部" ? ["全部"] : prev.includes(h) ? (prev.filter(x => x !== h).length ? prev.filter(x => x !== h) : ["全部"]) : [...prev.filter(x => x !== "全部"), h]);
  useEffect(() => { if (!src) return; const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, [src]);
  const q = trpc.marketIndex.records.useQuery({ category: "機制幣", sub, varieties, score, ratings, houses }, { retry: 3, retryDelay: 1500 });
  const apiRecords = (q.data?.records ?? []) as Rec[];
  const g = q.data ? { records: apiRecords, summary: { yearly_index: q.data.yearly ?? {} }, note: undefined as string | undefined } : undefined;
  if (q.isError) return (<section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2><p className="mb-3">數據載入失敗，請重試。</p><div className="flex flex-wrap justify-center gap-1 mb-3">{HOUSES.map((h) => (<button key={h} type="button" onClick={() => toggleHouse(h)} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${houses.includes(h) ? "bg-orange-500 text-white" : "bg-white text-orange-600 border border-orange-300"}`}>{h}</button>))}</div><button type="button" onClick={() => q.refetch()} className="bg-orange-500 text-white rounded-full px-4 py-2 text-sm font-bold">重新載入</button></section>);
  if (q.isLoading) return (<section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2>載入中...</section>);
  if (!g || !hasMarketIndexResults(g.records.length)) return null;
  const allYears = g.summary.yearly_index ? Object.entries(g.summary.yearly_index).sort((a,b)=>a[0].localeCompare(b[0])) : []; const years = free ? allYears.filter(([y]) => parseInt(y,10) < new Date().getFullYear()-2) : allYears;
  const records = [...g.records].sort((a,b)=>b.date.localeCompare(a.date));
  const cutoffYear = new Date().getFullYear() - 2; const older = records.filter(r => parseInt((r.date || "").slice(0, 4), 10) < cutoffYear);
  const olderVisible = Math.ceil(older.length / 2);
  const filtered = houses.includes("全部") ? records : records.filter(r => houses.some(h => r.house.includes(h)));
  const vals = filtered.map(r => r.hammer_hkd).filter((n): n is number => n != null).sort((a, b) => a - b);
  const median = vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2] : Math.round((vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2)) : null;
  const high = vals.length ? vals[vals.length - 1] : null;
  const low = vals.length ? vals[0] : null;
  const handleShareImage = async () => {
    setSharingImage(true);
    try {
      const title = `${label} ${ratings.join(" / ")} ${score}${free ? "（免費模式可見資料）" : ""}`;
      const qrSvg = shareQrContainer.current?.querySelector("svg");
      if (!qrSvg) throw new Error("未能建立分享圖二維碼，請重試");
      const blob = await createMarketIndexShareImage({
        title,
        median,
        high: free ? null : high,
        low: free ? null : low,
        count: filtered.length,
        qrCodeSvg: new XMLSerializer().serializeToString(qrSvg),
        records: chartRecords.map((record) => ({
          date: record.date,
          hammer_hkd: record.hammer_hkd,
        })),
      });
      const shareNavigator = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
        share?: (data: ShareData) => Promise<void>;
      };
      const downloadImage = () => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "hongxcollections-market-index.png";
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      if (typeof File !== "undefined" && shareNavigator.share) {
        const file = new File([blob], "hongxcollections-market-index.png", { type: "image/png" });
        const fileShareSupported = shareNavigator.canShare
          ? shareNavigator.canShare({ files: [file] })
          : true;
        if (fileShareSupported) {
          try {
            await shareNavigator.share({ title: "市場行情指數", text: title, files: [file] });
            return;
          } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            downloadImage();
            toast.success("分享功能未能使用，分享圖已下載");
            return;
          }
        }
      }
      downloadImage();
      toast.success("分享圖已下載");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "分享圖製作失敗，請再試");
    } finally {
      setSharingImage(false);
    }
  };
  const isLocked = (r: Rec) => { if (!free) return false; const y = parseInt((r.date || "").slice(0, 4), 10); if (y >= cutoffYear) return true; return older.indexOf(r) >= olderVisible; };
  const chartRecords = free ? filtered.filter((record) => !isLocked(record)) : filtered;
  return (
    <section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4 sm:p-6 space-y-5">
      <h2 className="text-lg font-extrabold text-gray-900">{label} {ratings.join(" / ")} {score} <span className="text-sm font-normal text-gray-500">共 {filtered.length} 單成交</span></h2>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">中位價</div><div className="font-extrabold text-orange-600">{fmt(median)}</div></div>
        {free ? (
          <button
            type="button"
            onClick={onSubscribe}
            aria-label="最高價已鎖定，訂閱解鎖"
            data-testid="market-index-highest-locked"
            className="bg-orange-50 rounded-xl p-3 w-full text-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500"
          >
            <span className="block text-xs text-gray-500">最高</span>
            <span className="block font-extrabold text-orange-600 select-none">🔒••••</span>
          </button>
        ) : (
          <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最高</div><div className="font-extrabold text-orange-600">{fmt(high)}</div></div>
        )}
        {free ? (
          <button
            type="button"
            onClick={onSubscribe}
            aria-label="最低價已鎖定，訂閱解鎖"
            data-testid="market-index-lowest-locked"
            className="bg-orange-50 rounded-xl p-3 w-full text-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500"
          >
            <span className="block text-xs text-gray-500">最低</span>
            <span className="block font-extrabold text-orange-600 select-none">🔒••••</span>
          </button>
        ) : (
          <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最低</div><div className="font-extrabold text-orange-600">{fmt(low)}</div></div>
        )}
      </div>
      <MarketIndexPriceTrend records={chartRecords} median={median} formatPrice={fmt} />
      {free && <p className="text-[11px] text-gray-500">免費模式走勢圖只使用已公開的成交紀錄，不顯示鎖定紀錄。</p>}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleShareImage}
          disabled={sharingImage}
          className="inline-flex items-center gap-2 rounded-full border border-orange-300 bg-orange-50 px-3 py-2 text-sm font-bold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
          data-testid={`button-share-chart-${sub}-${score}`}
        >
          <ImageIcon className="w-4 h-4" />{sharingImage ? "製作分享圖…" : "分享圖"}
        </button>
      </div>
      <div ref={shareQrContainer} aria-hidden="true" className="pointer-events-none fixed left-[-10000px] top-0">
        <QRCodeSVG
          value={getMarketIndexShareQrUrl(window.location.origin)}
          size={192}
          level="M"
          marginSize={4}
          fgColor="#1f2937"
          bgColor="#ffffff"
        />
      </div>
      <div>
      <div className="flex flex-wrap gap-1 mb-2">
        {HOUSES.map(h => (
          <button key={h} type="button" onClick={() => toggleHouse(h)} className={`text-[10px] px-2 py-0.5 rounded-full border ${houses.includes(h) ? "bg-orange-600 text-white border-orange-600" : "bg-white text-gray-600 border-orange-200"}`}>{h}</button>
        ))}
      </div>
        <h3 className="font-bold text-gray-800 mb-2">成交明細（最近成交在上）</h3>
        {free && <p className="text-sm text-orange-600 bg-orange-50 rounded-lg px-3 py-2 mb-3">🔒 免費版：只顯示中位價同三年前紀錄一半，其餘模糊；訂閱基本版解鎖最近三年全部品種成交。</p>}
        <div className="space-y-2">
          {filtered.map((r, i) => { const locked = isLocked(r); return (
            <div key={r.date + r.lot + i} className="relative border border-orange-100 rounded-xl px-3 py-2.5">
            <div className={locked ? "select-none pointer-events-none" : ""} aria-hidden={locked}>{locked ? (<div data-testid="market-index-locked-mask" className="space-y-2 py-1"><div className="h-3 w-28 max-w-full rounded bg-gray-200" /><div className="h-4 w-3/4 rounded bg-gray-200" /><div className="h-3 w-1/2 rounded bg-gray-200" /><div className="h-3 w-2/3 rounded bg-gray-200" /></div>) : (<>
                <div className="text-xs text-gray-500">{r.date} · {r.house}</div>{(r.photos?.length ? r.photos : r.photo ? [r.photo] : []).length > 0 && !locked && (<span className="flex flex-wrap justify-end gap-1 mt-1">{(r.photos?.length ? r.photos : [r.photo!]).map((src, i) => (<button key={src + i} type="button" aria-label={`放大拍品相片 ${i + 1}`} onClick={() => setPhoto({ rec: r, src })} className="shrink-0"><img src={src} alt={r.title_zh || r.title || "拍品相片"} loading="lazy" className="w-7 h-7 object-cover rounded-lg border" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} /></button>))}</span>)}<div className="font-bold text-gray-800 mt-0.5">{r.excerpt || (r.title_zh && /MS\d|PF\d/.test(r.title_zh) ? r.title_zh : [r.title_zh || r.title, score, r.variety && !["普通", "普通版"].includes(r.variety) ? r.variety : "", r.published_price].filter(Boolean).join("，"))}</div><div className="text-xs text-gray-500 mt-0.5">{r.auction_name || r.auction || r.house}</div><div className="text-xs text-gray-500 mt-0.5">Lot {r.lot} · {r.variety} · 公布價 {r.published_price} · 落槌價 <span className="font-extrabold text-orange-600 text-sm">{fmt(r.hammer_hkd)}</span></div>
                {!locked && <span className="inline-flex gap-3 mt-0.5">{(r.house.includes("泓盛") || r.house.includes("阿城哥")) ? <button type="button" onClick={() => setSrc(r)} className="text-xs text-orange-600 underline">來源連結</button> : <a href={r.url} target="_blank" rel="noreferrer" className="text-xs text-orange-600 underline">來源連結 ↗</a>}{!free && <button type="button" className="text-xs text-orange-600 underline" onClick={() => { const text = (r.title_zh || r.title || "") + " " + fmt(r.hammer_hkd) + " " + r.url; if (navigator.share) navigator.share({ title: "市場行情指數", text, url: r.url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(text); }}>一鍵分享</button>}</span>}
              </>)}</div>
              {locked && <button type="button" onClick={onSubscribe} aria-label="訂閱解鎖" data-testid="button-market-index-subscribe-unlock" className="absolute inset-0 flex h-full w-full cursor-pointer items-center justify-center border-0 bg-transparent text-sm font-bold text-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">🔒訂閱解鎖</button>}
            </div>); })}
        </div>
      <div className="mt-5">
        <h3 className="font-bold text-gray-800 mb-2">升跌指數表（年度指數）{free ? " · 免費版只顯示舊年份" : " · 完整版"}</h3>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 pr-2">年份</th><th className="py-2 pr-2">平均落槌價</th><th className="py-2 pr-2">指數</th><th className="py-2 pr-2">升跌</th><th className="py-2">單數</th></tr></thead>
          <tbody>{years.map(([y, v], i) => { const prev = i > 0 ? years[i-1][1].index : null; const chg = prev ? Math.round((v.index - prev) / prev * 100) : null; return (
            <tr key={y} className="border-b border-orange-50"><td className="py-2 pr-2 font-bold">{y}</td><td className="py-2 pr-2">{fmt(v.avg_hkd)}</td><td className="py-2 pr-2"><span className="inline-block align-middle h-2 rounded bg-orange-500 mr-2" style={{ width: Math.min(100, v.index) + "px" }} />{v.index}</td><td className={chg == null ? "py-2 pr-2 text-gray-400" : chg >= 0 ? "py-2 pr-2 text-red-500 font-bold" : "py-2 pr-2 text-green-600 font-bold"}>{chg == null ? "—" : (chg >= 0 ? "▲ +" : "▼ ") + chg + "%"}</td><td className="py-2">{v.count}</td></tr>); })}</tbody>
        </table></div>
      </div>
      {filtered.length === 0 && <p className="text-sm text-gray-400">此拍賣行暫無成交明細</p>}
        {g.note && <p className="text-xs text-gray-400 mt-3">{g.note}</p>}
      {photo && <PhotoViewer rec={photo.rec} src={photo.src} onClose={() => setPhoto(null)} />}
      {src && (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/50 px-3 pt-[84px] pb-[calc(76px+env(safe-area-inset-bottom))]" onClick={() => setSrc(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-md max-h-full overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-bold text-gray-900">{(src.auction_name || src.auction || src.house) + " | " + (src.title_zh || src.title || "拍品")}</h3>
              <button type="button" aria-label="關閉" onClick={() => setSrc(null)} className="text-gray-400 text-xl leading-none shrink-0">×</button>
            </div>
            <p className="text-xs text-gray-500 mt-1">{src.house} · {src.date}{src.lot ? " · Lot " + src.lot : ""}</p>
            <p className="text-sm text-gray-700 leading-relaxed mt-3">{src.excerpt || ((src.title_zh || src.title || "拍品") + "，" + (src.published_price || "") + "。來源：" + src.house + "報道，原文為成篇報道，未能定位到指定紀錄位置，請按拍品名／價格喺原文搜尋。")}</p>
            <a href={src.url.split("#")[0]} target="_blank" rel="noreferrer" className="inline-block mt-4 text-sm text-orange-600 underline">{src.url.includes("shouxi.com") ? "去首席收藏睇全文（成篇報道）" : "去原文睇全文（成篇報道）"}</a>
          </div>
        </div>
      )}
      </div>
    </section>
  );
}

export default function MarketIndex() {
  const [searchToolsExpanded, setSearchToolsExpanded] = useState(MARKET_INDEX_TOOLS_DEFAULT_EXPANDED);
  const [changelogExpanded, setChangelogExpanded] = useState(false);
  const [mode, setMode] = useState<"free" | "sub">("free");
  const [plan, setPlan] = useState<"basic" | "pro" | null>(null);
  const [showBasicPlanNotice, setShowBasicPlanNotice] = useState(false);
  const basicPlanNoticeEligible = mode === "sub" && plan === "basic";
  useEffect(() => {
    if (!basicPlanNoticeEligible) {
      setShowBasicPlanNotice(false);
      return;
    }
    setShowBasicPlanNotice(true);
    const timeout = window.setTimeout(() => setShowBasicPlanNotice(false), 30_000);
    return () => window.clearTimeout(timeout);
  }, [basicPlanNoticeEligible]);
  const [selPlan, setSelPlan] = useState<"basic" | "pro">("basic");
  const [showSub, setShowSub] = useState(false);
  const [notify, setNotify] = useState(true);
  const [demoMsg, setDemoMsg] = useState("");
  const [comingSoon, setComingSoon] = useState(false);
  const [tier, setTier] = useState<"basic" | "pro">("basic");
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");
  const [order, setOrder] = useState<any>(null);
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState("");
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const statusQ = trpc.marketIndex.status.useQuery(undefined, { refetchOnWindowFocus: true, refetchInterval: 60_000 });
  const createOrder = trpc.marketIndex.createOrder.useMutation();
  const cancelPendingOrder = trpc.marketIndex.cancelPendingOrder.useMutation({
    onSuccess: async () => { await statusQ.refetch(); },
    onError: () => toast.error("視窗已關閉，但未能取消待付款訂單；已保留喺揀計劃畫面，請重試取消。"),
  });
  const claimBasicTrial = trpc.marketIndex.claimBasicTrial.useMutation({
    onSuccess: async (result) => {
      await statusQ.refetch();
      if (result.status === "claimed") {
        setMode("sub");
        setPlan("basic");
        setShowSub(false);
        toast.success(<MarketIndexTrialMessage expiresAt={result.expiresAt} />);
      } else if (result.status === "already-active") {
        setMode("sub");
        setPlan("basic");
        setShowSub(false);
        toast.info(<span className="inline-flex flex-col gap-1"><span>免費試用已生效，不會延長；</span><MarketIndexTrialMessage expiresAt={result.expiresAt} /></span>);
      } else if (result.status === "already-used") {
        setMsg("免費試用已使用過，請選擇基本版付費方案繼續。");
      } else {
        setShowSub(false);
        setMode("sub");
        toast.info("你已有有效訂閱，試用不會被消耗。");
      }
    },
    onError: (error) => toast.error(error.message || "開通免費試用失敗，請稍後再試。"),
  });
  const submitProof = trpc.marketIndex.submitProof.useMutation();
  const uploadImage = trpc.community.uploadImage.useMutation();
  const previousTrialStatus = useRef<string | undefined>(undefined);
  const subscriptionFlowGeneration = useRef(0);
  useEffect(() => {
    const currentTrialStatus = statusQ.data?.trial.status;
    if (statusQ.data?.active) {
      setMode("sub");
      setPlan(statusQ.data.tier === "pro" ? "pro" : "basic");
    } else if (previousTrialStatus.current === "active" && currentTrialStatus === "used") {
      setMode("free");
      setPlan(null);
      toast.info("基本版免費試用已到期，已切回免費模式。");
    }
    previousTrialStatus.current = currentTrialStatus;
  }, [statusQ.data?.active, statusQ.data?.tier, statusQ.data?.trial.status]);
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get("subscribe") === "1" && user && statusQ.data && !statusQ.data.active && !showSub) { window.history.replaceState(null, "", "/market-index"); openSub(); } }, [user, statusQ.data]);
  useEffect(() => { if (!showSub) return; const prevBody = document.body.style.overflow; const prevHtml = document.documentElement.style.overflow; document.body.style.overflow = "hidden"; document.documentElement.style.overflow = "hidden"; return () => { document.body.style.overflow = prevBody; document.documentElement.style.overflow = prevHtml; }; }, [showSub]);
  const openSub = useCallback(() => {
    setComingSoon(false);
    setMsg("");
    if (!user) {
      window.location.href = marketIndexSubscriptionLoginHref();
      return;
    }
    if (statusQ.data?.active) {
      setMode("sub");
      return;
    }
    subscriptionFlowGeneration.current += 1;
    setOrder(null);
    setProofUrl("");
    setUploading(false);
    setTier("basic");
    setSelPlan("basic");
    setBilling("monthly");
    setStep(marketIndexSubscriptionEntryStep(true, false) ?? 2);
    setShowSub(true);
  }, [statusQ.data?.active, user]);
  const closeSubscriptionFlow = useCallback(() => {
    const orderNoToCancel = pendingMarketIndexOrderToCancel(order);
    subscriptionFlowGeneration.current += 1;
    setShowSub(false);
    setOrder(null);
    setProofUrl("");
    setUploading(false);
    setMsg("");
    setComingSoon(false);
    setTier("basic");
    setSelPlan("basic");
    setBilling("monthly");
    setStep(user ? 2 : 1);
    if (orderNoToCancel) cancelPendingOrder.mutate({ orderNo: orderNoToCancel });
  }, [cancelPendingOrder, order, user]);
  useEffect(() => {
    if (!showSub) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSubscriptionFlow();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [showSub, closeSubscriptionFlow]);
  const [step, setStep] = useState(1);
  const handleLockedSubscription = () => {
    const action = marketIndexSubscriptionClickAction(Boolean(user));
    if (action.type === "login") {
      window.location.href = action.href;
      return;
    }
    openSub();
  };
  const expiryDate = (() => { const d = new Date(); if (billing === "yearly") d.setMonth(d.getMonth() + 14); else d.setMonth(d.getMonth() + 1); return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); })();
  const [paperMsg, setPaperMsg] = useState(false);
  useEffect(() => { if (!paperMsg) return; const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, [paperMsg]);
  const [varieties, setVarieties] = useState<string[]>(["機制幣"]);
  const [ratings, setRatings] = useState<string[]>(["PCGS"]);
  const [scores, setScores] = useState<string[]>(getDefaultMarketIndexScores);
  const [defaultVarietySelection] = useState(getDefaultMarketIndexVarietySelection);
  const [openVarietySub, setOpenVarietySub] = useState<string | null>(null);
  const [year3Varieties, setYear3Varieties] = useState<string[]>(defaultVarietySelection.year3Varieties);
  const [year8Varieties, setYear8Varieties] = useState<string[]>(defaultVarietySelection.year8Varieties); const [sunVarieties,setSunVarieties]=useState<string[]>(defaultVarietySelection.sunVarieties); const [junkVarieties,setJunkVarieties]=useState<string[]>(defaultVarietySelection.junkVarieties);  const [year9Varieties, setYear9Varieties] = useState<string[]>(defaultVarietySelection.year9Varieties); const [year10Varieties, setYear10Varieties] = useState<string[]>(defaultVarietySelection.year10Varieties);
  const toggleYear3Variety = (v: string) => {
    setYear3Varieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : plan === "pro" ? [...prev, v] : [v]);
    /* 分數選項維持用戶之前選擇，轉品種/細分唔重置 */
  };
  const toggleYear8Variety = (v: string) => {
    setYear8Varieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : plan === "pro" ? [...prev, v] : [v]);
    /* 分數選項維持用戶之前選擇，轉品種/細分唔重置 */
  };
  const toggleSunVariety = (v: string) => { setSunVarieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : plan === "pro" ? [...prev, v] : [v]); }; const toggleJunkVariety = (v: string) => { setJunkVarieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : plan === "pro" ? [...prev, v] : [v]); }; const toggleYear9Variety = (v: string) => { setYear9Varieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : plan === "pro" ? [...prev, v] : [v]); };  const toggleYear10Variety = (v: string) => { setYear10Varieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : plan === "pro" ? [...prev, v] : [v]); }; const [subVarieties, setSubVarieties] = useState<string[]>(defaultVarietySelection.subVarieties);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>) => (v: string) => set(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  const supported = varieties.includes("機制幣") && ratings.includes("PCGS");
  const orderedScores = useMemo(() => expandMarketIndexScoreSelections(scores), [scores]);
  const [searchInput, setSearchInput] = useState("");
  const [searchFeedback, setSearchFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [favorites, setFavorites] = useState<MarketIndexFavorite[]>([]);
  const [favoritesReadyFor, setFavoritesReadyFor] = useState<string | null>(null);
  const [showNewDealsNotice, setShowNewDealsNotice] = useState(false);
  const userId = user?.id == null ? null : String(user.id);
  const storageKey = userId ? marketIndexFavoriteStorageKey(userId) : null;
  const currentFilters = useMemo(() => normalizeMarketIndexFilters({
    categories: varieties,
    subVarieties,
    year3Varieties,
    year8Varieties, year9Varieties, year10Varieties,
    ratings,
    scores,
  }), [varieties, subVarieties, year3Varieties, year8Varieties, year9Varieties, year10Varieties, ratings, scores]);
  const currentFilterId = useMemo(() => marketIndexFavoriteId(currentFilters), [currentFilters]);
  const currentFilterLabel = useMemo(() => describeMarketIndexFilters(currentFilters), [currentFilters]);
  const savedFavorite = favorites.find((favorite) => favorite.id === currentFilterId);
  const favoriteWatchInput = useMemo(
    () => favorites.map(({ id, filters }) => ({ id, filters })),
    [favorites],
  );
  const favoriteSummariesQ = trpc.marketIndex.favoriteSummaries.useQuery(favoriteWatchInput, {
    enabled: !!userId && favoritesReadyFor === userId && favorites.length > 0,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const favoriteDealUpdates = useMemo(
    () => getMarketIndexFavoriteDealUpdates(favorites, favoriteSummariesQ.data),
    [favorites, favoriteSummariesQ.data],
  );
  const totalFavoriteNewDeals = useMemo(
    () => favoriteDealUpdates.reduce((total, update) => total + update.newDeals, 0),
    [favoriteDealUpdates],
  );
  useEffect(() => {
    setShowNewDealsNotice(Boolean(
      userId
      && favoritesReadyFor === userId
      && favorites.length > 0
      && !favoriteSummariesQ.isLoading
      && !favoriteSummariesQ.isError
      && favoriteDealUpdates.length > 0,
    ));
  }, [userId, favoritesReadyFor, favorites.length, favoriteSummariesQ.isLoading, favoriteSummariesQ.isError, favoriteDealUpdates]);
  useEffect(() => {
    if (!userId) {
      setFavorites([]);
      setFavoritesReadyFor(null);
      return;
    }
    const key = marketIndexFavoriteStorageKey(userId);
    setFavorites(readMarketIndexFavorites(key));
    setFavoritesReadyFor(userId);
  }, [userId]);
  useEffect(() => {
    if (!storageKey || favoritesReadyFor !== userId) return;
    if (!writeMarketIndexFavorites(storageKey, favorites)) {
      toast.error("瀏覽器未能儲存收藏，請檢查本機儲存空間設定");
    }
  }, [storageKey, favorites, favoritesReadyFor, userId]);

  const applyFilters = (filters: MarketIndexFilters) => {
    setVarieties(filters.categories);
    setSubVarieties(plan === "pro" ? filters.subVarieties : filters.subVarieties.slice(0, 1));
    setYear3Varieties(filters.year3Varieties);
    setYear8Varieties(filters.year8Varieties ?? []);    setYear9Varieties(filters.year9Varieties ?? []); setYear10Varieties(filters.year10Varieties ?? []); setSunVarieties(filters.sunVarieties ?? []); setJunkVarieties(filters.junkVarieties ?? []);
    setRatings(filters.ratings);
    setScores(plan === "pro" ? filters.scores : filters.scores.slice(0, 1));
    const varietySub = filters.subVarieties.find((sub) => VARIETIES_BY_SUB[sub]);
    if (varietySub) setOpenVarietySub(varietySub);
  };
  const handleKeywordSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = parseMarketIndexSearch(searchInput, currentFilters);
    if (!result.ok) {
      setSearchFeedback({ kind: "error", text: result.reason });
      return;
    }
    applyFilters(result.filters);
    setSearchFeedback({ kind: "success", text: `已套用：${result.label}` });
  };
  const toggleCurrentFavorite = async () => {
    if (!userId) return;
    if (savedFavorite) {
      setFavorites((current) => removeMarketIndexFavorite(current, savedFavorite.id));
      return;
    }
    if (favorites.length >= 20) {
      toast.info("最多可收藏 20 組行情查詢");
      return;
    }
    try {
      const savedSummary = (await utils.marketIndex.favoriteSummaries.fetch([{
        id: currentFilterId,
        filters: currentFilters,
      }]))[0] as MarketIndexSnapshot | undefined;
      if (!savedSummary) throw new Error("未能讀取此查詢的成交基準");
      const snapshot = { count: savedSummary.count, latestDate: savedSummary.latestDate };
      const favorite = createMarketIndexFavorite(currentFilters, currentFilterLabel, snapshot);
      setFavorites((current) => addMarketIndexFavorite(current, favorite));
    } catch {
      toast.error("暫時未能讀取成交基準，收藏未有儲存，請再試");
    }
  };
  const applySavedFavorite = async (favorite: MarketIndexFavorite) => {
    applyFilters(favorite.filters);
    setSearchInput(favorite.label);
    setSearchFeedback({ kind: "success", text: `已套用收藏：${favorite.label}` });
    try {
      await utils.marketIndex.favoriteSummaries.invalidate();
      const savedSummary = (await utils.marketIndex.favoriteSummaries.fetch([{
        id: favorite.id,
        filters: favorite.filters,
      }]))[0] as MarketIndexSnapshot | undefined;
      if (savedSummary) {
        const snapshot = { count: savedSummary.count, latestDate: savedSummary.latestDate };
        setFavorites((current) => markMarketIndexFavoriteViewed(current, favorite.id, snapshot));
      }
    } catch {
      toast.info("查詢已套用；新成交標記稍後再更新");
    }
  };
  const viewFavoriteNewDeals = (favoriteId: string) => {
    const update = favoriteDealUpdates.find((entry) => entry.favoriteId === favoriteId);
    if (!update) return;
    const favorite = favorites.find((entry) => entry.id === favoriteId);
    if (!favorite) return;
    applyFilters(favorite.filters);
    setSearchInput(favorite.label);
    setSearchFeedback({ kind: "success", text: `已套用收藏：${favorite.label}（${update.newDeals} 單新成交）` });
    setFavorites((current) => dismissMarketIndexFavoriteDealUpdates(
      markMarketIndexFavoriteViewed(current, favoriteId, update.snapshot),
      favoriteSummariesQ.data,
    ));
    setShowNewDealsNotice(false);
  };
  const dismissFavoriteNewDealsNotice = () => {
    setFavorites((current) => dismissMarketIndexFavoriteDealUpdates(current, favoriteSummariesQ.data));
    setShowNewDealsNotice(false);
  };
  useEffect(() => {
    if (!showNewDealsNotice) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissFavoriteNewDealsNotice();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [showNewDealsNotice, favoriteSummariesQ.data]);
  useEffect(() => {
    if (!showNewDealsNotice) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [showNewDealsNotice]);
  return (
    <div className="min-h-screen bg-[#fff8f1]">
      <Header />
      <main className="max-w-5xl mx-auto px-4 pt-[6px] pb-28 space-y-4">
        <div className="flex flex-col">
          <div className="order-2 min-w-0 mt-1">
            <h1><img src="/market-index-logo.webp?v=4" alt="市場行情指數" className="block w-[250px] h-[40px] object-contain object-left mr-auto" /></h1>
            <div className="mt-1 w-full min-w-0 flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 text-left">
                <p className="text-[13px] sm:text-sm text-gray-500">大拍成交紀錄 · 付費訂閱全面解鎖</p>
                <p className="text-[11px] sm:text-xs text-gray-400 mt-0.5">全部成交拍賣以落槌價計算，不含佣金</p>
              </div>
              <button
                type="button"
                onClick={() => setSearchToolsExpanded((expanded) => !expanded)}
                aria-controls="market-index-tools"
                aria-expanded={searchToolsExpanded}
                aria-label={marketIndexToolsToggleLabel(searchToolsExpanded)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-orange-700 shadow-sm hover:bg-orange-50"
                data-testid="button-toggle-market-index-tools"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{marketIndexToolsToggleLabel(searchToolsExpanded)}</span>
              </button>
            </div>
          </div>
          <div className="order-1 self-end text-right shrink-0">
            <div className="inline-flex rounded-full bg-white border border-orange-200 p-1 shadow-sm" role="group" aria-label="模式切換">
              <button type="button" onClick={() => setMode("free")} className={mode === "free" ? "px-2 py-0.5 rounded-full bg-orange-500 text-white text-[8px] leading-tight font-bold" : "px-2 py-0.5 rounded-full text-[8px] leading-tight text-gray-600"}>免費模式</button>
              <button type="button" onClick={openSub} className={mode === "sub" ? "px-2 py-0.5 rounded-full bg-orange-500 text-white text-[8px] leading-tight font-bold" : "px-2 py-0.5 rounded-full text-[8px] leading-tight text-gray-600"}>訂閱模式</button>
            </div>
            {mode === "free" ? <p className="text-[8px] leading-tight text-orange-600 mt-1">免費使用，某些功能受限制</p> : <p className="text-[8px] leading-tight text-green-600 mt-1">{plan === "pro" ? "進階版已開通：全部解鎖" : "基本版已開通：最近三年已解鎖"}</p>}
          </div>
        </div>
        <section id="market-index-tools" hidden={!searchToolsExpanded} className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm space-y-3" data-testid="market-index-tools">
          <form onSubmit={handleKeywordSearch} className="flex flex-col sm:flex-row gap-2">
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="例如：大頭63、八年 MS64、三角圓 PCGS"
              aria-label="搜尋市場行情"
              className="min-w-0 flex-1 px-3 py-2 text-sm outline-none"
              style={{ border: "1px solid #fed7aa", borderRadius: "12px", background: "#fff" }}
              data-testid="input-market-index-search"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-bold text-white hover:bg-orange-600"
              data-testid="button-market-index-search"
            >
              <Search className="w-4 h-4" />搜尋
            </button>
            <Link
              href="/launch-checklist"
              className="inline-flex items-center justify-center rounded-xl border border-orange-200 px-3 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-50"
              data-testid="link-market-index-checklist"
            >
              上線清單
            </Link>
          </form>
          <p className="text-xs text-gray-600" data-testid="market-index-applied-filters">
            目前篩選：{currentFilterLabel}
          </p>
          {searchFeedback && (
            <p
              role="status"
              className={searchFeedback.kind === "error" ? "text-sm text-red-700" : "text-sm text-green-700"}
              data-testid="market-index-search-feedback"
            >
              {searchFeedback.text}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-orange-50 pt-3">
            {userId ? (
              <button
                type="button"
                onClick={() => void toggleCurrentFavorite()}
                disabled={favoritesReadyFor !== userId}
                aria-pressed={!!savedFavorite}
                className="inline-flex items-center gap-2 rounded-full border border-orange-200 px-3 py-2 text-sm font-bold text-orange-700 hover:bg-orange-50 disabled:opacity-50"
                data-testid="button-toggle-market-index-favorite"
              >
                {savedFavorite ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                {savedFavorite ? "取消收藏此查詢" : "收藏目前查詢"}
              </button>
            ) : (
              <Link
                href="/login?from=%2Fmarket-index"
                className="inline-flex items-center gap-2 rounded-full border border-orange-200 px-3 py-2 text-sm font-bold text-orange-700 hover:bg-orange-50"
                data-testid="link-login-to-favorite"
              >
                登入後收藏目前查詢
              </Link>
            )}
            <Link href="/launch-checklist" className="text-xs text-gray-500 underline" data-testid="link-market-index-checklist-secondary">
              收款／條款／客服準備狀態
            </Link>
          </div>
          {userId && (
            <div className="space-y-2" data-testid="market-index-favorites">
              <h2 className="text-sm font-bold text-gray-800">我的收藏查詢</h2>
              {favoritesReadyFor !== userId ? (
                <p className="text-xs text-gray-500">載入收藏中…</p>
              ) : favorites.length === 0 ? (
                <p className="text-xs text-gray-500">尚未收藏查詢。收藏只保存在此用戶 ID 的本機瀏覽器。</p>
              ) : (
                <ul className="space-y-2">
                  {favorites.map((favorite) => {
                    const latest = favoriteSummariesQ.data?.find((summary) => summary.id === favorite.id);
                    const isNew = hasNewMarketIndexDeals(latest, favorite.baseline);
                    return (
                      <li key={favorite.id} className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50 p-2" data-testid={`favorite-row-${favorite.id}`}>
                        <button
                          type="button"
                          onClick={() => void applySavedFavorite(favorite)}
                          className="min-w-0 flex-1 text-left text-sm font-semibold text-gray-800 hover:text-orange-700"
                          data-testid={`button-apply-favorite-${favorite.id}`}
                        >
                          <span className="block truncate">{favorite.label}</span>
                          {isNew && <span className="mt-1 inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">新成交</span>}
                          {favoriteSummariesQ.isError && <span className="mt-1 block text-[10px] font-normal text-amber-700">新成交狀態暫不可用</span>}
                        </button>
                        <button
                          type="button"
                          onClick={() => setFavorites((current) => removeMarketIndexFavorite(current, favorite.id))}
                          aria-label={`移除收藏 ${favorite.label}`}
                          className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-red-50 hover:text-red-600"
                          data-testid={`button-remove-favorite-${favorite.id}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {favoriteSummariesQ.isLoading && favorites.length > 0 && <p className="text-xs text-gray-500">更新新成交狀態中…</p>}
            </div>
          )}
        </section>
        {basicPlanNoticeEligible && showBasicPlanNotice && <p className="text-sm text-orange-700 bg-orange-50 border border-orange-200 rounded-2xl px-3 py-2.5">⭐ 基本版：最近三年全部品種成交已解鎖 · 每月新增品種優先睇 · 成交紀錄一鍵分享</p>}<div className="grid sm:grid-cols-2 gap-4">
          {statusQ.data?.active && <MarketIndexTrialMessage expiresAt={statusQ.data.trial.expiresAt ?? statusQ.data.expiresAt} />}
          {false && <div className="mt-2 inline-flex w-fit h-fit ml-auto justify-end items-center gap-2 rounded-full bg-green-50 border border-green-200 text-green-700 text-xs font-bold px-3 py-1.5"><span>✓ {statusQ.data.tier === "pro" ? "進階版" : "基本版"}訂閱中</span><span>有效期至 {statusQ.data.expiresAt ? statusQ.data.expiresAt.slice(0,10) : ""}</span></div>}
          {statusQ.data?.trial.status === "used" && !statusQ.data.active && <p className="mt-2 text-xs font-semibold text-gray-500" data-testid="market-index-trial-used">{statusQ.data.trial.expiresAt ? `免費試用已到期（至 ${formatMarketIndexTrialExpiry(statusQ.data.trial.expiresAt)}）；` : "免費試用已使用；"}重新開通基本版將按正常付費流程。</p>}
        <ChipGroup label="類別" single={plan !== "pro"} options={VARIETIES} selected={varieties} onToggle={v => {
          if (v === "紙幣" && plan !== "pro") {
            setPaperMsg(true);
            return;
          }
          setVarieties(prev => plan === "pro" ? (prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]) : [v]);
          /* 分數選項維持用戶之前選擇，轉品種/細分唔重置 */
        }} />
      {varieties.includes("機制幣") && <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4">
        <div className="text-sm font-bold text-gray-700 mb-2">品種/版別（{plan === "pro" ? "多選" : "單選"}）</div>
        <div className="flex flex-wrap gap-1.5 items-start">
          {SUB_VARIETIES.map(o => (
            <div key={o} className="contents">
              <span className="inline-flex items-center gap-0.5">
                <button type="button" aria-pressed={subVarieties.includes(o)} onClick={() => {
                  if (!VARIETIES_BY_SUB[o]) {
                    setPaperMsg(true);
                    return;
                  }
                  setSubVarieties(prev => prev.includes(o) ? prev.filter(x => x !== o) : plan === "pro" ? [...prev, o] : [o]);
                  /* 分數選項維持用戶之前選擇，轉品種/細分唔重置 */
                  if (!subVarieties.includes(o)) setOpenVarietySub(o);
                }} className={subVarieties.includes(o) ? "px-2.5 py-[5px] rounded-full text-[11px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2.5 py-[5px] rounded-full text-[11px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>
                {VARIETIES_BY_SUB[o] && subVarieties.includes(o) && <button type="button" aria-label={openVarietySub === o ? "收起版式" : "展開版式"} aria-expanded={openVarietySub === o} onClick={() => setOpenVarietySub(openVarietySub === o ? null : o)} className="text-[10px] leading-none text-orange-600 px-0.5">{openVarietySub === o ? "▲" : "▼"}</button>}
              </span>
              {VARIETIES_BY_SUB[o] && subVarieties.includes(o) && openVarietySub === o && (
                <div className="w-full flex flex-wrap gap-1 pl-2">
                  {VARIETIES_BY_SUB[o].map(v => {
                    const selectedVarieties = o === "袁大頭3年" ? year3Varieties : o === "袁大頭9年" ? year9Varieties : o === "袁大頭10年" ? year10Varieties : o === "孫小頭" ? sunVarieties : o.startsWith("帆船") ? junkVarieties : year8Varieties;
                    const toggleVariety = o === "袁大頭3年" ? toggleYear3Variety : o === "袁大頭9年" ? toggleYear9Variety : o === "袁大頭10年" ? toggleYear10Variety : o === "孫小頭" ? toggleSunVariety : o.startsWith("帆船") ? toggleJunkVariety : toggleYear8Variety;
                    const label = o === "袁大頭3年" ? varietyLabel(v) : v;
                    return <button key={v} type="button" aria-pressed={selectedVarieties.includes(v)} onClick={() => toggleVariety(v)} className={`text-[10px] px-2 py-0.5 rounded-full border ${selectedVarieties.includes(v) ? "bg-sky-200 text-black border-sky-300" : "bg-white text-gray-600 border-orange-200"}`}>{label}</button>;
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>}
          <ChipGroup label="評級" options={RATINGS} selected={ratings} onToggle={toggle(setRatings)} />
      <ChipGroup label="分數" single={plan !== "pro"} options={[...MARKET_INDEX_SCORE_FILTER_OPTIONS]} selected={scores} onToggle={v => setScores(prev => plan !== "pro" ? [v] : v === "任何分數" ? ["任何分數"] : prev.includes(v) ? (prev.filter(x => x !== v).length ? prev.filter(x => x !== v) : ["任何分數"]) : [...prev.filter(x => x !== "任何分數"), v])} />
        </div>
        <div className="bg-white rounded-2xl border border-orange-100 p-3 text-xs text-gray-500">數據來源：Spink、Stack's Bowers、Heritage、北京阿城哥、上海泓盛、中國嘉德、北京誠軒、北京保利</div>
        {supported && !hasSelectedMarketIndexSubVarieties(subVarieties)
          ? <p className="text-center text-sm font-semibold text-gray-600" data-testid="market-index-select-subvariety-hint">請先選擇品種細分以查看成交結果。</p>
          : <p className="text-center text-sm font-semibold"><span className="market-index-no-data-hint">{MARKET_INDEX_EMPTY_RESULTS_HINT}</span></p>}
        {supported && orderedScores.length > 0 && hasSelectedMarketIndexSubVarieties(subVarieties)
          ? SUB_VARIETIES.filter(sub => subVarieties.includes(sub)).flatMap(sub => orderedScores.map(s => {
            const selectedVarieties = sub === "袁大頭3年" ? year3Varieties : sub === "袁大頭8年" ? year8Varieties : sub === "袁大頭9年" ? year9Varieties : sub === "袁大頭10年" ? year10Varieties : sub === "孫小頭" ? sunVarieties : sub.startsWith("帆船") ? junkVarieties : year8Varieties;
            if (selectedVarieties.length === 0) return null; const varietyNames = sub === "袁大頭3年" ? selectedVarieties.map(varietyLabel) : selectedVarieties;
            return <GradeSection key={sub+s} score={s} free={mode === "free"} sub={sub} varieties={selectedVarieties} ratings={ratings} label={sub === "袁大頭3年" || sub === "袁大頭8年" ? sub + " " + (varietyNames.join("、") || "未選版式") : sub} onSubscribe={handleLockedSubscription} />;
          }))
          : null}
        <p className="text-xs text-gray-400 text-center">註：全部以落槌價計算，不含佣金。數據來源見每單來源連結。</p>
        {mode === "sub" && plan === "pro" && (
          <section className="bg-white rounded-2xl border border-orange-200 shadow-sm p-4 space-y-3">
            <h2 className="font-extrabold text-gray-900">進階版功能</h2>
            <div className="border-2 border-dashed border-orange-300 rounded-2xl p-5 text-center bg-orange-50">
              <div className="text-3xl">📷</div>
              <div className="font-bold text-orange-700 mt-1">圖片識別查詢</div>
              <p className="text-xs text-gray-500 mt-1">上載錢幣圖片，識別品種同評級分數（位，未接真識別）</p>
              <label className="inline-block mt-3 px-4 py-2 rounded-full bg-orange-500 text-white text-sm font-bold cursor-pointer">上載圖片<input type="file" accept="image/*" className="hidden" onChange={() => setDemoMsg("已收到圖片（，未作識別）")} /></label>
              {demoMsg && <p className="text-xs text-green-600 mt-2">{demoMsg}</p>}
            </div>
            <label className="flex items-center justify-between gap-3 text-sm text-gray-700"><span>🔔 新成交通知（有新大拍成交即通知）</span><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} className="w-5 h-5 accent-orange-500" /></label>
          </section>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setChangelogExpanded((expanded) => !expanded)}
            aria-expanded={changelogExpanded}
            aria-controls="market-index-changelog-panel"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-gray-500 hover:bg-orange-50 hover:text-orange-700"
            data-testid="market-index-changelog-toggle"
          >
            功能更新日誌 <span aria-hidden="true">{changelogExpanded ? "▲" : "▼"}</span>
          </button>
        </div>
        <section
          id="market-index-changelog-panel"
          hidden={!changelogExpanded}
          aria-label="市場行情功能更新日誌"
          className="rounded-xl border border-orange-100 bg-white p-3 text-[8px] leading-relaxed text-gray-500"
          data-testid="market-index-changelog-panel"
        >
          <ul className="space-y-1">
            {MARKET_INDEX_CHANGELOG.map((entry) => <li key={entry}>{entry}</li>)}
          </ul>
        </section>
      </main>
      {showNewDealsNotice && favoriteDealUpdates.length > 0 && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 px-4 py-6"
          onClick={dismissFavoriteNewDealsNotice}
          data-testid="market-index-new-deals-overlay"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="market-index-new-deals-title"
            className="max-h-[min(80dvh,680px)] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            data-testid="market-index-new-deals-dialog"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="market-index-new-deals-title" className="text-lg font-extrabold text-orange-700">收藏組合有新成交</h2>
                <p className="mt-1 text-sm text-gray-600">共新增 {totalFavoriteNewDeals} 單；選擇組合即可查看成交資料。</p>
              </div>
              <button
                type="button"
                aria-label="關閉新成交提示"
                onClick={dismissFavoriteNewDealsNotice}
                className="shrink-0 rounded-full px-2 text-2xl leading-none text-gray-400 hover:bg-gray-100"
                data-testid="button-close-market-index-new-deals"
              >
                ×
              </button>
            </div>
            <ul className="mt-4 space-y-2">
              {favoriteDealUpdates.map((update) => (
                <li key={update.favoriteId}>
                  <button
                    type="button"
                    onClick={() => viewFavoriteNewDeals(update.favoriteId)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-3 text-left hover:bg-orange-100"
                    data-testid={`button-view-favorite-new-deals-${update.favoriteId}`}
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800">{update.label}</span>
                    <span className="shrink-0 rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold text-red-700">+{update.newDeals} 單新成交</span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={dismissFavoriteNewDealsNotice}
              className="mt-4 w-full rounded-full border border-gray-200 py-2.5 text-sm font-bold text-gray-600 hover:bg-gray-50"
              data-testid="button-dismiss-market-index-new-deals"
            >
              稍後再看
            </button>
          </section>
        </div>
      )}
            {paperMsg && (<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-6 pt-[84px] pb-[calc(76px+env(safe-area-inset-bottom))]" onClick={() => setPaperMsg(false)}><div className="bg-white rounded-2xl px-8 py-6 text-center shadow-xl max-h-full overflow-y-auto" onClick={e => e.stopPropagation()}><p className="font-bold text-orange-600 text-lg">數據更新中。。。</p><button type="button" onClick={() => setPaperMsg(false)} className="mt-4 bg-orange-500 text-white font-bold rounded-full px-8 py-2">知道了</button></div></div>)}
      {showSub && (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/50 px-3 pt-[84px] pb-[calc(76px+env(safe-area-inset-bottom))]" onClick={closeSubscriptionFlow}>
          <div className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-160px-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain touch-pan-y p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <div className="overflow-x-auto rounded-xl border border-orange-100"><table className="w-full text-left text-xs"><thead><tr className="bg-orange-50"><th className="p-2">方案對照</th><th className="p-2">免費版</th><th className="p-2">基本版</th><th className="p-2">進階版</th></tr></thead><tbody>{[["價錢","免費","HK$88/月（首月HK$38、年費HK$880、30日免費試用）","HK$188/月"],["成交年份","部分舊紀錄；最近三年鎖住","解鎖最近三年成交","解鎖全部年份成交（過去20年）"],["指數表","—","完整年度指數表","完整指數表"],["統計","只睇中位數；最高/最低鎖住","中位/最高/最低統計","完整統計"],["篩選","品種/版別/分數單選","品種/版別/分數單選","品種/版別/分數多選"],["分享圖","—","分享圖","分享圖"],["評級 slab 相片識別查價","—","—","開發中"],["新成交提示","—","—","開發中"]].map(r=><tr key={r[0]} className="border-t border-orange-50">{r.map((c,i)=><td key={i} className={i===0?"p-2 font-bold whitespace-nowrap":"p-2"}>{c}</td>)}</tr>)}</tbody></table></div><h2 className="text-lg font-bold text-orange-600">開通基本版</h2>
              <button type="button" aria-label="關閉訂閱視窗" onClick={closeSubscriptionFlow} className="text-gray-400 text-xl leading-none">×</button>
            </div>
            <div className="flex justify-between text-xs mb-4">
              {["1 註冊/登入", "2 揀計劃", "3 付款", "4 開通"].map((s, i) => (
                <span key={s} className={step === i + 1 ? "font-bold text-orange-600" : "text-gray-400"}>{s}</span>
              ))}
            </div>
      {comingSoon && (<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-6" onClick={() => setComingSoon(false)}><div className="bg-white rounded-2xl px-8 py-6 text-center shadow-xl" onClick={e => e.stopPropagation()}><p className="text-3xl mb-2">🚧</p><p className="font-bold text-orange-600 text-lg">密切期待 開發中。。。</p><button type="button" onClick={() => setComingSoon(false)} className="mt-4 bg-orange-500 text-white font-bold rounded-full px-8 py-2">知道了</button></div></div>)}
            {msg && <div className="mb-3 rounded-xl bg-red-50 border border-red-200 text-red-600 text-sm px-3 py-2">{msg}</div>}
            {step === 1 && (
              <div className="space-y-3">
                <p className="text-sm text-gray-600">請先註冊或登入會員帳戶，開通後訂閱會綁定你嘅帳戶。</p>
                <a href={marketIndexSubscriptionLoginHref()} className="block text-center w-full bg-orange-500 text-white font-bold rounded-full py-3">註冊 / 登入</a>
                <p className="text-xs text-gray-400 text-center">登入後返回此頁，再撳「訂閱模式」繼續。</p>
              </div>
            )}
            {step === 2 && (
              <div className="space-y-3">
                {statusQ.data?.order?.status === "pending_payment" && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" data-testid="market-index-pending-payment-notice">
                    上一張訂單仍待付款，不會自動返回付款頁；請先取消舊訂單，再重新選擇計劃。
                    <button
                      type="button"
                      disabled={cancelPendingOrder.isPending}
                      onClick={() => cancelPendingOrder.mutate({ orderNo: statusQ.data!.order.orderNo })}
                      className="mt-2 block font-bold underline disabled:opacity-50"
                      data-testid="button-cancel-pending-market-index-order"
                    >
                      {cancelPendingOrder.isPending ? "取消中…" : "取消舊待付款訂單"}
                    </button>
                  </div>
                )}
                {hasPendingMarketIndexConfirmation(statusQ.data?.order) && (
                  <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800" data-testid="market-index-pending-confirmation-notice">
                    上一張訂單已提交付款證明，正等待確認。此訂單不會被取消；請勿重複付款。
                  </p>
                )}
                <div onClick={() => setTier("basic")} className={`rounded-2xl p-4 cursor-pointer ${tier === "basic" ? "border-2 border-orange-500 bg-orange-50/50" : "border border-gray-200"}`}>
                  <div className="flex justify-between font-bold"><span>基本版{tier === "basic" ? " ✓ 已選" : ""}</span><span className="text-orange-600">HK$88/月</span></div>
                  <p className="text-sm text-orange-600 font-bold mt-1">首月試用 HK$38 · 年費 HK$880（送兩個月）</p>
                  <ul className="text-sm text-gray-600 mt-2 space-y-1">
                    <li>✓ 最近三年全部品種成交解鎖</li><li>✓ 升跌指數表完整版</li><li>✓ 中位/最高/最低統計</li><li>✓ 每月新增品種優先睇</li><li>✓ 成交紀錄一鍵分享</li>
                  </ul>
                  {statusQ.data?.trial.status === "available" && (
                    <div className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3">
                      <p className="text-sm font-bold text-green-800">已登入用戶可免費試用基本版 30 日</p>
                      <p className="mt-1 text-xs text-green-700">不用付款；每個帳戶只可領取一次，試用到期後會自動切回免費模式。</p>
                      <button
                        type="button"
                        disabled={claimBasicTrial.isPending}
                        onClick={(event) => { event.stopPropagation(); setMsg(""); claimBasicTrial.mutate(); }}
                        className="w-full mt-2 bg-green-600 disabled:opacity-50 text-white font-bold rounded-full py-2.5"
                        data-testid="button-market-index-claim-basic-trial"
                      >
                        {claimBasicTrial.isPending ? "開通中…" : "免費試用基本版 30 日"}
                      </button>
                    </div>
                  )}
                  {statusQ.data?.trial.status === "used" && <p className="mt-2 text-xs font-semibold text-amber-700" data-testid="market-index-paid-flow-after-trial">免費試用已使用；可選下方付費方案重新開通。</p>}
                  {statusQ.data?.trial.status === "unavailable" && <p className="mt-2 text-xs text-gray-500">試用狀態暫時無法讀取，請稍後再試。</p>}
                  <div className="flex gap-2 mt-3">
                    <button type="button" onClick={() => setBilling("monthly")} className={`flex-1 rounded-full py-2 text-sm font-bold ${billing === "monthly" ? "bg-orange-500 text-white" : "bg-orange-50 text-orange-600"}`}>月費 · 首月 HK$38</button>
                    <button type="button" onClick={() => setBilling("yearly")} className={`flex-1 rounded-full py-2 text-sm font-bold ${billing === "yearly" ? "bg-orange-500 text-white" : "bg-orange-50 text-orange-600"}`}>年費 HK$880</button>
                  </div>
                  <button type="button" disabled={createOrder.isPending || cancelPendingOrder.isPending || Boolean(statusQ.data?.order && ["pending_payment", "pending_confirmation"].includes(statusQ.data.order.status))} onClick={async () => { setMsg(""); const generation = subscriptionFlowGeneration.current; try { const o = await createOrder.mutateAsync({ plan: billing }); if (subscriptionFlowGeneration.current !== generation) { cancelPendingOrder.mutate({ orderNo: o.orderNo }); return; } setOrder(o); setStep(3); } catch (e: any) { setMsg(e?.message || "建立訂單失敗，請稍後再試"); } }} className="w-full mt-3 bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full py-3">{createOrder.isPending ? "建立訂單中…" : statusQ.data?.order?.status === "pending_confirmation" ? "已有訂單待確認" : statusQ.data?.order?.status === "pending_payment" ? "請先取消舊訂單" : "確認基本版，建立訂單"}</button>
                </div>
                <div onClick={() => setTier("pro")} className={`rounded-2xl p-4 cursor-pointer ${tier === "pro" ? "border-2 border-orange-500 bg-orange-50/50" : "border border-gray-200"}`}>
                  <div className="flex justify-between font-bold"><span>進階版{tier === "pro" ? " ✓ 已選" : ""}</span><span className="text-orange-600">HK$188/月</span></div>
                  <p className="text-sm text-gray-500 mt-1">全部年份 + 圖片識別查詢 + 新成交通知</p>
                  <button type="button" onClick={e => { e.stopPropagation(); setTier("pro"); setComingSoon(true); }} className="w-full mt-3 bg-orange-500 text-white font-bold rounded-full py-2.5">開通進階版</button>
                </div>
              </div>
            )}
            {step === 3 && order && (
              <div className="space-y-3 text-sm">
                <div className="bg-orange-50 rounded-xl p-3 space-y-1">
                  <p>訂單編號：<b>{order.orderNo}</b></p>
                  <p>計劃：基本版{billing === "yearly" ? "年費" : "月費（首月試用）"} · 金額：<b>HK${order.amount}</b></p>
                  <p>狀態：<b>待付款</b></p>
                </div>
                <h3 className="font-bold">FPS 轉數快付款</h3>
                {statusQ.data?.fpsQrUrl ? <img src={statusQ.data.fpsQrUrl} alt="FPS 收款碼" className="w-44 h-44 object-contain mx-auto border rounded-xl" /> : null}
                {statusQ.data?.fpsInfo ? <p className="whitespace-pre-wrap bg-gray-50 rounded-xl p-3">{statusQ.data.fpsInfo}</p> : <p className="bg-gray-50 rounded-xl p-3 text-gray-500">其他收款資料待商戶設定；亦可使用以下轉數快收款方式。</p>}
                <div className="space-y-2" data-testid="market-index-fps-payment-methods">
                  <div className="rounded-xl border border-orange-100 bg-gray-50 p-3">
                    <p className="font-semibold">轉數快電話號碼：97927793</p>
                    <p className="mt-1 text-xs text-gray-600">收款人姓名：YEE W** K****</p>
                  </div>
                  <div className="rounded-xl border border-orange-100 bg-gray-50 p-3">
                    <p className="font-semibold">轉數快識別碼：118018621</p>
                    <p className="mt-1 text-xs text-gray-600">收款人姓名：YEE W** K****</p>
                  </div>
                </div>
                <p>付款備註請填訂單編號：<b>{order.orderNo}</b></p>
                <label className="block cursor-pointer">
                  <span className="flex items-center justify-center gap-2 w-full border-2 border-dashed border-orange-400 bg-orange-50 text-orange-600 font-bold text-base rounded-2xl py-5">📷 {proofUrl ? "重新揀選付款截圖" : "上載付款截圖"}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; setMsg(""); setUploading(true); try { const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); }); const up = await uploadImage.mutateAsync({ imageData: dataUrl.split(",")[1] || "", fileName: f.name, mimeType: f.type || "image/jpeg" }); setProofUrl(up.url); } catch (err: any) { setMsg(err?.message || "上載失敗，請再試"); } finally { setUploading(false); } }} />
                </label>
                {uploading && <p className="text-orange-600">上載中…</p>}
                {proofUrl && <div className="text-center"><img src={proofUrl} alt="付款截圖預覽" className="w-full max-h-56 object-contain border-2 border-green-300 rounded-xl" /><p className="text-green-600 text-xs font-bold mt-1">✓ 已揀選截圖，可撳上面大按鈕重揀</p></div>}
                <button type="button" disabled={!proofUrl || submitProof.isPending} onClick={async () => { setMsg(""); try { const o = await submitProof.mutateAsync({ orderNo: order.orderNo, proofImageUrl: proofUrl }); setOrder(o); setStep(4); statusQ.refetch(); } catch (e: any) { setMsg(e?.message || "提交失敗，請再試"); } }} className="w-full bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full py-3">已付款，提交確認</button>
                <p className="text-xs text-gray-400 text-center">信用卡 / PayMe 付款未開通</p>
              </div>
            )}
            {step === 4 && (
              <div className="space-y-3 text-sm text-center">
                {statusQ.data?.active ? (<>
                  <p className="text-3xl">✅</p><p className="font-bold text-green-600">基本版已開通</p>
                  <p>到期日：{statusQ.data.expiresAt ? statusQ.data.expiresAt.slice(0, 10) : ""}</p>
                  <button type="button" onClick={() => { setMode("sub"); setShowSub(false); }} className="w-full bg-orange-500 text-white font-bold rounded-full py-3">開始使用</button>
                </>) : (<>
                  <p className="text-3xl">⏳</p><p className="font-bold">狀態：待確認</p>
                  {order && <p>訂單編號：{order.orderNo}</p>}
                  <p className="text-gray-600">商戶確認後自動開通，開通後登入即可解鎖最近三年成交。</p>
                  <button type="button" onClick={() => statusQ.refetch()} className="w-full bg-orange-50 text-orange-600 font-bold rounded-full py-2.5">重新整理狀態</button>
                </>)}
              </div>
            )}
            <button type="button" onClick={closeSubscriptionFlow} className="w-full mt-4 text-gray-400 text-sm" data-testid="button-close-market-index-subscription">取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
