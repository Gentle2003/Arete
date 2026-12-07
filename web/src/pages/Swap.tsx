import { useMemo, useState } from "react";
import { erc20Abi, maxUint256, type Address } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import { ArrowDownUp, ChevronDown } from "lucide-react";
import { spotAMMAbi } from "../config/abis";
import { useDeployment, useMarkets, usePools } from "../hooks/useProtocol";
import { useTx } from "../hooks/useTx";
import { fmtCompactUsd, fmtNum, fmtPct, fmtPrice, fmtUsd, fromUnits, safeParse } from "../lib/format";
import { PageHead } from "../components/Page";
import { TokenIcon } from "../components/TokenIcon";
import { ActionButton, useClickAway } from "../components/Wallet";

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
  else if (from && amountIn > from.balance) error = `Not enough ${from.symbol}`;
  else if (!out) error = "No route for this pair";
  const needsApproval = from ? from.allowance < amountIn : false;

  const swap = async () => {
    if (!from || !to || !dep || !address) return;
    if (needsApproval) {
      await run(`Approve ${from.symbol}`, { address: from.address, abi: erc20Abi, functionName: "approve", args: [dep.amm, maxUint256] });
      return;
    }
    const ok = await run(`Swap ${fmtNum(inNum, 6)} ${from.symbol} for ${to.symbol}`, {
      address: dep.amm,
      abi: spotAMMAbi,
      functionName: "swapExactIn",
      args: [amountIn, minOut, path, address, BigInt(Math.floor(Date.now() / 1000) + 600)],
    });
    if (ok) setAmount("");
  };

  if (!dep) return null;
  const symbolAt = (a: Address) => tokens.find((t) => t.address === a)?.symbol ?? "";
  const route = path.length > 2 ? `Through ${symbolAt(path[1])}` : path.length === 2 ? "Direct pool" : "·";

  return (
    <div className="page">
      <PageHead title="Spot" sub="Swap test tokens in onchain pools. Pairs without a direct pool route through USDC." />

      <div className="swap-layout">
        <div className="panel swap-card">
          <div className="swap-card-head">
            <h2 className="card-title">Swap</h2>
            <div className="slip" role="group" aria-label="Slippage tolerance">
              <span className="muted small">Slippage</span>
              {[10, 50, 100].map((b) => (
                <button key={b} className={b === slippageBps ? "on" : ""} onClick={() => setSlippageBps(b)}>{b / 100}%</button>
              ))}
            </div>
          </div>

          <div className="swap-box">
            <div className="field-head">
              <label htmlFor="swap-in">You pay</label>
              {isConnected && (
                <button className="link" onClick={() => from && setAmount(String(fromUnits(from.balance, from.decimals)))}>
                  Balance {from ? fmtNum(fromUnits(from.balance, from.decimals), 6) : "·"}
                </button>
              )}
            </div>
            <div className="swap-row">
              <input id="swap-in" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} />
              <TokenSelect tokens={tokens} value={fromSym} onChange={(s) => { if (s === toSym) setToSym(fromSym); setFromSym(s); }} />
            </div>
            <div className="muted small num">{inNum ? fmtUsd(inNum * oraclePrice(fromSym)) : "$0.00"}</div>
          </div>

          <button className="flip" onClick={() => { setFromSym(toSym); setToSym(fromSym); setAmount(""); }} aria-label="Swap direction">
            <ArrowDownUp size={16} />
          </button>

          <div className="swap-box">
            <div className="field-head">
              <span>You receive</span>
              {isConnected && <span className="muted">Balance {to ? fmtNum(fromUnits(to.balance, to.decimals), 6) : "·"}</span>}
            </div>
            <div className="swap-row">
              <input readOnly placeholder="0" value={out ? fmtNum(outNum, 8) : ""} aria-label="You receive" />
              <TokenSelect tokens={tokens} value={toSym} onChange={(s) => { if (s === fromSym) setFromSym(toSym); setToSym(s); }} />
            </div>
            <div className="muted small num">{outNum ? fmtUsd(outNum * oraclePrice(toSym)) : "$0.00"}</div>
          </div>

          <dl className="summary">
            <div className="row"><dt>Rate</dt><dd className="num">{quote(poolRate || oracleRate, fromSym, toSym)}</dd></div>
            <div className="row"><dt>Oracle price</dt><dd className="num">{quote(oracleRate, fromSym, toSym)}</dd></div>
            <div className="row"><dt>Price impact</dt><dd className={`num ${impact > 1 ? "neg" : ""}`}>{amountIn ? fmtPct(impact, 3, false) : "·"}</dd></div>
            <div className="row"><dt>Minimum received</dt><dd className="num">{out && to ? `${fmtNum(fromUnits(minOut, to.decimals), 8)} ${toSym}` : "·"}</dd></div>
            <div className="row"><dt>Route</dt><dd>{route}</dd></div>
            <div className="row"><dt>Pool fee</dt><dd className="num">{Number(FEE_BPS) / 100}% per pool</dd></div>
          </dl>

          <ActionButton
            disabled={busy || (!needsApproval && !!error) || !amountIn}
            onClick={swap}
            label={busy ? "Confirming" : needsApproval && amountIn ? `Approve ${fromSym}` : error ?? "Swap"}
          />
        </div>

        <div className="panel pools">
          <div className="panel-head"><h2 className="card-title">Pools</h2><span className="muted small">{pools?.length ?? 0} pairs</span></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Pool</th><th className="r">Pool price</th><th className="r">Oracle price</th><th className="r">Liquidity</th></tr></thead>
              <tbody>
                {(pools ?? []).map((p) => {
                  const t0 = tokens.find((t) => t.address === p.token0);
                  const t1 = tokens.find((t) => t.address === p.token1);
                  if (!t0 || !t1) return null;
                  const [base, quoteTok, rb, rq] = t0.symbol === "USDC" ? [t1, t0, p.reserve1, p.reserve0] : [t0, t1, p.reserve0, p.reserve1];
                  const px = fromUnits(rq, quoteTok.decimals) / fromUnits(rb, base.decimals);
                  return (
                    <tr key={`${p.token0}${p.token1}`}>
                      <td><span className="mkt"><TokenIcon symbol={base.symbol} size={22} /><span><b>{base.symbol}</b><span className="muted">/{quoteTok.symbol}</span></span></span></td>
                      <td className="r num">{fmtPrice(px)}</td>
                      <td className="r num muted">{fmtPrice(oraclePrice(base.symbol))}</td>
                      <td className="r num">{fmtCompactUsd(fromUnits(rq, quoteTok.decimals) * 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="fine pad">Pool prices move only when people swap, so they can drift away from the oracle price.</p>
        </div>
      </div>
    </div>
  );
}

/** "1 WBTC = 97,000 USDC" rather than "1 USDC = 0.0000103 WBTC": always quote the larger unit. */
function quote(rate: number, fromSym: string, toSym: string) {
  if (!rate || !Number.isFinite(rate)) return "·";
  const [n, a, b] = rate >= 1 ? [rate, fromSym, toSym] : [1 / rate, toSym, fromSym];
  return `1 ${a} = ${fmtNum(n, n >= 1000 ? 2 : n >= 1 ? 4 : 8)} ${b}`;
}

function TokenSelect({ tokens, value, onChange }: { tokens: Token[]; value: string; onChange: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(() => setOpen(false));
  return (
    <div className="dropdown" ref={ref}>
      <button className="token-select" onClick={() => setOpen(!open)}>
        <TokenIcon symbol={value} size={22} /> {value} <ChevronDown size={14} className="caret" />
      </button>
      {open && (
        <div className="menu right token-menu">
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
