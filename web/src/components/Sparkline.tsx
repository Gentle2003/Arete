import { useQuery } from "@tanstack/react-query";
import { fetchCandles } from "../lib/hyperliquid";

/** Last 24 hourly closes for a symbol, from public market data. */
export function useSpark(symbol: string) {
  return useQuery({
    queryKey: ["spark", symbol],
    queryFn: async () => (await fetchCandles(symbol, "1h", 24)).map((c) => c.close),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: 1,
  });
}

export function Sparkline({ symbol, width = 120, height = 36 }: { symbol: string; width?: number; height?: number }) {
  const { data } = useSpark(symbol);
  if (!data || data.length < 2) return <svg className="sparkline" width={width} height={height} />;
  const min = Math.min(...data), max = Math.max(...data);
  const pts = data
    .map((v, i) => `${(i / (data.length - 1)) * (width - 2) + 1},${height - 3 - ((v - min) / (max - min || 1)) * (height - 6)}`)
    .join(" ");
  const up = data[data.length - 1] >= data[0];
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${symbol} 24 hour trend`}>
      <polyline points={pts} fill="none" stroke={up ? "var(--long)" : "var(--short)"} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
