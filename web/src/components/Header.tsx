import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, X } from "lucide-react";
import { DOCS_URL, GITHUB_URL, X_URL } from "../config/specs";
import { pathFor } from "../lib/router";
import { ConnectButton, FaucetButton, NetworkPill } from "./Wallet";
import { GithubLogo, XLogo } from "./TokenIcon";

export type Page = "home" | "trade" | "markets" | "swap" | "earn" | "dashboard" | "leaderboard" | "notfound";

export const NAV: { page: Page; label: string }[] = [
  { page: "trade", label: "Trade" },
  { page: "swap", label: "Spot" },
  { page: "earn", label: "Earn" },
  { page: "markets", label: "Markets" },
  { page: "dashboard", label: "Dashboard" },
  { page: "leaderboard", label: "Leaderboard" },
];

export function Logo({ size = 28 }: { size?: number }) {
  return <img className="logo-mark" src="/arete-mark.png" height={size} width={Math.round(size * 0.88)} alt="" />;
}

export function Brand({ size = 28 }: { size?: number }) {
  return (
    <a className="brand" href="/" aria-label="Arete home">
      <Logo size={size} />
      <span className="wordmark">ARETE<span className="brand-dot">.</span></span>
    </a>
  );
}

export function Header({ page }: { page: Page }) {
  const [menu, setMenu] = useState(false);
  const app = page !== "home" && page !== "notfound";

  // Close the phone menu whenever the page changes.
  useEffect(() => setMenu(false), [page]);
  useEffect(() => {
    if (!menu) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  return (
    <header className={`header ${app ? "is-app" : "is-site"}`}>
      <div className={`header-inner ${app ? "" : "container"}`}>
        <div className="header-left">
          <Brand />
          <nav className="nav" aria-label="Main">
            {NAV.map(({ page: p, label }) => (
              <a key={p} href={pathFor(p)} className={page === p ? "active" : ""} aria-current={page === p ? "page" : undefined}>{label}</a>
            ))}
            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">Docs</a>
          </nav>
        </div>
        <div className="header-right">
          {app ? (
            <>
              <span className="hide-lg"><NetworkPill /></span>
              <span className="hide-lg"><FaucetButton /></span>
              <ConnectButton />
            </>
          ) : (
            <>
              <a className="icon-btn hide-sm" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Arete on X"><XLogo /></a>
              <a className="btn primary sm" href="/trade">Launch app</a>
            </>
          )}
          <button className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu}>
            <Menu size={18} />
          </button>
        </div>
      </div>

      {/* Rendered into <body>: the header's backdrop blur would otherwise trap a fixed overlay inside the header bar. */}
      {menu && createPortal(
        <div className="drawer-backdrop" onClick={() => setMenu(false)}>
          <aside className="drawer" aria-label="Menu" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <Brand size={24} />
              <button className="icon-btn" onClick={() => setMenu(false)} aria-label="Close menu"><X size={18} /></button>
            </div>
            <nav className="drawer-nav">
              {NAV.map(({ page: p, label }) => (
                <a key={p} href={pathFor(p)} className={page === p ? "active" : ""}>{label}</a>
              ))}
            </nav>
            {app && (
              <div className="drawer-wallet">
                <NetworkPill />
                <FaucetButton />
              </div>
            )}
            <div className="drawer-links">
              <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">Docs</a>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer"><GithubLogo size={14} /> GitHub</a>
              <a href={X_URL} target="_blank" rel="noopener noreferrer"><XLogo size={13} /> Follow on X</a>
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </header>
  );
}
