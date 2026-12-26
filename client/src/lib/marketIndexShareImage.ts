import {
  buildMarketIndexTrend,
  type MarketIndexTrendRecord,
} from "@/lib/marketIndexEnhancements";

export type MarketIndexShareImageData = {
  title: string;
  median: number | null;
  high: number | null;
  low: number | null;
  count: number;
  records: MarketIndexTrendRecord[];
};

const SHARE_CHART_SOURCE = { left: 72, right: 694, top: 26, bottom: 202 };
const SHARE_CHART = { left: 245, right: 988, top: 1070, bottom: 1158 };
const SHARE_IMAGE_WIDTH = 1080;
const SHARE_IMAGE_HEIGHT = 1350;
const SHARE_QR_SIZE = 128;
const SHARE_QR_CARD = { x: 838, top: 30, width: 204, height: 196 };

export function getMarketIndexShareFooterLines(): [string, string, string] {
  return [
    "全部成交拍賣以落槌價計算，不含佣金",
    "數據來源：Spink、Stack's Bowers、Heritage、北京阿城哥、上海泓盛、中國嘉德、北京誠軒、北京保利",
    "hongxcollections.com® | 大BB錢幣店®",
  ];
}

export function getMarketIndexShareFooterLayout(
  sourceBaseline: number,
  sourceDescent: number,
  brandAscent: number,
  brandDescent: number,
  gap = 30,
  bottomPadding = 30,
) {
  const brandBaseline = sourceBaseline + sourceDescent + gap + brandAscent;
  return {
    sourceBaseline,
    brandBaseline,
    gap: brandBaseline - brandAscent - (sourceBaseline + sourceDescent),
    minCanvasHeight: Math.ceil(brandBaseline + brandDescent + bottomPadding),
  };
}

export function getMarketIndexShareQrUrl(origin: string): string {
  return new URL("/market-index", origin).toString();
}

export function getMarketIndexShareQrLayout() {
  const top = SHARE_QR_CARD.top + 12;
  const labelBaseline = top + SHARE_QR_SIZE + 25;
  return {
    x: SHARE_QR_CARD.x + (SHARE_QR_CARD.width - SHARE_QR_SIZE) / 2,
    top,
    size: SHARE_QR_SIZE,
    card: SHARE_QR_CARD,
    labelX: SHARE_QR_CARD.x + SHARE_QR_CARD.width / 2,
    labelBaseline,
    canvasHeight: SHARE_IMAGE_HEIGHT,
  };
}

export function buildMarketIndexShareTrend(
  records: MarketIndexTrendRecord[],
  median: number | null,
) {
  const trend = buildMarketIndexTrend(records, median);
  const mapX = (x: number) => SHARE_CHART.left
    + ((x - SHARE_CHART_SOURCE.left) / (SHARE_CHART_SOURCE.right - SHARE_CHART_SOURCE.left))
      * (SHARE_CHART.right - SHARE_CHART.left);
  const mapY = (y: number) => SHARE_CHART.top
    + ((y - SHARE_CHART_SOURCE.top) / (SHARE_CHART_SOURCE.bottom - SHARE_CHART_SOURCE.top))
      * (SHARE_CHART.bottom - SHARE_CHART.top);

  return {
    points: trend.points.map((point) => ({ ...point, x: mapX(point.x), y: mapY(point.y) })),
    medianY: trend.medianY == null ? null : mapY(trend.medianY),
    minPrice: trend.minPrice,
    maxPrice: trend.maxPrice,
    firstDate: trend.firstDate,
    lastDate: trend.lastDate,
  };
}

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

function formatSharePrice(price: number | null): string {
  return price == null ? "—" : `HK$${price.toLocaleString("en-HK")}`;
}

function fitCanvasFontSize(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  weight: number,
  preferredSize: number,
): number {
  for (let size = preferredSize; size >= 14; size -= 1) {
    context.font = `${weight} ${size}px system-ui, sans-serif`;
    if (context.measureText(text).width <= maxWidth) return size;
  }
  return 14;
}

function drawFittedFooterLine(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  weight: number,
  preferredSize: number,
): number {
  const size = fitCanvasFontSize(context, text, maxWidth, weight, preferredSize);
  context.font = `${weight} ${size}px system-ui, sans-serif`;
  if (context.measureText(text).width <= maxWidth) {
    context.fillText(text, x, y);
    return size;
  }
  // Keep the full source list visible even if a platform font renders wider than expected.
  context.fillText(text, x, y, maxWidth);
  return size;
}

