import type { Address } from "viem";
import { useChainId, useChains } from "wagmi";
import { MARKET_META } from "../config/markets";
import { useTradeHistory, type TradeEvent } from "../hooks/useHistory";
import { fmtPrice, fmtUsd, shortAddr } from "../lib/format";
import { TokenIcon } from "./TokenIcon";

/** What the trade table needs: an onchain event, or a practice trade (which has no transaction). */
export type TradeRow = Pick<TradeEvent, "id" | "time" | "symbol" | "isLong" | "action" | "sizeUsd" | "price" | "pnlUsd"> & {
  hash?: string;
  block?: bigint;
  account?: string;
};

export function actionLabel(e: Pick<TradeRow, "action" | "sizeUsd">) {
  if (e.action === "liquidate") return "Liquidated";
  if (e.action === "increase") return e.sizeUsd ? "Increase" : "Add margin";
  return "Decrease";
}

export function timeAgo(t?: number) {
  if (!t) return "";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - t));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t * 1000).toLocaleDateString();
}

export function TradeTable({ rows, loading = false, showTrader = false, explorer, empty = "No trades yet" }: {
  rows: TradeRow[]; loading?: boolean; showTrader?: boolean; explorer?: string; empty?: string;
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Time</th><th>Market</th><th>Action</th><th className="r">Size</th><th className="r">Price</th>
            <th className="r">PnL</th>{showTrader && <th className="r">Trader</th>}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr><td colSpan={7} className="empty-cell"><div>Loading trades</div></td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={7} className="empty-cell"><div>{empty}</div></td></tr>
          ) : (
            rows.map((e) => {
              const when = timeAgo(e.time) || (e.block !== undefined ? `#${e.block}` : "");
              return (
                <tr key={e.id}>
                  <td className="muted num">
                    {explorer && e.hash ? <a href={`${explorer}/tx/${e.hash}`} target="_blank" rel="noopener noreferrer">{when}</a> : when}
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
                  {showTrader && <td className="r num muted">{shortAddr(e.account)}</td>}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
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

  const table = <TradeTable rows={rows} loading={isLoading} showTrader={!account} explorer={explorer} />;
  if (bare) return table;
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="card-title">{title}</h2></div>
      {table}
    </div>
  );
}
