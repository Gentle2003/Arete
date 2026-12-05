import { useEffect, useRef, useState } from "react";
import { useAccount, useChainId, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { parseEther } from "viem";
import { testTokenAbi } from "../config/abis";
import { localChain } from "../config/chains";
import { useDeployment, useNetworkStatus } from "../hooks/useProtocol";
import { useToasts, useTx } from "../hooks/useTx";
import { shortAddr } from "../lib/format";

export type Page = "home" | "trade" | "markets" | "swap" | "earn" | "dashboard" | "leaderboard";

const NAV: { page: Page; label: string }[] = [
  { page: "trade", label: "Trade" },
  { page: "markets", label: "Markets" },
  { page: "swap", label: "Spot" },
  { page: "earn", label: "Earn" },
  { page: "dashboard", label: "Dashboard" },
  { page: "leaderboard", label: "Leaderboard" },
];

export function Logo({ size = 30 }: { size?: number }) {
  return <img className="logo-mark" src="/arete-mark.png" height={size} alt="" />;
}

export const X_URL = "https://x.com/areteonely";

export function Header({ page, onNavigate }: { page: Page; onNavigate: (p: Page) => void }) {
  return (
    <header className="header">
      <div className="header-left">
        <a className="logo" href="#home" onClick={() => onNavigate("home")}>
          <Logo />
          <span className="brand-text">
            <span className="wordmark">ARETE<span className="brand-dot">.</span></span>
            <span className="brand-greek">ΑΡΕΤΗ · TERMINAL</span>
          </span>
        </a>
        <nav className="nav">
          {NAV.map(({ page: p, label }) => (
            <a key={p} href={`#${p}`} className={page === p ? "active" : ""} onClick={() => onNavigate(p)}>
              {label}
            </a>
          ))}
        </nav>
      </div>
      <div className="header-right">
        <a className="x-link" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Arete on X">𝕏</a>
        {page === "home" ? (
          <a className="btn primary sm" href="#trade" onClick={() => onNavigate("trade")}>Launch app</a>
        ) : (
          <>
            <NetworkPill />
            <FaucetButton />
            <ConnectButton />
          </>
        )}
      </div>
    </header>
  );
}

function NetworkPill() {
  const chainId = useChainId();
  const { chains, switchChain } = useSwitchChain();
  const { wrongNetwork, deployed } = useNetworkStatus();
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(() => setOpen(false));
  const current = chains.find((c) => c.id === chainId);
  return (
    <div className="dropdown" ref={ref}>
      <button className={`pill ${wrongNetwork || !deployed ? "warn" : ""}`} onClick={() => setOpen(!open)}>
        <span className="dot" />
        {wrongNetwork ? "Wrong network" : current?.name ?? "Unknown"}
      </button>
      {open && (
        <div className="menu">
          {chains.map((c) => (
            <button key={c.id} onClick={() => { switchChain({ chainId: c.id }); setOpen(false); }}>
              {c.name} <span className="muted">· {c.id}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FaucetButton() {
  const dep = useDeployment();
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { run, busy } = useTx();
  const { push } = useToasts();
  if (!dep || !isConnected) return null;

  const claim = async () => {
    if (chainId === localChain.id && address) {
      // Local chain: top up gas directly via anvil.
      await fetch(localChain.rpcUrls.default.http[0], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anvil_setBalance", params: [address, `0x${parseEther("100").toString(16)}`] }),
      }).catch(() => push({ title: "Could not top up gas", kind: "error" }));
    }
    const tokens = [dep.usdc, ...Object.values(dep.spotTokens)];
    for (const t of tokens) {
      const ok = await run("Faucet", { address: t, abi: testTokenAbi, functionName: "faucet" });
      if (!ok) break;
    }
  };
  return (
    <button className="btn ghost sm" disabled={busy} onClick={claim} title="Mint testnet USDC, WBTC, WETH, WSOL and WHYPE">
      Faucet
    </button>
  );
}

function ConnectButton() {
  const { address, isConnected, connector } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { wrongNetwork } = useNetworkStatus();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(() => setOpen(false));

  if (isConnected && wrongNetwork) {
    return <button className="btn warn sm" onClick={() => switchChain({ chainId })}>Switch network</button>;
  }

  return (
    <div className="dropdown" ref={ref}>
      <button className={`btn ${isConnected ? "ghost" : "primary"} sm`} onClick={() => setOpen(!open)} disabled={isPending}>
        {isConnected ? shortAddr(address) : isPending ? "Connecting…" : "Connect wallet"}
      </button>
      {open && (
        <div className="menu right">
          {isConnected ? (
            <>
              <div className="menu-note">Connected with {connector?.name === "Mock Connector" ? "Dev wallet" : connector?.name}</div>
              <button onClick={() => { navigator.clipboard.writeText(address ?? ""); setOpen(false); }}>Copy address</button>
              <button onClick={() => { disconnect(); setOpen(false); }}>Disconnect</button>
            </>
          ) : (
            connectors.map((c) => (
              <button key={c.uid} onClick={() => { connect({ connector: c, chainId }); setOpen(false); }}>
                {c.id === "mock" ? "Dev wallet (local chain)" : c.name === "Injected" ? "Browser wallet" : c.name}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function useClickAway<T extends HTMLElement>(onAway: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onAway(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [onAway]);
  return ref;
}
