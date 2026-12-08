import { useEffect, useState } from "react";
import { erc20Abi, maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { perpEngineAbi } from "../config/abis";
import { MARKET_META } from "../config/markets";
import { PROTOCOL } from "../config/specs";
import { openPractice, setPracticeMode, usePracticeAccount } from "../hooks/usePractice";
import { useDeployment, useTokenState, useVaultStats, type Market } from "../hooks/useProtocol";
import { useToasts, useTx } from "../hooks/useTx";
import { fmtNum, fmtPrice, fmtUsd, fromUnits, ratePerSecToPctHour, safeParse, toWadNumber } from "../lib/format";
import { acceptablePrice, estimateLiqPrice, execPrice, sizeForLeverage } from "../lib/perp";
import { ActionButton } from "./Wallet";

/** Order settings handed over from the landing page calculator (?side=long&collateral=100&leverage=10). */
function initialOrder() {
  const q = new URLSearchParams(window.location.search);
  const collateral = Number(q.get("collateral"));
  const leverage = Number(q.get("leverage"));
  return {
    isLong: q.get("side") !== "short",
    amount: collateral > 0 ? String(collateral) : "",
    leverage: leverage >= 1 ? Math.round(leverage) : 10,
  };
}

/** The order form. In practice mode it trades the practice account instead of sending a transaction. */
export function OrderPanel({ market, practice = false }: { market: Market | undefined; practice?: boolean }) {
  const dep = useDeployment();
  const { isConnected } = useAccount();
  const usdc = useTokenState(practice ? undefined : dep?.usdc, dep?.engine);
  const vault = useVaultStats();
  const { run, busy } = useTx();
  const { push } = useToasts();
  const paper = usePracticeAccount();

  const [init] = useState(initialOrder);
  const [isLong, setIsLong] = useState(init.isLong);
  const [amount, setAmount] = useState(init.amount);
  const [leverage, setLeverage] = useState(init.leverage);
  const [slippageBps, setSlippageBps] = useState(30);

  // The settings are read once; keep the address bar clean afterwards.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  if (!market || (!practice && !dep)) return <div className="panel order-panel skeleton" />;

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
  const balance = practice ? paper.balance : fromUnits(usdc.balance, 6);
  const sideOi = isLong ? market.longOi : market.shortOi;
  const pd = MARKET_META[market.symbol]?.priceDecimals;
  const borrowHr = ratePerSecToPctHour(market.borrowRatePerSec);

  let error: string | null = null;
  if (!coll) error = "Enter collateral";
  else if (coll > balance) error = practice ? "Not enough practice USDC" : "Not enough USDC";
  else if (coll - openFee < PROTOCOL.minCollateralUsd) error = `Minimum collateral is $${PROTOCOL.minCollateralUsd}`;
  else if (practice && !market.price) error = "Loading price";
  else if (market.stale) error = "Price is stale, try again shortly";
  else if (!market.enabled) error = "Market is paused";
  else if (!practice && sideOi + size > market.maxOi) error = "Open interest cap reached";
  else if (!practice && size > vault.availableToReserve) error = "Not enough pool liquidity";

  const needsApproval = !practice && usdc.allowance !== undefined && usdc.allowance < collRaw;
  const title = `${isLong ? "Long" : "Short"} ${market.symbol} ${lev}x`;

  const submitPractice = () => {
    try {
      // The same 0.01% shave as onchain, so rounding never trips the leverage check.
      const t = openPractice(market.symbol, isLong, coll, size * 0.9999, market.price);
      push({ title, body: `Practice position opened at ${fmtPrice(t.price, pd)}`, kind: "success" });
      setAmount("");
    } catch (e) {
      push({ title, body: (e as Error).message, kind: "error" });
    }
  };

  const submit = async () => {
    if (!dep) return;
    if (needsApproval) {
      await run("Approve USDC", { address: dep.usdc, abi: erc20Abi, functionName: "approve", args: [dep.engine, maxUint256] });
      return;
    }
    // Shave 0.01% so onchain rounding never trips the leverage check.
    const sizeWad = toWadNumber(size * 0.9999);
    const ok = await run(title, {
      address: dep.engine,
      abi: perpEngineAbi,
      functionName: "increasePosition",
      args: [market.id, isLong, collRaw, sizeWad, acceptablePrice(market.priceWad, market.spreadBps, slippageBps, isLong, true)],
    });
    if (ok) setAmount("");
  };

  const marks = [1, 2, 5, 10, 25, 50, 100].filter((m) => m <= maxLev);
  const setPart = (f: number) => setAmount(String(Math.floor(balance * f * 100) / 100));

  return (
    <div className="panel order-panel">
      <div className="side-tabs" role="tablist" aria-label="Direction">
        <button role="tab" aria-selected={isLong} className={isLong ? "long on" : ""} onClick={() => setIsLong(true)}>Long</button>
        <button role="tab" aria-selected={!isLong} className={!isLong ? "short on" : ""} onClick={() => setIsLong(false)}>Short</button>
      </div>

      <div className="order-type">
        <span className="on">Market</span>
        <span className="muted" title="Limit orders, take profit and stop loss are on the roadmap">Limit <span className="tag">Soon</span></span>
        {!practice && (
          <button className="order-mode" onClick={() => setPracticeMode(true)} title="Trade practice funds at live prices, with nothing onchain">
            Practice
          </button>
        )}
      </div>

      <div className="field">
        <div className="field-head">
          <label htmlFor="order-collateral">Collateral</label>
          {(practice || isConnected) && <button className="link" onClick={() => setPart(1)}>Balance {fmtNum(balance, 2)} USDC</button>}
        </div>
        <div className="input">
          <input id="order-collateral" inputMode="decimal" placeholder="0.00" value={amount}
            onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
          <span className="unit">USDC</span>
        </div>
        <div className="quick">
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <button key={f} onClick={() => setPart(f)}>{f === 1 ? "Max" : `${f * 100}%`}</button>
          ))}
        </div>
      </div>

      <div className="field">
        <div className="field-head">
          <label htmlFor="order-leverage">Leverage</label>
          <span className="lev-value">
            <input id="order-leverage" type="number" min={1} max={maxLev} value={lev}
              onChange={(e) => setLeverage(Math.max(1, Math.min(maxLev, Number(e.target.value) || 1)))} />x
          </span>
        </div>
        <input
          type="range" min={1} max={maxLev} step={1} value={lev} aria-label="Leverage"
          className={`range ${isLong ? "long" : "short"}`}
          style={{ ["--pct" as string]: `${((lev - 1) / (maxLev - 1)) * 100}%` }}
          onChange={(e) => setLeverage(Number(e.target.value))}
        />
        <div className="lev-marks">
          {marks.map((m) => <button key={m} className={m === lev ? "on" : ""} onClick={() => setLeverage(m)}>{m}x</button>)}
        </div>
      </div>

      <dl className="summary">
        <Row k="Position size" v={size ? `${fmtUsd(size)}` : "·"} sub={size ? `${fmtNum(size / exec, 5)} ${market.symbol}` : undefined} />
        <Row k="Entry price" v={fmtPrice(exec, pd)} />
        <Row k="Liquidation price" v={size ? fmtPrice(liq, pd) : "·"} cls="warn-text" />
        <Row k={`Open fee (${market.openFeeBps / 100}%)`} v={size ? fmtUsd(openFee) : "·"} />
        <Row k="Spread" v={`${market.spreadBps / 100}%`} />
        <Row k="Borrow fee" v={`${fmtNum(borrowHr, 4)}% per hour`} />
        {!practice && (
          <div className="row">
            <dt>Slippage</dt>
            <dd className="slip">
              {[10, 30, 100].map((b) => (
                <button key={b} className={b === slippageBps ? "on" : ""} onClick={() => setSlippageBps(b)}>{b / 100}%</button>
              ))}
            </dd>
          </div>
        )}
      </dl>

      {practice ? (
        <button className={`btn ${isLong ? "long" : "short"} lg block`} disabled={!!error} onClick={submitPractice}>
          {error ?? `${isLong ? "Long" : "Short"} ${market.symbol} at ${lev}x`}
        </button>
      ) : (
        <ActionButton
          kind={needsApproval ? "primary" : isLong ? "long" : "short"}
          disabled={busy || (!needsApproval && !!error) || (needsApproval && !coll)}
          onClick={submit}
          label={busy ? "Confirming" : needsApproval ? "Approve USDC" : error ?? `${isLong ? "Long" : "Short"} ${market.symbol} at ${lev}x`}
        />
      )}
      <p className="fine">
        {practice
          ? "Practice fill at the live Hyperliquid price plus the market spread, with the same fees and liquidation rules as onchain."
          : "Fills against the Arete pool at the oracle price."}{" "}
        Maintenance margin is {market.mmBps / 100}% of the position size.
      </p>
    </div>
  );
}

function Row({ k, v, sub, cls = "" }: { k: string; v: string; sub?: string; cls?: string }) {
  return (
    <div className="row">
      <dt>{k}</dt>
      <dd className={`num ${cls}`}>{v}{sub && <span className="muted"> {sub}</span>}</dd>
    </div>
  );
}
