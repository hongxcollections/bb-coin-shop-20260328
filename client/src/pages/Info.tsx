import { useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import Header from "@/components/Header";
import { createInfoShareImage, INFO_SHARE_URL } from "@/lib/shareInfoImage";
import { CalendarDays, ChevronDown, Download, ExternalLink, Link2, MessageCircle, Share2, Sparkles } from "lucide-react";
import { getInfoEventStatus, infoCategories, sortedInfoEvents, type InfoCategory, type InfoEvent } from "@/data/infoEvents";

const WHATSAPP_NUMBER = "85297927793";

function statusClass(status: string) {
  if (status === "即將兌換" || status === "即將發售") return "bg-red-700 text-amber-100";
  if (status === "進行中") return "bg-green-700 text-white";
  return "bg-stone-500 text-white";
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2 border-b border-amber-100 last:border-0">
      <dt className="w-20 shrink-0 font-semibold text-red-900">{label}</dt>
      <dd className="flex-1 text-stone-800 leading-relaxed">{children}</dd>
    </div>
  );
}

function EventCard({ event, expanded, onToggle }: { event: InfoEvent; expanded: boolean; onToggle: () => void }) {
  const [sharing, setSharing] = useState(false);
  const [shareImageUrl, setShareImageUrl] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const shareFileRef = useRef<File | null>(null);
  const sharePanelRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const status = getInfoEventStatus(event);
  const scrollToSharePanel = () => {
    requestAnimationFrame(() => sharePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  // 面板打開時預先生成精要圖 File 並 cache，系統分享撳掣時可同步 share（保住 user activation）
  const openSharePanel = () => {
    setShareOpen(true);
    scrollToSharePanel();
    if (shareFileRef.current || sharing) return;
    setSharing(true);
    createInfoShareImage(event)
      .then((blob) => {
        shareFileRef.current = new File([blob], `${event.id}.png`, { type: "image/png" });
        setShareImageUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(blob); });
      })
      .catch(() => toast.error("精要圖生成失敗，可用下面平台掣或複製文字分享"))
      .finally(() => setSharing(false));
  };

  const systemShareFallback = () => {
    toast.info("系統分享唔支援，已顯示預覽，可下載精要圖或用下面平台掣分享");
    scrollToSharePanel();
  };

  // 同步 handler：唔 await 生成，即刻 navigator.share
  const handleSystemShare = () => {
    const file = shareFileRef.current;
    if (!file) {
      toast.info(sharing ? "精要圖生成中，請稍候再撳系統分享" : "精要圖未準備好，請稍候再撳系統分享");
      if (!sharing) openSharePanel();
      scrollToSharePanel();
      return;
    }
    const shareData = { title: event.title, text: shareText, url: INFO_SHARE_URL, files: [file] };
    let supported = false;
    try { supported = typeof navigator.share === "function" && (typeof navigator.canShare !== "function" || navigator.canShare(shareData)); } catch { supported = false; }
    if (!supported) { systemShareFallback(); return; }
    try {
      navigator.share(shareData).catch((err) => { if ((err as Error)?.name !== "AbortError") systemShareFallback(); });
    } catch { systemShareFallback(); }
  };
  async function copyLink() {
    try { await navigator.clipboard.writeText(INFO_SHARE_URL); setCopied(true); } catch { setCopied(false); }
  }
  // 跟網站 ShareMenu 同一套平台：Facebook / Messenger / WhatsApp / Threads / 複製
  const shareText = `${event.title}\n${event.exchangeLabel ?? "兌換"}：${event.exchangeText ?? `${event.exchangeStart} 至 ${event.exchangeEnd}`}\n${INFO_SHARE_URL}`;
  const [copiedText, setCopiedText] = useState(false);
  async function copyShareText() {
    try { await navigator.clipboard.writeText(shareText); setCopiedText(true); } catch { setCopiedText(false); }
  }
  const shareToMessenger = () => {
    // 即複製 + toast，唔預開空白頁；跟 ShareMenu 手機做法用深連結
    try {
      const copied = navigator.clipboard?.writeText(shareText);
      if (copied) copied.catch(() => toast.error("複製失敗，請用「複製文字」再貼上"));
      else toast.error("複製失敗，請用「複製文字」再貼上");
    } catch { toast.error("複製失敗，請用「複製文字」再貼上"); }
    toast.success("已複製分享文字，開Messenger貼上即可");
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobile) {
      window.location.href = `fb-messenger://share?link=${encodeURIComponent(INFO_SHARE_URL)}`;
    } else {
      const win = window.open("https://www.messenger.com/", "_blank");
      if (!win) toast.info("開唔到Messenger，已複製分享文字，請手動開Messenger貼上");
    }
  };
  const now = new Date(); const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`; const reserveEnded = today > event.reserveEnd;
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(event.whatsappText)}`;
  return (
    <article className="w-full overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-amber-200">
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-amber-50">
        <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-red-900">{event.category}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold leading-snug text-stone-900 sm:text-base">{event.title}</span>
          <span className="mt-0.5 block text-xs text-stone-500">{event.exchangeLabel ?? "兌換"} {event.exchangeStart}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${statusClass(status)}`}>{status}</span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-red-800 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>
      {expanded && (
        <>
          <p className="border-t border-amber-100 px-5 pt-4 text-sm text-stone-600">{event.issuer}・{event.denominations}</p>
          <dl className="px-5 py-3 text-sm sm:text-base">
        <Row label={event.reserveLabel ?? "預約"}>{event.reserveText ?? `${event.reserveStart} 至 ${event.reserveEnd}${reserveEnded ? "（已完結）" : ""}`}</Row>
        <Row label={event.exchangeLabel ?? "兌換"}>{event.exchangeText ?? `${event.exchangeStart} 至 ${event.exchangeEnd}，承辦銀行網點`}</Row>
        <Row label="限額">{event.limit}</Row>
        <Row label="發行量">{event.mintage}</Row>
        <Row label="點攞">{event.howTo}</Row>
      </dl>
      <div className="mx-5 mb-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm leading-relaxed text-stone-800">
        <span className="font-bold text-red-900">網站提示：</span>{event.ownerTip}
      </div>
      <div className="px-5 pb-5 flex flex-col gap-3">
        <a href={whatsappUrl} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-full bg-green-600 px-5 py-3 font-bold text-white hover:bg-green-700">
          <MessageCircle className="w-5 h-5" /> WhatsApp 查詢
        </a>
        <button type="button" onClick={openSharePanel} className="flex items-center justify-center gap-2 rounded-full bg-red-800 px-5 py-3 font-bold text-amber-100 ring-1 ring-amber-300 hover:bg-red-700 disabled:opacity-60">
          <Share2 className="w-5 h-5" /> 分享
        </button>
        {shareOpen && (
          <div ref={sharePanelRef} className="flex flex-col gap-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">
            {shareImageUrl ? <img src={shareImageUrl} alt={`${event.title} 精要圖`} className="w-full rounded-xl" /> : <p className="py-6 text-center text-sm text-stone-500">生成精要圖中…</p>}
            <button type="button" onClick={handleSystemShare} className="flex items-center justify-center gap-2 rounded-full bg-red-800 px-4 py-2.5 font-bold text-amber-100"><Share2 className="w-4 h-4" /> 系統分享（精要圖＋連結）</button>
            <div className="grid grid-cols-2 gap-2">
              <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(INFO_SHARE_URL)}&quote=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="flex items-center justify-center rounded-full bg-[#1877f2] px-4 py-2.5 font-bold text-white">Facebook</a>
              <button type="button" onClick={shareToMessenger} className="flex items-center justify-center rounded-full bg-gradient-to-r from-[#00c6ff] to-[#a033ff] px-4 py-2.5 font-bold text-white">Messenger</button>
              <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="flex items-center justify-center rounded-full bg-[#25d366] px-4 py-2.5 font-bold text-white">WhatsApp</a>
              <a href={`https://www.threads.net/intent/post?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" className="flex items-center justify-center rounded-full bg-black px-4 py-2.5 font-bold text-white">Threads</a>
            </div>
            <a href={shareImageUrl ?? "#"} onClick={(e) => { if (!shareImageUrl) { e.preventDefault(); toast.info("精要圖生成中，請稍候再下載"); } }} download={`${event.id}.png`} className="flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 font-bold text-red-900 ring-1 ring-amber-300"><Download className="w-4 h-4" /> 下載圖片</a>
            <button type="button" onClick={copyShareText} className="flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 font-bold text-red-900 ring-1 ring-amber-300"><Link2 className="w-4 h-4" /> {copiedText ? "已複製分享文字" : "複製分享文字"}</button>
            <button type="button" onClick={copyLink} className="flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 font-bold text-red-900 ring-1 ring-amber-300"><Link2 className="w-4 h-4" /> {copied ? "已複製連結" : "複製連結"}</button>
            <p className="text-center text-xs text-stone-500">平台連結會帶文字同網站連結；精要圖可下載後一齊貼上，手機用「系統分享」可直接帶圖。</p>
          </div>
        )}
        <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1 text-sm font-medium text-red-800 underline underline-offset-4">
          來源 <ExternalLink className="w-4 h-4" />
        </a>
      </div>
            </>
      )}
    </article>
  );
}