export async function createMarketIndexShareImage(
  data: MarketIndexShareImageData & { qrCodeSvg: string },
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_IMAGE_WIDTH;
  canvas.height = SHARE_IMAGE_HEIGHT;
  const measureContext = canvas.getContext("2d");
  if (!measureContext) throw new Error("瀏覽器未能建立分享圖片畫布");
  const [priceBasisLine, dataSourceLine, brandLine] = getMarketIndexShareFooterLines();
  const dataSourceFontSize = fitCanvasFontSize(measureContext, dataSourceLine, 924, 500, 23);
  measureContext.font = `500 ${dataSourceFontSize}px system-ui, sans-serif`;
  const sourceMetrics = measureContext.measureText(dataSourceLine);
  measureContext.font = `600 ${dataSourceFontSize}px system-ui, sans-serif`;
  const brandMetrics = measureContext.measureText(brandLine);
  const sourceDescent = sourceMetrics.actualBoundingBoxDescent || dataSourceFontSize * 0.2;
  const brandAscent = brandMetrics.actualBoundingBoxAscent || dataSourceFontSize * 0.8;
  const brandDescent = brandMetrics.actualBoundingBoxDescent || dataSourceFontSize * 0.2;
  const footerLayout = getMarketIndexShareFooterLayout(
    1280,
    sourceDescent,
    brandAscent,
    brandDescent,
  );
  const qrLayout = getMarketIndexShareQrLayout();
  canvas.height = Math.max(SHARE_IMAGE_HEIGHT, footerLayout.minCanvasHeight, qrLayout.canvasHeight);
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
  const validDates = data.records
    .map((record) => record.date)
    .filter((date): date is string => !!date && Number.isFinite(Date.parse(date)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const dateText = validDates.length
    ? `成交日期：${validDates[0]} 至 ${validDates[validDates.length - 1]}`
    : "成交日期：目前資料未提供有效日期";
  context.fillStyle = "#57534e";
  context.font = "500 27px system-ui, sans-serif";
  context.fillText(dateText, 78, 1005);

  const trend = buildMarketIndexShareTrend(data.records, data.median);
  const chartCard = { x: 70, y: 1020, width: 940, height: 190 };
  context.fillStyle = "#ffffff";
  beginRoundedRectangle(context, chartCard.x, chartCard.y, chartCard.width, chartCard.height, 22);
  context.fill();
  context.strokeStyle = "#fed7aa";
  context.lineWidth = 3;
  context.stroke();

  context.fillStyle = "#1f2937";
  context.font = "700 26px system-ui, sans-serif";
  context.textAlign = "left";
  context.fillText("成交價格走勢（日期由舊至新）", 92, 1054);
  context.fillStyle = "#c2410c";
  context.font = "600 22px system-ui, sans-serif";
  context.textAlign = "right";
  context.fillText(`中位價 ${formatSharePrice(data.median)}`, 988, 1054);
  context.textAlign = "left";

  const plot = { left: 245, right: 988, top: 1070, bottom: 1158 };
  if (!trend.points.length) {
    context.fillStyle = "#78716c";
    context.font = "500 24px system-ui, sans-serif";
    context.textAlign = "center";
    context.fillText("目前篩選沒有可繪製的成交價格", 540, 1125);
    context.textAlign = "left";
  } else {
    context.fillStyle = "#78716c";
    context.font = "500 17px system-ui, sans-serif";
    context.textAlign = "center";
    context.fillText("落槌價", 147, (plot.top + plot.bottom) / 2);
    context.textAlign = "left";

    context.strokeStyle = "#d6d3d1";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(plot.left, plot.top);
    context.lineTo(plot.left, plot.bottom);
    context.lineTo(plot.right, plot.bottom);
    context.stroke();

    if (trend.medianY != null) {
      context.strokeStyle = "#ea580c";
      context.lineWidth = 3;
      context.setLineDash([10, 8]);
      context.beginPath();
      context.moveTo(plot.left, trend.medianY);
      context.lineTo(plot.right, trend.medianY);
      context.stroke();
      context.setLineDash([]);
    }

    if (trend.points.length > 1) {
      context.strokeStyle = "#f97316";
      context.lineWidth = 5;
      context.lineJoin = "round";
      context.lineCap = "round";
      context.beginPath();
      trend.points.forEach((point, index) => {
        if (index === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      context.stroke();
    }

    trend.points.forEach((point) => {
      context.fillStyle = "#ea580c";
      context.strokeStyle = "#ffffff";
      context.lineWidth = 4;
      context.beginPath();
      context.arc(point.x, point.y, 9, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    });

    context.fillStyle = "#57534e";
    context.font = "500 17px system-ui, sans-serif";
    if (trend.points.length === 1) {
      context.textAlign = "center";
      context.fillText(trend.firstDate || "日期未提供", (plot.left + plot.right) / 2, 1187);
    } else {
      context.textAlign = "left";
      context.fillText(trend.firstDate || "日期未提供", plot.left, 1187);
      context.textAlign = "right";
      context.fillText(trend.lastDate || "日期未提供", plot.right, 1187);
    }
    context.textAlign = "left";
  }

  context.fillStyle = "#7c2d12";
  context.textAlign = "left";
  drawFittedFooterLine(context, priceBasisLine, 78, 1240, 924, 600, 25);
  const renderedDataSourceFontSize = drawFittedFooterLine(
    context,
    dataSourceLine,
    78,
    footerLayout.sourceBaseline,
    924,
    500,
    dataSourceFontSize,
  );
  drawFittedFooterLine(
    context,
    brandLine,
    78,
    footerLayout.brandBaseline,
    924,
    600,
    renderedDataSourceFontSize,
  );

  const qrImageUrl = URL.createObjectURL(new Blob([data.qrCodeSvg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const qrImage = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("未能製作分享圖二維碼"));
      image.src = qrImageUrl;
    });
    context.fillStyle = "#ffffff";
    beginRoundedRectangle(
      context,
      qrLayout.card.x,
      qrLayout.card.top,
      qrLayout.card.width,
      qrLayout.card.height,
      18,
    );
    context.fill();
    context.strokeStyle = "#fed7aa";
    context.lineWidth = 2;
    context.stroke();
    context.drawImage(qrImage, qrLayout.x, qrLayout.top, qrLayout.size, qrLayout.size);
  } finally {
    URL.revokeObjectURL(qrImageUrl);
  }
  context.fillStyle = "#7c2d12";
  context.font = "600 22px system-ui, sans-serif";
  context.textAlign = "center";
  context.font = "600 18px system-ui, sans-serif";
  context.fillText("掃碼查看市場行情", qrLayout.labelX, qrLayout.labelBaseline);
  context.textAlign = "left";

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("瀏覽器未能輸出 PNG 分享圖片"));
    }, "image/png");
  });
}
