import { useState } from "react";
import { erc20Abi, maxUint256 } from "viem";
import { useAccount } from "wagmi";
import { liquidityVaultAbi } from "../config/abis";
import { summarize, useTradeHistory } from "../hooks/useHistory";
import { useDeployment, useMarkets, useTokenState, useVaultStats } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtCompactUsd, fmtNum, fmtPct, fmtUsd, fromUnits, fromWad, safeParse } from "../lib/format";
import { PageHead, Stat } from "../components/Page";
import { TokenIcon } from "../components/TokenIcon";
import { ActionButton } from "../components/Wallet";

export function Earn() {
  const dep = useDeployment();
  const { isConnected } = useAccount();
  const v = useVaultStats();
  const { markets } = useMarkets();
  const { data: events, isLoading: historyLoading } = useTradeHistory();
  const usdc = useTokenState(dep?.usdc, dep?.vault);
  const { run, busy } = useTx();
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");

  if (!dep) return null;
  const utilisation = v.poolBalance ? (v.reserved / v.poolBalance) * 100 : 0;
  const userAlp = fromWad(v.userShares);
  const totalOi = markets.reduce((s, m) => s + m.longOi + m.shortOi, 0);
  const fees = summarize(events ?? []).fees;

  const raw = mode === "deposit" ? safeParse(amount, 6) : safeParse(amount, 18);
  const num = mode === "deposit" ? fromUnits(raw, 6) : fromWad(raw);
  const estOut = mode === "deposit"
    ? (num * (1 - v.mintFeeBps / 10_000)) / (v.sharePrice || 1)
    : num * v.sharePrice * (1 - v.redeemFeeBps / 10_000);
  const needsApproval = mode === "deposit" && usdc.allowance !== undefined && usdc.allowance < raw;

  let error: string | null = null;
  if (!raw) error = "Enter an amount";
  else if (mode === "deposit" && usdc.balance !== undefined && raw > usdc.balance) error = "Not enough USDC";
  else if (mode === "withdraw" && v.userShares !== undefined && raw > v.userShares) error = "Not enough ALP";

  const submit = async () => {
    if (needsApproval) {
      await run("Approve USDC", { address: dep.usdc, abi: erc20Abi, functionName: "approve", args: [dep.vault, maxUint256] });
      return;
    }
    const minOut = mode === "deposit"
      ? safeParse((estOut * 0.995).toFixed(18), 18)
      : safeParse((estOut * 0.995).toFixed(6), 6);
    const ok = await run(mode === "deposit" ? "Deposit to the pool" : "Withdraw from the pool", {
      address: dep.vault,
      abi: liquidityVaultAbi,
      functionName: mode,
      args: [raw, minOut],
    });
    if (ok) setAmount("");
  };

  const switchMode = (m: "deposit" | "withdraw") => { setMode(m); setAmount(""); };

  return (
    <div className="page">
      <PageHead
        title="Earn"
        sub="Provide USDC to the pool that backs every perpetual on Arete. You receive ALP, and the pool earns the fees traders pay."
      />

      <div className="earn-layout">
        <div className="earn-main">
          <div className="card pool-summary">
            <div className="pool-card-head">
              <TokenIcon symbol="USDC" size={36} />
              <div><b>Arete Liquidity Pool</b><span className="muted small">ALP, backed by USDC</span></div>
            </div>
            <div className="stat-grid three">
              <Stat label="Pool liquidity" value={fmtCompactUsd(v.aum)} />
              <Stat label="ALP price" value={fmtUsd(v.sharePrice, 4)} />
              <Stat label="Trading fees earned" value={historyLoading ? "Loading" : fmtCompactUsd(fees)} sub="All time, open and close fees" />
              <Stat label="Utilisation" value={fmtPct(utilisation, 1, false)} sub={`Limit ${v.maxUtilizationBps / 100}%`} />
              <Stat label="Open interest" value={fmtCompactUsd(totalOi)} />
              <Stat label="Traders' unrealised PnL" value={fmtUsd(v.traderPnl)} cls={v.traderPnl > 0 ? "neg" : v.traderPnl < 0 ? "pos" : ""}
                sub={v.traderPnl > 0 ? "Owed by the pool if closed now" : "Owed to the pool if closed now"} />
            </div>
          </div>

          <div className="card explainer">
            <h2 className="card-title">How the pool earns</h2>
            <div className="explainer-grid">
              <div>
                <h3>Trading fees</h3>
                <p>Every open and close fee, the hourly borrow fee on open positions and net funding are paid into the pool.</p>
              </div>
              <div>
                <h3>Trader losses</h3>
                <p>When a position closes at a loss or is liquidated, the pool keeps what the trader lost.</p>
              </div>
              <div>
                <h3>The risk</h3>
                <p>When traders profit, the pool pays them, so the ALP price can fall as well as rise. Returns are not guaranteed.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="panel earn-card">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={mode === "deposit"} className={mode === "deposit" ? "on" : ""} onClick={() => switchMode("deposit")}>Deposit</button>
            <button role="tab" aria-selected={mode === "withdraw"} className={mode === "withdraw" ? "on" : ""} onClick={() => switchMode("withdraw")}>Withdraw</button>
          </div>
          <div className="field">
            <div className="field-head">
              <label htmlFor="earn-amount">{mode === "deposit" ? "Deposit USDC" : "Redeem ALP"}</label>
              {isConnected && (
                <button className="link" onClick={() => setAmount(String(mode === "deposit" ? fromUnits(usdc.balance, 6) : userAlp))}>
                  Balance {mode === "deposit" ? `${fmtNum(fromUnits(usdc.balance, 6), 2)} USDC` : `${fmtNum(userAlp, 4)} ALP`}
                </button>
              )}
            </div>
            <div className="input">
              <input id="earn-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
              <span className="unit">{mode === "deposit" ? "USDC" : "ALP"}</span>
            </div>
          </div>
          <dl className="summary">
            <div className="row"><dt>You receive (estimate)</dt><dd className="num">{num ? `${fmtNum(estOut, 4)} ${mode === "deposit" ? "ALP" : "USDC"}` : "·"}</dd></div>
            <div className="row"><dt>{mode === "deposit" ? "Deposit" : "Withdrawal"} fee</dt><dd className="num">{(mode === "deposit" ? v.mintFeeBps : v.redeemFeeBps) / 100}%</dd></div>
            {isConnected && <div className="row"><dt>Your position</dt><dd className="num">{fmtNum(userAlp, 4)} ALP <span className="muted">{fmtUsd(userAlp * v.sharePrice)}</span></dd></div>}
          </dl>
          <ActionButton
            disabled={busy || (!needsApproval && !!error) || !raw}
            onClick={submit}
            label={busy ? "Confirming" : needsApproval ? "Approve USDC" : error ?? (mode === "deposit" ? "Deposit" : "Withdraw")}
          />
          <p className="fine">
            Withdrawals are limited while open positions reserve more than {v.maxUtilizationBps / 100}% of the pool.
          </p>
        </div>
      </div>
    </div>
  );
}
