import { lazy, Suspense, useMemo } from "react";
import { MARKET_META, marketSymbol } from "../config/markets";
import { useMarkets, usePositions } from "../hooks/useProtocol";
import { fromWad } from "../lib/format";
import { MarketBar } from "../components/MarketBar";
import { OrderPanel } from "../components/OrderPanel";
import { Positions } from "../components/Positions";

// The chart library is the heaviest dependency, so it loads only when the trade page opens.
const PriceChart = lazy(() => import("../components/PriceChart").then((m) => ({ default: m.PriceChart })));

export function Trade({ symbol, onSelect }: { symbol: string; onSelect: (s: string) => void }) {
  const { markets, isError } = useMarkets();
  const { data: positions } = usePositions();
  const market = markets.find((m) => m.symbol === symbol) ?? markets[0];
  const sym = market?.symbol ?? symbol;

  const lines = useMemo(
    () =>
      (positions ?? [])
        .filter((p) => marketSymbol(p.marketId) === sym)
        .flatMap((p) => [
          { price: fromWad(p.entryPrice), color: p.isLong ? "#2ED3A0" : "#F2556B", title: `${p.isLong ? "Long" : "Short"} entry` },
          { price: fromWad(p.liquidationPrice), color: "#F5A524", title: "Liquidation" },
        ]),
    [positions, sym],
  );

  if (isError) {
    return (
      <section className="state">
        <h1>Prices are not loading</h1>
        <p>The app could not reach the Arete contracts on this network. Check your connection and reload the page.</p>
      </section>
    );
  }

  return (
    <div className="trade-grid">
      <MarketBar markets={markets} selected={market} onSelect={onSelect} />
      <div className="panel chart-panel">
        <Suspense fallback={<div className="chart-loading">Loading chart</div>}>
          <PriceChart symbol={sym} livePrice={market?.price ?? 0} lines={lines} priceDecimals={MARKET_META[sym]?.priceDecimals ?? 2} />
        </Suspense>
      </div>
      <OrderPanel market={market} />
      <Positions onSelectMarket={onSelect} />
    </div>
  );
}
