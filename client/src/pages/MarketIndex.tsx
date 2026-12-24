import { useMemo, useState } from "react";
import Header from "@/components/Header";
// @ts-ignore JSON data file
import rawData from "@/data/marketIndexData.json";
// @ts-ignore JSON data file
import rawYear8 from "@/data/marketIndexYear8.json";
// @ts-ignore JSON data file
import rawYear9 from "@/data/marketIndexYear9.json";
// @ts-ignore JSON data file
import rawYear10 from "@/data/marketIndexYear10.json";

type Rec = { date: string; house: string; lot: string; variety: string; published_price: string; hammer_hkd: number; url: string; auction?: string; title?: string; auction_name?: string; title_zh?: string };
type Grade = { summary: { count: number; median_hkd: number | null; high_hkd: number | null; low_hkd: number | null; yearly_index: Record<string, { avg_hkd: number; index: number; count: number }> | null }; note: string; records: Rec[] };
type DataSet = { item: string; basis: string; grades: Record<string, Grade> };
const data = rawData as unknown as DataSet;
const SUB_VARIETIES = ["袁大頭三年","袁大頭八年","袁大頭九年","袁大頭十年"];
const DATA_BY_SUB: Record<string, DataSet> = { "袁大頭三年": data, "袁大頭八年": rawYear8 as unknown as DataSet, "袁大頭九年": rawYear9 as unknown as DataSet, "袁大頭十年": rawYear10 as unknown as DataSet };
const fmt = (n: number | null | undefined) => n == null ? "—" : "HK$" + n.toLocaleString("en-HK");
const VARIETIES = ["機制幣", "紙幣"];
const RATINGS = ["PCGS", "NGC", "公博", "中乾"];
const SCORES = ["MS61","MS62","MS63","MS64","MS65","MS66","MS67","MS68","MS69","MS70","MS","PF","樣幣"];

function ChipGroup({ label, options, selected, onToggle }: { label: string; options: string[]; selected: string[]; onToggle: (v: string) => void }) {
  return (
    <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4">
      <div className="text-sm font-bold text-gray-700 mb-2">{label}（可多選）</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map(o => {
          const on = selected.includes(o);
          return <button key={o} type="button" aria-pressed={on} onClick={() => onToggle(o)} className={on ? "px-2 py-1 rounded-full text-[9px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2 py-1 rounded-full text-[9px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>;
        })}
      </div>
    </div>
  );
}

function GradeSection({ score, free, dataset, label }: { score: string; free: boolean; dataset: DataSet; label: string }) {
  const g = dataset.grades[score];
  if (!g) return <section className="bg-white rounded-2xl border border-orange-100 p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2>暫無數據</section>;
  if (!g.records.length) return <section className="bg-white rounded-2xl border border-orange-100 p-6 text-center"><h2 className="font-bold text-lg mb-2">{label} PCGS {score}</h2><p className="text-gray-600">{g.note || "暫無數據"}</p></section>;
  const years = g.summary.yearly_index ? Object.entries(g.summary.yearly_index).sort((a,b)=>a[0].localeCompare(b[0])) : [];
  const records = [...g.records].sort((a,b)=>b.date.localeCompare(a.date));
  const cutoffYear = new Date().getFullYear() - 2; const isLocked = (r: Rec) => free && parseInt(r.date.slice(0, 4), 10) >= cutoffYear;
  return (
    <section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4 sm:p-6 space-y-5">
      <h2 className="text-lg font-extrabold text-gray-900">{label} PCGS {score} <span className="text-sm font-normal text-gray-500">共 {g.summary.count} 單成交</span></h2>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">中位價</div><div className="font-extrabold text-orange-600">{fmt(g.summary.median_hkd)}</div></div>
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最高</div><div className="font-extrabold text-orange-600">{fmt(g.summary.high_hkd)}</div></div>
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最低</div><div className="font-extrabold text-orange-600">{fmt(g.summary.low_hkd)}</div></div>
      </div>
      <div>
        <h3 className="font-bold text-gray-800 mb-2">成交明細（最近成交在上）</h3>
        {free && <p className="text-sm text-orange-600 bg-orange-50 rounded-lg px-3 py-2 mb-3">🔒 免費模式：最近三年成交紀錄已模糊鎖定，訂閱模式可全面解鎖；第四年或之前紀錄可見。</p>}
        <div className="space-y-2">
          {records.map((r, i) => { const locked = isLocked(r); return (
            <div key={r.date + r.lot + i} className="relative border border-orange-100 rounded-xl px-3 py-2.5">
              <div className={locked ? "blur-sm select-none pointer-events-none" : ""} aria-hidden={locked}>
                <div className="text-xs text-gray-500">{r.date} · {r.house}</div><div className="font-bold text-gray-800 mt-0.5">{(r.auction_name || r.auction || r.house) + " | " + (r.title_zh || r.title || "")}</div>{r.title_zh && <div className="text-xs text-gray-400 mt-0.5">{r.title}</div>}<div className="text-xs text-gray-500 mt-0.5">Lot {r.lot} · {r.variety} · 公布價 {r.published_price} · 落槌價 <span className="font-extrabold text-orange-600 text-sm">{fmt(r.hammer_hkd)}</span></div>
                {!locked && <a href={r.url} target="_blank" rel="noreferrer" className="text-xs text-orange-600 underline">來源連結 ↗</a>}
              </div>
              {locked && <div className="absolute inset-0 flex items-center justify-center text-sm font-bold text-orange-700">🔒 最近三年成交 · 訂閱解鎖</div>}
            </div>); })}
        </div>
      <div>
        <h3 className="font-bold text-gray-800 mb-2">升跌指數表（年度指數）</h3>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 pr-2">年份</th><th className="py-2 pr-2">平均落槌價</th><th className="py-2 pr-2">指數</th><th className="py-2 pr-2">升跌</th><th className="py-2">單數</th></tr></thead>
          <tbody>{years.map(([y, v], i) => { const prev = i > 0 ? years[i-1][1].index : null; const chg = prev ? Math.round((v.index - prev) / prev * 100) : null; return (
            <tr key={y} className="border-b border-orange-50"><td className="py-2 pr-2 font-bold">{y}</td><td className="py-2 pr-2">{fmt(v.avg_hkd)}</td><td className="py-2 pr-2"><span className="inline-block align-middle h-2 rounded bg-orange-500 mr-2" style={{ width: Math.min(100, v.index) + "px" }} />{v.index}</td><td className={chg == null ? "py-2 pr-2 text-gray-400" : chg >= 0 ? "py-2 pr-2 text-red-500 font-bold" : "py-2 pr-2 text-green-600 font-bold"}>{chg == null ? "—" : (chg >= 0 ? "▲ +" : "▼ ") + chg + "%"}</td><td className="py-2">{v.count}</td></tr>); })}</tbody>
        </table></div>
      </div>
        {g.note && <p className="text-xs text-gray-400 mt-3">{g.note}</p>}
      </div>
    </section>
  );
}

