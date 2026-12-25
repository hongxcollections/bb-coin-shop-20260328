import { buildMarketIndexTrend, type MarketIndexTrendRecord } from "@/lib/marketIndexEnhancements";

type Props = {
  records: MarketIndexTrendRecord[];
  median: number | null;
  formatPrice: (value: number | null | undefined) => string;
};

export default function MarketIndexPriceTrend({ records, median, formatPrice }: Props) {
  const model = buildMarketIndexTrend(records, median);

  return (
    <section className="rounded-xl border border-orange-100 bg-[#fffaf5] p-3" data-testid="market-index-price-trend">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="font-bold text-gray-800">成交價格走勢</h3>
        <span className="text-xs text-orange-700" data-testid="market-index-trend-median">
          中位價水平線：{median == null ? "—" : formatPrice(median)}
        </span>
      </div>
      {!model.points.length ? (
        <p className="py-8 text-center text-sm text-gray-500" data-testid="market-index-trend-empty">
          目前篩選沒有可繪製的成交價格。
        </p>
      ) : (
        <>
          <div className="w-full min-w-0 overflow-hidden">
            <svg
              viewBox="0 0 720 250"
              role="img"
              aria-label="按成交日期排列的落槌價走勢圖"
              className="block w-full h-auto"
              data-testid="market-index-trend-svg"
            >
              <line x1="72" y1="26" x2="72" y2="202" stroke="#d6d3d1" />
              <line x1="72" y1="202" x2="694" y2="202" stroke="#d6d3d1" />
              <text x="8" y="32" fontSize="12" fill="#78716c">{formatPrice(model.maxPrice)}</text>
              <text x="8" y="202" fontSize="12" fill="#78716c">{formatPrice(model.minPrice)}</text>
              <text x="8" y="14" fontSize="11" fill="#78716c">落槌價</text>
              {model.medianY != null && (
                <>
                  <line
                    x1="72"
                    y1={model.medianY}
                    x2="694"
                    y2={model.medianY}
                    stroke="#ea580c"
                    strokeDasharray="7 5"
                    strokeWidth="2"
                  />
                  <text x="690" y={Math.max(20, model.medianY - 5)} textAnchor="end" fontSize="11" fill="#c2410c">
                    中位 {formatPrice(median)}
                  </text>
                </>
              )}
              {model.points.length > 1 && (
                <polyline
                  points={model.points.map((point) => `${point.x},${point.y}`).join(" ")}
                  fill="none"
                  stroke="#f97316"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {model.points.map((point) => (
                <g key={point.key}>
                  <circle cx={point.x} cy={point.y} r="5" fill="#ea580c" stroke="white" strokeWidth="2">
                    <title>{`${point.date} · 落槌價 ${formatPrice(point.price)}`}</title>
                  </circle>
                  {model.points.length <= 8 && (
                    <text x={point.x} y={point.y - 10} textAnchor="middle" fontSize="10" fill="#7c2d12">
                      {formatPrice(point.price)}
                    </text>
                  )}
                </g>
              ))}
              <text x="72" y="229" fontSize="11" fill="#78716c">{model.firstDate}</text>
              <text x="694" y="229" textAnchor="end" fontSize="11" fill="#78716c">{model.lastDate}</text>
              <text x="383" y="246" textAnchor="middle" fontSize="11" fill="#78716c">成交日期（由舊至新）</text>
            </svg>
          </div>
          <p className="text-[11px] text-gray-500 mt-1">
            每點為一筆成交；將滑鼠移到圓點或在手機點按，可查看日期及落槌價。
          </p>
        </>
      )}
    </section>
  );
}
