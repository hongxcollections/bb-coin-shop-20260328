import { useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import Header from "@/components/Header";
// @ts-ignore JSON data file
import rawData from "@/data/marketIndexData.json";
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
const SUB_VARIETIES = ["袁大頭三年","袁大頭八年","袁大頭九年","袁大頭十年"];
const DATA_BY_SUB: Record<string, DataSet> = { "袁大頭三年": data, "袁大頭八年": rawYear8 as unknown as DataSet, "袁大頭九年": rawYear9 as unknown as DataSet, "袁大頭十年": rawYear10 as unknown as DataSet };
const fmt = (n: number | null | undefined) => n == null ? "—" : "HK$" + n.toLocaleString("en-HK");
const VARIETIES = ["機制幣", "紙幣"];
const RATINGS = ["PCGS", "NGC", "公博", "中乾"];
const SCORES = ["MS61","MS62","MS63","MS64","MS64+","MS65","MS66","MS67","MS68","MS69","MS70","MS","PF","樣幣"];

function ChipGroup({ label, options, selected, onToggle, single }: { label: string; options: string[]; selected: string[]; onToggle: (v: string) => void; single?: boolean }) {
  return (
    <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4">
      <div className="text-sm font-bold text-gray-700 mb-2">{label}（{single ? "單選" : "可多選"}）</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map(o => {
          const on = selected.includes(o);
          return <button key={o} type="button" aria-pressed={on} onClick={() => onToggle(o)} className={on ? "px-2.5 py-[5px] rounded-full text-[11px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2.5 py-[5px] rounded-full text-[11px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>;
        })}
      </div>
    </div>
  );
}

const YEAR3_VARIETIES = ["普通版", "三角圓", "O版", "淺O", "竹節花", "山東大扣", "新疆版", "湖南捲髮", "甘肅版", "甘肅加字版", "開口貝", "粗髮", "福建版", "雲南版", "武昌版", "小嘉禾", "T字邊", "鷹洋邊", "簽字版樣幣", "蘇維埃加蓋"];
const varietyLabel = (v: string) => (v === "竹節花" ? "竹節花/粗葉" : v);
const VARIETIES_BY_SUB: Record<string, string[]> = { "袁大頭三年": YEAR3_VARIETIES };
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
  return { item: "袁大頭三年", basis: data.basis, grades };
}
const HOUSES = ["全部", "Spink", "Stack's Bowers", "Heritage", "北京阿城哥", "上海泓盛", "中國嘉德", "北京誠軒", "北京保利"];
function PhotoViewer({ rec, src, onClose }: { rec: Rec; src?: string; onClose: () => void }) {
  const [scale, setScale] = useState(1); const [tx, setTx] = useState(0); const [ty, setTy] = useState(0);
  const photos = rec.photos?.length ? rec.photos : rec.photo ? [rec.photo] : []; const [idx, setIdx] = useState(() => Math.max(0, photos.indexOf(src || rec.photo || ""))); const go = (d: number) => { setIdx((i) => (i + d + photos.length) % photos.length); setScale(1); setTx(0); setTy(0); }; const last = useRef<{ d: number; x: number; y: number } | null>(null);
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, []);
  const dist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  return (
    <div className="fixed inset-0 z-[90] bg-black/95 flex flex-col" role="dialog" aria-label="拍品相片">
      <button type="button" aria-label="關閉相片" onClick={onClose} className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-xl leading-none">✕</button>
      <div className="flex-1 overflow-hidden flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
        onTouchStart={(e) => { last.current = e.touches.length === 2 ? { d: dist(e.touches), x: 0, y: 0 } : { d: 0, x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchMove={(e) => { if (!last.current) return; if (e.touches.length === 2) { const d = dist(e.touches); if (last.current.d) setScale((s) => Math.min(5, Math.max(1, s * d / last.current!.d))); last.current = { d, x: 0, y: 0 }; } else if (e.touches.length === 1 && scale > 1) { setTx((v) => v + e.touches[0].clientX - last.current!.x); setTy((v) => v + e.touches[0].clientY - last.current!.y); last.current = { d: 0, x: e.touches[0].clientX, y: e.touches[0].clientY }; } }}
        onTouchEnd={(e) => { const dx = last.current && scale <= 1 ? e.changedTouches[0].clientX - last.current.x : 0; last.current = null; if (scale <= 1) { setTx(0); setTy(0); if (Math.abs(dx) > 50 && photos.length > 1) go(dx < 0 ? 1 : -1); } }}
        onMouseDown={(e) => { last.current = { d: 0, x: e.clientX, y: e.clientY }; }}
        onMouseMove={(e) => { if (last.current && e.buttons === 1 && scale > 1) { setTx((v) => v + e.clientX - last.current!.x); setTy((v) => v + e.clientY - last.current!.y); last.current = { d: 0, x: e.clientX, y: e.clientY }; } }}
        onMouseUp={() => { last.current = null; }}
        onWheel={(e) => setScale((s) => Math.min(5, Math.max(1, s * (e.deltaY < 0 ? 1.1 : 0.9))))}
        onDoubleClick={() => { if (scale > 1) { setScale(1); setTx(0); setTy(0); } else setScale(2); }}>
        <img src={photos[idx] || src || rec.photo} alt={rec.title_zh || rec.title || "拍品相片"} draggable={false} className="max-w-full max-h-full object-contain select-none" style={{ transform: "translate(" + tx + "px," + ty + "px) scale(" + scale + ")" }} />
      </div>
      {photos.length > 1 && (<><button type="button" aria-label="上一幅" onClick={() => go(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-2xl leading-none">‹</button><button type="button" aria-label="下一幅" onClick={() => go(1)} className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-2xl leading-none">›</button></>)}
      <p className="text-center text-white/80 text-sm pb-[calc(16px+env(safe-area-inset-bottom))] pt-2">來源：{rec.house}{photos.length > 1 ? `（${idx + 1}/${photos.length}，左右滑動睇其他相，雙指拉大縮小）` : "（雙指拉大縮小，拖動移動）"}</p>
    </div>
  );
}

function GradeSection({ score, free, sub, varieties, ratings, label }: { score: string; free: boolean; sub: string; varieties: string[]; ratings: string[]; label: string }) {
  const [src, setSrc] = useState<Rec | null>(null); const [photo, setPhoto] = useState<{ rec: Rec; src: string } | null>(null);
  const [houses, setHouses] = useState<string[]>(["全部"]);
  const toggleHouse = (h: string) => setHouses(prev => h === "全部" ? ["全部"] : prev.includes(h) ? (prev.filter(x => x !== h).length ? prev.filter(x => x !== h) : ["全部"]) : [...prev.filter(x => x !== "全部"), h]);
  useEffect(() => { if (!src) return; const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, [src]);
  const q = trpc.marketIndex.records.useQuery({ category: "機制幣", sub, varieties, score, ratings, houses }, { retry: 3, retryDelay: 1500 });
  const apiRecords = (q.data?.records ?? []) as Rec[];
  const g = q.data ? { records: apiRecords, summary: { yearly_index: q.data.yearly ?? {} }, note: undefined as string | undefined } : undefined;
  if (q.isError) return (<section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2><p className="mb-3">數據載入失敗，請重試。</p><div className="flex flex-wrap justify-center gap-1 mb-3">{HOUSES.map((h) => (<button key={h} type="button" onClick={() => toggleHouse(h)} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${houses.includes(h) ? "bg-orange-500 text-white" : "bg-white text-orange-600 border border-orange-300"}`}>{h}</button>))}</div><button type="button" onClick={() => q.refetch()} className="bg-orange-500 text-white rounded-full px-4 py-2 text-sm font-bold">重新載入</button></section>);
  if (q.isLoading) return (<section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2>載入中...</section>);
  if (!g) return <section className="bg-white rounded-2xl border border-orange-100 p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2>暫未有數據</section>;
  if (!g.records.length) return <section className="bg-white rounded-2xl border border-orange-100 p-6 text-center"><h2 className="font-bold text-lg mb-2">{label} PCGS {score}</h2><p className="text-gray-600">{g.note || "暫未有數據"}</p></section>;
  const allYears = g.summary.yearly_index ? Object.entries(g.summary.yearly_index).sort((a,b)=>a[0].localeCompare(b[0])) : []; const years = free ? allYears.filter(([y]) => parseInt(y,10) < new Date().getFullYear()-2) : allYears;
  const records = [...g.records].sort((a,b)=>b.date.localeCompare(a.date));
  const cutoffYear = new Date().getFullYear() - 2; const older = records.filter(r => parseInt((r.date || "").slice(0, 4), 10) < cutoffYear);
  const olderVisible = Math.ceil(older.length / 2);
  const filtered = houses.includes("全部") ? records : records.filter(r => houses.some(h => r.house.includes(h)));
  const vals = filtered.map(r => r.hammer_hkd).filter((n): n is number => n != null).sort((a, b) => a - b);
  const median = vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2] : Math.round((vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2)) : null;
  const high = vals.length ? vals[vals.length - 1] : null;
  const low = vals.length ? vals[0] : null;
  const isLocked = (r: Rec) => { if (!free) return false; const y = parseInt((r.date || "").slice(0, 4), 10); if (y >= cutoffYear) return true; return older.indexOf(r) >= olderVisible; };
  return (
    <section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4 sm:p-6 space-y-5">
      <h2 className="text-lg font-extrabold text-gray-900">{label} PCGS {score} <span className="text-sm font-normal text-gray-500">共 {filtered.length} 單成交</span></h2>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">中位價</div><div className="font-extrabold text-orange-600">{fmt(median)}</div></div>
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最高</div><div className={free ? "font-extrabold text-orange-600 blur-sm select-none" : "font-extrabold text-orange-600"}>{free ? "🔒 " : ""}{fmt(high)}</div></div>
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最低</div><div className={free ? "font-extrabold text-orange-600 blur-sm select-none" : "font-extrabold text-orange-600"}>{free ? "🔒 " : ""}{fmt(low)}</div></div>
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
              <div className={locked ? "blur-sm select-none pointer-events-none" : ""} aria-hidden={locked}>
                <div className="text-xs text-gray-500">{r.date} · {r.house}</div>{(r.photos?.length ? r.photos : r.photo ? [r.photo] : []).length > 0 && !locked && (<span className="flex flex-wrap justify-end gap-1 mt-1">{(r.photos?.length ? r.photos : [r.photo!]).map((src, i) => (<button key={src + i} type="button" aria-label={`放大拍品相片 ${i + 1}`} onClick={() => setPhoto({ rec: r, src })} className="shrink-0"><img src={src} alt={r.title_zh || r.title || "拍品相片"} loading="lazy" className="w-7 h-7 object-cover rounded-lg border" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} /></button>))}</span>)}<div className="font-bold text-gray-800 mt-0.5">{r.excerpt || (r.title_zh && /MS\d|PF\d/.test(r.title_zh) ? r.title_zh : [r.title_zh || r.title, score, r.variety && !["普通", "普通版"].includes(r.variety) ? r.variety : "", r.published_price].filter(Boolean).join("，"))}</div><div className="text-xs text-gray-500 mt-0.5">{r.auction_name || r.auction || r.house}</div><div className="text-xs text-gray-500 mt-0.5">Lot {r.lot} · {r.variety} · 公布價 {r.published_price} · 落槌價 <span className="font-extrabold text-orange-600 text-sm">{fmt(r.hammer_hkd)}</span></div>
                {!locked && <span className="inline-flex gap-3 mt-0.5">{(r.house.includes("泓盛") || r.house.includes("阿城哥")) ? <button type="button" onClick={() => setSrc(r)} className="text-xs text-orange-600 underline">來源連結</button> : <a href={r.url} target="_blank" rel="noreferrer" className="text-xs text-orange-600 underline">來源連結 ↗</a>}{!free && <button type="button" className="text-xs text-orange-600 underline" onClick={() => { const text = (r.title_zh || r.title || "") + " " + fmt(r.hammer_hkd) + " " + r.url; if (navigator.share) navigator.share({ title: "市場行情指數", text, url: r.url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(text); }}>一鍵分享</button>}</span>}
              </div>
              {locked && <div className="absolute inset-0 flex items-center justify-center text-sm font-bold text-orange-700">🔒 訂閱解鎖</div>}
            </div>); })}
        </div>
      <div>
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
  const [mode, setMode] = useState<"free" | "sub">("free");
  const [plan, setPlan] = useState<"basic" | "pro" | null>(null);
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
  const statusQ = trpc.marketIndex.status.useQuery(undefined, { refetchOnWindowFocus: true });
  const createOrder = trpc.marketIndex.createOrder.useMutation();
  const submitProof = trpc.marketIndex.submitProof.useMutation();
  const uploadImage = trpc.community.uploadImage.useMutation();
  useEffect(() => { if (statusQ.data?.active) setMode("sub"); }, [statusQ.data?.active]);
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get("subscribe") === "1" && user && statusQ.data && !statusQ.data.active && !showSub) { window.history.replaceState(null, "", "/market-index"); openSub(); } }, [user, statusQ.data]);
  useEffect(() => { if (!showSub) return; const prevBody = document.body.style.overflow; const prevHtml = document.documentElement.style.overflow; document.body.style.overflow = "hidden"; document.documentElement.style.overflow = "hidden"; return () => { document.body.style.overflow = prevBody; document.documentElement.style.overflow = prevHtml; }; }, [showSub]);
  const openSub = () => { setComingSoon(false); setMsg(""); if (statusQ.data?.active) { setMode("sub"); return; } const o = statusQ.data?.order; if (!user) setStep(1); else if (o && o.status === "pending_payment") { setOrder(o); setBilling(o.plan === "yearly" ? "yearly" : "monthly"); setStep(3); } else if (o && o.status === "pending_confirmation") { setOrder(o); setStep(4); } else setStep(2); setShowSub(true); };
  const [step, setStep] = useState(1);
  const expiryDate = (() => { const d = new Date(); if (billing === "yearly") d.setMonth(d.getMonth() + 14); else d.setMonth(d.getMonth() + 1); return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); })();
  const [paperMsg, setPaperMsg] = useState(false);
  useEffect(() => { if (!paperMsg) return; const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, [paperMsg]);
  const [varieties, setVarieties] = useState<string[]>(["機制幣"]);
  const [ratings, setRatings] = useState<string[]>(["PCGS"]);
  const [scores, setScores] = useState<string[]>(["MS63"]);
  const [openVarietySub, setOpenVarietySub] = useState<string | null>("袁大頭三年");
  const [year3Varieties, setYear3Varieties] = useState<string[]>(["普通版"]);
  const toggleYear3Variety = (v: string) => setYear3Varieties(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  const [subVarieties, setSubVarieties] = useState<string[]>(["袁大頭三年"]);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>) => (v: string) => set(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  const supported = varieties.includes("機制幣") && ratings.includes("PCGS");
  const noDataRatings = ratings.filter(r => r !== "PCGS");
  const orderedScores = useMemo(() => scores.includes("任何分數") ? SCORES : SCORES.filter(s => scores.includes(s)), [scores]);
  return (
    <div className="min-h-screen bg-[#fff8f1]">
      <Header />
      <main className="max-w-5xl mx-auto px-4 pt-[6px] pb-28 space-y-4">
        <div className="flex flex-col">
          <div className="order-2 min-w-0 mt-1">
            <h1 className="text-[28px] leading-tight sm:text-4xl font-extrabold tracking-tight text-gray-900">市場行情指數</h1>
          </div>
          <div className="order-1 self-end text-right shrink-0">
            <div className="inline-flex rounded-full bg-white border border-orange-200 p-1 shadow-sm" role="group" aria-label="模式切換">
              <button type="button" onClick={() => setMode("free")} className={mode === "free" ? "px-2 py-0.5 rounded-full bg-orange-500 text-white text-[8px] leading-tight font-bold" : "px-2 py-0.5 rounded-full text-[8px] leading-tight text-gray-600"}>免費模式</button>
              <button type="button" onClick={openSub} className={mode === "sub" ? "px-2 py-0.5 rounded-full bg-orange-500 text-white text-[8px] leading-tight font-bold" : "px-2 py-0.5 rounded-full text-[8px] leading-tight text-gray-600"}>訂閱模式</button>
            </div>
            {mode === "free" ? <p className="text-[8px] leading-tight text-orange-600 mt-1">免費使用，某些功能受限制</p> : <p className="text-[8px] leading-tight text-green-600 mt-1">{plan === "pro" ? "進階版已開通：全部解鎖" : "基本版已開通：最近三年已解鎖"}</p>}
          </div>
        </div>
        <div className="-mt-3 w-full"><p className="text-[13px] sm:text-sm text-gray-500 whitespace-nowrap">大拍成交紀錄 · 付費訂閱全面解鎖</p><p className="text-[11px] sm:text-xs text-gray-400 mt-0.5 whitespace-nowrap">{subVarieties.join("、") || "袁大頭"} PCGS · 全部以落槌價計算，不含佣金</p></div>{mode === "sub" && plan === "basic" && <p className="text-sm text-orange-700 bg-orange-50 border border-orange-200 rounded-2xl px-3 py-2.5">⭐ 基本版：最近三年全部品種成交已解鎖 · 每月新增品種優先睇 · 成交紀錄一鍵分享</p>}<div className="grid sm:grid-cols-2 gap-4">
          {statusQ.data?.active && <div className="mt-2 inline-flex w-fit h-fit self-start justify-self-start items-center gap-2 rounded-full bg-green-50 border border-green-200 text-green-700 text-xs font-bold px-3 py-1.5"><span>✓ {statusQ.data.tier === "pro" ? "進階版" : "基本版"}訂閱中</span><span>有效期至 {statusQ.data.expiresAt ? statusQ.data.expiresAt.slice(0,10) : ""}</span></div>}
        <ChipGroup label="品種" single options={VARIETIES} selected={varieties} onToggle={v => v === "紙幣" ? setPaperMsg(true) : setVarieties([v])} />
      {varieties.includes("機制幣") && <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4">
        <div className="text-sm font-bold text-gray-700 mb-2">品種細分（可多選）</div>
        <div className="flex flex-wrap gap-1.5 items-start">
          {SUB_VARIETIES.map(o => (
            <div key={o} className="contents">
              <span className="inline-flex items-center gap-0.5">
                <button type="button" aria-pressed={subVarieties.includes(o)} onClick={() => o === "袁大頭三年" ? setSubVarieties(prev => prev.includes(o) ? prev.filter(x => x !== o) : [...prev, o]) : setPaperMsg(true)} className={subVarieties.includes(o) ? "px-2.5 py-[5px] rounded-full text-[11px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2.5 py-[5px] rounded-full text-[11px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>
                {VARIETIES_BY_SUB[o] && subVarieties.includes(o) && <button type="button" aria-label={openVarietySub === o ? "收起版式" : "展開版式"} aria-expanded={openVarietySub === o} onClick={() => setOpenVarietySub(openVarietySub === o ? null : o)} className="text-[10px] leading-none text-orange-600 px-0.5">{openVarietySub === o ? "▲" : "▼"}</button>}
              </span>
              {VARIETIES_BY_SUB[o] && subVarieties.includes(o) && openVarietySub === o && (
                <div className="w-full flex flex-wrap gap-1 pl-2">
                  {VARIETIES_BY_SUB[o].map(v => <button key={v} type="button" aria-pressed={year3Varieties.includes(v)} onClick={() => toggleYear3Variety(v)} className={`text-[10px] px-2 py-0.5 rounded-full border ${year3Varieties.includes(v) ? "bg-orange-600 text-white border-orange-600" : "bg-white text-gray-600 border-orange-200"}`}>{varietyLabel(v)}</button>)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>}
          <ChipGroup label="評級" options={RATINGS} selected={ratings} onToggle={toggle(setRatings)} />
      <ChipGroup label="分數" options={["任何分數", ...SCORES]} selected={scores} onToggle={v => setScores(prev => v === "任何分數" ? ["任何分數"] : prev.includes(v) ? (prev.filter(x => x !== v).length ? prev.filter(x => x !== v) : ["任何分數"]) : [...prev.filter(x => x !== "任何分數"), v])} />
        </div>
        <div className="bg-white rounded-2xl border border-orange-100 p-3 text-xs text-gray-500">數據來源：Spink、Stack's Bowers、Heritage、北京阿城哥、上海泓盛、中國嘉德、北京誠軒、北京保利</div>
        <div className="bg-white rounded-2xl border border-orange-100 p-4 text-center text-sm text-gray-500">北京保利：暫未有數據</div>
        {noDataRatings.map(r => <div key={r} className="bg-white rounded-2xl border border-orange-100 p-4 text-center text-sm text-gray-500">{r}：暫未有數據</div>)}
        {!supported || orderedScores.length === 0 || subVarieties.length === 0 ? (
          <div className="bg-white rounded-2xl border border-orange-100 p-10 text-center text-gray-500">暫未有數據</div>
        ) : SUB_VARIETIES.filter(sub => subVarieties.includes(sub)).flatMap(sub => orderedScores.map(s => <GradeSection key={sub+s} score={s} free={mode === "free"} sub={sub} varieties={sub === "袁大頭三年" ? year3Varieties : []} ratings={ratings} label={sub === "袁大頭三年" ? sub + " " + (year3Varieties.map(varietyLabel).join("、") || "未選版式") : sub} />))}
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
      </main>
            {paperMsg && (<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 px-6 pt-[84px] pb-[calc(76px+env(safe-area-inset-bottom))]" onClick={() => setPaperMsg(false)}><div className="bg-white rounded-2xl px-8 py-6 text-center shadow-xl max-h-full overflow-y-auto" onClick={e => e.stopPropagation()}><p className="font-bold text-orange-600 text-lg">數據更新中。。。</p><button type="button" onClick={() => setPaperMsg(false)} className="mt-4 bg-orange-500 text-white font-bold rounded-full px-8 py-2">知道了</button></div></div>)}
      {showSub && (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/50 px-3 pt-[84px] pb-[calc(76px+env(safe-area-inset-bottom))]" onClick={() => setShowSub(false)}>
          <div className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-160px-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain touch-pan-y p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-bold text-orange-600">開通基本版</h2>
              <button type="button" onClick={() => setShowSub(false)} className="text-gray-400 text-xl leading-none">×</button>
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
                <a href="/login?from=%2Fmarket-index%3Fsubscribe%3D1" className="block text-center w-full bg-orange-500 text-white font-bold rounded-full py-3">註冊 / 登入</a>
                <p className="text-xs text-gray-400 text-center">登入後返回此頁，再撳「訂閱模式」繼續。</p>
              </div>
            )}
            {step === 2 && (
              <div className="space-y-3">
                <div onClick={() => setTier("basic")} className={`rounded-2xl p-4 cursor-pointer ${tier === "basic" ? "border-2 border-orange-500 bg-orange-50/50" : "border border-gray-200"}`}>
                  <div className="flex justify-between font-bold"><span>基本版{tier === "basic" ? " ✓ 已選" : ""}</span><span className="text-orange-600">HK$88/月</span></div>
                  <p className="text-sm text-orange-600 font-bold mt-1">首月試用 HK$38 · 年費 HK$880（送兩個月）</p>
                  <ul className="text-sm text-gray-600 mt-2 space-y-1">
                    <li>✓ 最近三年全部品種成交解鎖</li><li>✓ 升跌指數表完整版</li><li>✓ 中位/最高/最低統計</li><li>✓ 每月新增品種優先睇</li><li>✓ 成交紀錄一鍵分享</li>
                  </ul>
                  <div className="flex gap-2 mt-3">
                    <button type="button" onClick={() => setBilling("monthly")} className={`flex-1 rounded-full py-2 text-sm font-bold ${billing === "monthly" ? "bg-orange-500 text-white" : "bg-orange-50 text-orange-600"}`}>月費 · 首月 HK$38</button>
                    <button type="button" onClick={() => setBilling("yearly")} className={`flex-1 rounded-full py-2 text-sm font-bold ${billing === "yearly" ? "bg-orange-500 text-white" : "bg-orange-50 text-orange-600"}`}>年費 HK$880</button>
                  </div>
                  <button type="button" disabled={createOrder.isPending} onClick={async () => { setMsg(""); try { const o = await createOrder.mutateAsync({ plan: billing }); setOrder(o); setStep(3); } catch (e: any) { setMsg(e?.message || "建立訂單失敗，請稍後再試"); } }} className="w-full mt-3 bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full py-3">{createOrder.isPending ? "建立訂單中…" : "確認基本版，建立訂單"}</button>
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
                {statusQ.data?.fpsInfo ? <p className="whitespace-pre-wrap bg-gray-50 rounded-xl p-3">{statusQ.data.fpsInfo}</p> : <p className="bg-gray-50 rounded-xl p-3 text-gray-500">收款資料待商戶設定，請聯絡商戶取得 FPS 收款資料後再付款。</p>}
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
            <button type="button" onClick={() => setShowSub(false)} className="w-full mt-4 text-gray-400 text-sm">取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
