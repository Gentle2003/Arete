import { useEffect, useState } from "react";
import { useBlockNumber, useChainId, useChains } from "wagmi";
import { useDeployment, useMarkets } from "../hooks/useProtocol";
import { Logo, X_URL } from "./Header";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="meander" aria-hidden="true" />
      <div className="container footer-top">
        <div>
          <a className="logo" href="#home">
            <Logo size={34} />
            <span className="brand-text">
              <span className="wordmark">ARETE<span className="brand-dot">.</span></span>
              <span className="brand-greek">ΑΡΕΤΗ · EXCELLENCE</span>
            </span>
          </a>
          <p className="muted">The markets. On your terms.</p>
        </div>
        <nav className="footer-nav" aria-label="Footer">
          <a href="#trade">Trade</a>
          <a href="#markets">Markets</a>
          <a href="#swap">Spot</a>
          <a href="#earn">Liquidity</a>
          <a href="#dashboard">Dashboard</a>
          <a href={X_URL} target="_blank" rel="noopener noreferrer">Follow on X ↗</a>
        </nav>
      </div>
      <div className="container footer-bottom">
        <span>© 2026 Arete. Built on Elysium.</span>
        <span className="muted">
          Testnet software, unaudited. Leverage amplifies gains and losses and can cost your entire collateral.
          Pool returns are not guaranteed.
        </span>
      </div>
    </footer>
  );
}

/** Terminal style status line pinned to the bottom of the screen. */
export function StatusBar() {
  const dep = useDeployment();
  const chainId = useChainId();
  const chain = useChains().find((c) => c.id === chainId);
  const { data: block } = useBlockNumber({ watch: true, query: { enabled: Boolean(dep) } });
  const { markets } = useMarkets();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const newest = markets.reduce((m, x) => Math.max(m, x.updatedAt), 0);
  const age = newest ? Math.max(0, Math.round(now.getTime() / 1000 - newest)) : undefined;
  const oracle = !dep ? "OFFLINE" : age === undefined ? "SYNCING" : age > 120 ? "STALE" : "LIVE";

  return (
    <div className="status-bar" role="status">
      <span className={`sb-dot ${oracle === "LIVE" ? "ok" : "warn"}`} />
      <span>ORACLE {oracle}{age !== undefined && dep ? ` · ${age}s` : ""}</span>
      <span className="sb-sep">│</span>
      <span>{(chain?.name ?? "UNKNOWN").toUpperCase()} · {chainId}</span>
      <span className="sb-sep">│</span>
      <span>BLOCK {block !== undefined ? `#${block.toLocaleString("en-US")}` : "·"}</span>
      <span className="sb-sep hide-sm">│</span>
      <span className="hide-sm">MARKETS {markets.length || 12}</span>
      <span className="sb-right">ΑΡΕΤΗ · {now.toISOString().slice(11, 19)} UTC<span className="cursor">▍</span></span>
    </div>
  );
}