export default function MarketIndex() {
  const [mode, setMode] = useState<"free" | "sub">("free");
  const [varieties, setVarieties] = useState<string[]>(["機制幣"]);
  const [ratings, setRatings] = useState<string[]>(["PCGS"]);
  const [scores, setScores] = useState<string[]>(["MS63"]);
  const [subVariety, setSubVariety] = useState<string>("袁大頭三年");
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>) => (v: string) => set(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  const supported = varieties.length === 1 && varieties[0] === "機制幣" && ratings.length === 1 && ratings[0] === "PCGS";
  const orderedScores = useMemo(() => SCORES.filter(s => scores.includes(s)), [scores]);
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
              <button type="button" onClick={() => setMode("sub")} className={mode === "sub" ? "px-2 py-0.5 rounded-full bg-orange-500 text-white text-[8px] leading-tight font-bold" : "px-2 py-0.5 rounded-full text-[8px] leading-tight text-gray-600"}>訂閱模式</button>
            </div>
            {mode === "free" ? <p className="text-[8px] leading-tight text-orange-600 mt-1">免費使用，某些功能受限制</p> : <p className="text-[8px] leading-tight text-green-600 mt-1">訂閱模式（試版）：全部成交紀錄可見</p>}
          </div>
        </div>
        <div className="-mt-3 w-full"><p className="text-[13px] sm:text-sm text-gray-500 whitespace-nowrap">大拍成交紀錄 · 付費訂閱全面解鎖</p><p className="text-[11px] sm:text-xs text-gray-400 mt-0.5 whitespace-nowrap">{subVariety} PCGS · 全部以落槌價計算，不含佣金</p></div><div className="grid sm:grid-cols-2 gap-4">
          <ChipGroup label="品種" options={VARIETIES} selected={varieties} onToggle={toggle(setVarieties)} />
          <ChipGroup label="評級" options={RATINGS} selected={ratings} onToggle={toggle(setRatings)} />
        </div>
        {varieties.includes("機制幣") && <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4"><div className="text-sm font-bold text-gray-700 mb-2">品種細分（單選）</div><div className="flex flex-wrap gap-1.5">{SUB_VARIETIES.map(o => <button key={o} type="button" aria-pressed={subVariety===o} onClick={() => setSubVariety(o)} className={subVariety===o ? "px-2 py-1 rounded-full text-[9px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2 py-1 rounded-full text-[9px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>)}</div></div>}<ChipGroup label="分數" options={SCORES} selected={scores} onToggle={toggle(setScores)} />
        {!supported || orderedScores.length === 0 ? (
          <div className="bg-white rounded-2xl border border-orange-100 p-10 text-center text-gray-500">暫無數據</div>
        ) : orderedScores.map(s => <GradeSection key={subVariety+s} score={s} free={mode === "free"} dataset={DATA_BY_SUB[subVariety]} label={subVariety} />)}
        <p className="text-xs text-gray-400 text-center">註：全部以落槌價計算，不含佣金。數據來源見每單來源連結。</p>
      </main>
    </div>
  );
}
