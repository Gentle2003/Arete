import { useEffect, useRef, useState } from "react";
import {
  createChart, ColorType, CrosshairMode, LineStyle,
  type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp,
} from "lightweight-charts";
import { fetchCandles, INTERVAL_SECONDS, type Candle, type Interval } from "../lib/hyperliquid";

type Line = { price: number; color: string; title: string };

export function PriceChart({ symbol, livePrice, lines, priceDecimals, practice = false }: {
  symbol: string;
  livePrice: number;
  lines: Line[];
  priceDecimals: number;
  /** The live price comes from Hyperliquid rather than the Arete oracle. */
  practice?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const last = useRef<Candle | null>(null);
  const priceLines = useRef<IPriceLine[]>([]);
  const [interval, setInterval_] = useState<Interval>("15m");
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");

  // Create chart once.
  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8C877E", fontFamily: "IBM Plex Mono, ui-monospace, monospace", fontSize: 11 },
      grid: { vertLines: { color: "rgba(255,255,255,0.035)" }, horzLines: { color: "rgba(255,255,255,0.035)" } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(255,255,255,0.25)", labelBackgroundColor: "#1d1c19" }, horzLine: { color: "rgba(255,255,255,0.25)", labelBackgroundColor: "#1d1c19" } },
      rightPriceScale: { borderColor: "rgba(255,255,255,0.08)" },
      timeScale: { borderColor: "rgba(255,255,255,0.08)", timeVisible: true, secondsVisible: false },
      // Let a vertical swipe on a phone scroll the page instead of getting stuck in the chart.
      handleScroll: { vertTouchDrag: false },
    });
    series.current = c.addCandlestickSeries({
      upColor: "#2ED3A0", downColor: "#F2556B", borderVisible: false,
      wickUpColor: "#2ED3A0", wickDownColor: "#F2556B",
    });
    chart.current = c;
    return () => { c.remove(); chart.current = null; series.current = null; };
  }, []);

  useEffect(() => {
    series.current?.applyOptions({ priceFormat: { type: "price", precision: priceDecimals, minMove: 1 / 10 ** priceDecimals } });
    chart.current?.applyOptions({
      localization: {
        priceFormatter: (p: number) => p.toLocaleString("en-US", { minimumFractionDigits: priceDecimals, maximumFractionDigits: priceDecimals }),
      },
    });
  }, [priceDecimals]);

  // Load history on symbol / interval change.
  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    last.current = null;
    series.current?.setData([]);
    fetchCandles(symbol, interval)
      .then((cs) => {
        if (cancelled || !series.current) return;
        series.current.setData(cs.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
        last.current = cs.at(-1) ?? null;
        chart.current?.timeScale().scrollToRealTime();
        setStatus("ok");
      })
      .catch(() => !cancelled && setStatus("error"));
    return () => { cancelled = true; };
  }, [symbol, interval]);

  // Stream the onchain oracle price into the current candle.
  useEffect(() => {
    if (!series.current || !livePrice) return;
    const step = INTERVAL_SECONDS[interval];
    const t = Math.floor(Date.now() / 1000 / step) * step;
    const prev = last.current;
    let c: Candle;
    if (prev && prev.time === t) {
      c = { ...prev, high: Math.max(prev.high, livePrice), low: Math.min(prev.low, livePrice), close: livePrice };
    } else if (!prev || t > prev.time) {
      const open = prev?.close ?? livePrice;
      c = { time: t, open, high: Math.max(open, livePrice), low: Math.min(open, livePrice), close: livePrice };
    } else return;
    last.current = c;
    series.current.update({ ...c, time: c.time as UTCTimestamp });
  }, [livePrice, interval]);

  // Entry / liquidation lines.
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    priceLines.current.forEach((l) => s.removePriceLine(l));
    priceLines.current = lines.filter((l) => l.price > 0).map((l) =>
      s.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: l.title }),
    );
  }, [lines]);

  return (
    <div className="chart-wrap">
      <div className="chart-toolbar">
        {(Object.keys(INTERVAL_SECONDS) as Interval[]).map((i) => (
          <button key={i} className={i === interval ? "on" : ""} aria-pressed={i === interval} onClick={() => setInterval_(i)}>{i}</button>
        ))}
        <span className="chart-note">
          {practice
            ? status === "error" ? "Chart history unavailable, showing the live Hyperliquid price" : "History and live price from Hyperliquid"
            : status === "error" ? "Chart history unavailable, showing the live oracle price" : "History from public markets, live price from the Arete oracle"}
        </span>
      </div>
      <div className="chart" ref={el} />
    </div>
  );
}
