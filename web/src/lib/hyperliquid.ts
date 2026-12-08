// Public market data (candles, 24h stats) for charts. Settlement prices come from the onchain oracle.
const HL_INFO = "https://api.hyperliquid.xyz/info";

export type Candle = { time: number; open: number; high: number; low: number; close: number };
export type Interval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export const INTERVAL_SECONDS: Record<Interval, number> = {
  "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400,
};

async function post<T>(body: unknown): Promise<T> {
  const res = await fetch(HL_INFO, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`market data ${res.status}`);
  return res.json() as Promise<T>;
}

export async function fetchCandles(coin: string, interval: Interval, bars = 300): Promise<Candle[]> {
  return fetchCandleRange(coin, interval, Date.now() - INTERVAL_SECONDS[interval] * 1000 * bars);
}

/** Candles between two times (ms). Hyperliquid keeps the latest 5000 candles of each interval. */
export async function fetchCandleRange(coin: string, interval: Interval, startTime: number, endTime?: number): Promise<Candle[]> {
  const raw = await post<{ t: number; o: string; h: string; l: string; c: string }[]>({
    type: "candleSnapshot",
    req: { coin, interval, startTime: Math.floor(startTime), ...(endTime ? { endTime: Math.floor(endTime) } : {}) },
  });
  return raw.map((c) => ({ time: Math.floor(c.t / 1000), open: +c.o, high: +c.h, low: +c.l, close: +c.c }));
}

export type DayStats = Record<string, { prevDayPx: number; dayNtlVlm: number; markPx: number }>;

export async function fetchDayStats(): Promise<DayStats> {
  const [meta, ctxs] = await post<[{ universe: { name: string }[] }, { prevDayPx: string; dayNtlVlm: string; markPx: string }[]]>({
    type: "metaAndAssetCtxs",
  });
  const out: DayStats = {};
  meta.universe.forEach((u, i) => {
    const c = ctxs[i];
    if (c) out[u.name] = { prevDayPx: +c.prevDayPx, dayNtlVlm: +c.dayNtlVlm, markPx: +c.markPx };
  });
  return out;
}
