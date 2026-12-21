import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Sparkles, MessageCircle, ZoomIn } from "lucide-react";
import {
  formatItemPrice,
  normalizeDisplayText,
  joaPresetAnswer,
  joaQuestionLabel,
  scrollAnswerIntoView,
  type HomeItemLike,
  type JoaPresetSettings,
  type PresetQuestion,
  type QuickFilter, type TodayPickMode, type TodayPickSettings } from "@/lib/virtualShopHome";
import JoaPresetSettingsEditor from "./JoaPresetSettingsEditor";

export interface HeroPick extends HomeItemLike {
  photoUrl?: string | null;
  locationText: string;
}

interface Props {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  quickFilter: QuickFilter;
  onQuickFilter: (f: QuickFilter) => void;
  counts: Record<QuickFilter, number>;
  joaPhotoUrl?: string | null;
  picks: HeroPick[];
  onPickClick: (id: number) => void;
  whatsappUrl?: string | null;
  canManageTodayPicks?: boolean;
  todayPickSettings?: TodayPickSettings;
  pickableItems?: HomeItemLike[];
  onSaveTodayPicks?: (settings: TodayPickSettings) => Promise<void> | void;
  savingTodayPicks?: boolean;
  joaSettings?: JoaPresetSettings;
  onSaveJoaSettings?: (settings: JoaPresetSettings) => Promise<void> | void;
  savingJoaSettings?: boolean;
}

const FILTERS: { key: QuickFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "new", label: "NEW 新貨" },
  { key: "sale", label: "特價" },
  { key: "editor", label: "小編推介" },
];

const QUESTIONS: { key: PresetQuestion | "owner"; label: string }[] = [
  { key: "price", label: "呢件幾錢？" },
  { key: "stock", label: "仲有冇貨？" },
  { key: "delivery", label: "點交收？" },
  { key: "owner", label: "問店主" },
];

/** 手機第一屏：搜尋框＋篩選掣＋AI 小編 Joa 大圖卡＋今日推介三件。 */
function formatPickPrice(item: HomeItemLike): string {
  const raw = item.priceType === "sale" && item.salePrice ? item.salePrice : item.price;
  const n = typeof raw === "string" ? Number(raw) : raw;
  if (!n || Number.isNaN(n)) return "查詢價錢";
  return `HK$${n.toLocaleString("en-HK")}`;
}

