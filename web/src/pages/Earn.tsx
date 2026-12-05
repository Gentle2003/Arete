import { useState } from "react";
import { erc20Abi, maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { liquidityVaultAbi } from "../config/abis";
import { useDeployment, useMarkets, useNetworkStatus, useTokenState, useVaultStats } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtCompactUsd, fmtNum, fmtPct, fmtUsd, fromUnits, fromWad, safeParse } from "../lib/format";

export function Earn() {
  const dep = useDeployment();
  const { isConnected } = useAccount();
  const { wrongNetwork } = useNetworkStatus();
  const v = useVaultStats();
  const { markets } = useMarkets();
  const usdc = useTokenState(dep?.usdc, dep?.vault);
  const { run, busy } = useTx();
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");

  if (!dep) return null;
  const utilization = v.poolBalance ? (v.reserved / v.poolBalance) * 100 : 0;
  const userAlp = fromWad(v.userShares);
  const totalOi = markets.reduce((s, m) => s + m.longOi + m.shortOi, 0);

  const raw = mode === "deposit" ? safeParse(amount, 6) : safeParse(amount, 18);
  const num = mode === "deposit" ? fromUnits(raw, 6) : fromWad(raw);
  const estOut = mode === "deposit"
    ? (num * (1 - v.mintFeeBps / 10_000)) / (v.sharePrice || 1)
    : num * v.sharePrice * (1 - v.redeemFeeBps / 10_000);
  const needsApproval = mode === "deposit" && usdc.allowance !== undefined && usdc.allowance < raw;

  let error: string | null = null;
  if (!raw) error = "Enter an amount";
  else if (mode === "deposit" && usdc.balance !== undefined && raw > usdc.balance) error = "Insufficient USDC";
  else if (mode === "withdraw" && v.userShares !== undefined && raw > v.userShares) error = "Insufficient ALP";

  const submit = async () => {
    if (needsApproval) {
      await run("Approve USDC", { address: dep.usdc, abi: erc20Abi, functionName: "approve", args: [dep.vault, maxUint256] });
      return;
    }
    const minOut = mode === "deposit"
      ? safeParse((estOut * 0.995).toFixed(18), 18)
      : safeParse((estOut * 0.995).toFixed(6), 6);
    const ok = await run(mode === "deposit" ? "Deposit to ALP" : "Withdraw from ALP", {
      address: dep.vault,
      abi: liquidityVaultAbi,
      functionName: mode,
      args: [raw, minOut],
    });
    if (ok) setAmount("");
  };

  return (
    <div className="earn-page">
      <section className="earn-hero">
        <h1>Arete Liquidity Pool <span className="chip">ALP</span></h1>
        <p className="muted">
          Provide USDC to the pool that backs every perpetual on Arete. LPs collect trading, borrow and funding fees and take
          the other side of trader PnL.
        </p>
        <div className="stat-grid">
          <Stat label="Total value locked" value={fmtCompactUsd(v.aum)} />
          <Stat label="ALP price" value={fmtUsd(v.sharePrice, 4)} />
          <Stat label="Utilisation" value={fmtPct(utilization, 1, false)} sub={`max ${v.maxUtilizationBps / 100}%`} />
          <Stat label="Open interest" value={fmtCompactUsd(totalOi)} />
          <Stat label="Traders' unrealised PnL" value={fmtUsd(v.traderPnl)} cls={v.traderPnl > 0 ? "neg" : "pos"} />
          <Stat label="Available for new OI" value={fmtCompactUsd(v.availableToReserve)} />
        </div>
      </section>

      <div className="panel earn-card">
        <div className="tabs">
          <button className={mode === "deposit" ? "active" : ""} onClick={() => { setMode("deposit"); setAmount(""); }}>Deposit</button>
          <button className={mode === "withdraw" ? "active" : ""} onClick={() => { setMode("withdraw"); setAmount(""); }}>Withdraw</button>
        </div>
        <div className="field">
          <div className="field-head">
            <span>{mode === "deposit" ? "Deposit USDC" : "Redeem ALP"}</span>
            <button className="link" onClick={() => setAmount(String(mode === "deposit" ? fromUnits(usdc.balance, 6) : userAlp))}>
              Balance: {mode === "deposit" ? `${fmtNum(fromUnits(usdc.balance, 6), 2)} USDC` : `${fmtNum(userAlp, 4)} ALP`}
            </button>
          </div>
          <div className="input-row">
            <input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <span className="unit">{mode === "deposit" ? "USDC" : "ALP"}</span>
          </div>
        </div>
        <div className="summary">
          <div className="row"><span className="muted">You receive (est.)</span><span>{num ? `${fmtNum(estOut, 4)} ${mode === "deposit" ? "ALP" : "USDC"}` : "·"}</span></div>
          <div className="row"><span className="muted">{mode === "deposit" ? "Mint" : "Redeem"} fee</span><span>{(mode === "deposit" ? v.mintFeeBps : v.redeemFeeBps) / 100}%</span></div>
          <div className="row"><span className="muted">Your position</span><span>{fmtNum(userAlp, 4)} ALP · {fmtUsd(userAlp * v.sharePrice)}</span></div>
        </div>
        {!isConnected ? (
          <button className="btn primary block" disabled>Connect wallet</button>
        ) : wrongNetwork ? (
          <button className="btn warn block" disabled>Switch network</button>
        ) : (
          <button className="btn primary block" disabled={busy || (!needsApproval && !!error) || !raw} onClick={submit}>
            {busy ? "Confirming…" : needsApproval ? "Approve USDC" : error ?? (mode === "deposit" ? "Deposit" : "Withdraw")}
          </button>
        )}
        <p className="fine">Withdrawals are limited while open interest uses the pool's liquidity (utilisation cap {v.maxUtilizationBps / 100}%).</p>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="stat">
      <div className="muted sm">{label}</div>
      <div className={`stat-value ${cls}`}>{value}</div>
      {sub && <div className="muted xs">{sub}</div>}
    </div>
  );
}
