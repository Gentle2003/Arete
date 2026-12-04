import { useState } from "react";
import { erc20Abi, maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { perpEngineAbi } from "../config/abis";
import { MARKET_META, marketSymbol } from "../config/markets";
import { useDeployment, useMarkets, usePositions, useTokenState } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtNum, fmtPct, fmtPrice, fmtUsd, fromUnits, fromWad, safeParse } from "../lib/format";
import { acceptablePrice } from "../lib/perp";
import { TokenIcon } from "./MarketBar";
import { TradeFeed } from "./TradeFeed";
import { useTradeHistory } from "../hooks/useHistory";

type PositionView = NonNullable<ReturnType<typeof usePositions>["data"]>[number];

export function Positions({ onSelectMarket }: { onSelectMarket: (s: string) => void }) {
  const { isConnected, address } = useAccount();
  const { data, isLoading } = usePositions();
  const [tab, setTab] = useState<"positions" | "trades">("positions");
  const { data: history } = useTradeHistory();
  const myTrades = address ? (history ?? []).filter((e) => e.account.toLowerCase() === address.toLowerCase()).length : 0;
  const [editing, setEditing] = useState<PositionView | null>(null);
  const positions = data ?? [];

  return (
    <div className="panel positions">
      <div className="panel-head tabs-head">
        <div className="head-tabs">
          <button className={tab === "positions" ? "active" : ""} onClick={() => setTab("positions")}>
            Positions <span className="count">{positions.length}</span>
          </button>
          <button className={tab === "trades" ? "active" : ""} onClick={() => setTab("trades")}>
            Trades <span className="count">{myTrades}</span>
          </button>
        </div>
      </div>
      {tab === "trades" ? (
        isConnected ? <TradeFeed bare account={address} /> : <div className="empty-block muted">Connect a wallet to see your trades</div>
      ) : (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Market</th><th>Size</th><th>Collateral</th><th>Entry</th><th>Mark</th>
              <th>Liq. price</th><th>PnL (after fees)</th><th />
            </tr>
          </thead>
          <tbody>
            {!isConnected ? (
              <tr><td colSpan={8} className="empty">Connect a wallet to see your positions</td></tr>
            ) : isLoading ? (
              <tr><td colSpan={8} className="empty">Loading…</td></tr>
            ) : positions.length === 0 ? (
              <tr><td colSpan={8} className="empty">No open positions</td></tr>
            ) : (
              positions.map((p) => {
                const sym = marketSymbol(p.marketId);
                const pd = MARKET_META[sym]?.priceDecimals;
                const coll = fromWad(p.collateralUsd);
                const net = fromWad(p.pnlUsd) - fromWad(p.pendingFeesUsd);
                const roe = coll ? (net / coll) * 100 : 0;
                return (
                  <tr key={`${p.marketId}-${p.isLong}`}>
                    <td>
                      <button className="mkt-cell" onClick={() => onSelectMarket(sym)}>
                        <TokenIcon symbol={sym} size={18} />
                        <span>{sym}</span>
                        <span className={`side-chip ${p.isLong ? "long" : "short"}`}>
                          {p.isLong ? "Long" : "Short"} {fmtNum(Number(p.leverageX100) / 100, 1)}x
                        </span>
                      </button>
                    </td>
                    <td>{fmtUsd(fromWad(p.sizeUsd))}<div className="muted sm">{fmtNum(fromWad(p.sizeTokens), 5)} {sym}</div></td>
                    <td>{fmtUsd(coll)}</td>
                    <td>{fmtPrice(fromWad(p.entryPrice), pd)}</td>
                    <td>{fmtPrice(fromWad(p.markPrice), pd)}</td>
                    <td className="warn-text">{fmtPrice(fromWad(p.liquidationPrice), pd)}</td>
                    <td className={net >= 0 ? "pos" : "neg"}>
                      {fmtUsd(net)} <div className="sm">{fmtPct(roe)}</div>
                    </td>
                    <td className="right"><button className="btn ghost xs" onClick={() => setEditing(p)}>Manage</button></td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
      {editing && <ManageModal position={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ManageModal({ position: p, onClose }: { position: PositionView; onClose: () => void }) {
  const dep = useDeployment()!;
  const { address } = useAccount();
  const { markets } = useMarkets();
  const usdc = useTokenState(dep.usdc, dep.engine);
  const { run, busy } = useTx();
  const [tab, setTab] = useState<"close" | "margin">("close");
  const [pct, setPct] = useState(100);
  const [margin, setMargin] = useState("");
  const [slippageBps] = useState(50);

  const sym = marketSymbol(p.marketId);
  const market = markets.find((m) => m.id === p.marketId);
  const net = fromWad(p.pnlUsd) - fromWad(p.pendingFeesUsd);
  const closeFee = (fromWad(p.sizeUsd) * (market?.closeFeeBps ?? 0)) / 10_000;
  const receive = (fromWad(p.collateralUsd) + net - closeFee) * (pct / 100);
  const marginRaw = safeParse(margin, 6);
  const needsApproval = usdc.allowance !== undefined && usdc.allowance < marginRaw;

  const close = async () => {
    if (!market || !address) return;
    const sizeDelta = pct === 100 ? p.sizeUsd : (p.sizeUsd * BigInt(pct)) / 100n;
    const ok = await run(`Close ${pct}% ${sym} ${p.isLong ? "long" : "short"}`, {
      address: dep.engine,
      abi: perpEngineAbi,
      functionName: "decreasePosition",
      args: [p.marketId, p.isLong, sizeDelta, 0n, acceptablePrice(market.priceWad, market.spreadBps, slippageBps, p.isLong, false), address],
    });
    if (ok) onClose();
  };

  const addMargin = async () => {
    if (needsApproval) {
      await run("Approve USDC", { address: dep.usdc, abi: erc20Abi, functionName: "approve", args: [dep.engine, maxUint256] });
      return;
    }
    const ok = await run(`Add margin to ${sym}`, {
      address: dep.engine,
      abi: perpEngineAbi,
      functionName: "increasePosition",
      args: [p.marketId, p.isLong, marginRaw, 0n, 0n],
    });
    if (ok) onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3><TokenIcon symbol={sym} size={20} /> {sym} {p.isLong ? "Long" : "Short"}</h3>
          <button className="x" onClick={onClose}>×</button>
        </div>
        <div className="tabs">
          <button className={tab === "close" ? "active" : ""} onClick={() => setTab("close")}>Close</button>
          <button className={tab === "margin" ? "active" : ""} onClick={() => setTab("margin")}>Add margin</button>
        </div>
        {tab === "close" ? (
          <>
            <div className="quick big">
              {[25, 50, 75, 100].map((v) => (
                <button key={v} className={v === pct ? "active" : ""} onClick={() => setPct(v)}>{v}%</button>
              ))}
            </div>
            <div className="summary">
              <div className="row"><span className="muted">Closing size</span><span>{fmtUsd(fromWad(p.sizeUsd) * pct / 100)}</span></div>
              <div className="row"><span className="muted">PnL (incl. funding & borrow)</span><span className={net >= 0 ? "pos" : "neg"}>{fmtUsd(net * pct / 100)}</span></div>
              <div className="row"><span className="muted">Close fee</span><span>{fmtUsd(closeFee * pct / 100)}</span></div>
              {pct === 100 && <div className="row"><span className="muted">You receive (est.)</span><span>{fmtUsd(Math.max(receive, 0))}</span></div>}
              {pct < 100 && <div className="row"><span className="muted">Realised PnL is added to the remaining collateral</span><span /></div>}
            </div>
            <button className="btn block primary" disabled={busy || !market || market.stale} onClick={close}>
              {busy ? "Confirming…" : market?.stale ? "Oracle price stale" : `Close ${pct}%`}
            </button>
          </>
        ) : (
          <>
            <div className="field">
              <div className="field-head"><span>Amount</span><span className="muted">Balance: {fmtNum(fromUnits(usdc.balance, 6), 2)} USDC</span></div>
              <div className="input-row">
                <input inputMode="decimal" placeholder="0.00" value={margin} onChange={(e) => setMargin(e.target.value)} />
                <span className="unit">USDC</span>
              </div>
            </div>
            <button className="btn block primary" disabled={busy || !marginRaw} onClick={addMargin}>
              {busy ? "Confirming…" : needsApproval ? "Approve USDC" : "Add margin"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
