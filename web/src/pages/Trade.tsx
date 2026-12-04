import { useMemo } from "react";
import { MARKET_META, marketSymbol } from "../config/markets";
import { useMarkets, usePositions } from "../hooks/useProtocol";
import { fromWad } from "../lib/format";
import { MarketBar } from "../components/MarketBar";
import { PriceChart } from "../components/PriceChart";
import { OrderPanel } from "../components/OrderPanel";
import { Positions } from "../components/Positions";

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
          { price: fromWad(p.liquidationPrice), color: "#F5A524", title: "Liq." },
        ]),
    [positions, sym],
  );

  if (isError) return <div className="notice">Could not reach the PerpEngine on this network. Is the chain running and deployed?</div>;

  return (
    <div className="trade-grid">
      <MarketBar markets={markets} selected={market} onSelect={onSelect} />
      <div className="panel chart-panel">
        <PriceChart symbol={sym} livePrice={market?.price ?? 0} lines={lines} priceDecimals={MARKET_META[sym]?.priceDecimals ?? 2} />
      </div>
      <OrderPanel market={market} />
      <Positions onSelectMarket={onSelect} />
    </div>
  );
}
