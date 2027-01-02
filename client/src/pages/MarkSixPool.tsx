import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { fileToCompressedDataUrl } from "@/lib/imageData";
import Header from "@/components/Header";
import MarkSixOperatorPanel from "@/components/MarkSixOperatorPanel";
import { ConfirmedMultipleBalls, HkjcResultCard, multiplePlanFromTotal, NominationBadges, NumberPickerModal, roundTitleWithWeekday } from "@/components/MarkSixPickers";
import { allocateBettingSets, bettingPlanFromTotal } from "@shared/markSixMultiple";
import { useAuth } from "@/_core/hooks/useAuth";

const STATUS_TEXT: Record<string, string> = {
  draft: "未開放登記", open: "開放登記中", closed: "已截止",
  cancelled: "已取消（全數退款）", drawn: "已開獎", completed: "已完成派彩",
};

const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
function withWeekday(dateStr: string) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T12:00:00+08:00`);
  return isNaN(d.getTime()) ? dateStr : `${String(dateStr).slice(0, 10)}（${WEEKDAYS[d.getDay()]}）`;
}
function deadlineText(deadline: string) {
  const base = String(deadline ?? "").slice(0, 16);
  const d = new Date(`${base.slice(0, 10)}T12:00:00+08:00`);
  return isNaN(d.getTime()) ? base : `${base.slice(0, 10)}（${WEEKDAYS[d.getDay()]}）${base.slice(10)}`;
}


export function normalizePhoneInput(raw: string): string {
  const v = raw.replace(/[\s-]/g, "");
  if (!v) return "";
  if (v.startsWith("+")) return v;
  if (/^(852|86|853)\d+$/.test(v)) return `+${v}`;
  return `+852${v}`;
}

function PhoneOtpLoginModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [phoneInput, setPhoneInput] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // 彈窗開住鎖背景捲動，閂窗／卸載還原
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  const post = async (url: string, body: any) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "操作失敗，請稍後再試");
    return data;
  };

  const sendCode = async () => {
    setError(""); setMsg("");
    const phone = normalizePhoneInput(phoneInput);
    if (!/^\+\d{8,15}$/.test(phone)) return setError("請輸入正確手機號碼");
    setBusy(true);
    try {
      await post("/api/auth/send-login-otp", { phone });
      setSent(true);
      setSentCount(c => c + 1);
      setCountdown(60);
      setMsg(`驗證碼已發送去 ${phone}，請查收短訊。`);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  const confirmWith = async (codeValue: string) => {
    setError(""); setMsg("");
    const phone = normalizePhoneInput(phoneInput);
    if (!/^\d{6}$/.test(codeValue.trim())) return setError("請輸入6位驗證碼");
    setBusy(true);
    try {
      await post("/api/auth/phone-otp-login", { phone, otpCode: codeValue.trim() });
      onSuccess();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  const confirm = () => confirmWith(code);

  // WebOTP：支援嘅 Android Chrome 會自動讀短訊驗證碼填入＋自動確認；
  // 唔支援／短訊格式唔啱就靜默失敗，唔影響手動輸入同鍵盤建議。
  useEffect(() => {
    if (!sent) return;
    if (!("OTPCredential" in window) || !navigator.credentials?.get) return;
    const ac = new AbortController();
    (navigator.credentials.get as any)({
      otp: { transport: ["sms"] },
      signal: ac.signal,
    }).then((cred: any) => {
      const c = String(cred?.code ?? "").replace(/\D/g, "").slice(0, 6);
      if (/^\d{6}$/.test(c)) { setCode(c); confirmWith(c); }
    }).catch(() => { /* 靜默忽略，手動輸入照常 */ });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent, sentCount]);

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4 overscroll-none touch-none"
      onClick={onClose}>
      <div className="bg-white rounded-3xl w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain touch-auto p-5 space-y-3 shadow-xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">📱 手機+驗證碼登入</h3>
          <button type="button" onClick={onClose} aria-label="關閉"
            className="w-8 h-8 rounded-full bg-orange-500 text-white font-bold">✕</button>
        </div>
        <label className="block text-sm font-bold">手機號碼
          <div className="mt-1 flex items-center border rounded-xl overflow-hidden">
            <span className="px-3 py-2 bg-gray-50 text-gray-500 font-normal">+852</span>
            <input value={phoneInput} inputMode="tel" autoComplete="tel"
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="8位香港號碼（其他地區打全號）"
              className="flex-1 px-3 py-2 font-normal outline-none" />
          </div>
        </label>
        <button type="button" onClick={sendCode} disabled={busy || countdown > 0}
          className="w-full bg-orange-500 disabled:opacity-30 text-white font-bold rounded-full py-2.5">
          {countdown > 0 ? `重新發送（${countdown}秒）` : sent ? "重新發送驗證碼" : "發送驗證碼"}
        </button>
        {sent && (
          <>
            <label className="block text-sm font-bold">驗證碼
              <input value={code} name="one-time-code" inputMode="numeric" pattern="[0-9]*"
                autoComplete="one-time-code" maxLength={6} autoFocus
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="輸入短訊收到嘅6位驗證碼"
                className="mt-1 w-full border rounded-xl px-3 py-2 font-normal tracking-[0.3em] text-center text-lg" />
            </label>
            <button type="button" onClick={confirm} disabled={busy}
              className="w-full bg-orange-500 disabled:opacity-30 text-white font-bold rounded-full py-3">
              {busy ? "確認中…" : "確認登入"}
            </button>
          </>
        )}
        {msg && <p className="text-sm text-emerald-600">{msg}</p>}
        {error && <p className="text-sm text-red-600 font-bold">{error}</p>}
        <p className="text-xs text-gray-400">唔使記密碼；第一次用呢個號碼會自動開戶。</p>
      </div>
    </div>
  );
}

function TicketSections({ round }: { round: any }) {
  return (
    <>
      {round.ticketImages?.length > 0 && (
        <section className="bg-white rounded-2xl p-4 space-y-2 shadow-sm">
          <p><span className="inline-block bg-sky-500 text-white text-sm font-black rounded-full px-3 py-1">👁 公開遮碼飛相（序號／QR已遮，所有人睇到）</span></p>
          {round.ticketImages.map((src: string, i: number) => (
            <img key={i} src={src} alt={`公開遮碼飛相 ${i + 1}`} className="w-full rounded-xl border-2 border-sky-300" />
          ))}
        </section>
      )}
      {round.fullTicketImages?.length > 0 && (
        <section className="bg-white rounded-2xl p-4 space-y-2 shadow-sm">
          <p><span className="inline-block bg-purple-600 text-white text-sm font-black rounded-full px-3 py-1">🔒 完整飛相（參加者專享，序號完整）</span></p>
          {round.fullTicketImages.map((src: string, i: number) => (
            <img key={i} src={src} alt={`完整飛相 ${i + 1}`} className="w-full rounded-xl border-2 border-purple-300" />
          ))}
        </section>
      )}
    </>
  );
}

function RoundInfo({ round, hideTickets = false }: { round: any; hideTickets?: boolean }) {
  return (
    <section className="bg-white rounded-2xl p-4 space-y-2 shadow-sm">
      <h2 className="font-bold text-lg">{roundTitleWithWeekday(round.title, round.drawDate)}</h2>
      {String(round.drawDate).slice(0, 10) === "2027-01-02" && (
        <div className="relative overflow-hidden bg-gradient-to-r from-amber-400 to-yellow-300 rounded-xl px-3 py-2 text-center">
          <style>{`@keyframes markSixShine{0%{transform:translateX(-150%) skewX(-20deg)}60%{transform:translateX(250%) skewX(-20deg)}100%{transform:translateX(250%) skewX(-20deg)}}`}</style>
          <span className="relative z-10 font-bold text-red-700">金多寶 HK$9,500萬 · 估計頭獎基金 HK$1.28億</span>
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/60 to-transparent" style={{ animation: "markSixShine 2.8s ease-in-out infinite" }} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="col-span-2 bg-amber-50 rounded-xl p-3">
          <div className="text-gray-500 text-xs">開獎日期 | 狀態（<span className="text-sm font-bold text-gray-900">{STATUS_TEXT[round.status] ?? round.status}</span>）</div>
          <div className="font-bold">{withWeekday(round.drawDate)}晚上9:30</div>
        </div>
        <div className="bg-amber-50 rounded-xl p-3"><div className="text-gray-500 text-xs">參與金額</div><div className="font-bold">自由金額 · $10起</div><div className="text-xs text-gray-500">$10為一個單位</div></div>
        <div className="bg-amber-50 rounded-xl p-3"><div className="text-gray-500 text-xs">總參與金額</div><div className="font-bold">HK${round.confirmedAmount ?? 0}</div></div>
      </div>
      <p className="text-sm">截止登記：<b>{deadlineText(round.deadline)}</b></p>
      {round.fbPostUrl && (
        <p className="text-sm"><a className="text-sky-600 underline break-all" href={round.fbPostUrl} target="_blank" rel="noreferrer">Facebook 帖文</a></p>
      )}
      {round.drawnNumbers && (
        <>
          <HkjcResultCard data={{ drawnNumbers: String(round.drawnNumbers).split(",").map(Number), extraNumber: round.extraNumber, drawDate: round.drawDate, dividends: round.dividends, multipleNumbers: [...new Set(allocateBettingSets((round.nominations ?? []).map((n: any) => n.number), round.fillNumbers, bettingPlanFromTotal((round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)))).sets).sets.flat())] }} />
          {round.totalPrize != null && (
            <p className="text-sm font-bold">我哋總獎金 HK${round.totalPrize} · 每$10派 HK${round.payoutPer10 ?? 0}（按參與金額比例分）</p>
          )}
        </>
      )}
      {!hideTickets && <TicketSections round={round} />}
    </section>
  );
}

function EntryList({ entries }: { entries: any[] }) {
  if (!entries.length) return <p className="text-sm text-gray-400">未有人登記。</p>;
  return (
    <div className="space-y-1.5">
      {entries.map((e: any) => (
        <div key={e.id} className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2 text-sm">
          <span className="font-bold flex-1 break-all">{e.fbName}</span>
          <span>HK${e.amount ?? e.shares*20}</span>
          <span className="text-gray-500">{e.nominatedNumber ? `提名 ${e.nominatedNumber}` : "交畀大家"}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
            e.status === "confirmed" ? "bg-emerald-100 text-emerald-700"
            : e.status === "pending" ? "bg-amber-100 text-amber-700"
            : "bg-gray-200 text-gray-500"}`}>{e.statusLabel}</span>
          {e.payoutAmount != null && (
            <span className="text-xs">{e.payoutDone ? "已派" : "待派"} ${e.payoutAmount}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function ParticipantsSection({ round, entries, defaultPlanOpen = false }: { round: any; entries: any[]; defaultPlanOpen?: boolean }) {
  const [showPlan, setShowPlan] = useState(defaultPlanOpen);
  const totalAmount = (round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)));
  return (
    <section className="bg-white rounded-2xl p-4 space-y-2 shadow-sm">
      <h2 className="font-bold">參加者名單（{entries.length}位）</h2>
      <NominationBadges nominations={round.nominations} fillNumbers={round.fillNumbers} totalAmount={totalAmount}
        emptyText="暫時未有提名"
        rightAction={
          <button type="button" onClick={() => setShowPlan((v) => !v)} aria-expanded={showPlan}
            className="shrink-0 bg-orange-500 text-white text-xs font-bold rounded-full px-4 py-1.5">
            買法 {showPlan ? "▴" : "▾"}
          </button>
        } />
      {showPlan && (
        <div className="text-sm space-y-1.5 bg-amber-50 rounded-xl p-3">
          {round.ticketPlan && <p>買法：{round.ticketPlan}</p>}
          {(() => {
            const plan = multiplePlanFromTotal(totalAmount);
            const allocation = allocateBettingSets((round.nominations ?? []).map((n: any) => n.number), round.fillNumbers, plan.sets);
            return (
              <>
                <p>投注理念：複式買半注，盡量買多啲號碼，擴大中獎機會。</p>
                {plan.sets.map((set, idx) => (
                  <p key={idx}>第{idx + 1}組：{set.count}個號碼半注複式（${set.cost.toLocaleString()}）
                    {(allocation.sets[idx]?.length ?? 0) > 0 && <b className="block">{allocation.sets[idx].join(" · ")}</b>}
                  </p>
                ))}
                {!allocation.complete && plan.sets.length > 0 && (
                  <p className="text-gray-500 text-[0.8em]">（仲差{allocation.missing}個號碼，唔夠由電腦隨機補）</p>
                )}
                {plan.computer > 0 && <p>電腦飛投注 {plan.computer}條</p>}
                {plan.leftover > 0 && <p>餘額 ${plan.leftover}</p>}
              </>
            );
          })()}
        </div>
      )}
      <EntryList entries={entries} />
    </section>
  );
}

