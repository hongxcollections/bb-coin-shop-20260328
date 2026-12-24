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
          return <button key={o} type="button" aria-pressed={on} onClick={() => onToggle(o)} className={on ? "px-2.5 py-[5px] rounded-full text-[11px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2.5 py-[5px] rounded-full text-[11px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>;
        })}
      </div>
    </div>
  );
}

function GradeSection({ score, free, dataset, label }: { score: string; free: boolean; dataset: DataSet; label: string }) {
  const g = dataset.grades[score];
  if (!g) return <section className="bg-white rounded-2xl border border-orange-100 p-6 text-center text-gray-500"><h2 className="font-bold text-gray-800 mb-2">{score}</h2>暫無數據</section>;
  if (!g.records.length) return <section className="bg-white rounded-2xl border border-orange-100 p-6 text-center"><h2 className="font-bold text-lg mb-2">{label} PCGS {score}</h2><p className="text-gray-600">{g.note || "暫無數據"}</p></section>;
  const allYears = g.summary.yearly_index ? Object.entries(g.summary.yearly_index).sort((a,b)=>a[0].localeCompare(b[0])) : []; const years = free ? allYears.filter(([y]) => parseInt(y,10) < new Date().getFullYear()-2) : allYears;
  const records = [...g.records].sort((a,b)=>b.date.localeCompare(a.date));
  const cutoffYear = new Date().getFullYear() - 2; const older = records.filter(r => parseInt(r.date.slice(0, 4), 10) < cutoffYear);
  const olderVisible = Math.ceil(older.length / 2);
  const isLocked = (r: Rec) => { if (!free) return false; const y = parseInt(r.date.slice(0, 4), 10); if (y >= cutoffYear) return true; return older.indexOf(r) >= olderVisible; };
  return (
    <section className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4 sm:p-6 space-y-5">
      <h2 className="text-lg font-extrabold text-gray-900">{label} PCGS {score} <span className="text-sm font-normal text-gray-500">共 {g.summary.count} 單成交</span></h2>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">中位價</div><div className="font-extrabold text-orange-600">{fmt(g.summary.median_hkd)}</div></div>
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最高</div><div className={free ? "font-extrabold text-orange-600 blur-sm select-none" : "font-extrabold text-orange-600"}>{free ? "🔒 " : ""}{fmt(g.summary.high_hkd)}</div></div>
        <div className="bg-orange-50 rounded-xl p-3"><div className="text-xs text-gray-500">最低</div><div className={free ? "font-extrabold text-orange-600 blur-sm select-none" : "font-extrabold text-orange-600"}>{free ? "🔒 " : ""}{fmt(g.summary.low_hkd)}</div></div>
      </div>
      <div>
        <h3 className="font-bold text-gray-800 mb-2">成交明細（最近成交在上）</h3>
        {free && <p className="text-sm text-orange-600 bg-orange-50 rounded-lg px-3 py-2 mb-3">🔒 免費版：只顯示中位價同三年前紀錄一半，其餘模糊；訂閱基本版解鎖最近三年全部品種成交。</p>}
        <div className="space-y-2">
          {records.map((r, i) => { const locked = isLocked(r); return (
            <div key={r.date + r.lot + i} className="relative border border-orange-100 rounded-xl px-3 py-2.5">
              <div className={locked ? "blur-sm select-none pointer-events-none" : ""} aria-hidden={locked}>
                <div className="text-xs text-gray-500">{r.date} · {r.house}</div><div className="font-bold text-gray-800 mt-0.5">{(r.auction_name || r.auction || r.house) + " | " + (r.title_zh || r.title || "")}</div>{r.title_zh && <div className="text-xs text-gray-400 mt-0.5">{r.title}</div>}<div className="text-xs text-gray-500 mt-0.5">Lot {r.lot} · {r.variety} · 公布價 {r.published_price} · 落槌價 <span className="font-extrabold text-orange-600 text-sm">{fmt(r.hammer_hkd)}</span></div>
                {!locked && <span className="inline-flex gap-3 mt-0.5"><a href={r.url} target="_blank" rel="noreferrer" className="text-xs text-orange-600 underline">來源連結 ↗</a>{!free && <button type="button" className="text-xs text-orange-600 underline" onClick={() => { const text = (r.title_zh || r.title || "") + " " + fmt(r.hammer_hkd) + " " + r.url; if (navigator.share) navigator.share({ title: "市場行情指數", text, url: r.url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(text); }}>一鍵分享</button>}</span>}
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
        {g.note && <p className="text-xs text-gray-400 mt-3">{g.note}</p>}
      </div>
    </section>
  );
}

export default function MarketIndex() {
  const [mode, setMode] = useState<"free" | "sub">("free");
  const [plan, setPlan] = useState<"basic" | "pro" | null>(null);
  const [selPlan, setSelPlan] = useState<"basic" | "pro">("basic");
  const [showSub, setShowSub] = useState(false);
  const [payMethod, setPayMethod] = useState("FPS");
  const [notify, setNotify] = useState(true);
  const [demoMsg, setDemoMsg] = useState("");
  const [comingSoon, setComingSoon] = useState(false);
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [orderStatus, setOrderStatus] = useState("");
  const expiryDate = (() => { const d = new Date(); if (billing === "yearly") d.setMonth(d.getMonth() + 14); else d.setMonth(d.getMonth() + 1); return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); })();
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
              <button type="button" onClick={() => { setStep(1); setShowSub(true); }} className={mode === "sub" ? "px-2 py-0.5 rounded-full bg-orange-500 text-white text-[8px] leading-tight font-bold" : "px-2 py-0.5 rounded-full text-[8px] leading-tight text-gray-600"}>訂閱模式</button>
            </div>
            {mode === "free" ? <p className="text-[8px] leading-tight text-orange-600 mt-1">免費使用，某些功能受限制</p> : <p className="text-[8px] leading-tight text-green-600 mt-1">{plan === "pro" ? "進階版已開通（示範）：全部解鎖" : "基本版已開通（示範）：最近三年已解鎖"}</p>}
          </div>
        </div>
        <div className="-mt-3 w-full"><p className="text-[13px] sm:text-sm text-gray-500 whitespace-nowrap">大拍成交紀錄 · 付費訂閱全面解鎖</p><p className="text-[11px] sm:text-xs text-gray-400 mt-0.5 whitespace-nowrap">{subVariety} PCGS · 全部以落槌價計算，不含佣金</p></div>{mode === "sub" && plan === "basic" && <p className="text-sm text-orange-700 bg-orange-50 border border-orange-200 rounded-2xl px-3 py-2.5">⭐ 基本版：最近三年全部品種成交已解鎖 · 每月新增品種優先睇 · 成交紀錄一鍵分享</p>}<div className="grid sm:grid-cols-2 gap-4">
          <ChipGroup label="品種" options={VARIETIES} selected={varieties} onToggle={toggle(setVarieties)} />
          <ChipGroup label="評級" options={RATINGS} selected={ratings} onToggle={toggle(setRatings)} />
        </div>
        {varieties.includes("機制幣") && <div className="bg-white rounded-2xl border border-orange-100 shadow-sm p-4"><div className="text-sm font-bold text-gray-700 mb-2">品種細分（單選）</div><div className="flex flex-wrap gap-1.5">{SUB_VARIETIES.map(o => <button key={o} type="button" aria-pressed={subVariety===o} onClick={() => setSubVariety(o)} className={subVariety===o ? "px-2.5 py-[5px] rounded-full text-[11px] leading-tight font-bold bg-orange-500 text-white shadow" : "px-2.5 py-[5px] rounded-full text-[11px] leading-tight bg-orange-50 text-gray-700 border border-orange-200"}>{o}</button>)}</div></div>}<ChipGroup label="分數" options={SCORES} selected={scores} onToggle={toggle(setScores)} />
        {!supported || orderedScores.length === 0 ? (
          <div className="bg-white rounded-2xl border border-orange-100 p-10 text-center text-gray-500">暫無數據</div>
        ) : orderedScores.map(s => <GradeSection key={subVariety+s} score={s} free={mode === "free"} dataset={DATA_BY_SUB[subVariety]} label={subVariety} />)}
        <p className="text-xs text-gray-400 text-center">註：全部以落槌價計算，不含佣金。數據來源見每單來源連結。</p>
        {mode === "sub" && plan === "pro" && (
          <section className="bg-white rounded-2xl border border-orange-200 shadow-sm p-4 space-y-3">
            <h2 className="font-extrabold text-gray-900">進階版功能（示範）</h2>
            <div className="border-2 border-dashed border-orange-300 rounded-2xl p-5 text-center bg-orange-50">
              <div className="text-3xl">📷</div>
              <div className="font-bold text-orange-700 mt-1">圖片識別查詢</div>
              <p className="text-xs text-gray-500 mt-1">上載錢幣圖片，識別品種同評級分數（示範位，未接真識別）</p>
              <label className="inline-block mt-3 px-4 py-2 rounded-full bg-orange-500 text-white text-sm font-bold cursor-pointer">上載圖片（示範）<input type="file" accept="image/*" className="hidden" onChange={() => setDemoMsg("已收到圖片（示範，未作識別）")} /></label>
              {demoMsg && <p className="text-xs text-green-600 mt-2">{demoMsg}</p>}
            </div>
            <label className="flex items-center justify-between gap-3 text-sm text-gray-700"><span>🔔 新成交通知（有新大拍成交即通知）</span><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} className="w-5 h-5 accent-orange-500" /></label>
          </section>
        )}
      </main>
      {showSub && (
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="訂閱開通">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-24 sm:pb-5 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div><h2 className="text-xl font-extrabold text-gray-900">訂閱開通</h2><p className="text-xs text-gray-500 mt-0.5">示範流程，唔接真註冊/真付款，不會扣錢</p></div>
              <button type="button" aria-label="關閉" onClick={() => setShowSub(false)} className="text-gray-400 text-xl leading-none px-2">✕</button>
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold">
              {["1 註冊","2 揀計劃","3 付款","4 開通"].map((label, i) => <span key={label} className={step === i + 1 ? "bg-orange-500 text-white rounded-full px-2.5 py-1" : step > i + 1 ? "bg-orange-100 text-orange-700 rounded-full px-2.5 py-1" : "bg-gray-100 text-gray-500 rounded-full px-2.5 py-1"}>{label}</span>)}
            </div>
            {step === 1 && (
              <div className="space-y-3">
                <h3 className="font-extrabold text-gray-900">步驟1：註冊 / 登入（示範）</h3>
                <label className="block text-sm text-gray-700">電郵<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full border border-orange-200 rounded-xl px-3 py-2.5 text-base outline-none focus:border-orange-500" /></label>
                <button type="button" onClick={() => setStep(2)} className="w-full py-3.5 rounded-full bg-orange-500 text-white font-extrabold">繼續（當註冊完成）</button>
                <button type="button" onClick={() => { setEmail("demo@gmail.com"); setStep(2); }} className="w-full py-3 rounded-full border border-gray-300 font-bold text-gray-700 bg-white"><span className="font-extrabold text-orange-500">G</span> Google 一鍵登入（示範）</button>
                <p className="text-[11px] text-gray-400 text-center">示範：唔會真註冊，唔會寄電郵。</p>
              </div>
            )}
            {step === 2 && (
              <div className="space-y-3">
                <h3 className="font-extrabold text-gray-900">步驟2：揀計劃{email ? "（" + email + "）" : ""}</h3>
                <button type="button" onClick={() => { setSelPlan("basic"); setComingSoon(false); }} className={selPlan === "basic" ? "w-full text-left border-2 border-orange-500 bg-orange-50 rounded-2xl p-4" : "w-full text-left border border-orange-200 rounded-2xl p-4"}>
                  <div className="flex justify-between items-baseline"><span className="font-extrabold text-gray-900">基本版</span><span className="font-extrabold text-orange-600">HK$88<span className="text-xs text-gray-500">/月</span></span></div>
                  <p className="text-sm text-gray-600 mt-1">✓ 最近三年全部品種成交解鎖<br/>✓ 升跌指數表完整版<br/>✓ 中位/最高/最低統計<br/>✓ 每月新增品種優先睇<br/>✓ 成交紀錄一鍵分享</p>
                  <p className="text-xs text-orange-600 font-bold mt-2">首月試用 HK$38 · 年費 HK$880（送兩個月）</p>
                </button>
                <button type="button" onClick={() => setSelPlan("pro")} className={selPlan === "pro" ? "w-full text-left border-2 border-orange-500 bg-orange-50 rounded-2xl p-4" : "w-full text-left border border-orange-200 rounded-2xl p-4"}>
                  <div className="flex justify-between items-baseline"><span className="font-extrabold text-gray-900">進階版 ⭐</span><span className="font-extrabold text-orange-600">HK$188<span className="text-xs text-gray-500">/月</span></span></div>
                  <p className="text-sm text-gray-600 mt-1">✓ 全部年份成交紀錄<br/>✓ 圖片識別查詢<br/>✓ 新成交通知</p>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setBilling("monthly")} className={billing === "monthly" ? "py-2.5 rounded-xl border-2 border-orange-500 bg-orange-50 font-bold text-orange-700 text-sm" : "py-2.5 rounded-xl border border-orange-200 text-gray-600 text-sm"}>月費 HK$88/月<br/><span className="text-[11px]">首月試用 HK$38</span></button>
                  <button type="button" onClick={() => setBilling("yearly")} className={billing === "yearly" ? "py-2.5 rounded-xl border-2 border-orange-500 bg-orange-50 font-bold text-orange-700 text-sm" : "py-2.5 rounded-xl border border-orange-200 text-gray-600 text-sm"}>年費 HK$880/年<br/><span className="text-[11px]">送兩個月</span></button>
                </div>
                {comingSoon && selPlan === "pro" && <div className="text-center bg-orange-50 border border-orange-200 rounded-2xl py-4 px-3"><div className="text-2xl">🚧</div><div className="font-extrabold text-orange-700 mt-1">密切期待 開發中。。。</div><p className="text-xs text-gray-500 mt-1">進階版開發中，暫時未開通；可先開通基本版。</p></div>}
                <button type="button" onClick={() => { if (selPlan === "pro") { setComingSoon(true); return; } const d = new Date(); const no = "MI-" + d.getFullYear() + String(d.getMonth()+1).padStart(2,"0") + String(d.getDate()).padStart(2,"0") + "-001"; setOrderNo(no); setOrderStatus("待付款"); setStep(3); }} className="w-full py-3.5 rounded-full bg-orange-500 text-white font-extrabold">確認計劃，生成訂單</button>
              </div>
            )}
            {step === 3 && (
              <div className="space-y-3">
                <h3 className="font-extrabold text-gray-900">步驟3：付款（示範）</h3>
                <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3 text-sm text-gray-700">訂單編號：<b>{orderNo}</b><br/>計劃：基本版{billing === "yearly" ? "年費 HK$880（送兩個月）" : "月費首月試用 HK$38，之後 HK$88/月"}<br/>狀態：<b className="text-orange-700">{orderStatus}</b></div>
                <div className="grid grid-cols-3 gap-2">
                  {["FPS","PayMe","信用卡"].map(m => <button key={m} type="button" onClick={() => setPayMethod(m)} className={payMethod === m ? "py-2.5 rounded-xl border-2 border-orange-500 bg-orange-50 font-bold text-orange-700 text-sm" : "py-2.5 rounded-xl border border-orange-200 text-gray-600 text-sm"}>{m}</button>)}
                </div>
                {payMethod === "FPS" ? (
                  <div className="space-y-3">
                    <div className="border-2 border-dashed border-orange-300 rounded-2xl p-5 text-center bg-orange-50"><div className="text-4xl">▦</div><div className="font-bold text-orange-700 mt-1">FPS 收款碼（示範位）</div><p className="text-xs text-gray-500 mt-1">轉賬時備註請填訂單編號：<b>{orderNo}</b></p></div>
                    <label className="block text-center border border-orange-200 rounded-2xl py-3 text-sm font-bold text-orange-700 cursor-pointer">上載付款截圖（示範位）<input type="file" accept="image/*" className="hidden" onChange={() => setDemoMsg("已收到截圖（示範）")} /></label>
                    {demoMsg && <p className="text-xs text-green-600 text-center">{demoMsg}</p>}
                    <button type="button" onClick={() => { setOrderStatus("待確認"); setStep(4); }} className="w-full py-3.5 rounded-full bg-orange-500 text-white font-extrabold">已付款，提交確認</button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-gray-600 text-center bg-orange-50 rounded-2xl py-3 px-3">{payMethod}：付款成功自動開通（示範）</p>
                    <button type="button" onClick={() => { setPlan("basic"); setMode("sub"); setOrderStatus("已開通"); setStep(4); }} className="w-full py-3.5 rounded-full bg-orange-500 text-white font-extrabold">示範付款成功，自動開通</button>
                  </div>
                )}
              </div>
            )}
            {step === 4 && (
              <div className="space-y-3 text-center">
                <h3 className="font-extrabold text-gray-900">步驟4：開通</h3>
                {orderStatus === "待確認" ? (
                  <>
                    <div className="text-4xl">⏳</div>
                    <p className="font-bold text-gray-800">訂單 {orderNo} 狀態：待確認</p>
                    <p className="text-sm text-gray-600">商戶確認後自動開通</p>
                    <button type="button" onClick={() => { setPlan("basic"); setMode("sub"); setOrderStatus("已開通"); }} className="w-full py-3.5 rounded-full bg-orange-500 text-white font-extrabold">模擬商戶確認（示範用）</button>
                  </>
                ) : (
                  <>
                    <div className="text-4xl">🎉</div>
                    <p className="font-extrabold text-green-700">基本版已開通（示範）</p>
                    <p className="text-sm text-gray-600">訂單 {orderNo} · 狀態：已開通<br/>到期日：{expiryDate}</p>
                    <button type="button" onClick={() => setShowSub(false)} className="w-full py-3.5 rounded-full bg-orange-500 text-white font-extrabold">開始睇最近三年成交</button>
                  </>
                )}
              </div>
            )}
            <button type="button" onClick={() => setShowSub(false)} className="w-full py-2 text-sm text-gray-500">取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
