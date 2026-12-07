import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { leaderboard, useTradeHistory } from "../hooks/useHistory";
import { fmtCompactUsd, fmtNum, fmtPct, fmtUsd, shortAddr } from "../lib/format";
import { PageHead } from "../components/Page";

type SortKey = "pnl" | "volume" | "winRate";

export function Leaderboard() {
  const { address } = useAccount();
  const { data, isLoading } = useTradeHistory();
  const [sort, setSort] = useState<SortKey>("pnl");

  const rows = useMemo(() => {
    const r = leaderboard(data ?? []).map((x) => ({ ...x, winRate: x.closes ? (x.wins / x.closes) * 100 : 0 }));
    return r.sort((a, b) => b[sort] - a[sort]);
  }, [data, sort]);
  const me = address ? rows.findIndex((r) => r.account.toLowerCase() === address.toLowerCase()) : -1;

  return (
    <div className="page narrow">
      <PageHead
        title="Leaderboard"
        sub="Every trader on Arete, ranked from onchain history. PnL is realised price PnL after open and close fees, and a liquidation counts as the collateral lost."
      />

      {me >= 0 && (
        <div className="card you-card">
          <span className="muted">Your rank</span>
          <b className="num">#{me + 1}</b>
          <span className={`num ${rows[me].pnl >= 0 ? "pos" : "neg"}`}>{fmtUsd(rows[me].pnl)}</span>
          <span className="muted num">{fmtCompactUsd(rows[me].volume)} volume</span>
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <h2 className="card-title">Top traders <span className="count">{rows.length}</span></h2>
          <div className="seg" role="tablist" aria-label="Rank by">
            {([["pnl", "PnL"], ["volume", "Volume"], ["winRate", "Win rate"]] as [SortKey, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={sort === k} className={sort === k ? "on" : ""} onClick={() => setSort(k)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Rank</th><th>Trader</th><th className="r">PnL</th><th className="r">Volume</th>
                <th className="r">Trades</th><th className="r">Win rate</th><th className="r">Liquidations</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={7} className="empty-cell"><div>Loading trades</div></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="empty-cell"><div>No trades yet. The first trader on Arete takes the top spot.</div></td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={r.account} className={i === me ? "me" : ""}>
                    <td><span className={`rank r${i + 1}`}>{i + 1}</span></td>
                    <td className="num">{shortAddr(r.account)}{i === me && <span className="tag">You</span>}</td>
                    <td className={`r num ${r.pnl >= 0 ? "pos" : "neg"}`}>{fmtUsd(r.pnl)}</td>
                    <td className="r num">{fmtCompactUsd(r.volume)}</td>
                    <td className="r num">{fmtNum(r.trades, 0)}</td>
                    <td className="r num">{r.closes ? fmtPct(r.winRate, 0, false) : "·"}</td>
                    <td className="r num">{r.liquidations || "·"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