/** 以往一期：同截止後公開畫面一樣全資料（總結→公開飛→名單；開獎／派彩喺 RoundInfo） */
function HistoryRound({ round }: { round: any }) {
  const entries: any[] = round.entries ?? [];
  return (
    <div className="space-y-3">
      <RoundInfo round={round} hideTickets />
      <ConfirmedMultipleBalls nominationNumbers={(round.nominations ?? []).map((n: any) => n.number)} fillNumbers={round.fillNumbers} totalAmount={(round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)))} participantCount={entries.length} title={roundTitleWithWeekday(round.title, round.drawDate)} drawDate={round.drawDate} />
      <TicketSections round={{ ...round, fullTicketImages: [] }} />
      <ParticipantsSection round={round} entries={entries} defaultPlanOpen />
    </div>
  );
}

function PaymentInfoLines({ text }: { text: string }) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const copyNumber = (idx: number, digits: string) => {
    const fallbackCopy = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = digits;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch { /* ignore */ }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(digits).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    setCopiedIdx(idx);
    window.setTimeout(() => setCopiedIdx(c => (c === idx ? null : c)), 2000);
  };
  return (
    <div className="space-y-1">
      {String(text).split("\n").map((line, idx) => {
        const m = line.match(/[0-9][0-9\s-]{3,}[0-9]/);
        const digits = m ? m[0].replace(/\D/g, "") : "";
        const showCopy = digits.length >= 5;
        return (
          <div key={idx} className="flex items-center gap-2">
            <span className="flex-1 break-words">{line}</span>
            {showCopy && (
              <button type="button" onClick={() => copyNumber(idx, digits)}
                className="shrink-0 bg-orange-500 text-white text-xs font-bold rounded-full px-3 py-1">
                {copiedIdx === idx ? "已複製" : "拷貝"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function MarkSixPool() {
  const utils = trpc.useUtils();
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const q = trpc.markSixPool.public.useQuery();
  const myQ = trpc.markSixPool.myEntry.useQuery(undefined, { enabled: isAuthenticated, retry: false });
  const opQ = trpc.markSixPool.operatorCheck.useQuery(undefined, { enabled: isAuthenticated, retry: false });
  const register = trpc.markSixPool.register.useMutation({
    onSuccess: () => {
      utils.markSixPool.public.invalidate();
      utils.markSixPool.myEntry.invalidate();
      utils.markSixPool.operatorList.invalidate();
      setDone(true);
    },
  });
  const updateNom = trpc.markSixPool.updateNomination.useMutation({
    onSuccess: () => {
      utils.markSixPool.public.invalidate();
      utils.markSixPool.myEntry.invalidate();
      utils.markSixPool.operatorList.invalidate();
      setEditMsg("✅ 提名號碼已更新");
    },
  });
  const [editMsg, setEditMsg] = useState("");
  const [fbName, setFbName] = useState("");
  const [amount, setAmount] = useState(20);
  const [nominated, setNominated] = useState<number | null>(null);
  const [showNumberPicker, setShowNumberPicker] = useState(false);
  const [showEditPicker, setShowEditPicker] = useState(false);
  const [adult, setAdult] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [helpCopied, setHelpCopied] = useState(false);
  const openMessengerHelp = () => {
    const text = "你好，我想參與六合彩夾份，請協助登記。";
    const fallbackCopy = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch { /* ignore */ }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    setHelpCopied(true);
    window.setTimeout(() => setHelpCopied(false), 4000);
    window.open("https://m.me/davis.yee", "_blank", "noopener,noreferrer");
  };
  useEffect(() => {
    if (!showHelp) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [showHelp]);
  const [showRules, setShowRules] = useState(false);
  const [showPayment, setShowPayment] = useState(true);
  const [showHistory, setShowHistory] = useState(false);

  const round: any = q.data?.current;
  const entries: any[] = q.data?.entries ?? [];
  const history: any[] = q.data?.history ?? [];
  const isOpen = round?.status === "open";
  const canRegister = isOpen;

  const onReceipt = async (f: File | undefined) => {
    if (!f) return;
    setErr("");
    try {
      setReceipt(await fileToCompressedDataUrl(f));
      setReceiptName(f.name);
    } catch (e: any) { setErr(e.message); }
  };

  const submit = () => {
    setErr("");
    if (!fbName.trim()) return setErr("請填 Facebook 名");
    if (!Number.isInteger(amount) || amount < 10 || amount % 10 !== 0) return setErr("參與金額最少$10，必須係$10倍數");
    const n = nominated;
    if (!receipt) return setErr("請上載過數單據相");
    if (!adult) return setErr("請確認你已年滿18歲");
    register.mutate({
      roundId: round.id, fbName: fbName.trim(), amount,
      nominatedNumber: n, adultConfirmed: true, receiptImage: receipt,
    }, { onError: (e) => setErr(e.message) });
  };

  return (
    <div className="min-h-screen bg-amber-50 relative">
      <img src="/mark-six-joa-bg-v4.png" alt="" aria-hidden="true"
        className="fixed right-0 top-0 h-full w-auto max-w-[92vw] object-contain object-right-top opacity-100 pointer-events-none select-none z-0" />
      <Header />
      <main className="max-w-xl mx-auto px-2 py-4 space-y-4 pb-24 pt-20 relative z-10">
        <header className="text-center pt-4">
          <h1 className="text-2xl font-black text-orange-500" style={{ WebkitTextStroke: "2px #fff", paintOrder: "stroke fill", textShadow: "0 0 3px #fff, 0 0 6px #fff" }}>大BB六合彩夾份團</h1>
          <p className="text-sm font-bold text-white" style={{ WebkitTextStroke: "1px #000", paintOrder: "stroke fill", textShadow: "0 0 3px #000, 0 0 6px #000" }}>歡迎參與，開獎前公開 飛相/參與名單</p>
        </header>

        {q.isLoading && <p className="text-center text-sm text-gray-400">載入中…</p>}
        {q.error && <p className="text-center text-sm text-red-600">{q.error.message}</p>}
        {!q.isLoading && !round && history.length === 0 && <p className="text-center text-sm text-gray-500">暫時未有期數。</p>}

        {round && <RoundInfo round={round} hideTickets />}

        {round && (
          <ConfirmedMultipleBalls nominationNumbers={(round.nominations ?? []).map((n: any) => n.number)} fillNumbers={round.fillNumbers} totalAmount={(round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)))} participantCount={entries.length} title={roundTitleWithWeekday(round.title, round.drawDate)} drawDate={round.drawDate} />
        )}

        {round && <TicketSections round={round} />}

        {round && <ParticipantsSection round={round} entries={entries} />}

        {round && (
          <section className="bg-white rounded-2xl p-4 space-y-3 shadow-sm">
            <h2 className="font-bold">參與登記</h2>
            {isOpen && isAuthenticated && round.paymentInfo && !myQ.isLoading && myQ.data?.entry?.status !== "confirmed" && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm space-y-1">
                <button type="button" onClick={() => setShowPayment((v) => !v)} aria-expanded={showPayment}
                  className="w-full flex items-center justify-between font-bold text-left text-orange-600">
                  <span>💳 收款方法</span>
                  <span aria-hidden="true">{showPayment ? "▴" : "▾"}</span>
                </button>
                {showPayment && (
                  <>
                    <PaymentInfoLines text={round.paymentInfo} />
                    <p className="text-xs text-gray-500">過數後上載單據相，店主核對後確認。</p>
                  </>
                )}
              </div>
            )}
            {!isOpen && (
              <button type="button" disabled aria-disabled="true"
                className="block w-full text-center bg-gray-300 text-gray-500 font-bold rounded-full py-3 cursor-not-allowed opacity-70">
                📱 手機+驗證碼登入
              </button>
            )}
            {authLoading ? (
              <p className="text-sm text-gray-400">載入登入狀態…</p>
            ) : !isAuthenticated ? (
              <div className="space-y-2">
                <p className="text-sm text-gray-600">登記同改提名號碼要先用手機+驗證碼登入，唔使記密碼 或者 按上面的協助登記按鈕。</p>
                {isOpen && (
                  <button type="button" onClick={() => setShowLogin(true)}
                    className="block w-full text-center bg-orange-500 text-white font-bold rounded-full py-3">
                    📱 手機+驗證碼登入
                  </button>
                )}
              </div>
            ) : myQ.data?.entry ? (
              <div className="space-y-2 text-sm">
                <p className="font-bold">我嘅登記（{user?.phone ?? "已登入"}）</p>
                <p>{myQ.data.entry.fbName} · HK${myQ.data.entry.amount}（{myQ.data.entry.amount/10}票）·
                  {myQ.data.entry.nominatedNumber ? <>提名 <b>{myQ.data.entry.nominatedNumber}</b></> : <b>交畀大家</b>} · {myQ.data.entry.statusLabel}</p>
                {myQ.data.canEdit ? (
                  <button type="button" disabled={updateNom.isPending}
                    className="bg-orange-500 disabled:opacity-30 text-white font-bold rounded-full px-5 py-2"
                    onClick={() => { setEditMsg(""); setShowEditPicker(true); }}>
                    {updateNom.isPending ? "更新中…" : "更改提名號碼"}
                  </button>
                ) : (
                  <p className="text-gray-500">{myQ.data.editLockReason ?? "號碼已鎖定，唔可以再改。"}</p>
                )}
                {editMsg && <p className="font-bold text-emerald-600">{editMsg}</p>}
                <p className="text-xs text-gray-400">已付款金額唔可以取消或減少；想增加金額請私訊管理員／店主，核對補款後由管理員更新。</p>
              </div>
            ) : done ? (
              <p className="text-emerald-600 font-bold text-sm">
                ✅ 登記收到，狀態「待確認」。店主核對單據後會確認，你個名會出現喺下面名單。
              </p>
            ) : !canRegister ? (
              <p className="text-sm text-gray-500">
                {round.status !== "open" ? "呢期未開放登記，請留意 Facebook 帖文公布。" : "呢期已經滿額，多謝支持！"}
              </p>
            ) : (
              <>
                <label className="block text-sm font-bold">Facebook 名
                  <input value={fbName} onChange={(e) => setFbName(e.target.value)}
                    className="mt-1 w-full border rounded-xl px-3 py-2 font-normal" placeholder="同 Facebook 一樣嘅名" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div className="block text-sm font-bold">參與金額（$10起，$10倍數）
                    <div className="mt-1 flex flex-wrap gap-1.5">{[10,20,50,100,200].map(v=>(<button key={v} type="button" onClick={()=>setAmount(v)} className={`rounded-full px-3 py-1.5 text-sm font-bold border-2 ${amount===v?"bg-orange-500 text-white border-orange-500":"bg-white text-orange-600 border-orange-500"}`}>${v}</button>))}</div>
                    <input type="number" min={10} step={10} value={amount} onChange={(e)=>setAmount(Number(e.target.value))} className="mt-2 w-full border-2 border-orange-500 rounded-xl px-3 py-2.5 font-normal" />
                    <span className="text-xs font-normal text-gray-400">每$10 = 1票，提名號碼票數按金額計</span>
                  </div>
                  <div className="block text-sm font-bold">提名號碼
                    <button type="button" onClick={() => setShowNumberPicker(true)}
                      className="mt-1 w-full border-2 border-orange-500 rounded-xl px-3 py-2.5 font-normal text-left bg-white text-orange-700 flex items-center justify-between">
                      <span>{nominated ? <><b>{nominated}</b> 號</> : "交畀大家"}</span><span className="text-gray-400">揀 ▾</span>
                    </button>
                  </div>
                </div>
                <p className="text-sm font-bold text-red-600">登記並付款後唔可以取消或減少金額；增加金額要私訊管理員／店主處理。</p>
                <p className="text-sm">應付金額：<b className="text-amber-800">HK${amount}</b>
                  <span className="text-gray-500">（跟上面收款方法過數）</span></p>
                <div className="block text-sm font-bold">過數單據相（只限店主睇，唔公開）
                  <input ref={receiptInputRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { onReceipt(e.target.files?.[0]); e.target.value = ""; }} />
                  <button type="button" onClick={() => receiptInputRef.current?.click()}
                    className={`mt-1 w-full rounded-full py-3 font-bold border-2 border-dashed ${receipt ? "bg-orange-500 border-orange-500 text-white" : "bg-orange-500 border-orange-500 text-white"}`}>
                    {receipt ? "✅ 已揀單據相（撳再換）" : "📷 上載過數單據相"}
                  </button>
                </div>
                {receipt && <img src={receipt} alt="單據預覽" className="w-full max-h-64 object-contain rounded-xl border" />}
                {receiptName && <p className="text-xs text-gray-400">{receiptName}</p>}
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="w-5 h-5" />
                  我確認已年滿18歲，明白夾份規則
                </label>
                {err && <p className="text-sm text-red-600 font-bold">{err}</p>}
                {!receipt && <p className="text-sm text-gray-500">跟上面收款方法過數，上載過數單據相之後先可以提交登記。</p>}
                <button type="button" onClick={submit} disabled={register.isPending || !receipt}
                  className="w-full bg-orange-500 disabled:opacity-30 text-white font-bold rounded-full py-3">
                  {register.isPending ? "提交中…" : "提交登記"}
                </button>
              </>
            )}
          </section>
        )}

        <section className="bg-white rounded-2xl p-4 shadow-sm text-sm">
          <button type="button" onClick={() => setShowRules((v) => !v)} aria-expanded={showRules}
            className="w-full flex items-center justify-between font-bold text-left text-orange-600">
            <span>玩法規則</span>
            <span aria-hidden="true">{showRules ? "▴" : "▾"}</span>
          </button>
          {showRules && (
          <div className="space-y-1.5 mt-2">
          <p>・每位參與者自由決定參與金額，最少HK$10，必須係HK$10嘅倍數（例如$10、$20、$50、$100）。</p>
          <p>・每HK$10為一個單位／1票；每位參與者可以提名1個心水號碼，或者揀「交畀大家」唔提名；交畀大家金額照計派彩，但唔會為任何號碼加票。</p>
          <p>・提名號碼票數按參與金額比例計算：例如出$100，佢提名嘅號碼得10票；出$10得1票。同一號碼多人提名，票數相加。</p>
          <p>・投注理念好簡單：複式買半注，盡量買多啲號碼，擴大中獎機會。中獎派彩按半注計，即係全注嘅一半。</p>
          <p>・截止後用已確認總金額買飛：先買最大一組半注複式，餘額再買下一組最大半注複式，如此類推。例如7個號碼半注$35、8個$140、9個$420、10個$1,050、14個$15,015。</p>
          <p>・餘額唔夠買7個號碼複式（$35），先買電腦飛，每條$10；總金額少過$35，全部買電腦飛。</p>
          <p>・提名號碼按票數分配入各組，票數高嘅先入；號碼唔夠填滿各組，先由電腦隨機補號，買飛前公開。</p>
          <p>・一位參與都可以成團，小編包底；小編 Joa 亦陪玩HK$20，提名8號。</p>
          <p>・中獎按每位參與者嘅參與金額比例分彩，開獎後3日內派彩；細獎照分，唔撥下一期。</p>
          <p>・登記要上載過數單據，店主核對後先確認；未確認金額唔計入總金額、票數同派彩。單據相只限店主睇，唔會公開。</p>
          <p>・登記並付款後，參與金額唔可以取消或減少；想增加金額，請私訊管理員／店主，核對補款後由管理員更新金額。</p>
          <p>・只限18歲以上參加，量力而為，唔好沉迷。開獎前公開參與名單、投注總結同飛相。</p>
          </div>
          )}
        </section>

        {isAuthenticated && opQ.data?.isOperator && <MarkSixOperatorPanel />}

        <section className="space-y-3">
          <button type="button" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}
            className="w-full flex items-center justify-between font-bold text-left text-orange-600 bg-white rounded-2xl px-4 py-3 shadow-sm">
            <span>以往期數（{history.length}期）</span>
            <span aria-hidden="true">{showHistory ? "▴ 收起" : "▾ 拉開"}</span>
          </button>
          {showHistory && (history.length === 0
            ? <p className="text-center text-sm text-gray-500 bg-white rounded-2xl px-4 py-3 shadow-sm">暫時未有以往期數。</p>
            : history.map((h: any) => <HistoryRound key={h.id} round={h} />))}
        </section>
        <button type="button" onClick={() => setShowHelp(true)}
          className="fixed top-[72px] right-4 z-40 bg-orange-500 text-white font-bold rounded-full px-5 py-3 shadow-lg">
          🆘 協助登記
        </button>
        {showHelp && (
          <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4 overscroll-none touch-none"
            onClick={() => setShowHelp(false)}>
            <div className="bg-white rounded-3xl p-5 w-full max-w-sm space-y-3 max-h-[90dvh] overflow-y-auto overscroll-contain touch-auto"
              onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-lg">聯繫協助登記</h2>
                <button type="button" onClick={() => setShowHelp(false)}
                  className="w-9 h-9 rounded-full bg-orange-500 text-white font-bold">✕</button>
              </div>
              <p className="text-sm text-gray-600">唔識登記要求協助？撳下面聯繫即可。</p>
              <a href={`https://wa.me/85297927793?text=${encodeURIComponent("你好，我想參與六合彩夾份，請協助登記。")}`}
                target="_blank" rel="noreferrer"
                className="block w-full text-center bg-orange-500 text-white font-bold rounded-full py-3">
                WhatsApp
              </a>
              <button type="button" onClick={openMessengerHelp}
                className="block w-full text-center bg-orange-500 text-white font-bold rounded-full py-3">
                Messenger
              </button>
              {helpCopied && (
                <p className="text-sm font-bold text-emerald-600 text-center">已複製訊息，去Messenger貼上即可</p>
              )}
            </div>
          </div>
        )}
        {showLogin && (
          <PhoneOtpLoginModal
            onClose={() => setShowLogin(false)}
            onSuccess={() => { setShowLogin(false); utils.auth.me.invalidate(); utils.markSixPool.public.invalidate(); }}
          />
        )}
        {showNumberPicker && (
          <NumberPickerModal value={nominated} onPick={setNominated}
            onClose={() => setShowNumberPicker(false)} />
        )}
        {showEditPicker && myQ.data?.entry && (
          <NumberPickerModal value={myQ.data.entry.nominatedNumber}
            onPick={(n) => updateNom.mutate(
              { entryId: myQ.data!.entry!.id, nominatedNumber: n },
              { onError: (e) => setEditMsg(e.message) })}
            onClose={() => setShowEditPicker(false)} />
        )}
      </main>
    </div>
  );
}