export function InfoSection({ showHeading = true }: { showHeading?: boolean }) {
  const [category, setCategory] = useState<"全部" | InfoCategory>("全部");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const events = sortedInfoEvents().filter((e) => category === "全部" || e.category === category);
  return (
    <section aria-label="最新發行資訊" className="flex w-full flex-col gap-4">
      {showHeading && (<div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-red-900"><Sparkles className="w-5 h-5" /> 最新發行資訊</h2>
          <p className="mt-1 text-sm text-stone-600">錢幣、龍珠卡、Pokemon、One Piece 官方公告</p>
        </div>
        <Link href="/info" className="shrink-0 text-sm font-semibold text-red-800 underline underline-offset-4">分享頁</Link>
      </div>)}
      <div className="flex flex-wrap gap-2" role="group" aria-label="分類篩選">
        {(["全部", ...infoCategories] as const).map((c) => (
          <button key={c} type="button" onClick={() => { setCategory(c); setExpandedId(null); }} aria-pressed={category === c} className={`rounded-full px-4 py-2 text-sm font-bold ring-1 ${category === c ? "bg-red-800 text-amber-100 ring-red-800" : "bg-white text-red-900 ring-amber-300"}`}>{c}</button>
        ))}
      </div>
      {events.length === 0 ? <p className="rounded-2xl bg-white px-5 py-8 text-center text-stone-600 ring-1 ring-amber-200">暫時未有{category}公告，敬請留意。</p> : <div className="flex flex-col gap-2">{events.map((event) => <EventCard key={event.id} event={event} expanded={expandedId === event.id} onToggle={() => setExpandedId(expandedId === event.id ? null : event.id)} />)}</div>}
    </section>
  );
}

export default function Info() {
  return (
    <div className="min-h-screen bg-amber-50 pb-24">
      <Header />
      <header className="bg-gradient-to-r from-red-950 via-red-800 to-amber-700 text-amber-50">
        <div className="mx-auto w-full max-w-2xl px-4 py-8">
          <Link href="/" className="text-sm text-amber-200 hover:text-white">← 返回首頁</Link>
          <h1 className="mt-3 flex items-center gap-2 text-2xl sm:text-3xl font-bold text-amber-100">
            <Sparkles className="w-7 h-7" /> 最新發行資訊
          </h1>
          <p className="mt-2 flex items-center gap-2 text-sm text-amber-100/90">
            <CalendarDays className="w-4 h-4" /> 錢幣、龍珠卡、Pokemon、One Piece 官方公告，一欄睇晒。
          </p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-2xl px-4 py-6">
        <InfoSection showHeading={false} />
      </main>
    </div>
  );
}
