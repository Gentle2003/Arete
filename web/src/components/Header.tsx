import { useEffect, useRef, useState } from "react";
import { useAccount, useChainId, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { parseEther } from "viem";
import { testTokenAbi } from "../config/abis";
import { localChain } from "../config/chains";
import { useDeployment, useNetworkStatus } from "../hooks/useProtocol";
import { useToasts, useTx } from "../hooks/useTx";
import { shortAddr } from "../lib/format";

export type Page = "trade" | "swap" | "earn";

export function Header({ page, onNavigate }: { page: Page; onNavigate: (p: Page) => void }) {
  return (
    <header className="header">
      <div className="header-left">
        <a className="logo" href="#trade" onClick={() => onNavigate("trade")}>
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden>
            <defs>
              <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#5EF2C6" />
                <stop offset="1" stopColor="#6C8CFF" />
              </linearGradient>
            </defs>
            <path d="M16 4 28 28h-5L16 13.5 9 28H4z" fill="url(#lg)" />
          </svg>
          <span>Arete</span>
        </a>
        <nav className="nav">
          {(["trade", "swap", "earn"] as Page[]).map((p) => (
            <a key={p} href={`#${p}`} className={page === p ? "active" : ""} onClick={() => onNavigate(p)}>
              {p === "trade" ? "Perpetuals" : p === "swap" ? "Spot" : "Earn"}
            </a>
          ))}
        </nav>
      </div>
      <div className="header-right">
        <NetworkPill />
        <FaucetButton />
        <ConnectButton />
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
