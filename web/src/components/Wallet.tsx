import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseEther } from "viem";
import { useAccount, useBalance, useChainId, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { ChevronDown, Copy, LogOut, Wallet as WalletIcon, X } from "lucide-react";
import { testTokenAbi } from "../config/abis";
import { localChain } from "../config/chains";
import { GAS_FAUCET_URL } from "../config/specs";
import { useDeployment, useNetworkStatus } from "../hooks/useProtocol";
import { useToasts, useTx } from "../hooks/useTx";
import { shortAddr } from "../lib/format";

const ConnectCtx = createContext<{ open: () => void }>({ open: () => {} });

/** Lets any "Connect wallet" button on the site open the same wallet picker. */
export function ConnectProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <ConnectCtx.Provider value={{ open: () => setOpen(true) }}>
      {children}
      {isOpen && <ConnectModal onClose={() => setOpen(false)} />}
    </ConnectCtx.Provider>
  );
}

export const useConnectModal = () => useContext(ConnectCtx);

function ConnectModal({ onClose }: { onClose: () => void }) {
  const { connectors, connectAsync, isPending } = useConnect();
  const { isConnected } = useAccount();
  const chainId = useChainId();
  const [error, setError] = useState<string | null>(null);
  const hasBrowserWallet = typeof window !== "undefined" && Boolean((window as { ethereum?: unknown }).ethereum);

  useEffect(() => { if (isConnected) onClose(); }, [isConnected, onClose]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onClose]);

  const label = (id: string, name: string) =>
    id === "mock" ? ["Dev wallet", "Local chain only, signs through anvil"] : name === "Injected" ? ["Browser wallet", "MetaMask, Rabby, Coinbase Wallet and others"] : [name, "Browser extension"];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="connect-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id="connect-title">Connect a wallet</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="muted small">Arete never holds your funds. Your wallet signs every trade.</p>
        <div className="wallet-list">
          {connectors.map((c) => {
            const [title, sub] = label(c.id, c.name);
            const unavailable = c.type === "injected" && !hasBrowserWallet;
            return (
              <button
                key={c.uid}
                className="wallet-option"
                disabled={isPending || unavailable}
                onClick={async () => {
                  setError(null);
                  try { await connectAsync({ connector: c, chainId }); }
                  catch (e) { setError((e as Error).message.split("\n")[0]); }
                }}
              >
                <span className="wallet-glyph"><WalletIcon size={18} /></span>
                <span className="wallet-text"><b>{title}</b><span className="muted small">{unavailable ? "No browser wallet detected" : sub}</span></span>
              </button>
            );
          })}
        </div>
        {error && <p className="form-error">{error}</p>}
        {!hasBrowserWallet && (
          <p className="muted small">Install an EVM wallet extension such as MetaMask or Rabby, then reload this page.</p>
        )}
      </div>
    </div>
  );
}

/** Header wallet control: connect, wrong network, or the connected account menu. */
export function ConnectButton() {
  const { address, isConnected, connector } = useAccount();
  const { disconnect } = useDisconnect();
  const { wrongNetwork } = useNetworkStatus();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { open } = useConnectModal();
  const [menu, setMenu] = useState(false);
  const ref = useClickAway<HTMLDivElement>(() => setMenu(false));

  if (!isConnected) return <button className="btn primary sm" onClick={open}>Connect wallet</button>;
  if (wrongNetwork) return <button className="btn warn sm" onClick={() => switchChain({ chainId })}>Switch network</button>;

  return (
    <div className="dropdown" ref={ref}>
      <button className="btn secondary sm account-btn" onClick={() => setMenu(!menu)}>
        <span className="status-dot ok" /> {shortAddr(address)} <ChevronDown size={14} />
      </button>
      {menu && (
        <div className="menu right">
          <div className="menu-note">Connected with {connector?.name === "Mock Connector" ? "Dev wallet" : connector?.name}</div>
          <button onClick={() => { navigator.clipboard.writeText(address ?? ""); setMenu(false); }}><Copy size={14} /> Copy address</button>
          <button onClick={() => { disconnect(); setMenu(false); }}><LogOut size={14} /> Disconnect</button>
        </div>
      )}
    </div>
  );
}

export function NetworkPill() {
  const chainId = useChainId();
  const { chains, switchChain } = useSwitchChain();
  const { wrongNetwork, deployed } = useNetworkStatus();
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(() => setOpen(false));
  const current = chains.find((c) => c.id === chainId);
  return (
    <div className="dropdown" ref={ref}>
      <button className="pill" onClick={() => setOpen(!open)} title={deployed ? "Arete is live on this network" : "Arete is not live on this network yet"}>
        <span className={`status-dot ${wrongNetwork || !deployed ? "warn" : "ok"}`} />
        {wrongNetwork ? "Wrong network" : current?.name ?? "Unknown"}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="menu right">
          {chains.map((c) => (
            <button key={c.id} onClick={() => { switchChain({ chainId: c.id }); setOpen(false); }}>
              <span className={`status-dot ${c.id === chainId ? "ok" : "off"}`} /> {c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Enough HYPE for a handful of transactions at Elysium testnet gas prices. */
const MIN_GAS = parseEther("0.0001");

export function FaucetButton() {
  const dep = useDeployment();
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const onLocal = chainId === localChain.id;
  const { data: gas } = useBalance({ address, query: { enabled: Boolean(dep && address) && !onLocal, refetchInterval: 15_000 } });
  const { run, busy } = useTx();
  const { push } = useToasts();
  if (!dep || !isConnected) return null;

  // Every transaction, the token faucet included, needs HYPE for gas, so a wallet without any goes to Kinetiq's faucet first.
  if (!onLocal && gas && gas.value < MIN_GAS) {
    return (
      <a className="btn secondary sm" href={GAS_FAUCET_URL} target="_blank" rel="noopener noreferrer" title="Free testnet HYPE from Kinetiq, used to pay gas on Elysium">
        Get HYPE for gas
      </a>
    );
  }

  const claim = async () => {
    if (onLocal && address) {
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
    <button className="btn secondary sm" disabled={busy} onClick={claim} title="Mint testnet USDC, WBTC, WETH, WSOL and WHYPE">
      Get test tokens
    </button>
  );
}

/** The submit button every form shares: connect, switch network, or the form's own action. */
export function ActionButton({ label, onClick, disabled, kind = "primary" }: {
  label: string; onClick: () => void; disabled?: boolean; kind?: "primary" | "long" | "short";
}) {
  const { isConnected } = useAccount();
  const { wrongNetwork } = useNetworkStatus();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { open } = useConnectModal();
  if (!isConnected) return <button className="btn primary lg block" onClick={open}>Connect wallet</button>;
  if (wrongNetwork) return <button className="btn warn lg block" onClick={() => switchChain({ chainId })}>Switch network</button>;
  return <button className={`btn ${kind} lg block`} disabled={disabled} onClick={onClick}>{label}</button>;
}

export function useClickAway<T extends HTMLElement>(onAway: () => void) {
  const ref = useRef<T>(null);
  const cb = useRef(onAway);
  cb.current = onAway;
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) cb.current(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return ref;
}
