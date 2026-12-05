import { MARKET_META } from "../config/markets";
import { summarize, useTradeHistory } from "../hooks/useHistory";
import { useDayStats, useDeployment, useMarkets, usePools, useVaultStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice, fmtUsd, fromUnits, ratePerSecToPctHour } from "../lib/format";
import { TokenIcon } from "../components/MarketBar";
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
  const utilization = v.poolBalance ? (v.reserved / v.poolBalance) * 100 : 0;

  const symbolOf = (a: string) =>
    a.toLowerCase() === dep.usdc.toLowerCase()
      ? "USDC"
      : Object.entries(dep.spotTokens).find(([, x]) => x.toLowerCase() === a.toLowerCase())?.[0] ?? "?";

  return (
    <div className="page">
      <div className="page-head">
        <h1>Dashboard</h1>
        <p className="muted">Live protocol stats, read straight from the Arete contracts on this network.</p>
      </div>

      <div className="stat-grid four">
        <Stat label="Total value locked" value={fmtCompactUsd(v.aum)} sub={`ALP ${fmtUsd(v.sharePrice, 4)}`} />
        <Stat label="Open interest" value={fmtCompactUsd(longOi + shortOi)}
          sub={`Long ${fmtCompactUsd(longOi)} · Short ${fmtCompactUsd(shortOi)}`} />
        <Stat label="Total volume" value={isLoading ? "…" : fmtCompactUsd(t.volume)} sub={`${fmtNum(t.trades, 0)} trades`} />
        <Stat label="Fees collected" value={isLoading ? "…" : fmtCompactUsd(t.fees)} sub="Open and close fees" />
        <Stat label="Pool utilisation" value={fmtPct(utilization, 1, false)} sub={`cap ${v.maxUtilizationBps / 100}%`} />
        <Stat label="Traders' unrealised PnL" value={fmtUsd(v.traderPnl)} cls={v.traderPnl > 0 ? "neg" : "pos"} sub="Against the pool" />
        <Stat label="Traders" value={isLoading ? "…" : fmtNum(t.users, 0)} sub="Unique wallets" />
        <Stat label="Liquidations" value={isLoading ? "…" : fmtNum(t.liquidations, 0)} sub="All time" />
      </div>

      <div className="panel">
        <div className="panel-head"><h3>Perpetual markets <span className="count">{markets.length}</span></h3></div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Market</th><th>Price</th><th>24h</th><th>Open interest (L / S)</th><th>OI cap used</th>
                <th>Funding / 1h</th><th>Borrow / 1h</th><th>Max lev.</th><th />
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
                      <span className="mkt-cell"><TokenIcon symbol={m.symbol} size={20} /> {m.symbol} / USD</span>
                      <div className="muted sm">{MARKET_META[m.symbol]?.name}</div>
                    </td>
                    <td>{fmtPrice(m.price, MARKET_META[m.symbol]?.priceDecimals)}</td>
                    <td className={ch >= 0 ? "pos" : "neg"}>{Number.isNaN(ch) ? "·" : fmtPct(ch)}</td>
                    <td>
                      <div className="sm">{fmtCompactUsd(m.longOi)} / {fmtCompactUsd(m.shortOi)}</div>
                      <div className="ls-bar"><span style={{ width: `${longPct}%` }} /></div>
                    </td>
                    <td>{fmtPct(capUsed, 1, false)}</td>
                    <td className={funding > 0 ? "neg" : funding < 0 ? "pos" : ""}>{fmtPct(funding, 4)}</td>
                    <td>{fmtPct(ratePerSecToPctHour(m.borrowRatePerSec), 4, false)}</td>
                    <td><span className="chip">{m.maxLeverage}x</span></td>
                    <td className="right"><button className="btn ghost xs" onClick={() => onSelectMarket(m.symbol)}>Trade</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="two-col">
        <div className="panel">
          <div className="panel-head"><h3>Spot pools <span className="count">{pools?.length ?? 0}</span></h3><a className="link" href="#swap">Swap →</a></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Pool</th><th>Price</th><th>Liquidity</th></tr></thead>
              <tbody>
                {(pools ?? []).map((p) => {
                  const s0 = symbolOf(p.token0), s1 = symbolOf(p.token1);
                  const [tok, tokRes, usdRes] = s0 === "USDC" ? [s1, p.reserve1, p.reserve0] : [s0, p.reserve0, p.reserve1];
                  const usd = fromUnits(usdRes, 6);
                  const amt = fromUnits(tokRes, SPOT_DECIMALS[tok] ?? 18);
                  return (
                    <tr key={`${p.token0}-${p.token1}`}>
                      <td><span className="mkt-cell"><TokenIcon symbol={tok} size={20} /> {tok} / USDC</span></td>
                      <td>{amt ? fmtPrice(usd / amt) : "·"}</td>
                      <td>{fmtCompactUsd(usd * 2)}<div className="muted sm">{fmtNum(amt, 4)} {tok} + {fmtNum(usd, 0)} USDC</div></td>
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

export function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="stat">
      <div className="muted sm">{label}</div>
      <div className={`stat-value ${cls}`}>{value}</div>
      {sub && <div className="muted xs">{sub}</div>}
    </div>
  );
}
