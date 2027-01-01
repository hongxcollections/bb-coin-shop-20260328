import { getInfoEventStatus, type InfoEvent } from "@/data/infoEvents";

export const INFO_SHARE_URL = "https://hongxcollections.com/collection-square";

const FONT = '"Noto Sans TC","PingFang HK","Microsoft JhengHei",sans-serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch; }
    else line += ch;
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 1080x1350 直向精要圖：深紅金字，跟資訊卡格調。
export async function createInfoShareImage(event: InfoEvent): Promise<Blob> {
  const W = 1080, H = event.exchangeText ? 1700 : 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const status = getInfoEventStatus(event);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#450a0a"); bg.addColorStop(0.55, "#7f1d1d"); bg.addColorStop(1, "#991b1b");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#d4af37"; ctx.lineWidth = 4;
  roundRect(ctx, 36, 36, W - 72, H - 72, 36); ctx.stroke();

  const x = 84, maxW = W - 168;
  let y = 118;
  ctx.fillStyle = "#fcd34d"; ctx.font = `700 40px ${FONT}`;
  ctx.fillText("最新發行資訊", x, y);

  // 分類 / 狀態標籤
  y += 34;
  ctx.font = `700 34px ${FONT}`;
  for (const label of [event.category, status]) {
    const w = ctx.measureText(label).width + 44;
    ctx.fillStyle = "#fef3c7"; roundRect(ctx, x + (label === status ? ctx.measureText(event.category).width + 64 : 0), y, w, 58, 29); ctx.fill();
    ctx.fillStyle = "#7f1d1d";
    ctx.fillText(label, x + (label === status ? ctx.measureText(event.category).width + 64 : 0) + 22, y + 41);
  }

  y += 128;
  ctx.fillStyle = "#fef3c7"; ctx.font = `800 62px ${FONT}`;
  for (const line of wrap(ctx, event.title, maxW)) { ctx.fillText(line, x, y); y += 78; }
  ctx.fillStyle = "#fde68a"; ctx.font = `500 38px ${FONT}`;
  ctx.fillText(`${event.issuer}・${event.denominations}`, x, y + 6); y += 66;

  ctx.strokeStyle = "rgba(252,211,77,.55)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + maxW, y); ctx.stroke(); y += 64;

  const rows: Array<[string, string]> = [
    [event.reserveLabel ?? "預約", event.reserveText ?? `${event.reserveStart} 至 ${event.reserveEnd}`],
    [event.exchangeLabel ?? "兌換", event.exchangeText ?? `${event.exchangeStart} 至 ${event.exchangeEnd}，承辦銀行網點`],
    ["限額", event.limit],
    ["發行量", event.mintage],
  ];
  for (const [label, value] of rows) {
    ctx.fillStyle = "#fcd34d"; ctx.font = `700 40px ${FONT}`;
    ctx.fillText(label, x, y);
    ctx.fillStyle = "#fffbeb"; ctx.font = `500 40px ${FONT}`;
    const lines = wrap(ctx, value, maxW - 190);
    lines.forEach((line, i) => ctx.fillText(line, x + 190, y + i * 52));
    y += Math.max(1, lines.length) * 52 + 26;
  }

  y += 6;
  ctx.font = `500 38px ${FONT}`;
  const tipLines = wrap(ctx, `網站提示：${event.ownerTip}`, maxW - 56);
  const tipH = tipLines.length * 54 + 44;
  ctx.fillStyle = "rgba(254,243,199,.14)"; roundRect(ctx, x, y, maxW, tipH, 24); ctx.fill();
  ctx.strokeStyle = "rgba(252,211,77,.6)"; ctx.stroke();
  ctx.fillStyle = "#fef3c7";
  tipLines.forEach((line, i) => ctx.fillText(line, x + 28, y + 58 + i * 54));

  // 底部水印
  ctx.textAlign = "center";
  ctx.fillStyle = "#fcd34d"; ctx.font = `800 44px ${FONT}`;
  ctx.fillText("大BB錢幣店® | hongxcollections.com®", W / 2, H - 128);
  ctx.fillStyle = "#fde68a"; ctx.font = `500 34px ${FONT}`;
  ctx.fillText(INFO_SHARE_URL, W / 2, H - 72);
  ctx.textAlign = "left";

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("image generation failed"))), "image/png"));
}
