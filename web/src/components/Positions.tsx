import { useState } from "react";
import { X } from "lucide-react";
import { erc20Abi, maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { perpEngineAbi } from "../config/abis";
import { MARKET_META, marketSymbol } from "../config/markets";
import { useDeployment, useMarkets, usePositions, useTokenState } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtNum, fmtPct, fmtPrice, fmtUsd, fromUnits, fromWad, safeParse } from "../lib/format";
import { acceptablePrice } from "../lib/perp";
import { TokenIcon } from "./TokenIcon";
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
        <div className="head-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "positions"} className={tab === "positions" ? "on" : ""} onClick={() => setTab("positions")}>
            Positions <span className="count">{positions.length}</span>
          </button>
          <button role="tab" aria-selected={tab === "trades"} className={tab === "trades" ? "on" : ""} onClick={() => setTab("trades")}>
            Trade history <span className="count">{myTrades}</span>
          </button>
        </div>
      </div>
      {tab === "trades" ? (
        isConnected ? <TradeFeed bare account={address} /> : <div className="empty">Connect a wallet to see your trades.</div>
      ) : (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Market</th><th className="r">Size</th><th className="r">Collateral</th><th className="r">Entry price</th>
              <th className="r">Mark price</th><th className="r">Liquidation price</th><th className="r">PnL after fees</th><th />
            </tr>
          </thead>
          <tbody>
            {!isConnected ? (
              <tr><td colSpan={8} className="empty-cell"><div>Connect a wallet to see your positions.</div></td></tr>
            ) : isLoading ? (
              <tr><td colSpan={8} className="empty-cell"><div>Loading positions</div></td></tr>
            ) : positions.length === 0 ? (
              <tr><td colSpan={8} className="empty-cell"><div>No open positions. Your positions appear here once you trade.</div></td></tr>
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
                      <button className="mkt" onClick={() => onSelectMarket(sym)}>
                        <TokenIcon symbol={sym} size={20} />
                        <b>{sym}</b>
                        <span className={`side-chip ${p.isLong ? "long" : "short"}`}>
                          {p.isLong ? "Long" : "Short"} {fmtNum(Number(p.leverageX100) / 100, 1)}x
                        </span>
                      </button>
                    </td>
                    <td className="r num">{fmtUsd(fromWad(p.sizeUsd))}<small className="muted block">{fmtNum(fromWad(p.sizeTokens), 5)} {sym}</small></td>
                    <td className="r num">{fmtUsd(coll)}</td>
                    <td className="r num">{fmtPrice(fromWad(p.entryPrice), pd)}</td>
                    <td className="r num">{fmtPrice(fromWad(p.markPrice), pd)}</td>
                    <td className="r num warn-text">{fmtPrice(fromWad(p.liquidationPrice), pd)}</td>
                    <td className={`r num ${net >= 0 ? "pos" : "neg"}`}>
                      {fmtUsd(net)}<small className="block">{fmtPct(roe)}</small>
                    </td>
                    <td className="r"><button className="btn ghost sm" onClick={() => setEditing(p)}>Manage</button></td>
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
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="manage-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id="manage-title"><TokenIcon symbol={sym} size={22} /> {sym} {p.isLong ? "long" : "short"}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "close"} className={tab === "close" ? "on" : ""} onClick={() => setTab("close")}>Close</button>
          <button role="tab" aria-selected={tab === "margin"} className={tab === "margin" ? "on" : ""} onClick={() => setTab("margin")}>Add margin</button>
        </div>
        {tab === "close" ? (
          <>
            <div className="quick">
              {[25, 50, 75, 100].map((v) => (
                <button key={v} className={v === pct ? "on" : ""} onClick={() => setPct(v)}>{v}%</button>
              ))}
            </div>
            <dl className="summary">
              <div className="row"><dt>Closing size</dt><dd className="num">{fmtUsd(fromWad(p.sizeUsd) * pct / 100)}</dd></div>
              <div className="row"><dt>PnL with funding and borrow</dt><dd className={`num ${net >= 0 ? "pos" : "neg"}`}>{fmtUsd(net * pct / 100)}</dd></div>
              <div className="row"><dt>Close fee</dt><dd className="num">{fmtUsd(closeFee * pct / 100)}</dd></div>
              {pct === 100 && <div className="row"><dt>You receive (estimate)</dt><dd className="num">{fmtUsd(Math.max(receive, 0))}</dd></div>}
            </dl>
            {pct < 100 && <p className="fine">Realised PnL from a partial close is added to the remaining collateral.</p>}
            <button className="btn primary lg block" disabled={busy || !market || market.stale} onClick={close}>
              {busy ? "Confirming" : market?.stale ? "Price is stale, try again shortly" : `Close ${pct}%`}
            </button>
          </>
        ) : (
          <>
            <div className="field">
              <div className="field-head"><label htmlFor="margin-amount">Amount</label><span className="muted">Balance {fmtNum(fromUnits(usdc.balance, 6), 2)} USDC</span></div>
              <div className="input">
                <input id="margin-amount" inputMode="decimal" placeholder="0.00" value={margin} onChange={(e) => setMargin(e.target.value.replace(",", "."))} />
                <span className="unit">USDC</span>
              </div>
            </div>
            <button className="btn primary lg block" disabled={busy || !marginRaw} onClick={addMargin}>
              {busy ? "Confirming" : needsApproval ? "Approve USDC" : "Add margin"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
