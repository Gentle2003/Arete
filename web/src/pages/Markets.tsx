import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { MARKET_META } from "../config/markets";
import { MARKET_SPECS } from "../config/specs";
import { useMarketRows, type MarketRow } from "../hooks/useMarketRows";
import { useDeployment } from "../hooks/useProtocol";
import { fmtCompactUsd, fmtPct, fmtPrice } from "../lib/format";
import { PageHead, Stat } from "../components/Page";
import { TokenIcon } from "../components/TokenIcon";
import { Sparkline } from "../components/Sparkline";

type Filter = "All" | "Gainers" | "Losers";
type SortKey = "default" | "change" | "volume" | "leverage";

const MIN_FEE = Math.min(...Object.values(MARKET_SPECS).map((s) => s.feeBps)) / 100;

export function Markets() {
  const rows = useMarketRows();
  const live = Boolean(useDeployment());
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const [sort, setSort] = useState<SortKey>("default");
  const search = useRef<HTMLInputElement>(null);

  // "/" focuses the search box.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !t.closest("input, textarea, select")) {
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
    const by: Record<SortKey, (a: MarketRow, b: MarketRow) => number> = {
      default: () => 0,
      change: (a, b) => (b.change || 0) - (a.change || 0),
      volume: (a, b) => (b.volume || 0) - (a.volume || 0),
      leverage: (a, b) => b.maxLeverage - a.maxLeverage,
    };
    return [...r].sort(by[sort]);
  }, [rows, q, filter, sort]);

  const SortTh = ({ k, children, className = "" }: { k: SortKey; children: string; className?: string }) => (
    <th className={`r ${className}`} aria-sort={sort === k ? "descending" : "none"}>
      <button className={`sort ${sort === k ? "on" : ""}`} onClick={() => setSort(sort === k ? "default" : k)}>
        {children}<ChevronDown size={13} aria-hidden="true" />
      </button>
    </th>
  );

  return (
    <div className="page">
      <PageHead
        title="Markets"
        sub={live
          ? "Every perpetual market on Arete. Prices come from the onchain oracle."
          : "Every perpetual market Arete will list at launch, with live reference prices from public markets."}
      />

      <div className="stat-grid four">
        <Stat label="Perpetual markets" value={String(rows.length)} />
        <Stat label="Maximum leverage" value="100x" sub="BTC and ETH" />
        <Stat label="Lowest trading fee" value={`${MIN_FEE}%`} sub="Open and close" />
        <Stat label="Network" value="Elysium" sub={live ? "Live" : "Launching soon"} />
      </div>

      <div className="toolbar">
        <div className="seg" role="tablist" aria-label="Filter markets">
          {(["All", "Gainers", "Losers"] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <input ref={search} aria-label="Search markets" placeholder="Search markets" value={q} onChange={(e) => setQ(e.target.value)} />
          {q
            ? <button className="icon-btn sm" onClick={() => setQ("")} aria-label="Clear search"><X size={14} /></button>
            : <kbd className="hide-sm">/</kbd>}
        </label>
      </div>

      <div className="card table-card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Market</th>
                <th className="r">Price</th>
                <SortTh k="change">24h change</SortTh>
                <th className="r hide-md">24h trend</th>
                <SortTh k="volume" className="hide-sm">24h volume</SortTh>
                <SortTh k="leverage" className="hide-sm">Max leverage</SortTh>
                {live && <th className="r hide-md">Open interest</th>}
                <th className="hide-sm" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.symbol}>
                  <td>
                    <a className="mkt" href={`/trade/${r.symbol}`}>
                      <TokenIcon symbol={r.symbol} size={28} />
                      <span><b>{r.symbol}</b><span className="muted">/USD</span><small>{r.name}</small></span>
                    </a>
                  </td>
                  <td className="r num">{fmtPrice(r.price, MARKET_META[r.symbol].priceDecimals)}</td>
                  <td className={`r num ${r.change >= 0 ? "pos" : "neg"}`}>{Number.isNaN(r.change) ? "·" : fmtPct(r.change)}</td>
                  <td className="r hide-md"><Sparkline symbol={r.symbol} /></td>
                  <td className="r num muted hide-sm">{Number.isNaN(r.volume) ? "·" : fmtCompactUsd(r.volume)}</td>
                  <td className="r num hide-sm">{r.maxLeverage}x</td>
                  {live && <td className="r num hide-md">{fmtCompactUsd(r.oi)}</td>}
                  <td className="r hide-sm"><a className="btn ghost sm" href={`/trade/${r.symbol}`}>Trade</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && (
          <div className="empty">
            <h3>No matching markets</h3>
            <p>Try another name or symbol.</p>
            <button className="btn secondary sm" onClick={() => { setQ(""); setFilter("All"); }}>Clear filters</button>
          </div>
        )}
      </div>
      <p className="fine">
        24h change, trend and volume are reference data from public markets. Volume is not traded on Arete.
      </p>
    </div>
  );
}
