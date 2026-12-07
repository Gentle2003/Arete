import { MARKET_META } from "../config/markets";
import { summarize, useTradeHistory } from "../hooks/useHistory";
import { useDayStats, useDeployment, useMarkets, usePools, useVaultStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice, fmtUsd, fromUnits, ratePerSecToPctHour } from "../lib/format";
import { PageHead, Stat } from "../components/Page";
import { TokenIcon } from "../components/TokenIcon";
import { TradeFeed } from "../components/TradeFeed";

// Testnet spot tokens and their decimals (see contracts/script/Deploy.s.sol).
const SPOT_DECIMALS: Record<string, number> = { USDC: 6, WBTC: 8, WETH: 18, WSOL: 9, WHYPE: 18 };

export function Dashboard({ onSelectMarket }: { onSelectMarket: (s: string) => void }) {
  const dep = useDeployment()!;
  const { markets } = useMarkets();
  const v = useVaultStats();
  const { data: pools } = usePools();
  const { data: day } = useDayStats();
  const { data: events, isLoading } = useTradeHistory();
  const t = summarize(events ?? []);

  const longOi = markets.reduce((s, m) => s + m.longOi, 0);
  const shortOi = markets.reduce((s, m) => s + m.shortOi, 0);
  const utilisation = v.poolBalance ? (v.reserved / v.poolBalance) * 100 : 0;
  const loading = (x: string) => (isLoading ? "Loading" : x);

  const symbolOf = (a: string) =>
    a.toLowerCase() === dep.usdc.toLowerCase()
      ? "USDC"
      : Object.entries(dep.spotTokens).find(([, x]) => x.toLowerCase() === a.toLowerCase())?.[0] ?? "?";

  return (
    <div className="page">
      <PageHead title="Dashboard" sub="Protocol figures read directly from the Arete contracts on this network." />

      <div className="stat-grid four">
        <Stat label="Pool liquidity" value={fmtCompactUsd(v.aum)} sub={`ALP ${fmtUsd(v.sharePrice, 4)}`} />
        <Stat label="Open interest" value={fmtCompactUsd(longOi + shortOi)} sub={`Long ${fmtCompactUsd(longOi)}, short ${fmtCompactUsd(shortOi)}`} />
        <Stat label="Total volume" value={loading(fmtCompactUsd(t.volume))} sub={`${fmtNum(t.trades, 0)} trades`} />
        <Stat label="Trading fees" value={loading(fmtCompactUsd(t.fees))} sub="Open and close fees, all time" />
        <Stat label="Pool utilisation" value={fmtPct(utilisation, 1, false)} sub={`Limit ${v.maxUtilizationBps / 100}%`} />
        <Stat label="Traders' unrealised PnL" value={fmtUsd(v.traderPnl)} cls={v.traderPnl > 0 ? "neg" : v.traderPnl < 0 ? "pos" : ""} sub="Against the pool" />
        <Stat label="Traders" value={loading(fmtNum(t.users, 0))} sub="Unique wallets" />
        <Stat label="Liquidations" value={loading(fmtNum(t.liquidations, 0))} sub="All time" />
      </div>

      <div className="panel">
        <div className="panel-head"><h2 className="card-title">Perpetual markets</h2><span className="count">{markets.length}</span></div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Market</th><th className="r">Price</th><th className="r">24h</th><th className="r">Open interest, long and short</th>
                <th className="r">Cap used</th><th className="r">Funding per hour</th><th className="r">Borrow per hour</th>
                <th className="r">Max leverage</th><th />
              </tr>
            </thead>
            <tbody>
              {markets.map((m) => {
                const prev = day?.[m.symbol]?.prevDayPx;
                const ch = prev ? ((m.price - prev) / prev) * 100 : NaN;
                const total = m.longOi + m.shortOi;
                const longPct = total ? (m.longOi / total) * 100 : 50;
                const capUsed = m.maxOi ? (Math.max(m.longOi, m.shortOi) / m.maxOi) * 100 : 0;
                const funding = ratePerSecToPctHour(m.fundingRatePerSec);
                return (
                  <tr key={m.symbol}>
                    <td>
                      <span className="mkt">
                        <TokenIcon symbol={m.symbol} size={24} />
                        <span><b>{m.symbol}</b><span className="muted">/USD</span><small>{MARKET_META[m.symbol]?.name}</small></span>
                      </span>
                    </td>
                    <td className="r num">{fmtPrice(m.price, MARKET_META[m.symbol]?.priceDecimals)}</td>
                    <td className={`r num ${ch >= 0 ? "pos" : "neg"}`}>{Number.isNaN(ch) ? "·" : fmtPct(ch)}</td>
                    <td className="r num">
                      {fmtCompactUsd(m.longOi)} <span className="muted">/</span> {fmtCompactUsd(m.shortOi)}
                      <div className={`ls-bar ${total ? "" : "none"}`} aria-hidden="true"><span style={{ width: `${total ? longPct : 0}%` }} /></div>
                    </td>
                    <td className="r num">{fmtPct(capUsed, 1, false)}</td>
                    <td className={`r num ${funding > 0 ? "neg" : funding < 0 ? "pos" : ""}`}>{fmtPct(funding, 4)}</td>
                    <td className="r num">{fmtPct(ratePerSecToPctHour(m.borrowRatePerSec), 4, false)}</td>
                    <td className="r num">{m.maxLeverage}x</td>
                    <td className="r"><button className="btn ghost sm" onClick={() => onSelectMarket(m.symbol)}>Trade</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="two-col">
        <div className="panel">
          <div className="panel-head">
            <h2 className="card-title">Spot pools</h2>
            <a className="link" href="/swap">Open spot</a>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Pool</th><th className="r">Price</th><th className="r">Liquidity</th></tr></thead>
              <tbody>
                {(pools ?? []).map((p) => {
                  const s0 = symbolOf(p.token0), s1 = symbolOf(p.token1);
                  const [tok, tokRes, usdRes] = s0 === "USDC" ? [s1, p.reserve1, p.reserve0] : [s0, p.reserve0, p.reserve1];
                  const usd = fromUnits(usdRes, 6);
                  const amt = fromUnits(tokRes, SPOT_DECIMALS[tok] ?? 18);
                  return (
                    <tr key={`${p.token0}${p.token1}`}>
                      <td><span className="mkt"><TokenIcon symbol={tok} size={24} /><span><b>{tok}</b><span className="muted">/USDC</span></span></span></td>
                      <td className="r num">{amt ? fmtPrice(usd / amt) : "·"}</td>
                      <td className="r num">{fmtCompactUsd(usd * 2)}<small className="muted block">{fmtNum(amt, 4)} {tok} and {fmtNum(usd, 0)} USDC</small></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <TradeFeed title="Recent trades" limit={12} />
      </div>
    </div>
  );
}
