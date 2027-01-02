import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { fileToCompressedDataUrl } from "@/lib/imageData";
import { ConfirmedMultipleBalls, downloadHkjcResultImage, HkjcResultCard, multiplePlanFromTotal, NominationBadges, NumberPickerModal, SharesPickerModal, roundTitleWithWeekday } from "@/components/MarkSixPickers";
import { allocateBettingSets, bettingPlanFromTotal } from "@shared/markSixMultiple";

const ROUND_STATUS = [
  ["draft", "草稿（未開放）"], ["open", "開放登記"], ["closed", "已截止"],
  ["cancelled", "已取消"], ["drawn", "已開獎"], ["completed", "已完成派彩"],
] as const;

function RoundEditor({ round, onSaved }: { round: any | null; onSaved: () => void }) {
  const save = trpc.markSixPool.saveRound.useMutation({ onSuccess: onSaved });
  const [title, setTitle] = useState(round?.title ?? "");
  const [drawDate, setDrawDate] = useState(round?.drawDate ?? "");
  const [sharePrice, setSharePrice] = useState(round?.sharePrice ?? 20);
  const [totalShares, setTotalShares] = useState(round?.totalShares ?? 20);
  const [maxSharesPerUser, setMaxSharesPerUser] = useState(round?.maxSharesPerUser ?? 1);
  const [deadline, setDeadline] = useState(String(round?.deadline ?? "").slice(0, 16).replace(" ", "T"));
  const [ticketPlan, setTicketPlan] = useState(round?.ticketPlan ?? "");
  const [paymentInfo, setPaymentInfo] = useState(round?.paymentInfo ?? "");
  const [fbPostUrl, setFbPostUrl] = useState(round?.fbPostUrl ?? "");
  const [status, setStatus] = useState(round?.status ?? "draft");
  const [err, setErr] = useState("");

  const submit = () => {
    setErr("");
    save.mutate({
      id: round?.id, title, drawDate, sharePrice: Number(sharePrice),
      totalShares: Number(totalShares), maxSharesPerUser: Number(maxSharesPerUser) || 1,
      deadline, ticketPlan: ticketPlan || null,
      paymentInfo: paymentInfo.trim() || null,
      fbPostUrl: fbPostUrl || null, status,
    }, { onError: (e) => setErr(e.message) });
  };

  const inputCls = "mt-1 w-full border rounded-xl px-3 py-2 font-normal text-sm";
  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold">標題
        <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="例如 2027年1月2日新年金多寶" /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">開獎日期
          <input type="date" value={drawDate} onChange={(e) => setDrawDate(e.target.value)} className={inputCls} /></label>
        <label className="block text-sm font-bold">狀態
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>
            {ROUND_STATUS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select></label>
        <label className="block text-sm font-bold">每份金額 HK$
          <input type="number" value={sharePrice} onChange={(e) => setSharePrice(e.target.value)} className={inputCls} /></label>
        <label className="block text-sm font-bold">總份數
          <input type="number" value={totalShares} onChange={(e) => setTotalShares(e.target.value)} className={inputCls} /></label>
        <label className="block text-sm font-bold">每人最多夾幾多份
          <input type="number" min={1} value={maxSharesPerUser} onChange={(e) => setMaxSharesPerUser(e.target.value)} className={inputCls} /></label>
      </div>
      <label className="block text-sm font-bold">截止登記時間
        <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} /></label>
      <label className="block text-sm font-bold">買法
        <input value={ticketPlan} onChange={(e) => setTicketPlan(e.target.value)} className={inputCls}
          placeholder="8個號碼複式（$280）＋12注電腦單式（$120）" /></label>
      <label className="block text-sm font-bold">收款資料（登入後先顯示）
        <textarea value={paymentInfo} onChange={(e) => setPaymentInfo(e.target.value)} rows={4}
          className={inputCls} placeholder="例如：轉數快 9XXX XXXX（大BB錢幣店）／銀行戶口… 未登入用戶唔會見到" /></label>
      <label className="block text-sm font-bold">Facebook 帖文連結
        <input value={fbPostUrl} onChange={(e) => setFbPostUrl(e.target.value)} className={inputCls} placeholder="https://www.facebook.com/…" /></label>
      {err && <p className="text-sm text-red-600 font-bold">{err}</p>}
      <button type="button" onClick={submit} disabled={save.isPending}
        className="bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full px-6 py-2.5 text-sm">
        {save.isPending ? "儲存中…" : round ? "儲存呢期" : "建立新一期"}
      </button>
    </div>
  );
}

