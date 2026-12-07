import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { MARKET_META, MARKET_SYMBOLS } from "../../config/markets";
import { MARKET_SPECS } from "../../config/specs";
import type { MarketRow } from "../../hooks/useMarketRows";
import { useMarkets } from "../../hooks/useProtocol";
import { fmtNum, fmtPct, fmtPrice, fmtUsd } from "../../lib/format";
import { estimateLiqPrice, execPrice, sizeForLeverage } from "../../lib/perp";
import { TokenIcon } from "../TokenIcon";

const AMOUNTS = [50, 100, 500, 1000];
const MOVE_PCT = 5;

type Outcome = { liquidated: boolean; pnl: number };

/** A worked example of a leveraged trade, using each market's real fees, spread and margin with the live price. */
export function TradePreview({ rows }: { rows: MarketRow[] }) {
  const { markets } = useMarkets();
  const [symbol, setSymbol] = useState("BTC");
  const [isLong, setIsLong] = useState(true);
  const [collateral, setCollateral] = useState(100);
  const [leverage, setLeverage] = useState(10);

  const spec = MARKET_SPECS[symbol];
  const live = markets.find((m) => m.symbol === symbol);
  const price = live?.price || rows.find((r) => r.symbol === symbol)?.price || 0;
  const maxLev = live?.maxLeverage ?? spec.maxLeverage;
  const openFeeBps = live?.openFeeBps ?? spec.feeBps;
  const closeFeeBps = live?.closeFeeBps ?? spec.feeBps;
  const spreadBps = live?.spreadBps ?? spec.spreadBps;
  const mmBps = live?.mmBps ?? spec.mmBps;
  const lev = Math.min(leverage, maxLev);
  const pd = MARKET_META[symbol].priceDecimals;

  const size = sizeForLeverage(collateral, lev, openFeeBps);
  const openFee = (size * openFeeBps) / 10_000;
  const closeFee = (size * closeFeeBps) / 10_000;
  const entry = execPrice(price, spreadBps, isLong, true);
  const liq = estimateLiqPrice({ isLong, sizeUsd: size, collateralUsd: collateral - openFee, entryPrice: entry, mmBps, closeFeeBps, spreadBps });
  const liqAway = price && liq ? (Math.abs(liq - price) / price) * 100 : 0;
  const ready = price > 0;

  /** Closing after the oracle price moves by `pct`: spread and both fees included, borrow and funding not. */
  const outcome = (pct: number): Outcome => {
    const oracle = price * (1 + pct / 100);
    if (liq && (isLong ? oracle <= liq : oracle >= liq)) return { liquidated: true, pnl: -collateral };
    const exit = execPrice(oracle, spreadBps, isLong, false);
    const tokens = size / entry;
    return { liquidated: false, pnl: (isLong ? exit - entry : entry - exit) * tokens - openFee - closeFee };
  };

  const trade = `/trade/${symbol}?side=${isLong ? "long" : "short"}&collateral=${collateral}&leverage=${lev}`;

  return (
    <div className="card preview">
      <div className="preview-head">
        <h3>Try a trade</h3>
        <span className="muted small">Live price, real market fees</span>
      </div>

      <div className="preview-grid">
        <label className="field">
          <span className="field-label">Market</span>
          <span className="select">
            <TokenIcon symbol={symbol} size={20} />
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
              {MARKET_SYMBOLS.map((s) => (
                <option key={s} value={s}>{s}/USD, up to {MARKET_SPECS[s].maxLeverage}x</option>
              ))}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </span>
        </label>
        <div className="field">
          <span className="field-label">Direction</span>
          <div className="toggle" role="group" aria-label="Direction">
            <button className={isLong ? "on long" : ""} aria-pressed={isLong} onClick={() => setIsLong(true)}>Long</button>
            <button className={!isLong ? "on short" : ""} aria-pressed={!isLong} onClick={() => setIsLong(false)}>Short</button>
          </div>
        </div>
        <div className="field wide">
          <span className="field-label">Collateral</span>
          <div className="chips" role="group" aria-label="Collateral">
            {AMOUNTS.map((a) => (
              <button key={a} className={a === collateral ? "on" : ""} aria-pressed={a === collateral} onClick={() => setCollateral(a)}>
                ${fmtNum(a, 0)}
              </button>
            ))}
          </div>
        </div>
        <label className="field wide">
          <span className="field-label">Leverage <b className="num">{lev}x</b></span>
          <input
            type="range" min={1} max={maxLev} step={1} value={lev}
            className={`range ${isLong ? "long" : "short"}`}
            style={{ ["--pct" as string]: `${((lev - 1) / (maxLev - 1)) * 100}%` }}
            onChange={(e) => setLeverage(Number(e.target.value))}
          />
        </label>
      </div>

      <dl className="kv">
        <div><dt>Position size</dt><dd className="num">{fmtUsd(size)} <span className="muted">{ready ? `${fmtNum(size / entry, 5)} ${symbol}` : ""}</span></dd></div>
        <div><dt>Entry price</dt><dd className="num">{ready ? fmtPrice(entry, pd) : "Loading"}</dd></div>
        <div><dt>Liquidation price</dt><dd className="num warn-text">{ready && liq ? `${fmtPrice(liq, pd)}` : "·"} <span className="muted">{ready && liq ? `${fmtNum(liqAway, 1)}% away` : ""}</span></dd></div>
        <div><dt>Open and close fees</dt><dd className="num">{fmtUsd(openFee + closeFee)}</dd></div>
      </dl>

      <div className="scenarios">
        <Scenario label={`If ${symbol} rises ${MOVE_PCT}%`} o={ready ? outcome(MOVE_PCT) : undefined} collateral={collateral} />
        <Scenario label={`If ${symbol} falls ${MOVE_PCT}%`} o={ready ? outcome(-MOVE_PCT) : undefined} collateral={collateral} />
      </div>

      <a className="btn primary block" href={trade}>Open this trade</a>
      <p className="fine">Estimate before borrow and funding fees, which accrue while a position is open.</p>
    </div>
  );
}

function Scenario({ label, o, collateral }: { label: string; o?: Outcome; collateral: number }) {
  if (!o) return <div className="scenario"><span>{label}</span><b className="num">·</b></div>;
  if (o.liquidated) {
    return (
      <div className="scenario bad">
        <span>{label}</span>
        <b>Liquidated</b>
        <small>You lose the {fmtUsd(collateral, 0)} collateral</small>
      </div>
    );
  }
  const pos = o.pnl >= 0;
  return (
    <div className={`scenario ${pos ? "good" : "bad"}`}>
      <span>{label}</span>
      <b className="num">{pos ? "+" : ""}{fmtUsd(o.pnl)}</b>
      <small className="num">{fmtPct((o.pnl / collateral) * 100, 1)} on collateral</small>
    </div>
  );
}
