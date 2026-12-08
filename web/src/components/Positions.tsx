import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { erc20Abi, maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { perpEngineAbi } from "../config/abis";
import { MARKET_META, marketSymbol } from "../config/markets";
import { useDeployment, useMarkets, usePositions, useTokenState, type Market } from "../hooks/useProtocol";
import { addPracticeMargin, closePractice, usePracticeAccount } from "../hooks/usePractice";
import { useToasts, useTx } from "../hooks/useTx";
import { fmtNum, fmtPct, fmtPrice, fmtUsd, fromUnits, fromWad, safeParse } from "../lib/format";
import { acceptablePrice } from "../lib/perp";
import { viewOf, type PracticePosition } from "../lib/practice";
import { TokenIcon } from "./TokenIcon";
import { TradeFeed, TradeTable } from "./TradeFeed";
import { useTradeHistory } from "../hooks/useHistory";

type PositionView = NonNullable<ReturnType<typeof usePositions>["data"]>[number];

/** One line of the positions table, from an onchain position or a practice one. */
type Row = {
  key: string;
  symbol: string;
  isLong: boolean;
  leverage: number;
  sizeUsd: number;
  sizeTokens: number;
  collateralUsd: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice: number;
  /** PnL after borrow and funding, before the close fee. */
  netUsd: number;
};

type Tab = "positions" | "trades";

function PanelTabs({ tab, onTab, positions, trades }: { tab: Tab; onTab: (t: Tab) => void; positions: number; trades: number }) {
  return (
    <div className="panel-head tabs-head">
      <div className="head-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "positions"} className={tab === "positions" ? "on" : ""} onClick={() => onTab("positions")}>
          Positions <span className="count">{positions}</span>
        </button>
        <button role="tab" aria-selected={tab === "trades"} className={tab === "trades" ? "on" : ""} onClick={() => onTab("trades")}>
          Trade history <span className="count">{trades}</span>
        </button>
      </div>
    </div>
  );
}

function PositionsTable({ rows, empty, onSelectMarket, onManage }: {
  rows: Row[];
  /** Shown instead of the rows when set. */
  empty?: string;
  onSelectMarket: (s: string) => void;
  onManage: (key: string) => void;
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Market</th><th className="r">Size</th><th className="r">Collateral</th><th className="r">Entry price</th>
            <th className="r">Mark price</th><th className="r">Liquidation price</th><th className="r">PnL after fees</th><th />
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr><td colSpan={8} className="empty-cell"><div>{empty}</div></td></tr>
          ) : (
            rows.map((r) => {
              const pd = MARKET_META[r.symbol]?.priceDecimals;
              const roe = r.collateralUsd ? (r.netUsd / r.collateralUsd) * 100 : 0;
              return (
                <tr key={r.key}>
                  <td>
                    <button className="mkt" onClick={() => onSelectMarket(r.symbol)}>
                      <TokenIcon symbol={r.symbol} size={20} />
                      <b>{r.symbol}</b>
                      <span className={`side-chip ${r.isLong ? "long" : "short"}`}>
                        {r.isLong ? "Long" : "Short"} {fmtNum(r.leverage, 1)}x
                      </span>
                    </button>
                  </td>
                  <td className="r num">{fmtUsd(r.sizeUsd)}<small className="muted block">{fmtNum(r.sizeTokens, 5)} {r.symbol}</small></td>
                  <td className="r num">{fmtUsd(r.collateralUsd)}</td>
                  <td className="r num">{fmtPrice(r.entryPrice, pd)}</td>
                  <td className="r num">{fmtPrice(r.markPrice, pd)}</td>
                  <td className="r num warn-text">{fmtPrice(r.liquidationPrice, pd)}</td>
                  <td className={`r num ${r.netUsd >= 0 ? "pos" : "neg"}`}>
                    {fmtUsd(r.netUsd)}<small className="block">{fmtPct(roe)}</small>
                  </td>
                  <td className="r"><button className="btn ghost sm" onClick={() => onManage(r.key)}>Manage</button></td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

const onchainKey = (p: PositionView) => `${p.marketId}-${p.isLong}`;

export function Positions({ onSelectMarket }: { onSelectMarket: (s: string) => void }) {
  const { isConnected, address } = useAccount();
  const { data, isLoading } = usePositions();
  const [tab, setTab] = useState<Tab>("positions");
  const { data: history } = useTradeHistory();
  const myTrades = address ? (history ?? []).filter((e) => e.account.toLowerCase() === address.toLowerCase()).length : 0;
  const [editing, setEditing] = useState<PositionView | null>(null);
  const positions = data ?? [];
  const rows: Row[] = positions.map((p) => ({
    key: onchainKey(p),
    symbol: marketSymbol(p.marketId),
    isLong: p.isLong,
    leverage: Number(p.leverageX100) / 100,
    sizeUsd: fromWad(p.sizeUsd),
    sizeTokens: fromWad(p.sizeTokens),
    collateralUsd: fromWad(p.collateralUsd),
    entryPrice: fromWad(p.entryPrice),
    markPrice: fromWad(p.markPrice),
    liquidationPrice: fromWad(p.liquidationPrice),
    netUsd: fromWad(p.pnlUsd) - fromWad(p.pendingFeesUsd),
  }));

  return (
    <div className="panel positions">
      <PanelTabs tab={tab} onTab={setTab} positions={positions.length} trades={myTrades} />
      {tab === "trades" ? (
        isConnected ? <TradeFeed bare account={address} /> : <div className="empty">Connect a wallet to see your trades.</div>
      ) : (
        <PositionsTable
          rows={rows}
          empty={
            !isConnected ? "Connect a wallet to see your positions."
            : isLoading ? "Loading positions"
            : positions.length === 0 ? "No open positions. Your positions appear here once you trade."
            : undefined
          }
          onSelectMarket={onSelectMarket}
          onManage={(key) => setEditing(positions.find((p) => onchainKey(p) === key) ?? null)}
        />
      )}
      {editing && <ManageModal position={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const practiceKey = (p: PracticePosition) => `${p.symbol}-${p.isLong}`;

/** The same panel for practice positions, valued at the live prices in `markets`. */
export function PracticePositions({ markets, onSelectMarket }: { markets: Market[]; onSelectMarket: (s: string) => void }) {
  const account = usePracticeAccount();
  const [tab, setTab] = useState<Tab>("positions");
  const [editing, setEditing] = useState<string | null>(null);
  const now = Date.now();
  const priceOf = (s: string) => markets.find((m) => m.symbol === s)?.price ?? 0;

  const rows: Row[] = account.positions.map((p) => {
    const price = priceOf(p.symbol);
    const v = viewOf(p, price, now);
    return {
      key: practiceKey(p),
      symbol: p.symbol,
      isLong: p.isLong,
      leverage: v.leverage,
      sizeUsd: p.sizeUsd,
      sizeTokens: p.sizeTokens,
      collateralUsd: p.collateralUsd,
      entryPrice: v.entryPrice,
      markPrice: price,
      liquidationPrice: v.liquidationPrice,
      netUsd: v.pnlUsd - v.pendingFeesUsd,
    };
  });
  const trades = [...account.trades].reverse().slice(0, 50);
  const open = account.positions.find((p) => practiceKey(p) === editing);

  // A position liquidated while its window was open: forget it, so a new one on that side does not reopen it.
  useEffect(() => {
    if (editing && !open) setEditing(null);
  }, [editing, open]);

  return (
    <div className="panel positions">
      <PanelTabs tab={tab} onTab={setTab} positions={account.positions.length} trades={account.trades.length} />
      {tab === "trades" ? (
        <TradeTable rows={trades} empty="No practice trades yet. They appear here once you trade." />
      ) : (
        <PositionsTable
          rows={rows}
          empty={rows.length ? undefined : "No open practice positions. Pick a market, set your collateral and leverage, and open one."}
          onSelectMarket={onSelectMarket}
          onManage={setEditing}
        />
      )}
      {open && (
        <PracticeManageModal position={open} market={markets.find((m) => m.symbol === open.symbol)} onClose={() => setEditing(null)} />
      )}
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
    <ModalShell symbol={sym} isLong={p.isLong} tab={tab} onTab={setTab} onClose={onClose}>
      {tab === "close" ? (
        <>
          <PctPicker pct={pct} onPct={setPct} />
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
          <MarginField value={margin} onChange={setMargin} balance={fromUnits(usdc.balance, 6)} />
          <button className="btn primary lg block" disabled={busy || !marginRaw} onClick={addMargin}>
            {busy ? "Confirming" : needsApproval ? "Approve USDC" : "Add margin"}
          </button>
        </>
      )}
    </ModalShell>
  );
}

function PracticeManageModal({ position: p, market, onClose }: { position: PracticePosition; market: Market | undefined; onClose: () => void }) {
  const account = usePracticeAccount();
  const { push } = useToasts();
  const [tab, setTab] = useState<"close" | "margin">("close");
  const [pct, setPct] = useState(100);
  const [margin, setMargin] = useState("");

  const price = market?.price ?? 0;
  const v = viewOf(p, price, Date.now());
  const net = v.pnlUsd - v.pendingFeesUsd;
  const closeFee = (p.sizeUsd * (market?.closeFeeBps ?? 0)) / 10_000;
  const receive = (p.collateralUsd + net - closeFee) * (pct / 100);
  const amount = fromUnits(safeParse(margin, 6), 6);
  const pd = MARKET_META[p.symbol]?.priceDecimals;
  const side = p.isLong ? "long" : "short";
  const stale = !market || market.stale;

  const close = () => {
    try {
      const t = closePractice(p.symbol, p.isLong, (p.sizeUsd * pct) / 100, price);
      push({ title: `Close ${pct}% ${p.symbol} ${side}`, body: `Practice trade filled at ${fmtPrice(t.price, pd)}`, kind: "success" });
      onClose();
    } catch (e) {
      push({ title: `Close ${p.symbol} ${side}`, body: (e as Error).message, kind: "error" });
    }
  };

  const addMargin = () => {
    try {
      addPracticeMargin(p.symbol, p.isLong, amount, price);
      push({ title: `Add margin to ${p.symbol}`, body: `${fmtUsd(amount)} of practice USDC added`, kind: "success" });
      onClose();
    } catch (e) {
      push({ title: `Add margin to ${p.symbol}`, body: (e as Error).message, kind: "error" });
    }
  };

  const marginError = amount > account.balance ? "Not enough practice USDC" : stale ? "Price is stale, try again shortly" : null;

  return (
    <ModalShell symbol={p.symbol} isLong={p.isLong} tab={tab} onTab={setTab} onClose={onClose} practice>
      {tab === "close" ? (
        <>
          <PctPicker pct={pct} onPct={setPct} />
          <dl className="summary">
            <div className="row"><dt>Closing size</dt><dd className="num">{fmtUsd(p.sizeUsd * pct / 100)}</dd></div>
            <div className="row"><dt>PnL with borrow fee</dt><dd className={`num ${net >= 0 ? "pos" : "neg"}`}>{fmtUsd(net * pct / 100)}</dd></div>
            <div className="row"><dt>Close fee</dt><dd className="num">{fmtUsd(closeFee * pct / 100)}</dd></div>
            {pct === 100 && <div className="row"><dt>You receive (estimate)</dt><dd className="num">{fmtUsd(Math.max(receive, 0))}</dd></div>}
          </dl>
          {pct < 100 && <p className="fine">Realised PnL from a partial close is added to the remaining collateral.</p>}
          <button className="btn primary lg block" disabled={stale} onClick={close}>
            {stale ? "Price is stale, try again shortly" : `Close ${pct}%`}
          </button>
        </>
      ) : (
        <>
          <MarginField value={margin} onChange={setMargin} balance={account.balance} />
          <button className="btn primary lg block" disabled={!amount || Boolean(marginError)} onClick={addMargin}>
            {marginError ?? "Add margin"}
          </button>
        </>
      )}
    </ModalShell>
  );
}

function ModalShell({ symbol, isLong, tab, onTab, onClose, practice = false, children }: {
  symbol: string; isLong: boolean; tab: "close" | "margin"; onTab: (t: "close" | "margin") => void;
  onClose: () => void; practice?: boolean; children: ReactNode;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="manage-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id="manage-title">
            <TokenIcon symbol={symbol} size={22} /> {symbol} {isLong ? "long" : "short"}
            {practice && <span className="tag">Practice</span>}
          </h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "close"} className={tab === "close" ? "on" : ""} onClick={() => onTab("close")}>Close</button>
          <button role="tab" aria-selected={tab === "margin"} className={tab === "margin" ? "on" : ""} onClick={() => onTab("margin")}>Add margin</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PctPicker({ pct, onPct }: { pct: number; onPct: (v: number) => void }) {
  return (
    <div className="quick">
      {[25, 50, 75, 100].map((v) => (
        <button key={v} className={v === pct ? "on" : ""} onClick={() => onPct(v)}>{v}%</button>
      ))}
    </div>
  );
}

function MarginField({ value, onChange, balance }: { value: string; onChange: (v: string) => void; balance: number }) {
  return (
    <div className="field">
      <div className="field-head"><label htmlFor="margin-amount">Amount</label><span className="muted">Balance {fmtNum(balance, 2)} USDC</span></div>
      <div className="input">
        <input id="margin-amount" inputMode="decimal" placeholder="0.00" value={value} onChange={(e) => onChange(e.target.value.replace(",", "."))} />
        <span className="unit">USDC</span>
      </div>
    </div>
  );
}
