import { useEffect, useState } from "react";
import { useBlockNumber, useChainId, useChains } from "wagmi";
import { DOCS_URL, GITHUB_URL, X_URL } from "../config/specs";
import { useDeployment, useMarkets } from "../hooks/useProtocol";
import { useLivePrices } from "../lib/livePrices";
import { pathFor } from "../lib/router";
import { Brand } from "./Header";
import { GithubLogo, XLogo } from "./TokenIcon";

/** Full footer for the marketing page. */
export function SiteFooter() {
  const chainId = useChainId();
  const explorer = useChains().find((c) => c.id === chainId)?.blockExplorers?.default.url;
  return (
    <footer className="site-footer">
      <div className="meander" aria-hidden="true" />
      <div className="container footer-grid">
        <div className="footer-brand">
          <Brand size={30} />
          <p>Perpetuals and spot on Elysium, traded from your own wallet.</p>
          <p className="footer-etymology"><span lang="grc">ἀρετή</span> · excellence</p>
        </div>
        <FooterCol title="Product" links={[
          ["Trade", pathFor("trade")], ["Spot", pathFor("swap")], ["Earn", pathFor("earn")],
          ["Markets", pathFor("markets")], ["Dashboard", pathFor("dashboard")], ["Leaderboard", pathFor("leaderboard")],
        ]} />
        <FooterCol title="Resources" links={[
          ["Docs", DOCS_URL], ["Source code", GITHUB_URL], ...(explorer ? [["Block explorer", explorer] as [string, string]] : []),
        ]} />
        <div className="footer-col">
          <h4>Community</h4>
          <a href={X_URL} target="_blank" rel="noopener noreferrer" className="footer-social"><XLogo size={13} /> X (Twitter)</a>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="footer-social"><GithubLogo size={14} /> GitHub</a>
        </div>
      </div>
      <div className="container">
        <div className="footer-legal">
          <span>© 2026 Arete</span>
          <p>
            Arete is testnet software and has not been audited. Leveraged trading can lose your entire collateral, and
            providing liquidity means taking the other side of traders' profits and losses. Nothing here is financial advice.
          </p>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div className="footer-col">
      <h4>{title}</h4>
      {links.map(([label, href]) =>
        href.startsWith("http")
          ? <a key={label} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
          : <a key={label} href={href}>{label}</a>,
      )}
    </div>
  );
}

/**
 * Thin status line for app pages: oracle health, network, block and time. On the practice trade screen it
 * reports the Hyperliquid price feed instead.
 */
export function StatusBar({ practice = false }: { practice?: boolean }) {
  const dep = useDeployment();
  const chainId = useChainId();
  const chain = useChains().find((c) => c.id === chainId);
  const { data: block } = useBlockNumber({ watch: true, query: { enabled: Boolean(dep) } });
  const { markets } = useMarkets();
  const feed = useLivePrices(practice);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const newest = practice ? Math.floor(feed.updatedAt / 1000) : markets.reduce((m, x) => Math.max(m, x.updatedAt), 0);
  const age = newest ? Math.max(0, Math.round(now.getTime() / 1000 - newest)) : undefined;
  const [state, label] = practice
    ? age === undefined ? ["warn", "Practice mode, connecting"]
      : age > 120 ? ["bad", "Practice mode, prices offline"]
      : ["ok", "Practice mode"]
    : !dep ? ["warn", "Launching soon"]
    : age === undefined ? ["warn", "Connecting"]
    : age > 120 ? ["bad", "Prices stale"]
    : ["ok", "Live"];

  return (
    <div className="status-bar" role="status">
      <span className={`status-dot ${state}`} />
      <span className="sb-strong">{label}</span>
      {practice && age !== undefined && <span className="hide-sm">Hyperliquid prices, updated {age}s ago</span>}
      {!practice && dep && age !== undefined && <span className="hide-sm">Oracle updated {age}s ago</span>}
      <span className="sb-sep" />
      <span>{chain?.name ?? "Unknown network"}</span>
      {dep && block !== undefined && <span className="hide-sm">Block {block.toLocaleString("en-US")}</span>}
      <span className="sb-right">
        <a className="hide-sm" href={DOCS_URL} target="_blank" rel="noopener noreferrer">Docs</a>
        <a className="hide-sm" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Arete on X"><XLogo size={11} /></a>
        <span className="num">{now.toISOString().slice(11, 19)} UTC</span>
      </span>
    </div>
  );
}
