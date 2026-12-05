import { useMemo, useState } from "react";
import { erc20Abi, maxUint256, type Address } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import { spotAMMAbi } from "../config/abis";
import { useDeployment, useMarkets, useNetworkStatus, usePools } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice, fromUnits, safeParse } from "../lib/format";
import { TokenIcon } from "../components/MarketBar";
import { useClickAway } from "../components/Header";

type Token = { symbol: string; address: Address; decimals: number; balance: bigint; allowance: bigint };
const FEE_BPS = 30n;

function amountOut(amountIn: bigint, rIn: bigint, rOut: bigint) {
  if (amountIn === 0n || rIn === 0n || rOut === 0n) return 0n;
  const inWithFee = amountIn * (10_000n - FEE_BPS);
  return (inWithFee * rOut) / (rIn * 10_000n + inWithFee);
}

export function Swap() {
  const dep = useDeployment();
  const { address, isConnected } = useAccount();
  const { wrongNetwork } = useNetworkStatus();
  const { data: pools } = usePools();
  const { markets } = useMarkets();
  const { run, busy } = useTx();

  const list = useMemo(
    () => (dep ? [{ symbol: "USDC", address: dep.usdc }, ...Object.entries(dep.spotTokens).map(([symbol, address]) => ({ symbol, address }))] : []),
    [dep],
  );
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  const reads = useReadContracts({
    contracts: list.flatMap((t) => [
      { address: t.address, abi: erc20Abi, functionName: "decimals" },
      { address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [address ?? zero] },
      { address: t.address, abi: erc20Abi, functionName: "allowance", args: [address ?? zero, dep?.amm ?? zero] },
    ] as const),
    query: { enabled: list.length > 0, refetchInterval: 3_000 },
  });
  const tokens: Token[] = list.map((t, i) => ({
    ...t,
    decimals: Number(reads.data?.[i * 3]?.result ?? 18),
    balance: (reads.data?.[i * 3 + 1]?.result as bigint) ?? 0n,
    allowance: (reads.data?.[i * 3 + 2]?.result as bigint) ?? 0n,
  }));

  const [fromSym, setFromSym] = useState("USDC");
  const [toSym, setToSym] = useState("WBTC");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);

  const from = tokens.find((t) => t.symbol === fromSym);
  const to = tokens.find((t) => t.symbol === toSym);

  const reserves = (a: Address, b: Address): [bigint, bigint] | null => {
    const p = pools?.find((x) => (x.token0 === a && x.token1 === b) || (x.token0 === b && x.token1 === a));
    if (!p) return null;
    return p.token0 === a ? [p.reserve0, p.reserve1] : [p.reserve1, p.reserve0];
  };

  const amountIn = from ? safeParse(amount, from.decimals) : 0n;
  let path: Address[] = [];
  let out = 0n;
  let midOut = 0;
  if (from && to && dep && from.address !== to.address) {
    path = reserves(from.address, to.address) ? [from.address, to.address] : [from.address, dep.usdc, to.address];
    let a = amountIn;
    let mid = fromUnits(amountIn, from.decimals);
    let ok = true;
    for (let i = 0; i < path.length - 1; i++) {
      const r = reserves(path[i], path[i + 1]);
      if (!r) { ok = false; break; }
      a = amountOut(a, r[0], r[1]);
      const dIn = tokens.find((t) => t.address === path[i])!.decimals;
      const dOut = tokens.find((t) => t.address === path[i + 1])!.decimals;
      mid = mid * (fromUnits(r[1], dOut) / fromUnits(r[0], dIn));
    }
    out = ok ? a : 0n;
    midOut = ok ? mid : 0;
  }
  const outNum = to ? fromUnits(out, to.decimals) : 0;
  const inNum = from ? fromUnits(amountIn, from.decimals) : 0;
  const impact = midOut ? (1 - outNum / (midOut * (1 - Number(FEE_BPS) / 10_000))) * 100 : 0;
  const minOut = (out * (10_000n - BigInt(slippageBps))) / 10_000n;

  const oraclePrice = (sym: string) => (sym === "USDC" ? 1 : markets.find((m) => m.symbol === sym.replace(/^W/, ""))?.price ?? 0);
  const oracleRate = to && from ? oraclePrice(from.symbol) / oraclePrice(to.symbol) : 0;
  const poolRate = inNum ? outNum / inNum : 0;

  let error: string | null = null;
  if (!amountIn) error = "Enter an amount";
  else if (from && amountIn > from.balance) error = `Insufficient ${from.symbol}`;
  else if (!out) error = "No route";
  const needsApproval = from ? from.allowance < amountIn : false;

  const swap = async () => {
    if (!from || !dep || !address) return;
    if (needsApproval) {
      await run(`Approve ${from.symbol}`, { address: from.address, abi: erc20Abi, functionName: "approve", args: [dep.amm, maxUint256] });
      return;
    }
    const ok = await run(`Swap ${fmtNum(inNum, 6)} ${from.symbol} → ${to!.symbol}`, {
      address: dep.amm,
      abi: spotAMMAbi,
      functionName: "swapExactIn",
      args: [amountIn, minOut, path, address, BigInt(Math.floor(Date.now() / 1000) + 600)],
    });
    if (ok) setAmount("");
  };

  if (!dep) return null;

  return (
    <div className="swap-page">
      <div className="panel swap-card">
        <div className="panel-head">
          <h3>Spot swap</h3>
          <span className="slip">
            {[10, 50, 100].map((b) => (
              <button key={b} className={b === slippageBps ? "active" : ""} onClick={() => setSlippageBps(b)}>{b / 100}%</button>
            ))}
          </span>
        </div>

        <div className="swap-box">
          <div className="field-head">
            <span>You pay</span>
            <button className="link" onClick={() => from && setAmount(String(fromUnits(from.balance, from.decimals)))}>
              Balance: {from ? fmtNum(fromUnits(from.balance, from.decimals), 6) : "·"}
            </button>
          </div>
          <div className="swap-row">
            <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
            <TokenSelect tokens={tokens} value={fromSym} onChange={(s) => { if (s === toSym) setToSym(fromSym); setFromSym(s); }} />
          </div>
          <div className="muted sm">≈ {fmtCompactUsd(inNum * oraclePrice(fromSym))}</div>
        </div>

        <button className="flip" onClick={() => { setFromSym(toSym); setToSym(fromSym); setAmount(""); }} aria-label="Flip">↓↑</button>

        <div className="swap-box">
          <div className="field-head">
            <span>You receive</span>
            <span className="muted">Balance: {to ? fmtNum(fromUnits(to.balance, to.decimals), 6) : "·"}</span>
          </div>
          <div className="swap-row">
            <input readOnly placeholder="0" value={out ? fmtNum(outNum, 8) : ""} />
            <TokenSelect tokens={tokens} value={toSym} onChange={(s) => { if (s === fromSym) setFromSym(toSym); setToSym(s); }} />
          </div>
          <div className="muted sm">≈ {fmtCompactUsd(outNum * oraclePrice(toSym))}</div>
        </div>

        <div className="summary">
          <div className="row"><span className="muted">Rate</span><span>1 {fromSym} = {fmtNum(poolRate || (oracleRate), 8)} {toSym}</span></div>
          <div className="row"><span className="muted">Oracle reference</span><span>{fmtNum(oracleRate, 8)} {toSym}</span></div>
          <div className="row"><span className="muted">Price impact</span><span className={impact > 1 ? "neg" : ""}>{amountIn ? fmtPct(impact, 3, false) : "·"}</span></div>
          <div className="row"><span className="muted">Minimum received</span><span>{out && to ? `${fmtNum(fromUnits(minOut, to.decimals), 8)} ${toSym}` : "·"}</span></div>
          <div className="row"><span className="muted">Route</span><span>{path.map((a) => tokens.find((t) => t.address === a)?.symbol).join(" → ") || "·"}</span></div>
          <div className="row"><span className="muted">LP fee</span><span>0.30% per hop</span></div>
        </div>

        {!isConnected ? (
          <button className="btn primary block" disabled>Connect wallet to swap</button>
        ) : wrongNetwork ? (
          <button className="btn warn block" disabled>Switch network</button>
        ) : (
          <button className="btn primary block" disabled={busy || (!needsApproval && !!error) || !amountIn} onClick={swap}>
            {busy ? "Confirming…" : needsApproval && amountIn ? `Approve ${fromSym}` : error ?? "Swap"}
          </button>
        )}
      </div>

      <div className="panel pools">
        <div className="panel-head"><h3>Spot pools</h3></div>
        <table>
          <thead><tr><th>Pool</th><th>Pool price</th><th>Oracle</th><th>Liquidity</th></tr></thead>
          <tbody>
            {(pools ?? []).map((p) => {
              const t0 = tokens.find((t) => t.address === p.token0);
              const t1 = tokens.find((t) => t.address === p.token1);
              if (!t0 || !t1) return null;
              const [base, quote, rb, rq] = t0.symbol === "USDC" ? [t1, t0, p.reserve1, p.reserve0] : [t0, t1, p.reserve0, p.reserve1];
              const px = fromUnits(rq, quote.decimals) / fromUnits(rb, base.decimals);
              return (
                <tr key={`${p.token0}${p.token1}`}>
                  <td><span className="mkt-cell"><TokenIcon symbol={base.symbol} size={18} /> {base.symbol} / {quote.symbol}</span></td>
                  <td>{fmtPrice(px)}</td>
                  <td className="muted">{fmtPrice(oraclePrice(base.symbol))}</td>
                  <td>{fmtCompactUsd(fromUnits(rq, quote.decimals) * 2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TokenSelect({ tokens, value, onChange }: { tokens: Token[]; value: string; onChange: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(() => setOpen(false));
  return (
    <div className="dropdown" ref={ref}>
      <button className="token-select" onClick={() => setOpen(!open)}>
        <TokenIcon symbol={value} size={22} /> {value} <span className="caret">▾</span>
      </button>
      {open && (
        <div className="menu right">
          {tokens.map((t) => (
            <button key={t.symbol} onClick={() => { onChange(t.symbol); setOpen(false); }}>
              <TokenIcon symbol={t.symbol} size={18} /> {t.symbol}
              <span className="muted push">{fmtNum(fromUnits(t.balance, t.decimals), 4)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
