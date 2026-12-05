import { MARKET_META, MARKET_SYMBOLS } from "../config/markets";
import { useDayStats, useMarkets } from "./useProtocol";

const DEFAULT_LEV: Record<string, number> = {
  BTC: 100, ETH: 100, SOL: 50, HYPE: 50, BNB: 50, XRP: 50, DOGE: 50, AVAX: 25, LINK: 25, SUI: 25, ADA: 25, LTC: 25,
};

export type MarketRow = { symbol: string; name: string; price: number; change: number; volume: number; maxLeverage: number; oi: number };

/** One row per listed market: onchain oracle price when deployed, public reference data otherwise. */
export function useMarketRows(): MarketRow[] {
  const { markets } = useMarkets();
  const { data: day } = useDayStats();
  return MARKET_SYMBOLS.map((symbol) => {
    const m = markets.find((x) => x.symbol === symbol);
    const d = day?.[symbol];
    const price = m?.price || d?.markPx || 0;
    return {
      symbol,
      name: MARKET_META[symbol].name,
      price,
      change: d?.prevDayPx && price ? ((price - d.prevDayPx) / d.prevDayPx) * 100 : NaN,
      volume: d?.dayNtlVlm ?? NaN,
      maxLeverage: m?.maxLeverage ?? DEFAULT_LEV[symbol],
      oi: m ? m.longOi + m.shortOi : 0,
    };
  });
}
