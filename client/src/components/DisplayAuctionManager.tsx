import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { DEFAULT_CATEGORIES as CATEGORIES } from "@/lib/categories";

type DisplayStatus = "active" | "ended" | "sold" | "unsold";
const STATUS_LABEL: Record<DisplayStatus, string> = { active: "競投中", ended: "已結束", sold: "已成交", unsold: "流拍" };

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function DisplayAuctionManager({ auctions, onChanged }: { auctions: any[]; onChanged: () => void }) {
  const displayItems = (auctions || []).filter((a: any) => a.isDisplayOnly);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    title: "", description: "", imageUrls: [] as string[], category: "",
    startingPrice: "0", currentPrice: "", leaderName: "", nextBid: "",
    bidIncrement: "30", endAt: toLocalInput(new Date(Date.now() + 24 * 3600 * 1000)),
    externalUrl: "", displayStatus: "active" as DisplayStatus, finalPrice: "",
  });
  const createMut = trpc.merchants.createDisplayAuction.useMutation();
  const updateMut = trpc.merchants.updateDisplayAuction.useMutation();
  const preSaveMut = trpc.merchants.preSaveImage.useMutation();
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  const openCreate = () => {
    setEditingId(null);
    setForm({ title: "", description: "", imageUrls: [], category: "", startingPrice: "0", currentPrice: "", leaderName: "", nextBid: "", bidIncrement: "30", endAt: toLocalInput(new Date(Date.now() + 24 * 3600 * 1000)), externalUrl: "", displayStatus: "active", finalPrice: "" });
    setOpen(true);
  };
  const openEdit = (a: any) => {
    setEditingId(a.id);
    setForm({
      title: a.title || "", description: a.description || "",
      imageUrls: (a.images || []).map((i: any) => i.imageUrl || i.url).filter(Boolean),
      category: a.category || "", startingPrice: String(a.startingPrice ?? 0),
      currentPrice: String(a.currentPrice ?? ""), leaderName: a.leaderName || "",
      nextBid: a.nextBid != null ? String(a.nextBid) : "", bidIncrement: String(a.bidIncrement ?? 30),
      endAt: a.endTime ? toLocalInput(new Date(a.endTime)) : toLocalInput(new Date()),
      externalUrl: a.externalUrl || a.fbPostUrl || "",
      displayStatus: (a.displayStatus || "active") as DisplayStatus,
      finalPrice: a.finalPrice != null ? String(a.finalPrice) : "",
    });
    setOpen(true);
  };
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const picked = Array.from(files).slice(0, 10 - form.imageUrls.length);
    if (!picked.length) { toast.error("最多 10 張相"); return; }
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const file of picked) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = reject;
          r.readAsDataURL(file);
        });
        const base64 = dataUrl.split(",")[1] || "";
        const res: any = await preSaveMut.mutateAsync({ imageData: base64, mimeType: file.type || "image/jpeg" });
        if (res?.url) urls.push(res.url);
      }
      set("imageUrls", [...form.imageUrls, ...urls].slice(0, 10));
      toast.success(`已上載 ${urls.length} 張相`);
    } catch (e: any) {
      toast.error(e?.message || "上載失敗");
    } finally { setUploading(false); }
  };

  const submit = async () => {
    if (!form.title.trim()) { toast.error("請填標題"); return; }
    if (!form.imageUrls.length) { toast.error("請上載至少 1 張相"); return; }
    if (!form.externalUrl.trim()) { toast.error("請填 Facebook 帖連結"); return; }
    const payload: any = {
      title: form.title.trim(), description: form.description, imageUrls: form.imageUrls,
      category: form.category || undefined,
      startingPrice: Number(form.startingPrice || 0),
      currentPrice: form.currentPrice === "" ? undefined : Number(form.currentPrice),
      leaderName: form.leaderName.trim() || null,
      nextBid: form.nextBid === "" ? null : Number(form.nextBid),
      bidIncrement: Number(form.bidIncrement || 30),
      endAt: new Date(form.endAt).toISOString(),
      externalUrl: form.externalUrl.trim(), displayStatus: form.displayStatus,
      finalPrice: form.finalPrice === "" ? null : Number(form.finalPrice),
    };
    try {
      if (editingId) { await updateMut.mutateAsync({ id: editingId, ...payload }); toast.success("展示型拍品已更新"); }
      else { await createMut.mutateAsync(payload); toast.success("展示型拍品已新增"); }
      setOpen(false); onChanged();
    } catch (e: any) { toast.error(e?.message || "儲存失敗"); }
  };
  return (
    <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge className="bg-blue-600 text-white">FB競投</Badge>
        <span className="text-sm font-semibold">Facebook 展示型拍品（{displayItems.length}）</span>
        <Button size="sm" className="ml-auto bg-blue-600 text-white hover:bg-blue-700" onClick={openCreate}>+ 新增FB展示拍品</Button>
      </div>
      {displayItems.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {displayItems.map((a: any) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-2.5 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{a.title}</span>
              <span className="text-xs text-muted-foreground">現價 HK${Number(a.currentPrice).toLocaleString()} · {a.leaderName || "未有領先者"} · {STATUS_LABEL[(a.displayStatus || "active") as DisplayStatus]}</span>
              <Button size="sm" variant="outline" onClick={() => openEdit(a)}>編輯FB展示</Button>
            </div>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>{editingId ? "編輯FB展示拍品" : "新增FB展示拍品"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>標題 *</Label><Input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="貨品名稱" /></div>
            <div>
              <Label>圖片（1–10 張）*</Label>
              <Input type="file" accept="image/*" multiple disabled={uploading} onChange={(e) => onFiles(e.target.files)} />
              {uploading && <p className="text-xs text-muted-foreground">上載中…</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {form.imageUrls.map((u, i) => (
                  <div key={i} className="relative">
                    <img src={u} alt="" className="h-16 w-16 rounded object-cover" />
                    <button type="button" aria-label="移除圖片" className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs text-white" onClick={() => set("imageUrls", form.imageUrls.filter((_, j) => j !== i))}>×</button>
                  </div>
                ))}
              </div>
              <Input className="mt-2" placeholder="或貼圖片 URL 後按 Enter" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const v = (e.target as HTMLInputElement).value.trim(); if (v && form.imageUrls.length < 10) { set("imageUrls", [...form.imageUrls, v]); (e.target as HTMLInputElement).value = ""; } } }} />
            </div>
            <div><Label>分類</Label>
              <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={form.category} onChange={(e) => set("category", e.target.value)}>
                <option value="">（不選）</option>
                {CATEGORIES.map((c: any) => <option key={c.value || c} value={c.value || c}>{c.label || c}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>起拍價 (HK$)</Label><Input type="number" min="0" value={form.startingPrice} onChange={(e) => set("startingPrice", e.target.value)} /></div>
              <div><Label>現價 (HK$)</Label><Input type="number" min="0" value={form.currentPrice} onChange={(e) => set("currentPrice", e.target.value)} placeholder="未有出價留空" /></div>
              <div><Label>領先者名</Label><Input value={form.leaderName} onChange={(e) => set("leaderName", e.target.value)} placeholder="Facebook 用戶名" /></div>
              <div><Label>下一口 (HK$)</Label><Input type="number" min="0" value={form.nextBid} onChange={(e) => set("nextBid", e.target.value)} placeholder="留空自動計" /></div>
              <div><Label>每口加幅</Label><Input type="number" min="1" value={form.bidIncrement} onChange={(e) => set("bidIncrement", e.target.value)} /></div>
              <div><Label>成交價 (HK$)</Label><Input type="number" min="0" value={form.finalPrice} onChange={(e) => set("finalPrice", e.target.value)} placeholder="已成交先填" /></div>
            </div>
            <div><Label>結標時間 *</Label><Input type="datetime-local" value={form.endAt} onChange={(e) => set("endAt", e.target.value)} /></div>
            <div><Label>Facebook 帖連結 *</Label><Input value={form.externalUrl} onChange={(e) => set("externalUrl", e.target.value)} placeholder="https://www.facebook.com/groups/.../posts/..." /></div>
            <div><Label>狀態</Label>
              <select className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={form.displayStatus} onChange={(e) => set("displayStatus", e.target.value as DisplayStatus)}>
                {(Object.keys(STATUS_LABEL) as DisplayStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
              </select>
            </div>
            <div><Label>描述</Label><Textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={3} /></div>
            <div className="flex gap-2 pb-1">
              <Button className="flex-1 bg-blue-600 text-white hover:bg-blue-700" disabled={uploading || createMut.isPending || updateMut.isPending} onClick={submit}>{editingId ? "儲存更新" : "新增展示拍品"}</Button>
              <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