function RoundAdmin({ round, refresh }: { round: any; refresh: () => void }) {
  const setStatus = trpc.markSixPool.setEntryStatus.useMutation({ onSuccess: refresh });
  const del = trpc.markSixPool.deleteEntry.useMutation({ onSuccess: refresh });
  const delRound = trpc.markSixPool.deleteRound.useMutation({ onSuccess: refresh });
  const addTicket = trpc.markSixPool.addTicketImages.useMutation({ onSuccess: refresh });
  const replaceTicket = trpc.markSixPool.replaceTicketImages.useMutation({ onSuccess: refresh });
  const removeTicket = trpc.markSixPool.removeTicketImage.useMutation({ onSuccess: refresh });
  const clearTicket = trpc.markSixPool.clearTicketImages.useMutation({ onSuccess: refresh });
  const setResult = trpc.markSixPool.setResult.useMutation({ onSuccess: refresh });
  const fetchOfficial = trpc.markSixPool.fetchOfficialResult.useMutation();
  const setPayout = trpc.markSixPool.setPayoutDone.useMutation({ onSuccess: refresh });
  const completeRound = trpc.markSixPool.completeRound.useMutation({ onSuccess: refresh });
  const addManual = trpc.markSixPool.addManualEntry.useMutation({ onSuccess: refresh });
  const updateAmount = trpc.markSixPool.updateEntryAmount.useMutation({ onSuccess: refresh });
  const [editAmounts,setEditAmounts]=useState<Record<number,number|null>>({});
  const [editNumbers,setEditNumbers]=useState<Record<number,number|null>>({});
  const [confirmDecreaseId,setConfirmDecreaseId]=useState<number|null>(null);
  const genFill = trpc.markSixPool.generateFillNumbers.useMutation({ onSuccess: refresh });
  const [confirmFill, setConfirmFill] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showEntries, setShowEntries] = useState(false);
  const [showReceipt, setShowReceipt] = useState<number | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<number | null>(null);
  const [confirmDeleteRound, setConfirmDeleteRound] = useState(false);
  const [confirmRemoveTicket, setConfirmRemoveTicket] = useState<string | null>(null);
  const [confirmClearTicket, setConfirmClearTicket] = useState<string | null>(null);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualAmount, setManualAmount] = useState(20);
  const [manualNumber, setManualNumber] = useState<number | null>(null);
  const [showManualPicker, setShowManualPicker] = useState(false);
    const [drawn, setDrawn] = useState(round.drawnNumbers ?? "");
  const [extra, setExtra] = useState(round.extraNumber ?? "");
  const [prize, setPrize] = useState(round.totalPrize ?? "");
  const [dividends, setDividends] = useState<any>(round.dividends ?? null);
  const [officialNote, setOfficialNote] = useState("");
  const [err, setErr] = useState("");
  const onErr = (e: any) => setErr(e.message);

  const onTicketFiles = async (files: FileList | null, kind: "masked" | "full", replace = false) => {
    if (!files?.length) return;
    setErr("");
    try {
      const images = await Promise.all(Array.from(files).slice(0, 10).map((f) => fileToCompressedDataUrl(f)));
      (replace ? replaceTicket : addTicket).mutate({ roundId: round.id, images, kind }, { onError: onErr });
    } catch (e: any) { setErr(e.message); }
  };
  const ticketManager = (kind: "masked" | "full", images: string[] | undefined, alt: string, borderCls: string) => (
    <div className="space-y-2">
      {(images ?? []).map((src: string, i: number) => (
        <div key={i} className="space-y-1">
          <img src={src} alt={`${alt} ${i + 1}`} className={`w-full max-h-80 object-contain rounded-xl border-2 ${borderCls}`} />
          <button type="button" disabled={removeTicket.isPending}
            className="bg-red-600 disabled:opacity-50 text-white font-bold rounded-full px-4 py-1.5 text-sm"
            onClick={() => {
              const key = `${kind}-${i}`;
              if (confirmRemoveTicket !== key) { setConfirmRemoveTicket(key); return; }
              setConfirmRemoveTicket(null);
              removeTicket.mutate({ roundId: round.id, kind, index: i }, { onError: onErr });
            }}>
            {confirmRemoveTicket === `${kind}-${i}` ? "再撳確認刪除呢張" : `🗑 刪除第${i + 1}張`}
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm font-bold">加相
          <input type="file" accept="image/*" multiple
            onChange={(e) => { onTicketFiles(e.target.files, kind); e.target.value = ""; }} className="block text-sm font-normal" /></label>
        <label className="text-sm font-bold">更換全部
          <input type="file" accept="image/*" multiple
            onChange={(e) => { onTicketFiles(e.target.files, kind, true); e.target.value = ""; }} className="block text-sm font-normal" /></label>
        {(images?.length ?? 0) > 0 && (
          <button type="button" disabled={clearTicket.isPending}
            className="bg-red-600 disabled:opacity-50 text-white font-bold rounded-full px-4 py-1.5 text-sm"
            onClick={() => {
              if (confirmClearTicket !== kind) { setConfirmClearTicket(kind); return; }
              setConfirmClearTicket(null);
              clearTicket.mutate({ roundId: round.id, kind }, { onError: onErr });
            }}>
            {confirmClearTicket === kind ? "再撳確認清空全部" : "🗑 清空全部"}
          </button>
        )}
      </div>
    </div>
  );

  const btn = "rounded-full px-3 py-1.5 text-xs font-bold border";
  return (
    <>
    <section className="bg-white rounded-2xl p-4 space-y-3 shadow-sm">
      <div className="space-y-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-bold flex-1 min-w-0 whitespace-nowrap" style={{ fontSize: "clamp(13px, 4.2vw, 16px)" }}>{roundTitleWithWeekday(round.title, round.drawDate)}</h2>
          <span className="text-xs bg-amber-100 text-amber-700 rounded-full px-2 py-1 font-bold shrink-0 whitespace-nowrap">
            {ROUND_STATUS.find(([v]) => v === round.status)?.[1] ?? round.status}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={`${btn} bg-orange-500 text-white border-orange-500`} onClick={() => setEditing(!editing)}>
            {editing ? "收起" : "編輯期數"}
          </button>
          {round.status === "cancelled" && (
            <button type="button" className={`${btn} bg-red-600 text-white border-red-600`} onClick={() => setConfirmDeleteRound(true)}>
              永久刪除呢期
            </button>
          )}
        </div>
      </div>
      <p className="text-sm text-gray-600">
        開獎 {round.drawDate} · 自由金額$10起 · 已確認總金額 HK${round.confirmedAmount ?? 0} ·
        截止 {String(round.deadline ?? "").slice(0, 16)}
      </p>
      {(round.nominations?.length > 0 || round.fillNumbers?.length > 0) && (
        <NominationBadges nominations={round.nominations} fillNumbers={round.fillNumbers} totalAmount={(round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)))} />
      )}
      {(() => {
        const distinct = round.nominations?.length ?? 0;
        const plan = multiplePlanFromTotal((round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0))));
        const allocation = allocateBettingSets((round.nominations ?? []).map((n: any) => n.number), round.fillNumbers, plan.sets);
        const need = allocation.missing;
        const usedFill = allocation.usedFill;
        const drawn = ["drawn", "completed", "cancelled"].includes(round.status);
        if (need === 0) {
          return <p className="text-sm text-gray-500">提名已有{distinct}個唔同號碼，夠填全部複式組別，唔使電腦補號。</p>;
        }
        return (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>提名得{distinct}個唔同號碼，差{need}個先填滿全部複式組別。</span>
            {drawn ? (
              <span className="text-gray-500">已開獎／取消，唔可以再補號。</span>
            ) : usedFill.length > 0 && !confirmFill ? (
              <button type="button" className={`${btn} bg-orange-500 text-white border-orange-500`}
                onClick={() => setConfirmFill(true)}>
                🎲 重新電腦隨機補號（現補{usedFill.length}個：{usedFill.join("、")}）
              </button>
            ) : (
              <>
                <button type="button" disabled={genFill.isPending}
                  className={`${btn} bg-orange-500 text-white border-orange-500 disabled:opacity-50`}
                  onClick={() => { setErr(""); setConfirmFill(false);
                    genFill.mutate({ roundId: round.id }, { onError: onErr }); }}>
                  {genFill.isPending ? "抽緊…" : confirmFill ? "確定重新抽過？" : "🎲 電腦隨機補號"}
                </button>
                {confirmFill && (
                  <button type="button" className={`${btn} bg-white text-orange-600 border-orange-500`} onClick={() => setConfirmFill(false)}>唔抽</button>
                )}
              </>
            )}
          </div>
        );
      })()}
      {editing && <RoundEditor round={round} onSaved={() => { setEditing(false); refresh(); }} />}
      {err && <p className="text-sm text-red-600 font-bold">{err}</p>}
    </section>
    <ConfirmedMultipleBalls nominationNumbers={(round.nominations ?? []).map((n: any) => n.number)} fillNumbers={round.fillNumbers} totalAmount={(round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)))} participantCount={round.entries.length} showImageButton title={roundTitleWithWeekday(round.title, round.drawDate)} drawDate={round.drawDate} />
    <section className="bg-white rounded-2xl p-4 space-y-3 shadow-sm">
      <div className="space-y-2">
        <button type="button" aria-expanded={showEntries} onClick={() => setShowEntries(!showEntries)}
          className="w-full flex items-center gap-2 text-left text-orange-600">
          <span className="font-bold text-sm">登記名單（單據只限操作員睇）</span>
          <span className="bg-teal-600 text-white text-xs font-bold rounded-full px-2 py-0.5">{round.entries.length}</span>
          <span className="ml-auto text-gray-500">{showEntries ? "▴" : "▾"}</span>
        </button>
        {showEntries && round.entries.length === 0 && <p className="text-sm text-gray-400">未有人登記。</p>}
        {showEntries && round.entries.map((e: any) => (
          <div key={e.id} className="bg-gray-50 rounded-xl p-3 text-sm space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold break-all">{e.fbName}</span>
              <span className="text-gray-500">{e.phone ?? (e.phoneLast4 ? `尾${e.phoneLast4}` : "手動加入")}</span>
              <span>HK${e.amount}（{e.amount/10}票）</span>
              <span className="text-gray-500">{e.nominatedNumber ? `提名 ${e.nominatedNumber}` : "交畀大家"}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                e.status === "confirmed" ? "bg-emerald-100 text-emerald-700"
                : e.status === "pending" ? "bg-amber-100 text-amber-700" : "bg-gray-200 text-gray-500"}`}>
                {e.statusLabel}
              </span>
              {e.payoutAmount != null && <span className="text-xs">派彩 ${e.payoutAmount}</span>}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-bold">金額 HK$（$10倍數）<input type="number" min={10} step={10} value={editAmounts[e.id] ?? e.amount} onChange={(ev)=>setEditAmounts({...editAmounts,[e.id]:Number(ev.target.value)})} className="mt-1 block w-28 border rounded-xl px-2 py-1.5 text-sm font-normal" /></label>
              <label className="text-xs font-bold">提名號碼<input type="number" min={1} max={49} value={e.id in editNumbers ? (editNumbers[e.id] ?? "") : (e.nominatedNumber ?? "")} placeholder="交畀大家" onChange={(ev)=>setEditNumbers({...editNumbers,[e.id]:ev.target.value===""?null:Number(ev.target.value)})} className="mt-1 block w-20 border rounded-xl px-2 py-1.5 text-sm font-normal" /></label>
              <button type="button" disabled={updateAmount.isPending} className={`${btn} bg-orange-500 text-white border-orange-500`} onClick={()=>{const a=editAmounts[e.id] ?? e.amount; if(!Number.isInteger(a)||a<10||a%10!==0) return setErr("參與金額最少$10，必須係$10倍數"); const dec=e.status==="confirmed"&&a<e.amount; if(dec&&confirmDecreaseId!==e.id){setConfirmDecreaseId(e.id);return setErr("⚠️ 已確認付款金額原則上唔可以減少；只限管理員更正錯誤，再撳一次確認減少。");} setConfirmDecreaseId(null); updateAmount.mutate({entryId:e.id,amount:a,nominatedNumber:e.id in editNumbers ? editNumbers[e.id] : e.nominatedNumber,confirmDecrease:dec},{onError:onErr});}}>{confirmDecreaseId===e.id?"⚠️ 再撳確認減少（更正錯誤）":"儲存金額／號碼"}</button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {e.receiptImage && (
                <button type="button" className={`${btn} bg-white text-orange-600 border-orange-500`} onClick={() => setShowReceipt(showReceipt === e.id ? null : e.id)}>
                  {showReceipt === e.id ? "收起單據" : "睇單據"}
                </button>
              )}
              {e.status === "pending" && (
                <>
                  <button type="button" className={`${btn} bg-orange-500 text-white border-orange-500`}
                    onClick={() => setStatus.mutate({ entryId: e.id, status: "confirmed" }, { onError: onErr })}>確認收款</button>
                  <button type="button" className={`${btn} bg-white text-red-600`}
                    onClick={() => setStatus.mutate({ entryId: e.id, status: "rejected" }, { onError: onErr })}>拒絕</button>
                </>
              )}
              {(e.status === "confirmed" || e.status === "rejected" || e.status === "pending") && (
                <button type="button" className={`${btn} bg-white text-orange-600 border-orange-500`}
                  onClick={() => setStatus.mutate({ entryId: e.id, status: "refunded" }, { onError: onErr })}>標記已退款</button>
              )}
              {e.payoutAmount != null && e.status === "confirmed" && (
                <button type="button" className={`${btn} ${e.payoutDone ? "bg-orange-500 text-white border-orange-500" : "bg-white text-orange-600 border-orange-500"}`}
                  onClick={() => setPayout.mutate({ entryId: e.id, done: !e.payoutDone }, { onError: onErr })}>
                  {e.payoutDone ? "✅ 已派彩" : "標記已派彩"}
                </button>
              )}
              {(e.status === "pending" || e.status === "confirmed") && (
                confirmCancel === e.id ? (
                  <>
                    <button type="button" className={`${btn} bg-red-600 text-white border-red-600`}
                      onClick={() => { setConfirmCancel(null); setStatus.mutate({ entryId: e.id, status: "cancelled" }, { onError: onErr }); }}>確定取消登記？</button>
                    <button type="button" className={`${btn} bg-white text-orange-600 border-orange-500`} onClick={() => setConfirmCancel(null)}>唔取消</button>
                  </>
                ) : (
                  <button type="button" className={`${btn} bg-white text-red-600`}
                    onClick={() => setConfirmCancel(e.id)}>取消登記</button>
                )
              )}
              {confirmDel === e.id ? (
                <>
                  <button type="button" className={`${btn} bg-red-600 text-white border-red-600`}
                    onClick={() => { setConfirmDel(null); del.mutate({ entryId: e.id }, { onError: onErr }); }}>確定刪除？</button>
                  <button type="button" className={`${btn} bg-white text-orange-600 border-orange-500`} onClick={() => setConfirmDel(null)}>取消</button>
                </>
              ) : (
                <button type="button" className={`${btn} bg-white text-gray-500`}
                  onClick={() => setConfirmDel(e.id)}>刪除</button>
              )}
            </div>
            {showReceipt === e.id && e.receiptImage && (
              <img src={e.receiptImage} alt="過數單據" className="w-full max-h-96 object-contain rounded-xl border bg-white" />
            )}
          </div>
        ))}
      </div>

      <div className="space-y-2 border-t pt-3">
        <h3 className="font-bold text-sm">手動加入 Facebook 用戶（預設已確認，唔使單據）</h3>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-bold col-span-2">Facebook 名
            <input value={manualName} onChange={(e) => setManualName(e.target.value)}
              placeholder="同 Facebook 一樣嘅名"
              className="mt-1 w-full border rounded-xl px-3 py-2 text-sm font-normal" /></label>
          <div className="text-xs font-bold">參與金額 HK$（$10起，$10倍數）
            <div className="mt-1 flex flex-wrap gap-1.5">{[10,20,50,100,200].map(v=>(<button key={v} type="button" onClick={()=>setManualAmount(v)} className={`rounded-full px-3 py-1.5 text-sm font-bold border-2 ${manualAmount===v?"bg-orange-500 text-white border-orange-500":"bg-white text-orange-600 border-orange-500"}`}>${v}</button>))}</div>
            <input type="number" min={10} step={10} value={manualAmount} onChange={(e)=>setManualAmount(Number(e.target.value))} className="mt-2 w-full border-2 border-orange-500 rounded-xl px-3 py-2 text-sm font-normal" />
          </div>
          <div className="text-xs font-bold">提名號碼
            <button type="button" onClick={() => setShowManualPicker(true)}
              className="mt-1 w-full border-2 border-orange-500 rounded-xl px-3 py-2 text-sm font-normal text-left bg-white text-orange-700 flex items-center justify-between">
              <span>{manualNumber ? <><b>{manualNumber}</b> 號</> : "交畀大家"}</span><span className="text-gray-400">揀 ▾</span>
            </button>
          </div>
        </div>
        <button type="button" disabled={addManual.isPending}
          className="bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2 text-sm"
          onClick={() => {
            setErr("");
            if (!manualName.trim()) return setErr("請填 Facebook 名");
            if (!Number.isInteger(manualAmount) || manualAmount < 10 || manualAmount % 10 !== 0) return setErr("參與金額最少$10，必須係$10倍數");
            addManual.mutate(
              { roundId: round.id, fbName: manualName.trim(), amount: manualAmount, nominatedNumber: manualNumber },
              { onError: onErr, onSuccess: () => { setManualName(""); setManualAmount(20); setManualNumber(null); } });
          }}>
          {addManual.isPending ? "加入中…" : "加入名單"}
        </button>
        {showManualPicker && (
          <NumberPickerModal value={manualNumber} onPick={setManualNumber}
            onClose={() => setShowManualPicker(false)} />
        )}
      </div>

      <div className="space-y-3 border-t pt-3">
        <div className="space-y-2">
          <h3><span className="inline-block bg-sky-500 text-white text-sm font-black rounded-full px-3 py-1">👁 公開遮碼飛相（序號／QR已遮，所有人睇到）</span></h3>
          <p className="text-xs text-gray-500">上載前遮住序號／QR碼／戶口資料，只公開號碼、金額、日期。</p>
          {ticketManager("masked", round.ticketImages, "公開遮碼飛相", "border-sky-300")}
        </div>
        <div className="space-y-2">
          <h3><span className="inline-block bg-purple-600 text-white text-sm font-black rounded-full px-3 py-1">🔒 完整飛相（參加者專享，序號完整）</span></h3>
          <p className="text-xs text-gray-500">未登入／非參加者喺公開頁同公開 API 都唔會見到完整飛相。</p>
          {ticketManager("full", round.fullTicketImages, "完整飛相", "border-purple-300")}
        </div>
      </div>

      <div className="space-y-2 border-t pt-3">
        <h3 className="font-bold text-sm">開獎結果同派彩</h3>
        <div className="grid grid-cols-3 gap-2">
          <label className="text-xs font-bold">開獎號碼（6個）
            <input value={drawn} onChange={(e) => setDrawn(e.target.value)} placeholder="1,5,9,20,33,49"
              className="mt-1 w-full border rounded-xl px-2 py-2 text-sm font-normal" /></label>
          <label className="text-xs font-bold">特別號碼
            <input type="number" value={extra} onChange={(e) => setExtra(e.target.value)}
              className="mt-1 w-full border rounded-xl px-2 py-2 text-sm font-normal" /></label>
          <label className="text-xs font-bold">總獎金 HK$
            <input type="number" value={prize} onChange={(e) => setPrize(e.target.value)}
              className="mt-1 w-full border rounded-xl px-2 py-2 text-sm font-normal" /></label>
        </div>
        {(round.payoutPer10 ?? round.perSharePayout) != null && (
          <p className="text-sm">每$10派 <b className="text-amber-800">HK${round.payoutPer10 ?? round.perSharePayout}</b>（按已確認總金額 HK${round.confirmedAmount ?? 0} 比例計）</p>
        )}
        {(() => {
          const drawnNums = String(drawn).split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 49);
          if (drawnNums.length !== 6) return null;
          const cardData = { drawnNumbers: drawnNums, extraNumber: extra === "" ? null : Number(extra), drawDate: round.drawDate, dividends, multipleNumbers: [...new Set(allocateBettingSets((round.nominations ?? []).map((n: any) => n.number), round.fillNumbers, bettingPlanFromTotal((round.confirmedAmount ?? ((round.confirmedShares ?? 0) * (round.sharePrice ?? 0)))).sets).sets.flat())] };
          return (
            <div className="space-y-2">
              <HkjcResultCard data={cardData} />
              {dividends && !(dividends.prizes?.length > 0) && (
                <p className="text-xs text-gray-600">派彩表未公佈，遲啲再撳「馬會結果」更新。</p>
              )}
              <div className="flex justify-end">
                <button type="button" onClick={() => downloadHkjcResultImage(cardData)}
                  className="bg-orange-500 text-white font-bold rounded-full px-5 py-2 text-sm shadow-sm active:scale-95">
                  結果圖片
                </button>
              </div>
            </div>
          );
        })()}
        {officialNote && <p className="text-sm text-emerald-700 font-bold">{officialNote}</p>}
        <div className="space-y-2">
          <div className="flex justify-end">
          <button type="button" disabled={fetchOfficial.isPending}
            className="bg-white disabled:opacity-50 text-orange-600 border-2 border-orange-500 font-bold rounded-full px-5 py-2 text-sm"
            onClick={() => { setErr(""); setOfficialNote("");
              fetchOfficial.mutate({ roundId: round.id }, { onError: onErr, onSuccess: (r: any) => {
                setDrawn(r.drawnNumbers.join(",")); setExtra(r.extraNumber); setDividends(r.dividends);
                setOfficialNote(r.dividendsPublished
                  ? "已填入馬會號碼同派彩，核對後先撳儲存（總獎金要按我哋張飛中幾多自己填）"
                  : "已填入馬會號碼，派彩表未公佈，核對後先撳儲存");
              } }); }}>
            {fetchOfficial.isPending ? "搵緊馬會結果…" : "馬會結果"}
          </button>
          </div>
          <div className="flex flex-nowrap justify-end gap-2 w-full">
          <button type="button" disabled={setResult.isPending}
            className="flex-1 min-w-0 truncate bg-orange-500 disabled:opacity-50 text-white font-bold rounded-full px-3 py-2 text-[13px] sm:px-5 sm:text-sm"
            onClick={() => setResult.mutate({
              roundId: round.id, drawnNumbers: String(drawn),
              extraNumber: extra === "" ? null : Number(extra), totalPrize: Number(prize) || 0,
              dividends: dividends ?? null,
            }, { onError: onErr })}>
            儲存結果，自動計派彩
          </button>
          <button type="button"
            disabled={completeRound.isPending || round.status !== "drawn" || !round.drawnNumbers}
            title={round.status === "completed" ? "呢期已完成派彩，已喺頁底以往期數" : round.status !== "drawn" || !round.drawnNumbers ? "要先儲存開獎結果" : "標記已完成派彩，呢期會落頁底以往期數"}
            className={`${confirmComplete ? "bg-emerald-600 text-white" : "bg-white text-emerald-700 border-2 border-emerald-600"} shrink-0 whitespace-nowrap disabled:opacity-40 disabled:border-gray-300 disabled:text-gray-400 font-bold rounded-full px-3 py-2 text-[13px] sm:px-5 sm:text-sm`}
            onClick={() => {
              if (!confirmComplete) { setConfirmComplete(true); return; }
              setErr("");
              completeRound.mutate({ roundId: round.id },
                { onError: onErr, onSuccess: () => setConfirmComplete(false) });
            }}>
            {completeRound.isPending ? "處理中…" : round.status === "completed" ? "✅ 已完成派彩" : confirmComplete ? "再撳確認已完成派彩" : "已完成派彩"}
          </button>
          </div>
        </div>
        {round.status === "drawn" && round.drawnNumbers && (
          <p className="text-xs text-gray-500">派晒彩撳「已完成派彩」，呢期會自動落頁底「以往期數」。</p>
        )}
      </div>
      {confirmDeleteRound && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" role="alertdialog" aria-modal="true">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full text-center space-y-3 shadow-xl">
            <div className="text-5xl" aria-hidden="true">⚠️</div>
            <h3 className="font-black text-lg text-red-600">永久刪除已取消期數？</h3>
            <p className="text-sm text-gray-700">
              「{roundTitleWithWeekday(round.title, round.drawDate)}」同呢期全部登記紀錄會永久刪除，<b>唔可以還原</b>。
            </p>
            <div className="flex gap-2 justify-center pt-1">
              <button type="button" disabled={delRound.isPending}
                className="bg-red-600 disabled:opacity-50 text-white font-bold rounded-full px-5 py-2.5 text-sm"
                onClick={() => { setErr(""); delRound.mutate({ roundId: round.id },
                  { onError: onErr, onSuccess: () => setConfirmDeleteRound(false) }); }}>
                {delRound.isPending ? "刪除中…" : "確定永久刪除"}
              </button>
              <button type="button" className="bg-white text-orange-600 border-2 border-orange-500 font-bold rounded-full px-5 py-2.5 text-sm"
                onClick={() => setConfirmDeleteRound(false)}>取消</button>
            </div>
          </div>
        </div>
      )}
    </section>
    </>
  );
}

export default function MarkSixOperatorPanel() {
  const utils = trpc.useUtils();
  const q = trpc.markSixPool.operatorList.useQuery();
  const [creating, setCreating] = useState(false);
  const refresh = () => {
    utils.markSixPool.operatorList.invalidate();
    utils.markSixPool.public.invalidate();
    utils.markSixPool.myEntry.invalidate();
  };
  const rounds: any[] = q.data?.rounds ?? [];

  // 由全站待核對提示撳入嚟（#operator）：面板載入後捲到管理區
  useEffect(() => {
    const scrollToOperator = () => {
      if (window.location.hash !== "#operator") return;
      window.setTimeout(() => {
        document.getElementById("operator")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 300);
    };
    scrollToOperator();
    window.addEventListener("hashchange", scrollToOperator);
    return () => window.removeEventListener("hashchange", scrollToOperator);
  }, [q.data]);

  return (
    <section id="operator" className="space-y-4 border-t-4 border-amber-300 pt-4 scroll-mt-16">
      <h2 className="text-lg font-bold text-amber-800">🔐 管理批核（只限超級管理員／大BB錢幣店商戶）</h2>
      <p className="text-sm text-gray-500">單據相同電話只喺呢度睇，公開名單唔會顯示。</p>
      {q.isLoading && <p className="text-sm text-gray-400">載入中…</p>}
      {q.error && <p className="text-sm text-red-600 font-bold">{q.error.message}</p>}
      <section className="bg-white rounded-2xl p-4 shadow-sm space-y-3">
        <button type="button" onClick={() => setCreating(!creating)}
          className="bg-orange-500 text-white font-bold rounded-full px-5 py-2 text-sm">
          {creating ? "收起" : "＋ 建立新一期"}
        </button>
        {creating && <RoundEditor round={null} onSaved={() => { setCreating(false); refresh(); }} />}
      </section>
      {rounds.map((r) => <RoundAdmin key={r.id} round={r} refresh={refresh} />)}
    </section>
  );
}
