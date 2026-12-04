import { useState } from "react";
import { maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { perpEngineAbi } from "../config/abis";
import { MARKET_META } from "../config/markets";
import { erc20Abi } from "viem";
import { useDeployment, useNetworkStatus, useTokenState, useVaultStats, type Market } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtNum, fmtPrice, fmtUsd, fromUnits, safeParse, toWadNumber } from "../lib/format";
import { acceptablePrice, estimateLiqPrice, execPrice, sizeForLeverage } from "../lib/perp";

const MIN_COLLATERAL = 2;

export function OrderPanel({ market }: { market: Market | undefined }) {
  const dep = useDeployment();
  const { isConnected } = useAccount();
  const { wrongNetwork } = useNetworkStatus();
  const usdc = useTokenState(dep?.usdc, dep?.engine);
  const vault = useVaultStats();
  const { run, busy } = useTx();

  const [isLong, setIsLong] = useState(true);
  const [amount, setAmount] = useState("");
  const [leverage, setLeverage] = useState(10);
  const [slippageBps, setSlippageBps] = useState(30);

  if (!market || !dep) return <div className="panel order-panel skeleton" />;

  const maxLev = market.maxLeverage;
  const lev = Math.min(leverage, maxLev);
  const collRaw = safeParse(amount, 6);
  const coll = fromUnits(collRaw, 6);
  const size = sizeForLeverage(coll, lev, market.openFeeBps);
  const openFee = (size * market.openFeeBps) / 10_000;
  const exec = execPrice(market.price, market.spreadBps, isLong, true);
  const liq = estimateLiqPrice({
    isLong, sizeUsd: size, collateralUsd: coll - openFee, entryPrice: exec,
    mmBps: market.mmBps, closeFeeBps: market.closeFeeBps, spreadBps: market.spreadBps,
  });
  const balance = fromUnits(usdc.balance, 6);
  const sideOi = isLong ? market.longOi : market.shortOi;
  const pd = MARKET_META[market.symbol]?.priceDecimals;

  let error: string | null = null;
  if (!coll) error = "Enter collateral";
  else if (coll > balance) error = "Insufficient USDC";
  else if (coll - openFee < MIN_COLLATERAL) error = `Min. collateral $${MIN_COLLATERAL}`;
  else if (market.stale) error = "Oracle price stale";
  else if (!market.enabled) error = "Market paused";
  else if (sideOi + size > market.maxOi) error = "Open interest cap reached";
  else if (size > vault.availableToReserve) error = "Insufficient pool liquidity";

  const needsApproval = usdc.allowance !== undefined && usdc.allowance < collRaw;

  const submit = async () => {
    if (needsApproval) {
      await run("Approve USDC", { address: dep.usdc, abi: erc20Abi, functionName: "approve", args: [dep.engine, maxUint256] });
      return;
    }
    // Shave 0.01% so on-chain rounding never trips the leverage check.
    const sizeWad = toWadNumber(size * 0.9999);
    const ok = await run(`${isLong ? "Long" : "Short"} ${market.symbol} ${lev}x`, {
      address: dep.engine,
      abi: perpEngineAbi,
      functionName: "increasePosition",
      args: [market.id, isLong, collRaw, sizeWad, acceptablePrice(market.priceWad, market.spreadBps, slippageBps, isLong, true)],
    });
    if (ok) setAmount("");
  };

  const marks = [1, 2, 5, 10, 25, 50, 100].filter((m) => m <= maxLev);

  return (
    <div className="panel order-panel">
      <div className="side-tabs three">
        <button className={isLong ? "long active" : ""} onClick={() => setIsLong(true)}>Long</button>
        <button className={!isLong ? "short active" : ""} onClick={() => setIsLong(false)}>Short</button>
        <a href="#swap">Swap</a>
      </div>
      <div className="order-type">
        <span className="active">Market</span>
        <span className="muted" title="Limit and TP/SL orders are on the roadmap">Limit · TP/SL <span className="chip sm">soon</span></span>
      </div>

      <div className="field">
        <div className="field-head">
          <span>Pay</span>
          <button className="link" onClick={() => setAmount(String(Math.floor(balance * 100) / 100))}>
            Balance: {fmtNum(balance, 2)} USDC
          </button>
        </div>
        <div className="input-row">
          <input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
          <span className="unit">USDC</span>
        </div>
        <div className="quick">
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <button key={f} onClick={() => setAmount(String(Math.floor(balance * f * 100) / 100))}>{f * 100}%</button>
          ))}
        </div>
      </div>

      <div className="receive-box">
        <div className="field-head">
          <span>{isLong ? "Long" : "Short"}</span>
          <span>Leverage: {lev}x</span>
        </div>
        <div className="receive-row">
          <span className="receive-amt">{size ? fmtNum(size / exec, 6) : "0.0"}</span>
          <span className="unit">{market.symbol}</span>
        </div>
        <div className="muted sm">{size ? fmtUsd(size) : "$0.00"}</div>
      </div>

      <div className="field">
        <div className="field-head">
          <span>Leverage</span>
          <span className="lev-value">
            <input type="number" min={1} max={maxLev} value={lev} onChange={(e) => setLeverage(Math.max(1, Math.min(maxLev, Number(e.target.value) || 1)))} />x
          </span>
        </div>
        <input
          type="range" min={1} max={maxLev} step={1} value={lev}
          className={`slider ${isLong ? "long" : "short"}`}
          style={{ ["--pct" as string]: `${((lev - 1) / (maxLev - 1)) * 100}%` }}
          onChange={(e) => setLeverage(Number(e.target.value))}
        />
        <div className="lev-marks">
          {marks.map((m) => <button key={m} className={m === lev ? "active" : ""} onClick={() => setLeverage(m)}>{m}x</button>)}
        </div>
      </div>

      <div className="summary">
        <Row k="Position size" v={size ? `${fmtUsd(size)} · ${fmtNum(size / exec, 5)} ${market.symbol}` : "—"} />
        <Row k="Entry price" v={fmtPrice(exec, pd)} />
        <Row k="Liquidation price" v={size ? fmtPrice(liq, pd) : "—"} cls="warn-text" />
        <Row k={`Open fee (${market.openFeeBps / 100}%)`} v={size ? fmtUsd(openFee) : "—"} />
        <Row k="Spread" v={`${market.spreadBps / 100}%`} />
        <div className="row">
          <span className="muted">Slippage</span>
          <span className="slip">
            {[10, 30, 100].map((b) => (
              <button key={b} className={b === slippageBps ? "active" : ""} onClick={() => setSlippageBps(b)}>{b / 100}%</button>
            ))}
          </span>
        </div>
      </div>

      {!isConnected ? (
        <button className="btn primary block" disabled>Connect wallet to trade</button>
      ) : wrongNetwork ? (
        <button className="btn warn block" disabled>Switch network</button>
      ) : (
        <button
          className={`btn block ${needsApproval ? "primary" : isLong ? "long" : "short"}`}
          disabled={busy || (!needsApproval && !!error) || (needsApproval && !coll)}
          onClick={submit}
        >
          {busy ? "Confirming…" : needsApproval ? "Approve USDC" : error ?? `${isLong ? "Long" : "Short"} ${market.symbol} · ${lev}x`}
        </button>
      )}
      <p className="fine">
        Trades settle against the Arete liquidity pool at the on-chain oracle price. Leverage up to {maxLev}x; maintenance margin {market.mmBps / 100}%.
      </p>
    </div>
  );
}

function Row({ k, v, cls = "" }: { k: string; v: string; cls?: string }) {
  return (
    <div className="row">
      <span className="muted">{k}</span>
      <span className={cls}>{v}</span>
    </div>
  );
}
