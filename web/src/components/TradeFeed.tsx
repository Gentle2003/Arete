import type { Address } from "viem";
import { useChainId, useChains } from "wagmi";
import { MARKET_META } from "../config/markets";
import { useTradeHistory, type TradeEvent } from "../hooks/useHistory";
import { fmtPrice, fmtUsd, shortAddr } from "../lib/format";
import { TokenIcon } from "./TokenIcon";

export function actionLabel(e: TradeEvent) {
  if (e.action === "liquidate") return "Liquidated";
  return e.action === "increase" ? "Increase" : "Decrease";
}

export function timeAgo(t?: number) {
  if (!t) return "";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - t));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t * 1000).toLocaleDateString();
}

/** A table of trade events: everyone's, or one account's when `account` is set. */
export function TradeFeed({ title, account, limit = 50, bare = false }: {
  title?: string; account?: Address; limit?: number; bare?: boolean;
}) {
  const { data, isLoading } = useTradeHistory();
  const chainId = useChainId();
  const explorer = useChains().find((c) => c.id === chainId)?.blockExplorers?.default.url;
  const rows = (data ?? [])
    .filter((e) => !account || e.account.toLowerCase() === account.toLowerCase())
    .slice(-limit)
    .reverse();

  const table = (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Time</th><th>Market</th><th>Action</th><th className="r">Size</th><th className="r">Price</th>
            <th className="r">PnL</th>{!account && <th className="r">Trader</th>}
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <tr><td colSpan={7} className="empty-cell"><div>Loading trades</div></td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={7} className="empty-cell"><div>No trades yet</div></td></tr>
          ) : (
            rows.map((e) => (
              <tr key={e.id}>
                <td className="muted num">
                  {explorer ? <a href={`${explorer}/tx/${e.hash}`} target="_blank" rel="noopener noreferrer">{timeAgo(e.time) || `#${e.block}`}</a> : timeAgo(e.time) || `#${e.block}`}
                </td>
                <td>
                  <span className="mkt">
                    <TokenIcon symbol={e.symbol} size={20} /> <b>{e.symbol}</b>
                    <span className={`side-chip ${e.isLong ? "long" : "short"}`}>{e.isLong ? "Long" : "Short"}</span>
                  </span>
                </td>
                <td className={e.action === "liquidate" ? "neg" : ""}>{actionLabel(e)}</td>
                <td className="r num">{fmtUsd(e.sizeUsd)}</td>
                <td className="r num">{fmtPrice(e.price, MARKET_META[e.symbol]?.priceDecimals)}</td>
                <td className={`r num ${e.pnlUsd > 0 ? "pos" : e.pnlUsd < 0 ? "neg" : "muted"}`}>
                  {e.action === "increase" ? "·" : fmtUsd(e.pnlUsd)}
                </td>
                {!account && <td className="r num muted">{shortAddr(e.account)}</td>}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  if (bare) return table;
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="card-title">{title}</h2></div>
      {table}
    </div>
  );
}