export default function VirtualShopHomeHero(p: Props) {
  const [askId, setAskId] = useState<number | null>(null);
  const [answer, setAnswer] = useState<string>("");
  const [activeQuestion, setActiveQuestion] = useState<PresetQuestion | null>(null);
  const [draftMode, setDraftMode] = useState<TodayPickMode>(p.todayPickSettings?.mode ?? "auto");
  const [draftIds, setDraftIds] = useState<number[]>(p.todayPickSettings?.itemIds ?? []);
  const [pickSearch, setPickSearch] = useState("");
  const [manualPickerOpen, setManualPickerOpen] = useState(false);
  const answerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setDraftMode(p.todayPickSettings?.mode ?? "auto");
    setDraftIds(p.todayPickSettings?.itemIds ?? []);
  }, [p.todayPickSettings?.mode, p.todayPickSettings?.itemIds?.join(",")]);
  const pickable = useMemo(() => {
    const q = pickSearch.trim().toLowerCase();
    return (p.pickableItems ?? []).filter((i) => !q || i.name.toLowerCase().includes(q));
  }, [p.pickableItems, pickSearch]);
  const toggleDraftId = (id: number) => setDraftIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 3 ? prev : [...prev, id]);
  const askItem = useMemo(
    () => p.picks.find((i) => i.id === askId) ?? p.picks[0] ?? null,
    [p.picks, askId],
  );
  useEffect(() => {
    if (answer) scrollAnswerIntoView(answerRef.current);
  }, [answer]);

  const ask = (key: PresetQuestion | "owner") => {
    if (key === "owner") {
      if (p.whatsappUrl) window.open(p.whatsappUrl, "_blank", "noopener");
      else setAnswer("店主 WhatsApp 未設定，請用查詢清單或者 Messenger 聯絡店主。");
      return;
    }
    if (activeQuestion === key) { setActiveQuestion(null); setAnswer(""); return; }
    setActiveQuestion(key);
    setAnswer(joaPresetAnswer(key, askItem, askItem?.locationText ?? "", p.joaSettings));
  };
  return (
    <section className="space-y-3" data-testid="shop-home-hero">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-pink-500" />
        <input
          value={p.searchQuery}
          onChange={(e) => p.onSearchChange(e.target.value)}
          placeholder="搜尋：馬鈔 / 龍銀 / 熊貓…"
          aria-label="搜尋全店貨品"
          className="h-12 w-full rounded-full border-2 border-pink-200 bg-white pl-11 pr-11 text-[15px] shadow-sm outline-none focus:border-pink-500"
        />
        {p.searchQuery && (
          <button type="button" aria-label="清除搜尋" onClick={() => p.onSearchChange("")}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-pink-50 text-pink-600">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="快速篩選">
        {FILTERS.map((f) => {
          const active = p.quickFilter === f.key;
          return (
            <button key={f.key} type="button" role="tab" aria-selected={active}
              onClick={() => p.onQuickFilter(f.key)}
              className={`min-h-11 rounded-full px-1 py-2 text-[13px] font-bold leading-tight shadow-sm transition ${
                active ? "bg-pink-600 text-white" : "bg-white text-pink-700 ring-1 ring-pink-200"}`}>
              {f.label}
              <span className={`block text-[11px] font-medium ${active ? "text-pink-100" : "text-slate-400"}`}>
                {p.counts[f.key]} 件
              </span>
            </button>
          );
        })}
      </div>
      <div id="joa-editor-card" className="overflow-hidden rounded-3xl bg-gradient-to-br from-pink-600 via-pink-500 to-rose-400 text-white shadow-md">
        <div className="flex gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold text-pink-100">
              <Sparkles className="h-4 w-4" /> AI 小編 Joa
            </p>
            <h2 className="mt-1 text-[22px] font-black leading-snug">今日推介貨品</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-pink-50">
              {askItem ? `問緊：${normalizeDisplayText(askItem.name)}` : "撳下面推介貨睇近鏡，或者直接問我。"}
            </p>
          </div>
            <button type="button" data-testid="joa-current-pick-photo" onClick={() => (askItem ? p.onOpenItem(askItem.id) : p.onOpenPresenterCase())} className={askItem?.photoUrl ? "block shrink-0" : "flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white/20 ring-2 ring-white/60"} aria-label={askItem ? `打開推介貨品：${askItem.name}` : "打開小編 Joa 展櫃"}>
              {askItem?.photoUrl ? (
                <img src={askItem.photoUrl} alt={askItem.name} loading="eager" className="h-auto max-h-32 w-32 rounded-2xl object-contain" />
              ) : p.joaPhotoUrl ? (
                <img src={p.joaPhotoUrl} alt="小編 Joa 主持人相" loading="eager" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="px-2 text-center text-sm font-bold text-white">小編 Joa</span>
              )}
            </button>
        </div>
        <div className="flex flex-wrap gap-2 px-4 pb-4">
          {QUESTIONS.map((q) => (
            <button key={q.key} type="button" onClick={() => ask(q.key)} aria-pressed={activeQuestion === q.key} data-testid={`joa-preset-${q.key}`}
              className={`min-h-10 rounded-full px-3.5 py-2 text-[13px] font-bold shadow-sm ${
                q.key === "owner" ? "bg-emerald-500 text-white" : "bg-white text-pink-700"}`}>
              {q.key === "owner" && <MessageCircle className="mr-1 inline h-4 w-4" />}{q.key === "owner" ? q.label : joaQuestionLabel(p.joaSettings, q.key)}
            </button>
          ))}
        </div>
        {answer && (
          <div ref={answerRef} data-testid="joa-home-answer" style={{ scrollMarginBottom: "11rem" }} className="mx-4 mb-4 whitespace-pre-line rounded-2xl bg-white px-3.5 py-3 text-[14px] leading-relaxed text-slate-800" role="status">
            <span className="font-bold text-pink-600">Joa：</span>{answer}
          </div>
        )}
      </div>
      <div className="space-y-2.5">
        <h3 className="px-1 text-[15px] font-black text-slate-800">今日推介貨品</h3>
                {p.canManageTodayPicks && p.onSaveJoaSettings && p.joaSettings && (<div className="mt-2"><JoaPresetSettingsEditor key={JSON.stringify(p.joaSettings)} settings={p.joaSettings} onSave={p.onSaveJoaSettings} saving={p.savingJoaSettings} idPrefix="home" /></div>)}
      {p.canManageTodayPicks && (
          <div className="mt-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-pink-100 text-slate-800" data-testid="today-pick-settings">
            <p className="text-[13px] font-black">商戶設定：今日推介貨品</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">只有店主／super-admin 見到，客人唔會見到呢個設定。</p>
            <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="今日推介模式">
              <button type="button" role="radio" aria-checked={draftMode === "auto"} data-testid="today-pick-mode-auto"
                onClick={() => { setDraftMode("auto"); void p.onSaveTodayPicks?.({ mode: "auto", itemIds: draftIds }); }}
                className={`min-h-11 rounded-xl px-2 py-2 text-[13px] font-bold ${draftMode === "auto" ? "bg-pink-600 text-white" : "bg-pink-50 text-pink-700 ring-1 ring-pink-200"}`}>
                自動輪換
              </button>
              <button type="button" role="radio" aria-checked={draftMode === "manual"} data-testid="today-pick-mode-manual"
                aria-expanded={draftMode === "manual" && manualPickerOpen} onClick={() => { if (draftMode === "manual") setManualPickerOpen((open) => !open); else { setDraftMode("manual"); setManualPickerOpen(true); } }}
                className={`min-h-11 rounded-xl px-2 py-2 text-[13px] font-bold ${draftMode === "manual" ? "bg-pink-600 text-white" : "bg-pink-50 text-pink-700 ring-1 ring-pink-200"}`}>
                自己揀三件 {draftMode === "manual" ? (manualPickerOpen ? "收埋 ▴" : "展開 ▾") : ""}
              </button>
            </div>
            {draftMode === "manual" && !manualPickerOpen ? (
            <p className="mt-2 text-[12px] leading-relaxed text-slate-600">已揀 {draftIds.length}/3 件。撳「自己揀三件」展開更改，收埋唔會影響已儲存嘅選擇。</p>
          ) : draftMode === "auto" ? (
              <p className="mt-2 text-[12px] leading-relaxed text-slate-600">每日自動換三件：熱門一件、新貨一件、特價一件；冇嗰類用熱門補，已售唔展示。</p>
            ) : (
              <div className="mt-2">
                <p className="text-[12px] font-bold text-slate-700">已揀 {draftIds.length}/3 件{draftIds.length < 3 ? "，揀滿三件先可以儲存" : "，可以儲存"}</p>
                <input value={pickSearch} onChange={(e) => setPickSearch(e.target.value)} placeholder="搜尋貨名…" aria-label="搜尋要推介嘅貨品"
                  className="mt-2 h-11 w-full rounded-xl border border-pink-200 px-3 text-[14px] outline-none focus:border-pink-500" />
                <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-0.5" data-testid="today-pick-list">
                  {pickable.map((item) => {
                    const idx = draftIds.indexOf(item.id);
                    const selected = idx >= 0;
                    const sold = item.status === "sold";
                    return (
                      <button key={item.id} type="button" disabled={sold} aria-pressed={selected} data-testid={`today-pick-item-${item.id}`}
                        onClick={() => toggleDraftId(item.id)}
                        className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] ${selected ? "bg-pink-600 font-bold text-white" : "bg-slate-50 text-slate-800 ring-1 ring-slate-200"} ${sold ? "opacity-40" : ""}`}>
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/25 text-[12px] font-black ring-1 ring-current">{selected ? idx + 1 : ""}</span>
                        <span className="min-w-0 flex-1 truncate">{normalizeDisplayText(item.name)}{sold ? "（已售）" : ""}</span>
                        <span className="shrink-0 font-bold">{formatPickPrice(item)}</span>
                      </button>
                    );
                  })}
                  {pickable.length === 0 && <p className="py-3 text-center text-[12px] text-slate-500">搵唔到貨品</p>}
                </div>
                <button type="button" disabled={draftIds.length !== 3 || p.savingTodayPicks} data-testid="today-pick-save"
                  onClick={() => void p.onSaveTodayPicks?.({ mode: "manual", itemIds: draftIds })}
                  className="mt-2 min-h-11 w-full rounded-xl bg-pink-600 px-3 py-2 text-[14px] font-black text-white disabled:opacity-40">
                  {p.savingTodayPicks ? "儲存中…" : "儲存自己揀嘅三件"}
                </button>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">儲存後即時生效；揀咗嘅貨品之後賣出或唔存在，會自動用熱門貨品補位。</p>
              </div>
            )}
          </div>
        )}
        {p.picks.map((item) => {
          const price = formatItemPrice(item);
          return (
            <article key={item.id} className="flex gap-3 rounded-3xl bg-white p-3 shadow-sm ring-1 ring-pink-100">
              <button type="button" onClick={() => p.onPickClick(item.id)} className="shrink-0" aria-label={`睇近鏡 ${item.name}`}>
                {item.photoUrl ? (
                  <img src={item.photoUrl} alt={`${item.name} 真實近鏡`} loading="lazy"
                    className="h-24 w-24 rounded-2xl object-cover" />
                ) : (
                  <span className="flex h-24 w-24 items-center justify-center rounded-2xl bg-pink-50 text-3xl">🪙</span>
                )}
              </button>
              <div className="min-w-0 flex-1">
                <span className="inline-block rounded-full bg-pink-600 px-2 py-0.5 text-[11px] font-bold text-white">小編推介</span>
                <button type="button" onClick={() => p.onPickClick(item.id)} className="mt-1 block text-left">
                  <span className="line-clamp-2 text-[15px] font-bold leading-snug text-slate-900">{normalizeDisplayText(item.name)}</span>
                </button>
                <p className="mt-0.5 text-[12px] text-slate-500">{item.locationText}</p>
                <p className="mt-1 text-[16px] font-black text-pink-600">{price ?? "查詢價"}</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
                  <button type="button" onClick={() => p.onPickClick(item.id)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-full bg-pink-50 px-3 py-1.5 text-[13px] font-bold text-pink-700">
                    <ZoomIn className="h-4 w-4" />睇近鏡
                  </button>
                  <button type="button" onClick={() => { setAskId(item.id); setAnswer(""); document.getElementById("joa-editor-card")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}
                    className="min-h-9 rounded-full bg-slate-100 px-3 py-1.5 text-[13px] font-bold text-slate-700">
                    問 小編Joa
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        {!p.picks.length && <p className="rounded-2xl bg-white px-4 py-3 text-sm text-slate-500">今日推介貨品準備中，請問店主。</p>}
      </div>
    </section>
  );
}
