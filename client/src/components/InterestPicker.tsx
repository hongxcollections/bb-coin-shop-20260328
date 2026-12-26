import { useEffect, useState } from "react";

export const INTEREST_OPTIONS = [
  { value: "coin", label: "錢幣" },
  { value: "banknote", label: "紙幣" },
  { value: "stamp", label: "郵票" },
  { value: "dragonball", label: "龍珠卡" },
] as const;
export type InterestValue = (typeof INTEREST_OPTIONS)[number]["value"];

export function InterestCheckboxes({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v]);
  return (
    <div>
      <p style={{ fontSize: 14, marginBottom: 8 }}>興趣類別（可多選，可唔揀）</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {INTEREST_OPTIONS.map(o => (
          <label key={o.value} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #d4af37", borderRadius: 999, padding: "6px 12px", cursor: "pointer", background: value.includes(o.value) ? "rgba(212,175,55,.18)" : "transparent" }}>
            <input type="checkbox" checked={value.includes(o.value)} onChange={() => toggle(o.value)} /> {o.label}
          </label>
        ))}
      </div>
    </div>
  );
}
async function api(path: string, init?: RequestInit) {
  const r = await fetch(path, { credentials: "include", headers: { "Content-Type": "application/json" }, ...init });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
export function InterestPromptModal() {
  const [show, setShow] = useState(false);
  const [value, setValue] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    api("/api/auth/interests").then(d => { if (alive && d?.needsPrompt) setShow(true); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!show) return null;
  const save = async () => { try { await api("/api/auth/interests", { method: "PUT", body: JSON.stringify({ interests: value }) }); } catch {} setShow(false); };
  const skip = async () => { try { await api("/api/auth/interests/skip", { method: "POST", body: "{}" }); } catch {} setShow(false); };
  return (
    <div role="dialog" aria-label="興趣類別" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", color: "#111", borderRadius: 16, padding: 24, maxWidth: 420, width: "100%" }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>你對邊類貨品有興趣？</h2>
        <p style={{ fontSize: 14, marginBottom: 16 }}>揀咗之後，有配對新貨上架會精準推送俾你。</p>
        <InterestCheckboxes value={value} onChange={setValue} />
        <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
          <button onClick={save} style={{ flex: 1, background: "#b8860b", color: "#fff", borderRadius: 10, padding: "10px 0", fontWeight: 700 }}>儲存</button>
          <button onClick={skip} style={{ flex: 1, border: "1px solid #ccc", borderRadius: 10, padding: "10px 0" }}>跳過</button>
        </div>
      </div>
    </div>
  );
}
export function InterestSettingsSection() {
  const [value, setValue] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { api("/api/auth/interests").then(d => setValue(d?.interests ?? [])).catch(() => {}); }, []);
  const save = async () => { try { const d = await api("/api/auth/interests", { method: "PUT", body: JSON.stringify({ interests: value }) }); setValue(d.interests ?? value); setMsg("已儲存興趣類別"); } catch { setMsg("儲存失敗，請再試"); } };
  return (
    <section style={{ border: "1px solid rgba(212,175,55,.4)", borderRadius: 16, padding: 20, margin: "16px 0" }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>興趣類別</h2>
      <InterestCheckboxes value={value} onChange={setValue} />
      <button onClick={save} style={{ marginTop: 16, background: "#b8860b", color: "#fff", borderRadius: 10, padding: "8px 20px", fontWeight: 700 }}>儲存興趣</button>
      {msg ? <p style={{ marginTop: 8, fontSize: 14 }}>{msg}</p> : null}
    </section>
  );
}
