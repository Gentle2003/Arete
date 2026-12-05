import { useEffect, useMemo, useRef, useState } from "react";
import { MARKET_META } from "../config/markets";
import { useMarketRows } from "../hooks/useMarketRows";
import { fmtCompactUsd, fmtPct, fmtPrice } from "../lib/format";
import { TokenIcon } from "../components/MarketBar";
import { Sparkline } from "../components/Sparkline";
import { SectionLabel } from "./Landing";

type Filter = "All markets" | "Gainers" | "Losers";
type SortKey = "default" | "change" | "volume" | "leverage";

export function Markets() {
  const rows = useMarketRows();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("All markets");
  const [sort, setSort] = useState<SortKey>("default");
  const search = useRef<HTMLInputElement>(null);

  // "/" focuses search, like a terminal.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !t.closest("input, textarea")) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const r = rows.filter((m) =>
      `${m.symbol} ${m.name}`.toLowerCase().includes(term) &&
      (filter !== "Gainers" || m.change > 0) &&
      (filter !== "Losers" || m.change < 0));
    const by: Record<SortKey, (a: typeof r[0], b: typeof r[0]) => number> = {
      default: () => 0,
      change: (a, b) => (b.change || 0) - (a.change || 0),
      volume: (a, b) => (b.volume || 0) - (a.volume || 0),
      leverage: (a, b) => b.maxLeverage - a.maxLeverage,
    };
    return [...r].sort(by[sort]);
  }, [rows, q, filter, sort]);

  const SortTh = ({ k, children }: { k: SortKey; children: string }) => (
    <th>
      <button className={`sort-btn ${sort === k ? "active" : ""}`} onClick={() => setSort(sort === k ? "default" : k)}>
        {children} <span aria-hidden>⇅</span>
      </button>
    </th>
  );

  return (
    <div className="page">
      <div className="page-head">
        <SectionLabel n="Α">THE OPPORTUNITY</SectionLabel>
        <h1>Every market. Your move.</h1>
        <p className="muted">Twelve perpetual markets on Arete, priced by the onchain oracle.</p>
      </div>

      <div className="markets-summary">
        <div><span>Listed markets</span><strong>{rows.length}<small>crypto assets</small></strong></div>
        <div><span>Perpetual leverage</span><strong>100x<small>maximum</small></strong></div>
        <div><span>Trading network</span><strong>Elysium<small>onchain</small></strong></div>
      </div>

      <div className="market-tools">
        <div className="seg">
          {(["All markets", "Gainers", "Losers"] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? "active" : ""} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
        <label className="search-field">
          <span aria-hidden>⌕</span>
          <input ref={search} aria-label="Search markets" placeholder="Search assets" value={q} onChange={(e) => setQ(e.target.value)} />
          {q ? <button className="x" onClick={() => setQ("")} aria-label="Clear search">×</button> : <kbd>/</kbd>}
        </label>
      </div>

      <div className="panel table-wrap">
        <table className="market-table">
          <thead>
            <tr>
              <th>Market</th><th>Price</th><SortTh k="change">24h change</SortTh>
              <th className="spark-col">24h trend</th><SortTh k="volume">24h volume (ref.)</SortTh>
              <SortTh k="leverage">Leverage</SortTh><th>Open interest</th><th />
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.symbol}>
                <td>
                  <span className="mkt-cell"><TokenIcon symbol={r.symbol} size={26} />
                    <span><b>{r.symbol}</b><span className="muted"> / USD</span><div className="muted sm">{r.name}</div></span>
                  </span>
                </td>
                <td className="num">{fmtPrice(r.price, MARKET_META[r.symbol].priceDecimals)}</td>
                <td className={`num ${r.change >= 0 ? "pos" : "neg"}`}>{Number.isNaN(r.change) ? "·" : fmtPct(r.change)}</td>
                <td className="spark-col"><Sparkline symbol={r.symbol} /></td>
                <td className="num muted">{Number.isNaN(r.volume) ? "·" : fmtCompactUsd(r.volume)}</td>
                <td><span className="chip">Up to {r.maxLeverage}x</span></td>
                <td className="num">{fmtCompactUsd(r.oi)}</td>
                <td className="right"><a className="text-link" href={`#trade/${r.symbol}`}>Trade ↗</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <div className="empty-block">
            <h3>No matching markets</h3>
            <p className="muted">Try a different asset name or symbol.</p>
            <button className="btn ghost sm" onClick={() => { setQ(""); setFilter("All markets"); }}>Clear filters</button>
          </div>
        )}
      </div>
      <p className="muted xs">
        Prices are the Arete oracle price. 24h change, trend and volume are reference data from public markets.
      </p>
    </div>
  );
}
