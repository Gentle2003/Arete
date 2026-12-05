import { useMemo, useState } from "react";
import { MARKET_META } from "../config/markets";
import type { Market } from "../hooks/useProtocol";
import { useDayStats } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtPct, fmtPrice, ratePerSecToPctHour } from "../lib/format";
import { useClickAway } from "./Header";

export function TokenIcon({ symbol, size = 22 }: { symbol: string; size?: number }) {
  const color = MARKET_META[symbol.replace(/^W/, "")]?.color ?? (symbol === "USDC" ? "#2775CA" : "#6C8CFF");
  return (
    <span className="token-icon" style={{ width: size, height: size, background: color, fontSize: size * 0.42 }}>
      {symbol.replace(/^W(?=[A-Z]{3})/, "").slice(0, 1)}
    </span>
  );
}

export function MarketBar({ markets, selected, onSelect }: {
  markets: Market[];
  selected: Market | undefined;
  onSelect: (symbol: string) => void;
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
        <button className="market-picker" onClick={() => setOpen(!open)}>
          <TokenIcon symbol={selected.symbol} size={28} />
          <div>
            <div className="mp-symbol">{selected.symbol} / USD <span className="chip">{selected.maxLeverage}x</span></div>
            <div className="muted sm">{meta?.name} Perpetual</div>
          </div>
          <span className="caret">▾</span>
        </button>
        {open && (
          <div className="menu market-menu">
            <input autoFocus className="search" placeholder="Search markets" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="mm-head"><span>Market</span><span>Price</span><span>24h</span></div>
            {filtered.map((m) => {
              const c = change(m);
              return (
                <button key={m.symbol} className="mm-row" onClick={() => { onSelect(m.symbol); setOpen(false); setQ(""); }}>
                  <span className="mm-name"><TokenIcon symbol={m.symbol} size={18} /> {m.symbol} / USD <span className="chip sm">{m.maxLeverage}x</span></span>
                  <span>{fmtPrice(m.price, MARKET_META[m.symbol]?.priceDecimals)}</span>
                  <span className={c >= 0 ? "pos" : "neg"}>{Number.isNaN(c) ? "·" : fmtPct(c)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mb-price">
        <div className={`big ${ch >= 0 ? "pos" : "neg"}`}>{fmtPrice(selected.price, meta?.priceDecimals)}</div>
        <div className="muted sm">Oracle price {selected.stale && <span className="neg">· stale</span>}</div>
      </div>
      <Stat label="24h change" value={Number.isNaN(ch) ? "·" : fmtPct(ch)} cls={ch >= 0 ? "pos" : "neg"} />
      <Stat label="24h volume (ref.)" value={day?.[selected.symbol] ? fmtCompactUsd(day[selected.symbol].dayNtlVlm) : "·"} />
      <Stat label="Open interest L / S" value={`${fmtCompactUsd(selected.longOi)} / ${fmtCompactUsd(selected.shortOi)}`} />
      <Stat label="Funding / 1h" value={fmtPct(fundingHr, 4)} cls={fundingHr > 0 ? "neg" : fundingHr < 0 ? "pos" : ""} title="Positive: longs pay shorts" />
      <Stat label="Borrow / 1h" value={fmtPct(borrowHr, 4, false)} />
    </div>
  );
}

function Stat({ label, value, cls = "", title }: { label: string; value: string; cls?: string; title?: string }) {
  return (
    <div className="mb-stat" title={title}>
      <div className="muted sm">{label}</div>
      <div className={cls}>{value}</div>
    </div>
  );
}
