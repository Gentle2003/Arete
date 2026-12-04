import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { leaderboard, useTradeHistory } from "../hooks/useHistory";
import { fmtCompactUsd, fmtNum, fmtPct, fmtUsd, shortAddr } from "../lib/format";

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
      <div className="page-head">
        <h1>Leaderboard</h1>
        <p className="muted">
          Every trader on Arete, ranked from on-chain history. PnL is realised price PnL minus open and close fees;
          liquidations count as the lost collateral.
        </p>
      </div>

      {me >= 0 && (
        <div className="panel you-card">
          <span className="muted">Your rank</span>
          <b className="gold-text">#{me + 1}</b>
          <span className={rows[me].pnl >= 0 ? "pos" : "neg"}>{fmtUsd(rows[me].pnl)}</span>
          <span className="muted">{fmtCompactUsd(rows[me].volume)} volume</span>
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <h3>Top traders <span className="count">{rows.length}</span></h3>
          <div className="seg">
            {([["pnl", "PnL"], ["volume", "Volume"], ["winRate", "Win rate"]] as [SortKey, string][]).map(([k, l]) => (
              <button key={k} className={sort === k ? "active" : ""} onClick={() => setSort(k)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Rank</th><th>Trader</th><th>PnL</th><th>Volume</th><th>Trades</th><th>Win rate</th><th>Liquidations</th></tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={7} className="empty">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="empty">No trades yet. Be the first on the board.</td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={r.account} className={i === me ? "me" : ""}>
                    <td><span className={`rank r${i + 1}`}>{i + 1}</span></td>
                    <td>{shortAddr(r.account)}{i === me && <span className="chip sm" style={{ marginLeft: 6 }}>You</span>}</td>
                    <td className={r.pnl >= 0 ? "pos" : "neg"}>{fmtUsd(r.pnl)}</td>
                    <td>{fmtCompactUsd(r.volume)}</td>
                    <td>{fmtNum(r.trades, 0)}</td>
                    <td>{r.closes ? fmtPct(r.winRate, 0, false) : "—"}</td>
                    <td>{r.liquidations || "—"}</td>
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
