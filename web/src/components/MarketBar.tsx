import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { MARKET_META } from "../config/markets";
import type { Market } from "../hooks/useProtocol";
import { useDayStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtPct, fmtPrice, ratePerSecToPctHour } from "../lib/format";
import { useClickAway } from "./Wallet";
import { TokenIcon } from "./TokenIcon";

export function MarketBar({ markets, selected, onSelect, practice = false }: {
  markets: Market[];
  selected: Market | undefined;
  onSelect: (symbol: string) => void;
  /** Practice markets are priced by Hyperliquid and have no open interest or funding. */
  practice?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useClickAway<HTMLDivElement>(() => setOpen(false));
  const { data: day } = useDayStats();

  const change = (m: Market) => {
    const prev = day?.[m.symbol]?.prevDayPx;
    return prev ? ((m.price - prev) / prev) * 100 : NaN;
  };
  const filtered = useMemo(
    () => markets.filter((m) => m.symbol.toLowerCase().includes(q.toLowerCase()) || MARKET_META[m.symbol]?.name.toLowerCase().includes(q.toLowerCase())),
    [markets, q],
  );

  if (!selected) return <div className="market-bar skeleton" />;
  const meta = MARKET_META[selected.symbol];
  const ch = change(selected);
  const fundingHr = ratePerSecToPctHour(selected.fundingRatePerSec);
  const borrowHr = ratePerSecToPctHour(selected.borrowRatePerSec);

  return (
    <div className="market-bar">
      <div className="dropdown" ref={ref}>
        <button className="market-picker" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="listbox">
          <TokenIcon symbol={selected.symbol} size={30} />
          <div>
            <div className="mp-symbol">{selected.symbol}/USD <span className="tag">{selected.maxLeverage}x</span></div>
            <div className="muted small">{meta?.name} perpetual</div>
          </div>
          <ChevronDown size={16} className="caret" />
        </button>
        {open && (
          <div className="menu market-menu">
            <label className="search">
              <Search size={15} aria-hidden="true" />
              <input autoFocus aria-label="Search markets" placeholder="Search markets" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <div className="mm-head"><span>Market</span><span>Price</span><span>24h</span></div>
            {filtered.map((m) => {
              const c = change(m);
              return (
                <button key={m.symbol} className="mm-row" onClick={() => { onSelect(m.symbol); setOpen(false); setQ(""); }}>
                  <span className="mm-name"><TokenIcon symbol={m.symbol} size={20} /> <b>{m.symbol}</b><span className="muted">/USD</span> <span className="tag">{m.maxLeverage}x</span></span>
                  <span className="num">{fmtPrice(m.price, MARKET_META[m.symbol]?.priceDecimals)}</span>
                  <span className={`num ${c >= 0 ? "pos" : "neg"}`}>{Number.isNaN(c) ? "·" : fmtPct(c)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mb-stats">
      <div className="mb-price">
        <div className={`big num ${ch >= 0 ? "pos" : "neg"}`}>{fmtPrice(selected.price, meta?.priceDecimals)}</div>
        <div className="muted small">
          {practice
            ? !selected.price ? "Loading price" : selected.stale ? <span className="neg">Price feed is offline</span> : "Hyperliquid price"
            : selected.stale ? <span className="neg">Oracle price is stale</span> : "Oracle price"}
        </div>
      </div>
      <Stat label="24h change" value={Number.isNaN(ch) ? "·" : fmtPct(ch)} cls={ch >= 0 ? "pos" : "neg"} />
      <Stat label="24h volume, reference" value={day?.[selected.symbol] ? fmtCompactUsd(day[selected.symbol].dayNtlVlm) : "·"} title="Traded on public markets, not on Arete" />
      {!practice && <Stat label="Open interest, long / short" value={`${fmtCompactUsd(selected.longOi)} / ${fmtCompactUsd(selected.shortOi)}`} />}
      {practice
        ? <Stat label="Funding per hour" value="Not simulated" cls="muted" title="Funding depends on every trader's open positions, so practice mode leaves it out" />
        : <Stat label="Funding per hour" value={fmtPct(fundingHr, 4)} cls={fundingHr > 0 ? "neg" : fundingHr < 0 ? "pos" : ""} title="Positive means longs pay shorts" />}
      <Stat label="Borrow per hour" value={fmtPct(borrowHr, 4, false)} />
      </div>
    </div>
  );
}

function Stat({ label, value, cls = "", title }: { label: string; value: string; cls?: string; title?: string }) {
  return (
    <div className="mb-stat" title={title}>
      <div className="mb-label">{label}</div>
      <div className={`num ${cls}`}>{value}</div>
    </div>
  );
}
