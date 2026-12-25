export type MarketIndexShareImageData = {
  title: string;
  median: number | null;
  high: number | null;
  low: number | null;
  count: number;
  dates: (string | null | undefined)[];
};

function wrapCanvasText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const character of Array.from(text)) {
    const candidate = line + character;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = character;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function loadLogo(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = "/market-index-logo.webp?v=4";
  });
}

function beginRoundedRectangle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

export async function createMarketIndexShareImage(data: MarketIndexShareImageData): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("瀏覽器未能建立分享圖片畫布");

  const background = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  background.addColorStop(0, "#fffaf5");
  background.addColorStop(1, "#ffedd5");
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = "#f97316";
  context.beginPath();
  context.arc(980, 104, 210, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#fed7aa";
  context.beginPath();
  context.arc(73, 1260, 240, 0, Math.PI * 2);
  context.fill();

  const logo = await loadLogo();
  if (logo) {
    const scale = Math.min(650 / logo.width, 112 / logo.height);
    const width = logo.width * scale;
    const height = logo.height * scale;
    context.drawImage(logo, 78, 84, width, height);
  } else {
    context.fillStyle = "#9a3412";
    context.font = "700 46px system-ui, sans-serif";
    context.fillText("hongxcollections", 78, 148);
  }

  context.fillStyle = "#9a3412";
  context.font = "700 34px system-ui, sans-serif";
  context.fillText("市場行情指數", 78, 254);

  context.fillStyle = "#1f2937";
  context.font = "700 54px system-ui, sans-serif";
  const titleLines = wrapCanvasText(context, data.title, 900).slice(0, 3);
  titleLines.forEach((line, index) => context.fillText(line, 78, 338 + index * 70));

  const cards = [
    { label: "中位價", value: data.median == null ? "—" : `HK$${data.median.toLocaleString("en-HK")}` },
    { label: "最高", value: data.high == null ? "—" : `HK$${data.high.toLocaleString("en-HK")}` },
    { label: "最低", value: data.low == null ? "—" : `HK$${data.low.toLocaleString("en-HK")}` },
  ];
  const cardTop = 635;
  const cardWidth = 292;
  cards.forEach((card, index) => {
    const x = 78 + index * 310;
    context.fillStyle = "#ffffff";
    beginRoundedRectangle(context, x, cardTop, cardWidth, 224, 24);
    context.fill();
    context.strokeStyle = "#fed7aa";
    context.lineWidth = 3;
    context.stroke();
    context.fillStyle = "#78716c";
    context.font = "600 30px system-ui, sans-serif";
    context.fillText(card.label, x + 24, cardTop + 62);
    context.fillStyle = "#c2410c";
    context.font = "700 36px system-ui, sans-serif";
    context.fillText(card.value, x + 24, cardTop + 128, cardWidth - 48);
  });

  context.fillStyle = "#1f2937";
  context.font = "700 36px system-ui, sans-serif";
  context.fillText(`成交單數：${data.count}`, 78, 945);
  const validDates = data.dates
    .filter((date): date is string => !!date && Number.isFinite(Date.parse(date)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const dateText = validDates.length
    ? `成交日期：${validDates[0]} 至 ${validDates[validDates.length - 1]}`
    : "成交日期：目前資料未提供有效日期";
  context.fillStyle = "#57534e";
  context.font = "500 27px system-ui, sans-serif";
  context.fillText(dateText, 78, 1005);

  context.fillStyle = "#7c2d12";
  context.font = "600 25px system-ui, sans-serif";
  context.fillText("來源：本頁目前篩選的成交紀錄；落槌價，不含佣金。", 78, 1175);
  context.fillText("hongxcollections.com", 78, 1265);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("瀏覽器未能輸出 PNG 分享圖片"));
    }, "image/png");
  });
}
