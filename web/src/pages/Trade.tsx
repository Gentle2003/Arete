import { lazy, Suspense, useMemo } from "react";
import { MARKET_META, marketSymbol } from "../config/markets";
import { usePracticeAccount, useTradeMarkets } from "../hooks/usePractice";
import { usePositions } from "../hooks/useProtocol";
import { fromWad } from "../lib/format";
import { liquidationPrice } from "../lib/practice";
import { MarketBar } from "../components/MarketBar";
import { OrderPanel } from "../components/OrderPanel";
import { Positions, PracticePositions } from "../components/Positions";
import { PracticeBanner } from "../components/Practice";

// The chart library is the heaviest dependency, so it loads only when the trade page opens.
const PriceChart = lazy(() => import("../components/PriceChart").then((m) => ({ default: m.PriceChart })));

const LONG = "#2ED3A0";
const SHORT = "#F2556B";
const LIQ = "#F5A524";

export function Trade({ symbol, onSelect }: { symbol: string; onSelect: (s: string) => void }) {
  const { markets, isError, practice } = useTradeMarkets();
  const { data: positions } = usePositions();
  const account = usePracticeAccount();
  const market = markets.find((m) => m.symbol === symbol) ?? markets[0];
  const sym = market?.symbol ?? symbol;
  // Practice liquidation prices creep with the borrow fee; redrawing the lines once a minute is plenty.
  const minute = Math.floor(Date.now() / 60_000);

  const lines = useMemo(
    () =>
      practice
        ? account.positions
            .filter((p) => p.symbol === sym)
            .flatMap((p) => [
              { price: p.sizeUsd / p.sizeTokens, color: p.isLong ? LONG : SHORT, title: `${p.isLong ? "Long" : "Short"} entry` },
              { price: liquidationPrice(p, minute * 60_000), color: LIQ, title: "Liquidation" },
            ])
        : (positions ?? [])
            .filter((p) => marketSymbol(p.marketId) === sym)
            .flatMap((p) => [
              { price: fromWad(p.entryPrice), color: p.isLong ? LONG : SHORT, title: `${p.isLong ? "Long" : "Short"} entry` },
              { price: fromWad(p.liquidationPrice), color: LIQ, title: "Liquidation" },
            ]),
    [practice, account.positions, positions, sym, minute],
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
    <div className={`trade-grid${practice ? " practice" : ""}`}>
      {practice && <PracticeBanner markets={markets} />}
      <MarketBar markets={markets} selected={market} onSelect={onSelect} practice={practice} />
      <div className="panel chart-panel">
        <Suspense fallback={<div className="chart-loading">Loading chart</div>}>
          <PriceChart
            symbol={sym}
            livePrice={market?.price ?? 0}
            lines={lines}
            priceDecimals={MARKET_META[sym]?.priceDecimals ?? 2}
            practice={practice}
          />
        </Suspense>
      </div>
      <OrderPanel market={market} practice={practice} />
      {practice ? <PracticePositions markets={markets} onSelectMarket={onSelect} /> : <Positions onSelectMarket={onSelect} />}
    </div>
  );
}
